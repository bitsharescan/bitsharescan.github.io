import { fetchPoolVolumes } from "./defi.ts"
import { priceOfAssetInBts } from "./chain.ts"
import { peekAsset, resolveAssets } from "./directory.ts"
import { toFloat } from "./format.ts"
import { coreSymbol } from "./network.ts"
import { db } from "./node.ts"
import { fetchBtsUsd } from "./usd.ts"

export type TopMarket = {
  base: string
  quote: string
  base_volume: string
  quote_volume: string
}

export type DexUsdVolume = {
  bookUsd: number
  poolUsd: number
  totalUsd: number
  bookBts: number
  poolBts: number
  btsUsd: number | null
  markets: number
  poolsWithVolume: number
  /** Some pairs or pool legs lacked a BTS price, or BTS/USD was missing. */
  approximate: boolean
  updatedAt: string
}

let cache: { at: number; value: Promise<DexUsdVolume> } | null = null

export function fetchDexUsdVolume24h(): Promise<DexUsdVolume> {
  if (cache && Date.now() - cache.at < 60_000) return cache.value
  const value = load().catch((error: unknown) => {
    if (cache?.value === value) cache = null
    throw error
  })
  cache = { at: Date.now(), value }
  return value
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  let timer = 0
  try {
    return await Promise.race([
      promise,
      new Promise<null>((resolve) => {
        timer = window.setTimeout(() => resolve(null), ms)
      }),
    ])
  } finally {
    window.clearTimeout(timer)
  }
}

async function load(): Promise<DexUsdVolume> {
  const core = coreSymbol()
  // The pool list is not needed: the volume buckets already name every asset that traded, so nothing waits on the slow pool scan.
  const [top, poolVolumes, quote] = await Promise.all([
    db<TopMarket[]>("get_top_markets", [100]).catch(() => [] as TopMarket[]),
    withTimeout(fetchPoolVolumes().catch(() => null), 12_000),
    fetchBtsUsd().catch(() => ({ price: null as number | null, source: "", anchor: null })),
  ])
  const btsUsd = quote.price != null && quote.price > 0 ? quote.price : null
  let approximate = btsUsd == null || poolVolumes == null

  const symbols = new Set<string>([core])
  for (const row of top ?? []) {
    symbols.add(row.base)
    symbols.add(row.quote)
  }
  const poolAssetIds = new Set<string>()
  for (const [, activity] of poolVolumes?.byPool ?? []) for (const assetId of activity.raw.keys()) poolAssetIds.add(assetId)
  await resolveAssets([...[...symbols].filter(Boolean), ...poolAssetIds])

  const pxCache = new Map<string, number | null>([[core, 1]])
  async function btsPer(symbol: string): Promise<number | null> {
    if (!symbol) return null
    if (pxCache.has(symbol)) return pxCache.get(symbol) ?? null
    if (symbol === core) return 1
    const value = await withTimeout(priceOfAssetInBts(symbol), 4_000)
    pxCache.set(symbol, value)
    if (value == null) approximate = true
    return value
  }

  // Every price is requested at once; the node answers in parallel, so this costs one round trip rather than several.
  const wanted = new Set<string>()
  for (const row of top ?? []) {
    if (row.base === core) wanted.add(row.quote)
    else if (row.quote === core) wanted.add(row.base)
    else {
      wanted.add(row.base)
      wanted.add(row.quote)
    }
  }
  for (const assetId of poolAssetIds) {
    const symbol = peekAsset(assetId)?.symbol ?? (assetId === "1.3.0" ? core : "")
    if (symbol) wanted.add(symbol)
  }
  const queue = [...wanted].slice(0, 120)
  await Promise.all(Array.from({ length: 40 }, async () => {
    for (let symbol = queue.shift(); symbol !== undefined; symbol = queue.shift()) await btsPer(symbol)
  }))

  let bookBts = 0
  for (const row of top ?? []) {
    if (row.base === core) {
      bookBts += Number(row.base_volume) || 0
      continue
    }
    if (row.quote === core) {
      bookBts += Number(row.quote_volume) || 0
      continue
    }
    const basePx = await btsPer(row.base)
    const quotePx = await btsPer(row.quote)
    const baseBts = basePx != null ? (Number(row.base_volume) || 0) * basePx : null
    const quoteBts = quotePx != null ? (Number(row.quote_volume) || 0) * quotePx : null
    if (baseBts != null && quoteBts != null) bookBts += (baseBts + quoteBts) / 2
    else if (baseBts != null) bookBts += baseBts
    else if (quoteBts != null) bookBts += quoteBts
    else approximate = true
  }

  let poolBts = 0
  let poolsWithVolume = 0
  if (poolVolumes) {
    for (const [, activity] of poolVolumes.byPool) {
      const sides: number[] = []
      for (const [assetId, raw] of activity.raw) {
        if (!(raw > 0)) continue
        const asset = peekAsset(assetId)
        const symbol = asset?.symbol ?? (assetId === "1.3.0" ? core : "")
        const px = await btsPer(symbol)
        if (px == null) continue
        sides.push(toFloat(raw, asset?.precision ?? 5) * px)
      }
      if (!sides.length) {
        approximate = true
        continue
      }
      // byPool raw already adds sold + received (both directions). Half is one-way notional.
      // fetchPoolVolumes filters to the fee payer, so each exchange is counted once (no extra /2 for ES dupes).
      const notional = sides.reduce((sum, value) => sum + value, 0) / (sides.length >= 2 ? 2 : 1)
      poolBts += notional
      poolsWithVolume += 1
    }
  } else {
    approximate = true
  }

  const bookUsd = btsUsd != null ? bookBts * btsUsd : 0
  const poolUsd = btsUsd != null ? poolBts * btsUsd : 0
  return {
    bookUsd,
    poolUsd,
    totalUsd: bookUsd + poolUsd,
    bookBts,
    poolBts,
    btsUsd,
    markets: (top ?? []).length,
    poolsWithVolume,
    approximate,
    updatedAt: new Date().toISOString(),
  }
}
