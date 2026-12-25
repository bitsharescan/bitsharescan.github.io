import {
  formatCallPrice,
  formatCollateralRatio,
  mapCallOrder,
  priceRate,
  ratioScale,
  type BitAsset,
  type SettleRow,
} from "./assetPage.ts"
import { fetchPreparedBitassets, type PreparedBitasset } from "./assetRisk.ts"
import { fetchTickerCached, type Ticker } from "./chain.ts"
import { assetSymbol, peekAsset, resolveAccounts } from "./directory.ts"
import { asBig, toFloat } from "./format.ts"
import { db } from "./node.ts"

const CALL_LIMIT = 300
const SETTLE_LIMIT = 100
const CONCURRENCY = 6
const CACHE_TTL_MS = 60_000

export { formatCallPrice, formatCollateralRatio }

/** Relative |feed-dex|/dex; null when inputs missing or the ratio is nonsense (illiquid ticker). */
export function relativeDeviation(feed: number | null, dex: number | null): number | null {
  if (feed == null || dex == null || !(dex > 0) || !(feed > 0)) return null
  const value = Math.abs(feed - dex) / dex
  if (!Number.isFinite(value) || value > 10) return null
  return value
}

export function formatDeviation(value: number | null): string {
  if (value == null) return "—"
  return `${(value * 100).toFixed(2)}%`
}

export type SettlementQueueRow = {
  assetId: string
  assetSymbol: string
  assetPrecision: number
  settleId: string
  owner: string
  amount: string | number | bigint
  settlementDate: string
  forceSettledVolume: number
  maxDailyVolume: number
  /** 0–1+ share of the daily force-settlement cap already used. */
  capUsed: number | null
  delaySec: number
}

export type SettlementQueue = {
  rows: SettlementQueueRow[]
  assetsWithQueue: number
  bitassets: number
  failedSymbols: string[]
}

export type FeedHealthRow = {
  assetId: string
  assetSymbol: string
  backingSymbol: string
  backingId: string
  feedPrice: number | null
  dexPrice: number | null
  /** True when a DEX price is worth asking for (the asset has supply). */
  tradable: boolean
  /** Absolute relative deviation |feed-dex|/dex when both exist. */
  deviation: number | null
  published: string | null
  ageSec: number | null
  lifetimeSec: number
  stale: boolean
  feedCount: number
  minimumFeeds: number
  shortFeeds: boolean
  globallySettled: boolean
  individuallySettled: boolean
  mcr: number | null
}

export type FeedHealth = {
  rows: FeedHealthRow[]
  stale: number
  shortFeeds: number
  highDeviation: number
  bitassets: number
  failedSymbols: string[]
}

export type OpenInterestRow = {
  assetId: string
  assetSymbol: string
  assetPrecision: number
  collateralSymbol: string
  collateralPrecision: number
  positions: number
  truncated: boolean
  totalDebt: bigint
  totalCollateral: bigint
  medianRatio: number | null
  weightedRatio: number | null
  settlementFund: bigint
  individualFund: bigint
  feedPrice: number | null
  dexPrice: number | null
  deviation: number | null
  globallySettled: boolean
  individuallySettled: boolean
}

export type OpenInterest = {
  rows: OpenInterestRow[]
  bitassets: number
  withDebt: number
  failedSymbols: string[]
}

let settleCache: { at: number; value: Promise<SettlementQueue> } | null = null
let feedCache: { at: number; value: Promise<FeedHealth> } | null = null
let oiCache: { at: number; value: Promise<OpenInterest> } | null = null

export function fetchSettlementQueue(): Promise<SettlementQueue> {
  if (settleCache && Date.now() - settleCache.at < CACHE_TTL_MS) return settleCache.value
  const value = loadSettlementQueue().catch((error: unknown) => {
    if (settleCache?.value === value) settleCache = null
    throw error
  })
  settleCache = { at: Date.now(), value }
  return value
}

export function fetchFeedHealth(): Promise<FeedHealth> {
  if (feedCache && Date.now() - feedCache.at < CACHE_TTL_MS) return feedCache.value
  const value = loadFeedHealth().catch((error: unknown) => {
    if (feedCache?.value === value) feedCache = null
    throw error
  })
  feedCache = { at: Date.now(), value }
  return value
}

export function fetchOpenInterest(): Promise<OpenInterest> {
  if (oiCache && Date.now() - oiCache.at < CACHE_TTL_MS) return oiCache.value
  const value = loadOpenInterest().catch((error: unknown) => {
    if (oiCache?.value === value) oiCache = null
    throw error
  })
  oiCache = { at: Date.now(), value }
  return value
}

async function loadSettlementQueue(): Promise<SettlementQueue> {
  const prepared = await fetchPreparedBitassets()
  const failedSymbols: string[] = []
  const dynIds = prepared.map((item) => item.asset.dynamic_asset_data_id).filter((id): id is string => !!id)
  const supplyByDyn = new Map<string, number>()
  for (let i = 0; i < dynIds.length; i += 100) {
    const chunk = dynIds.slice(i, i + 100)
    const rows = (await db<Array<{ id?: string; current_supply?: string | number } | null>>("get_objects", [chunk]).catch(() => [])) ?? []
    for (const row of rows) {
      if (row?.id) supplyByDyn.set(row.id, Number(row.current_supply ?? 0))
    }
  }
  const candidates = prepared.filter((item) => {
    if (item.globally) return false
    const supply = supplyByDyn.get(item.asset.dynamic_asset_data_id ?? "") ?? 0
    return supply > 0 || Number(item.bitasset.force_settled_volume ?? 0) > 0
  })
  const settled = await mapPool(candidates, CONCURRENCY, async (item) => {
    try {
      const orders = (await db<Array<Record<string, unknown>>>("get_settle_orders", [item.asset.symbol, SETTLE_LIMIT])) ?? []
      return { item, orders, error: false }
    } catch {
      failedSymbols.push(item.asset.symbol)
      return { item, orders: [] as Array<Record<string, unknown>>, error: true }
    }
  })
  const rows: SettlementQueueRow[] = []
  const withOrders = settled.filter((entry) => !entry.error && entry.orders.length)

  for (const entry of withOrders) {
    const supply = supplyByDyn.get(entry.item.asset.dynamic_asset_data_id ?? "") ?? 0
    const maxPercent = Number(entry.item.bitasset.options?.maximum_force_settlement_volume ?? 0) / 10000
    const maxDaily = supply > 0 && maxPercent > 0 ? supply * maxPercent : 0
    const forceSettled = Number(entry.item.bitasset.force_settled_volume ?? 0)
    const capUsed = maxDaily > 0 ? forceSettled / maxDaily : null
    const delaySec = Number(entry.item.bitasset.options?.force_settlement_delay_sec ?? 0)
    for (const raw of entry.orders) {
      const owner = String(raw.owner ?? "")
      const balance = raw.balance as { amount?: string | number; asset_id?: string } | undefined
      rows.push({
        assetId: entry.item.asset.id,
        assetSymbol: entry.item.asset.symbol,
        assetPrecision: entry.item.asset.precision,
        settleId: String(raw.id ?? ""),
        owner,
        amount: balance?.amount ?? 0,
        settlementDate: String(raw.settlement_date ?? ""),
        forceSettledVolume: forceSettled,
        maxDailyVolume: maxDaily,
        capUsed,
        delaySec,
      })
    }
  }
  await resolveAccounts(rows.map((row) => row.owner))
  rows.sort((a, b) => (a.settlementDate < b.settlementDate ? -1 : a.settlementDate > b.settlementDate ? 1 : a.assetSymbol.localeCompare(b.assetSymbol)))
  return {
    rows,
    assetsWithQueue: new Set(rows.map((row) => row.assetId)).size,
    bitassets: prepared.length,
    failedSymbols: [...new Set(failedSymbols)],
  }
}

async function loadFeedHealth(): Promise<FeedHealth> {
  const prepared = await fetchPreparedBitassets()
  const failedSymbols: string[] = []
  const now = Date.now()
  const supply = await supplyByAsset(prepared).catch(() => new Map<string, number>())
  // No ticker calls here: the table and the compare chart render from the feed data alone, and the DEX column is
  // filled in afterwards by `fetchFeedDexPrices` (one ticker per tradable asset, many at once).
  const list: FeedHealthRow[] = []
  for (const item of prepared) {
    try {
      list.push(feedRow(item, now, (supply.get(item.asset.id) ?? 1) > 0))
    } catch {
      failedSymbols.push(item.asset.symbol)
    }
  }
  sortFeedRows(list)
  return summarizeFeedRows(list, prepared.length, failedSymbols)
}

async function supplyByAsset(prepared: PreparedBitasset[]): Promise<Map<string, number>> {
  const pairs = prepared.flatMap((item) => (item.asset.dynamic_asset_data_id ? [[item.asset.id, item.asset.dynamic_asset_data_id] as const] : []))
  const out = new Map<string, number>()
  const chunks: Array<typeof pairs> = []
  for (let i = 0; i < pairs.length; i += 100) chunks.push(pairs.slice(i, i + 100))
  await Promise.all(
    chunks.map(async (chunk) => {
      const rows = (await db<Array<{ current_supply?: string | number } | null>>("get_objects", [chunk.map(([, dyn]) => dyn)]).catch(() => [])) ?? []
      rows.forEach((row, index) => {
        if (row) out.set(chunk[index]![0], Number(row.current_supply ?? 0))
      })
    }),
  )
  return out
}

/** Most urgent first: stale, then short of publishers, then the widest feed-to-DEX gap, then by name. */
export function sortFeedRows(list: FeedHealthRow[]) {
  list.sort((a, b) => {
    const as = Number(a.stale) * 4 + Number(a.shortFeeds) * 2 + (a.deviation ?? 0)
    const bs = Number(b.stale) * 4 + Number(b.shortFeeds) * 2 + (b.deviation ?? 0)
    if (as !== bs) return bs - as
    return a.assetSymbol.localeCompare(b.assetSymbol)
  })
}

export function summarizeFeedRows(list: FeedHealthRow[], bitassets: number, failedSymbols: string[] = []): FeedHealth {
  return {
    rows: list,
    stale: list.filter((row) => row.stale).length,
    shortFeeds: list.filter((row) => row.shortFeeds).length,
    highDeviation: list.filter((row) => row.deviation != null && row.deviation >= 0.05).length,
    bitassets,
    failedSymbols: [...new Set(failedSymbols)],
  }
}

const DEX_CONCURRENCY = 16

/**
 * DEX last prices for the tradable rows, 16 tickers at once, priority assets first. `onPrice` fires as each one
 * arrives, so the page can fill the DEX column and the deviation count while the rest are still loading.
 */
export async function fetchFeedDexPrices(
  rows: FeedHealthRow[],
  priority: string[],
  onPrice: (assetId: string, price: number | null, done: number, total: number) => void,
): Promise<void> {
  const targets = rows.filter((row) => row.tradable && row.backingSymbol && row.backingSymbol !== "—")
  const rank = (row: FeedHealthRow) => {
    const index = priority.indexOf(row.assetSymbol)
    return index < 0 ? priority.length : index
  }
  targets.sort((a, b) => rank(a) - rank(b))
  let done = 0
  await mapPool(targets, DEX_CONCURRENCY, async (row) => {
    let price: number | null = null
    try {
      // get_ticker(base, quote) returns quote-per-base. Feed/DEX columns use backing per 1 asset, so base=backing, quote=asset.
      const ticker = await fetchTickerCached(row.backingSymbol, row.assetSymbol)
      const latest = Number(ticker?.latest)
      if (Number.isFinite(latest) && latest > 0) price = latest
    } catch {
      price = null
    }
    done += 1
    onPrice(row.assetId, price, done, targets.length)
  })
}

/** Feeds that are still within feed_lifetime_sec and carry a usable settlement price. */
function activeFeedCount(bit: BitAsset, now: number, lifetimeSec: number): number {
  const feeds = bit.feeds ?? []
  if (!(lifetimeSec > 0)) {
    return feeds.filter((row) => {
      const price = row?.[1]?.[1]?.settlement_price
      return Number(price?.base?.amount) > 0 && Number(price?.quote?.amount) > 0
    }).length
  }
  return feeds.filter((row) => {
    const published = row?.[1]?.[0]
    const price = row?.[1]?.[1]?.settlement_price
    const at = typeof published === "string" ? Date.parse(`${published}Z`) : NaN
    if (!Number.isFinite(at) || now - at > lifetimeSec * 1000) return false
    return Number(price?.base?.amount) > 0 && Number(price?.quote?.amount) > 0
  }).length
}

function feedRow(item: PreparedBitasset, now: number, tradable: boolean): FeedHealthRow {
  const bit = item.bitasset
  const backing = bit.options?.short_backing_asset ?? ""
  const feedPrice = priceRate(bit.current_feed?.settlement_price)
  const published = bit.current_feed_publication_time ?? null
  const publishedMs = published ? Date.parse(`${published}Z`) : NaN
  const ageSec = Number.isFinite(publishedMs) ? Math.max(0, Math.floor((now - publishedMs) / 1000)) : null
  const lifetimeSec = Number(bit.options?.feed_lifetime_sec ?? 0)
  const stale = lifetimeSec > 0 && ageSec != null ? ageSec > lifetimeSec : false
  const feedCount = activeFeedCount(bit, now, lifetimeSec)
  const minimumFeeds = Number(bit.options?.minimum_feeds ?? 1)
  const shortFeeds = feedCount < minimumFeeds
  return {
    assetId: item.asset.id,
    assetSymbol: item.asset.symbol,
    backingSymbol: assetSymbol(backing),
    backingId: backing,
    feedPrice,
    dexPrice: null,
    tradable,
    deviation: null,
    published,
    ageSec,
    lifetimeSec,
    stale,
    feedCount,
    minimumFeeds,
    shortFeeds,
    globallySettled: item.globally,
    individuallySettled: item.individually,
    mcr: ratioScale(bit.current_feed?.maintenance_collateral_ratio),
  }
}

async function loadOpenInterest(): Promise<OpenInterest> {
  const prepared = await fetchPreparedBitassets()
  const failedSymbols: string[] = []
  // Skip dust / empty bitassets: only probe call books when supply or a settlement fund is non-zero.
  const dynIds = prepared.map((item) => item.asset.dynamic_asset_data_id).filter((id): id is string => !!id)
  const supplyByDyn = new Map<string, number>()
  for (let i = 0; i < dynIds.length; i += 100) {
    const chunk = dynIds.slice(i, i + 100)
    const rows = (await db<Array<{ id?: string; current_supply?: string | number } | null>>("get_objects", [chunk]).catch(() => [])) ?? []
    for (const row of rows) {
      if (row?.id) supplyByDyn.set(row.id, Number(row.current_supply ?? 0))
    }
  }
  const candidates = prepared.filter((item) => {
    const supply = supplyByDyn.get(item.asset.dynamic_asset_data_id ?? "") ?? 0
    const fund = Number(item.bitasset.settlement_fund ?? 0) + Number(item.bitasset.individual_settlement_fund ?? 0)
    return supply > 0 || fund > 0 || item.globally || item.individually
  })
  const entries = await mapPool(candidates, CONCURRENCY, async (item) => {
    try {
      const calls = (await db<Array<Record<string, unknown>>>("get_call_orders", [item.asset.id, CALL_LIMIT])) ?? []
      return { item, calls, error: false }
    } catch {
      failedSymbols.push(item.asset.symbol)
      return { item, calls: [] as Array<Record<string, unknown>>, error: true }
    }
  })
  const rows: OpenInterestRow[] = []
  for (const entry of entries) {
    if (entry.error) continue
    const backing = entry.item.bitasset.options?.short_backing_asset ?? ""
    const collPrec = peekAsset(backing)?.precision ?? 5
    const feedRate = priceRate(entry.item.bitasset.current_feed?.settlement_price)
    const feedMcr = ratioScale(entry.item.bitasset.current_feed?.maintenance_collateral_ratio)
    let totalDebt = 0n
    let totalCollateral = 0n
    const ratios: number[] = []
    let weightedNum = 0
    let weightedDen = 0
    for (const raw of entry.calls) {
      const call = mapCallOrder(raw, {
        debtPrec: entry.item.asset.precision,
        collPrec,
        feedRate,
        feedMcr,
      })
      totalDebt += asBig(call.debt)
      totalCollateral += asBig(call.collateral)
      if (call.ratio != null) {
        ratios.push(call.ratio)
        const debtUnits = toFloat(call.debt, entry.item.asset.precision)
        weightedNum += call.ratio * debtUnits
        weightedDen += debtUnits
      }
    }
    ratios.sort((a, b) => a - b)
    const medianRatio = ratios.length ? (ratios.length % 2 ? ratios[(ratios.length - 1) / 2]! : (ratios[ratios.length / 2 - 1]! + ratios[ratios.length / 2]!) / 2) : null
    const weightedRatio = weightedDen > 0 ? weightedNum / weightedDen : null
    let dexPrice: number | null = null
    if (backing && (entry.calls.length || entry.item.globally || entry.item.individually)) {
      // Same orientation as feedPrice / FeedHealth: backing units per 1 debt-asset unit.
      const ticker = await fetchTickerCached(assetSymbol(backing), entry.item.asset.symbol).catch(() => null as Ticker | null)
      if (ticker?.latest) {
        const latest = Number(ticker.latest)
        if (Number.isFinite(latest) && latest > 0) dexPrice = latest
      }
    }
    const feedPrice = feedRate
    const deviation = relativeDeviation(feedPrice, dexPrice)
    rows.push({
      assetId: entry.item.asset.id,
      assetSymbol: entry.item.asset.symbol,
      assetPrecision: entry.item.asset.precision,
      collateralSymbol: assetSymbol(backing),
      collateralPrecision: collPrec,
      positions: entry.calls.length,
      truncated: entry.calls.length >= CALL_LIMIT,
      totalDebt,
      totalCollateral,
      medianRatio,
      weightedRatio,
      settlementFund: asBig(entry.item.bitasset.settlement_fund ?? 0),
      individualFund: asBig(entry.item.bitasset.individual_settlement_fund ?? 0),
      feedPrice,
      dexPrice,
      deviation,
      globallySettled: entry.item.globally,
      individuallySettled: entry.item.individually,
    })
  }
  // Compare debt in human units so precision-8 assets are not ranked above precision-4 assets with less real debt.
  rows.sort((a, b) => {
    const debtA = toFloat(a.totalDebt, a.assetPrecision)
    const debtB = toFloat(b.totalDebt, b.assetPrecision)
    if (debtA === debtB) return a.assetSymbol.localeCompare(b.assetSymbol)
    return debtB - debtA
  })
  return {
    rows,
    bitassets: prepared.length,
    withDebt: rows.filter((row) => row.totalDebt > 0n).length,
    failedSymbols: [...new Set(failedSymbols)],
  }
}

async function mapPool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  async function worker() {
    while (next < items.length) {
      const index = next
      next += 1
      out[index] = await fn(items[index] as T)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, Math.max(items.length, 0)) }, () => worker()))
  return out
}

/** Unused type keep for settle mapping callers. */
export type { BitAsset, SettleRow }
