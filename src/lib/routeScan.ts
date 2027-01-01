import { assetFees } from "./assetFees.ts"
import { fetchOrderBook, type OrderLevel } from "./chain.ts"
import { fetchAllPools, type Pool } from "./defi.ts"
import { peekAsset, resolveAssets, type AssetInfo } from "./directory.ts"
import { asBig } from "./format.ts"
import { quoteSwap } from "../components/PoolSwap.tsx"

/** Hub assets tried as the middle leg of 2-hop routes. Missing symbols are skipped. */
export const ROUTE_HUBS = ["BTS", "CNY", "USD", "HONEST.CNY", "HONEST.USD", "GDEX.USDT", "XBTSX.USDT", "GDEX.BTC"]

const BOOK_DEPTH = 50
const CHARGE_MARKET_FEE = 0x01

export type LegKind = "clob" | "amm"

export type RouteLeg = {
  kind: LegKind
  from: AssetInfo
  to: AssetInfo
  amountIn: bigint
  amountOut: bigint
  poolId?: string
  levels?: number
  partial?: boolean
}

export type RouteQuote = {
  id: string
  label: string
  legs: RouteLeg[]
  amountIn: bigint
  amountOut: bigint
  /** Output if every leg traded at its top-of-book / pool spot price with no fees. */
  idealOut: number | null
  slippagePct: number | null
  rate: number | null
  partial: boolean
}

export function decimalToRaw(text: string, precision: number): bigint | null {
  const trimmed = text.trim().replace(/,/g, "")
  if (!/^\d*\.?\d*$/.test(trimmed) || trimmed === "" || trimmed === ".") return null
  const [whole = "", frac = ""] = trimmed.split(".")
  if (frac.length > precision) return null
  const digits = (whole || "0") + frac.padEnd(precision, "0")
  try {
    return BigInt(digits)
  } catch {
    return null
  }
}

export function rawToNumber(raw: bigint, precision: number): number {
  return Number(raw) / 10 ** precision
}

export function formatRawExact(raw: bigint, precision: number, maxFrac = precision): string {
  const neg = raw < 0n
  const value = neg ? -raw : raw
  const base = 10n ** BigInt(precision)
  const whole = (value / base).toString()
  let frac = precision ? (value % base).toString().padStart(precision, "0") : ""
  frac = frac.slice(0, maxFrac).replace(/0+$/, "")
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")
  return (neg ? "-" : "") + grouped + (frac ? "." + frac : "")
}

function marketFee(asset: AssetInfo, gross: bigint): bigint {
  const flags = Number(asset.options.flags ?? 0)
  const percent = BigInt(Math.trunc(assetFees(asset.options).taker))
  if ((flags & CHARGE_MARKET_FEE) === 0 || percent <= 0n || gross <= 0n) return 0n
  let fee = (gross * percent) / 10000n
  const cap = asBig(asset.options.max_market_fee ?? 0)
  if (cap > 0n && fee > cap) fee = cap
  return fee
}

function levelRaw(text: string, precision: number): bigint {
  return decimalToRaw(text, precision) ?? BigInt(Math.round(Number(text) * 10 ** precision))
}

type BookFill = { out: bigint; filledIn: bigint; levels: number; topRate: number | null }

/**
 * Walk the live order book selling `amountIn` of `sell`.
 * Book base/quote amounts are decimal strings. Selling the base hits bids, selling the quote hits asks.
 */
function walkBook(bids: OrderLevel[], asks: OrderLevel[], base: AssetInfo, quote: AssetInfo, sell: AssetInfo, amountIn: bigint): BookFill {
  const sellBase = sell.id === base.id
  const levels = sellBase ? bids : asks
  let remaining = amountIn
  let out = 0n
  let used = 0
  let topRate: number | null = null
  for (const level of levels) {
    if (remaining <= 0n) break
    const baseAmt = levelRaw(level.base, base.precision)
    const quoteAmt = levelRaw(level.quote, quote.precision)
    if (baseAmt <= 0n || quoteAmt <= 0n) continue
    if (topRate == null) {
      topRate = sellBase
        ? rawToNumber(quoteAmt, quote.precision) / rawToNumber(baseAmt, base.precision)
        : rawToNumber(baseAmt, base.precision) / rawToNumber(quoteAmt, quote.precision)
    }
    const available = sellBase ? baseAmt : quoteAmt
    const take = remaining < available ? remaining : available
    const got = sellBase ? (quoteAmt * take) / baseAmt : (baseAmt * take) / quoteAmt
    out += got
    remaining -= take
    used++
  }
  const receive = sellBase ? quote : base
  return { out: out - marketFee(receive, out), filledIn: amountIn - remaining, levels: used, topRate }
}

export type MarketData = {
  pools: Pool[]
  books: Map<string, { bids: OrderLevel[]; asks: OrderLevel[]; base: AssetInfo; quote: AssetInfo } | null>
}

function pairKey(a: string, b: string): string {
  return [a, b].sort().join("|")
}

async function loadBook(a: AssetInfo, b: AssetInfo, cache: MarketData["books"]) {
  const key = pairKey(a.id, b.id)
  if (cache.has(key)) return cache.get(key) ?? null
  try {
    const book = await fetchOrderBook(a.symbol, b.symbol, BOOK_DEPTH)
    await resolveAssets([book.base, book.quote])
    const base = peekAsset(book.base)
    const quote = peekAsset(book.quote)
    const value = base?.id && quote?.id ? { bids: book.bids ?? [], asks: book.asks ?? [], base, quote } : null
    cache.set(key, value)
    return value
  } catch {
    cache.set(key, null)
    return null
  }
}

function poolsFor(pools: Pool[], a: string, b: string): Pool[] {
  return pools.filter((pool) => ((pool.asset_a === a && pool.asset_b === b) || (pool.asset_a === b && pool.asset_b === a)) && asBig(pool.balance_a) > 0n && asBig(pool.balance_b) > 0n)
}

async function clobLeg(data: MarketData, from: AssetInfo, to: AssetInfo, amountIn: bigint): Promise<(RouteLeg & { topRate: number | null }) | null> {
  if (amountIn <= 0n) return null
  const book = await loadBook(from, to, data.books)
  if (!book) return null
  const fill = walkBook(book.bids, book.asks, book.base, book.quote, from, amountIn)
  if (fill.out <= 0n) return null
  return {
    kind: "clob",
    from,
    to,
    amountIn: fill.filledIn,
    amountOut: fill.out,
    levels: fill.levels,
    partial: fill.filledIn < amountIn,
    topRate: fill.topRate,
  }
}

function ammLeg(data: MarketData, from: AssetInfo, to: AssetInfo, amountIn: bigint): (RouteLeg & { topRate: number | null }) | null {
  if (amountIn <= 0n) return null
  let best: (RouteLeg & { topRate: number | null }) | null = null
  for (const pool of poolsFor(data.pools, from.id, to.id)) {
    const quote = quoteSwap(pool, pool.asset_a === from.id, amountIn)
    if (!quote || quote.netRaw <= 0n) continue
    if (!best || quote.netRaw > best.amountOut) {
      best = { kind: "amm", from, to, amountIn, amountOut: quote.netRaw, poolId: pool.id, topRate: quote.spot > 0 ? quote.spot : null }
    }
  }
  return best
}

async function leg(data: MarketData, kind: LegKind, from: AssetInfo, to: AssetInfo, amountIn: bigint) {
  return kind === "clob" ? clobLeg(data, from, to, amountIn) : ammLeg(data, from, to, amountIn)
}

function finish(id: string, label: string, legs: Array<RouteLeg & { topRate: number | null }>, amountIn: bigint): RouteQuote {
  const last = legs[legs.length - 1]!
  const outAsset = last.to
  const amountOut = last.amountOut
  let ideal: number | null = 1
  for (const item of legs) {
    if (item.topRate == null || ideal == null) ideal = null
    else ideal *= item.topRate
  }
  const inFloat = rawToNumber(amountIn, legs[0]!.from.precision)
  const idealOut = ideal == null ? null : ideal * inFloat
  const outFloat = rawToNumber(amountOut, outAsset.precision)
  const slippagePct = idealOut && idealOut > 0 ? ((idealOut - outFloat) / idealOut) * 100 : null
  return {
    id,
    label,
    legs,
    amountIn,
    amountOut,
    idealOut,
    slippagePct,
    rate: inFloat > 0 ? outFloat / inFloat : null,
    partial: legs.some((item) => item.partial),
  }
}

export async function loadMarketData(): Promise<MarketData> {
  const pools = await fetchAllPools()
  await resolveAssets(pools.flatMap((pool) => [pool.asset_a, pool.asset_b]))
  return { pools, books: new Map() }
}

export async function resolveAssetInput(text: string): Promise<AssetInfo> {
  const value = text.trim()
  if (!value) throw new Error("Enter an asset symbol or 1.3.x id.")
  await resolveAssets([value, value.toUpperCase()])
  const asset = peekAsset(value) ?? peekAsset(value.toUpperCase())
  if (!asset?.id) throw new Error(`Asset ${value} was not found`)
  return asset
}

/** Compare direct order book, direct pools and 2-hop routes through hub assets. Ranked by net output. */
export async function findRoutes(sellText: string, buyText: string, amountText: string): Promise<{ sell: AssetInfo; buy: AssetInfo; amountIn: bigint; routes: RouteQuote[] }> {
  const [sell, buy] = await Promise.all([resolveAssetInput(sellText), resolveAssetInput(buyText)])
  if (sell.id === buy.id) throw new Error("Sell and buy assets must be different.")
  const amountIn = decimalToRaw(amountText, sell.precision)
  if (amountIn == null || amountIn <= 0n) throw new Error("Enter a sell amount with no more decimals than the asset precision.")
  const data = await loadMarketData()
  const routes: RouteQuote[] = []

  const directClob = await clobLeg(data, sell, buy, amountIn)
  if (directClob) routes.push(finish("clob", "Order book (direct)", [directClob], amountIn))
  const directAmm = ammLeg(data, sell, buy, amountIn)
  if (directAmm) routes.push(finish("amm", "Liquidity pool (direct)", [directAmm], amountIn))

  await resolveAssets(ROUTE_HUBS)
  const hubs = ROUTE_HUBS.map((symbol) => peekAsset(symbol)).filter((asset): asset is AssetInfo => Boolean(asset?.id) && asset!.id !== sell.id && asset!.id !== buy.id)
  const kinds: LegKind[] = ["clob", "amm"]
  for (const hub of hubs) {
    for (const first of kinds) {
      const legA = await leg(data, first, sell, hub, amountIn)
      if (!legA || legA.partial) continue
      for (const second of kinds) {
        const legB = await leg(data, second, hub, buy, legA.amountOut)
        if (!legB) continue
        const name = (kind: LegKind) => (kind === "clob" ? "book" : "pool")
        routes.push(finish(`${hub.id}-${first}-${second}`, `Via ${hub.symbol}: ${name(first)} → ${name(second)}`, [legA, legB], amountIn))
      }
    }
  }
  routes.sort((a, b) => (b.amountOut > a.amountOut ? 1 : b.amountOut < a.amountOut ? -1 : 0))
  return { sell, buy, amountIn, routes }
}

export type SpreadRow = {
  poolId: string
  assetA: AssetInfo
  assetB: AssetInfo
  poolPrice: number
  poolTakerPct: number
  bestBid: number | null
  bestAsk: number | null
  /** Best edge in % after the pool taker fee: positive means an executable gap between pool and book. */
  spreadPct: number | null
  direction: string
}

/**
 * Compare each liquid pool's price with the top of the matching order book.
 * Edge 1: buy base on the book at best ask, sell base into the pool (pool pays quote after taker fee).
 * Edge 2: buy base from the pool, sell base on the book at best bid.
 */
export async function scanPoolSpreads(limit = 40, onProgress?: (done: number, total: number) => void): Promise<SpreadRow[]> {
  const pools = (await fetchAllPools()).filter((pool) => asBig(pool.balance_a) > 0n && asBig(pool.balance_b) > 0n)
  await resolveAssets(pools.flatMap((pool) => [pool.asset_a, pool.asset_b]))
  // Prefer pools that hold more value relative to their peers is not comparable across assets; scan the newest-listed
  // pools first is arbitrary, so keep chain order but cap the number of order books requested.
  const majors = new Set(["BTS", "CNY", "USD", "HONEST.CNY", "HONEST.USD", "GDEX.USDT", "XBTSX.USDT", "GDEX.BTC"])
  const score = (pool: Pool) => {
    const a = peekAsset(pool.asset_a)?.symbol ?? ""
    const b = peekAsset(pool.asset_b)?.symbol ?? ""
    return (majors.has(a) ? 1 : 0) + (majors.has(b) ? 1 : 0)
  }
  const picked = [...pools].sort((x, y) => score(y) - score(x)).slice(0, Math.max(1, limit))
  const books: MarketData["books"] = new Map()
  const rows: SpreadRow[] = []
  let done = 0
  let next = 0
  await Promise.all(Array.from({ length: Math.min(4, picked.length) }, async () => {
    while (next < picked.length) {
      const pool = picked[next++]!
      const a = peekAsset(pool.asset_a)
      const b = peekAsset(pool.asset_b)
      if (a?.id && b?.id) {
        const book = await loadBook(a, b, books)
        const pa = rawToNumber(asBig(pool.balance_a), a.precision)
        const pb = rawToNumber(asBig(pool.balance_b), b.precision)
        // Price as B per A, matching a book with base A.
        let poolPrice = pb / pa
        let bid: number | null = null
        let ask: number | null = null
        if (book) {
          const bookBaseIsA = book.base.id === a.id
          // get_order_book price is base per quote. Use the level amounts so the price is quote per base.
          const top = (levels: OrderLevel[]) => {
            const level = levels[0]
            if (!level) return null
            const baseAmt = Number(level.base)
            const quoteAmt = Number(level.quote)
            if (!(baseAmt > 0) || !(quoteAmt > 0)) return null
            return quoteAmt / baseAmt
          }
          const rawBid = top(book.bids)
          const rawAsk = top(book.asks)
          if (bookBaseIsA) {
            bid = rawBid
            ask = rawAsk
          } else {
            bid = rawAsk ? 1 / rawAsk : null
            ask = rawBid ? 1 / rawBid : null
          }
        }
        if (!Number.isFinite(poolPrice) || poolPrice <= 0) poolPrice = 0
        const fee = Number(pool.taker_fee_percent || 0) / 10000
        let spreadPct: number | null = null
        let direction = ""
        if (poolPrice > 0) {
          const edges: Array<[number, string]> = []
          // Sell A into pool: receive poolPrice*(1-fee) B per A; cost is best ask (B per A) if buying A on the book.
          if (ask) edges.push([(poolPrice * (1 - fee) / ask - 1) * 100, "Buy on book, sell into pool"])
          // Buy A from pool: pay poolPrice/(1-fee) B per A; sell A on book at best bid.
          if (bid) edges.push([(bid / (poolPrice / (1 - fee)) - 1) * 100, "Buy from pool, sell on book"])
          for (const [edge, label] of edges) {
            if (spreadPct == null || edge > spreadPct) {
              spreadPct = edge
              direction = label
            }
          }
          if (spreadPct == null && bid == null && ask == null) direction = "No order book"
        }
        rows.push({ poolId: pool.id, assetA: a, assetB: b, poolPrice, poolTakerPct: fee * 100, bestBid: bid, bestAsk: ask, spreadPct, direction })
      }
      done++
      onProgress?.(done, picked.length)
    }
  }))
  rows.sort((x, y) => (y.spreadPct ?? -Infinity) - (x.spreadPct ?? -Infinity))
  return rows
}
