import { fetchDailyCloses, fetchGlobal } from "./chain.ts"
import { accountLabel, assetSymbol, peekAsset, resolveAccounts, resolveAssets } from "./directory.ts"
import { db } from "./node.ts"
import { fetchDefiStats } from "./defi.ts"
import { esSearch, monthIndex, monthIndexes, objectIndex, opIndexPrefix, yearOpIndexes } from "./es.ts"
import { compactNumber, toFloat } from "./format.ts"
import { coreSymbol, currentNetwork, networkHasEs } from "./network.ts"
import { fetchBtsUsd } from "./usd.ts"
import { OPERATIONS } from "./ops.ts"

export type RangeId = "1m" | "6m" | "1y" | "all"
export type Point = { date: string; value: number }
export type LineSeries = { id: string; label: string; points: Point[]; unit?: string; digits?: number; axis?: "left" | "right" }
export type RankRow = { key: string; label: string; value: number }
export type ChartNotice = { text: string; vars?: Record<string, string | number> }

export type ChartData = {
  points: Point[]
  series?: LineSeries[]
  bucket: "day" | "month"
  monthlyUnique: boolean
  rows?: RankRow[]
  rowsTitle?: string
  /** True when the breakdown rows cover the selected range itself, including All (otherwise All shows the past year). */
  rowsAllTime?: boolean
  grid?: number[][]
  updatedAt?: string
  stack?: boolean
  /** A short note shown under the chart title (for example that part of the history is precomputed). */
  notice?: ChartNotice
}

export type ChartCategory = "Blockchain Data" | "Market Data" | "Network" | "DeFi"
export type ChartView = "line" | "share" | "rank" | "heatmap"

export type ChartDef = {
  id: string
  category: ChartCategory
  title: string
  description: string
  unit: string
  digits: number
  view?: ChartView
  stack?: boolean
}

export const RANGES: RangeId[] = ["1m", "6m", "1y", "all"]

export const networkNotice = "This network has no public operation index. Blocks and accounts still load from the node."

export const CHARTS: ChartDef[] = [
  { id: "daily-ops", category: "Blockchain Data", title: "Daily operations", description: "Unique operations per day, counted once even when several accounts are touched.", unit: "operations", digits: 0 },
  { id: "ops-by-type", category: "Blockchain Data", title: "Operations by type", description: "Daily unique counts for transfers, limit orders, fills, pool exchanges, and accepted credit offers.", unit: "operations", digits: 0 },
  { id: "blocks-per-day", category: "Blockchain Data", title: "Blocks per day", description: "Distinct block numbers seen in the operation index each day.", unit: "blocks", digits: 0 },
  { id: "block-utilization", category: "Blockchain Data", title: "Daily non-empty block share", description: "Share of each day's blocks containing at least one operation (distinct blocks in the operation index divided by the 28,800 theoretical 3-second blocks per UTC day, capped at 100%).", unit: "%", digits: 2 },
  { id: "ops-per-block", category: "Blockchain Data", title: "Average operations per block", description: "Unique operations divided by distinct blocks that day.", unit: "operations", digits: 2 },
  { id: "active-accounts", category: "Network", title: "Daily active accounts", description: "Accounts that appear in at least one operation that day.", unit: "accounts", digits: 0 },
  { id: "new-accounts", category: "Network", title: "Daily new accounts", description: "Account create operations per day.", unit: "accounts", digits: 0 },
  { id: "daily-ltm-upgrades", category: "Network", title: "Daily LTM upgrades", description: "Daily unique account upgrades to Lifetime Member (op 8, upgrade_to_lifetime_member = true).", unit: "accounts", digits: 0 },
  { id: "daily-locking-tickets", category: "Network", title: "Daily locking tickets", description: "Daily unique locking ticket creations (op 57) and target updates (op 58), plus BTS locked in new tickets.", unit: "tickets", digits: 0 },
  { id: "daily-fees", category: "Network", title: "Daily BTS fees", description: "BTS network fees summed once per operation, only when the indexed account is the fee payer. Virtual operations such as fill market fees are excluded. The All range is monthly.", unit: "BTS", digits: 2 },
  { id: "bts-supply", category: "Network", title: "BTS supply and reserve", description: "Current BTS supply and the reserve pool (maximum supply minus current supply), from the chain's hourly budget records (2.13.x). Each day shows the last record of that day, UTC.", unit: "BTS", digits: 0 },
  { id: "bts-budget", category: "Network", title: "Daily budget and supply change", description: "Daily sums of the chain's hourly budget records (2.13.x): witness budget, worker budget, fees returned to the reserve, and the net supply change (witness and worker budgets minus returned fees, unused witness budget, and leftover worker funds).", unit: "BTS", digits: 2 },
  { id: "daily-margin-call-fees", category: "Network", title: "Daily margin-call fees / margin-call count", description: "BTS fees charged on margin-call fills (BSIP-74, call orders 1.8.x, collateral in BTS), summed once per fill when the indexed account is the fee payer. The second series is the daily number of distinct 1.8.x fills minus same-day force-settlement fills (1.4.x), so call orders closed by force settlement are not counted as margin calls. Fee totals already ignore settlement fills (they charge 0 on the 1.8.x side).", unit: "BTS", digits: 2 },
  { id: "transfers", category: "Market Data", title: "Daily transfers", description: "Unique transfer operations per day.", unit: "transfers", digits: 0 },
  { id: "transfer-volume", category: "Market Data", title: "Daily BTS transfer volume", description: "Sum of transfer amounts denominated in BTS, counted once per operation.", unit: "BTS", digits: 0 },
  { id: "fills", category: "Market Data", title: "Daily DEX fills", description: "Unique fill-order operations per day.", unit: "fills", digits: 0 },
  { id: "dex-order-flow", category: "Market Data", title: "Daily DEX order flow", description: "Daily unique limit orders created (op 1), user-initiated cancellations (op 2, excluding virtual expirations), and matched DEX trades (op 4, maker side only so each trade counts once).", unit: "operations", digits: 0 },
  { id: "bts-price", category: "Market Data", title: "BTS price", description: "Daily BTS price in USD from a CoinMarketCap snapshot, covering the full daily record since July 2014. The current price is also from CoinMarketCap, as of the snapshot update. CoinGecko or the on-chain DEX is used only if the snapshot is unavailable.", unit: "USD", digits: 5 },
  { id: "flash-loans", category: "DeFi", title: "Daily flash loans / BTS borrowed", description: "Flash loans per day: SameT borrow operations (op 67), each repaid with a SameT repay operation (op 68) in the same transaction. Counted once per operation, for the borrower. The second series is the BTS borrowed; other assets appear in the breakdown below. All covers the full history in the operation index.", unit: "amount", digits: 0 },
  { id: "flash-loan-fees", category: "DeFi", title: "Daily flash loan fees", description: "Fees that flash loan borrowers paid to SameT funds: the fund fee on each repay operation (op 68), in BTS, counted once per operation. Network fees and the borrower's trading profit are not included. All covers the full history in the operation index.", unit: "amount", digits: 2 },
  { id: "pool-exchanges", category: "DeFi", title: "Daily pool exchanges", description: "Unique liquidity-pool exchange operations per day.", unit: "exchanges", digits: 0 },
  { id: "credit-deals", category: "DeFi", title: "Daily credit offers accepted", description: "Unique credit-offer accept operations per day. That is when a new credit deal opens.", unit: "deals", digits: 0 },
  { id: "pool-volume-fees", category: "DeFi", title: "Daily pool volume / LP fees (BTS)", description: "Daily BTS volume traded through liquidity pools (BTS sold plus BTS received on op 63, BTS-pair pools only) and estimated LP taker fees collected in BTS on BTS-receiving swaps using each pool's current taker fee rate. Non-BTS legs and fees in other assets are excluded.", unit: "BTS", digits: 0 },
  { id: "pool-liquidity-flow", category: "DeFi", title: "Daily pool liquidity flow", description: "Daily unique liquidity pool deposits (op 61) vs withdrawals (op 62).", unit: "operations", digits: 0 },
  { id: "daily-settlements", category: "DeFi", title: "Daily force settlements", description: "Daily unique force settlements initiated (op 17), settlement fills executed (op 4 on 1.4.x orders), and expired or canceled settlements (op 42).", unit: "operations", digits: 0 },
  { id: "daily-margin-updates", category: "DeFi", title: "Daily margin position updates", description: "Daily unique call order update operations (op 3): adding collateral, borrowing debt, or closing margin positions.", unit: "operations", digits: 0 },
  { id: "credit-repayments", category: "DeFi", title: "Daily credit repayments & expirations", description: "Daily unique credit deal repayments (op 73) vs expired unpaid deals (op 74).", unit: "deals", digits: 0 },
  { id: "op-type-share", category: "Blockchain Data", title: "Operation type share", description: "Share of unique operations by type. All uses the past year.", unit: "operations", digits: 0, view: "share" },
  { id: "ops-heatmap", category: "Blockchain Data", title: "Operations by hour", description: "Unique operations per hour over the last 7 days, UTC.", unit: "operations", digits: 0, view: "heatmap" },
  { id: "top-accounts", category: "Network", title: "Top accounts by operations", description: "Accounts that appear in the most operations.", unit: "operations", digits: 0, view: "rank" },
  { id: "registrars", category: "Network", title: "Account creations by registrar", description: "Account create operations grouped by registrar.", unit: "accounts", digits: 0, view: "rank" },
  { id: "fees-by-type", category: "Network", title: "Fees by operation type", description: "Core-asset network fees summed once per operation (virtual operations excluded), only when the indexed account is the fee payer.", unit: "core", digits: 2, view: "rank" },
  { id: "fees-by-type-series", category: "Network", title: "Fees by operation type over time", description: "Core-asset network fees stacked by operation type, summed once per operation when the indexed account is the fee payer. Virtual operations such as fill market fees are excluded. Smaller types are grouped as Other. The 1 month and 6 month ranges are daily; 1 year and All are monthly.", unit: "BTS", digits: 2, stack: true },
  { id: "top-assets", category: "Market Data", title: "Top assets transferred", description: "Transfer amounts by asset, counted once for the fee payer. All uses the past year.", unit: "amount", digits: 2, view: "rank" },
  { id: "fills-by-pair", category: "Market Data", title: "Fills by market", description: "Unique maker fill operations by market. Each trade is counted once (maker side only), and A/B is merged with B/A. All uses the past year.", unit: "fills", digits: 0, view: "rank" },
  { id: "defi-activity", category: "DeFi", title: "Pool and credit activity", description: "Liquidity pool, credit, and SameT operations. All uses the past year.", unit: "operations", digits: 0, view: "rank" },
  { id: "top-pools", category: "DeFi", title: "Top liquidity pools", description: "Most active liquidity pools by unique exchange operations (op 63). All uses the past year.", unit: "operations", digits: 0, view: "rank" },
]

export const CATEGORIES: ChartCategory[] = ["Blockchain Data", "Market Data", "Network", "DeFi"]

const TYPES = [
  { id: "transfer", label: "Transfers", type: 0 },
  { id: "order-create", label: "Limit orders created", type: 1 },
  { id: "order-cancel", label: "Limit orders canceled", type: 2 },
  { id: "fills", label: "Fills", type: 4 },
  { id: "pool", label: "Pool exchanges", type: 63 },
  { id: "credit", label: "Credit offers accepted", type: 72 },
]

const REAL = { term: { "operation_history.is_virtual": false } }

const PAYER = {
  script: {
    script: {
      source:
        "doc['operation_history.fee_payer.keyword'].size()!=0 && doc['account_history.account.keyword'].size()!=0 && doc['operation_history.fee_payer.keyword'].value==doc['account_history.account.keyword'].value",
    },
  },
}

// fill_order is always virtual. Older monthly indexes often omit is_virtual, so a
// term filter on true would drop 2020–2023 margin-call fees. Exclude only explicit false.
const NOT_REAL = { bool: { must_not: [{ term: { "operation_history.is_virtual": false } }] } }
const NOT_VIRTUAL = { bool: { must_not: [{ term: { "operation_history.is_virtual": true } }] } }

const MARGIN_CALL = [
  { term: { operation_type: 4 } },
  { prefix: { "operation_history.op_object.order_id.keyword": "1.8." } },
  PAYER,
  NOT_REAL,
]

const VIRTUAL_TYPES = OPERATIONS.map((op, type) => (op.virtual ? type : -1)).filter((type) => type >= 0)
const FEE_CORE = { term: { "operation_history.op_object.fee.asset_id": "1.3.0" } }
const FEE_PAYER_FILTERS = [REAL, PAYER, FEE_CORE]
// Older monthly indexes omit is_virtual (often through 2023). A term filter on false
// would drop those years, so the All range excludes virtual ops by type and by an
// explicit true flag instead.
const FEE_PAYER_FILTERS_ALL = [
  PAYER,
  FEE_CORE,
  { bool: { must_not: [{ term: { "operation_history.is_virtual": true } }, { terms: { operation_type: VIRTUAL_TYPES } }] } },
]

type DayBucket = {
  key_as_string?: string
  ops?: { value?: number }
  blocks?: { value?: number }
  accts?: { value?: number }
  metric?: { value?: number }
  bts_fee?: { metric?: { value?: number } }
  bts?: { metric?: { value?: number } }
  kinds?: { buckets?: Record<string, { ops?: { value?: number } }> }
  types?: { buckets?: Array<{ key?: string | number; fee?: { value?: number } }> }
  sell_bts?: { metric?: { value?: number } }
  recv_bts?: { metric?: { value?: number }; by_pool?: { buckets?: Array<{ key?: string; metric?: { value?: number } }> } }
  bts_locked?: { metric?: { value?: number } }
}

const memory = new Map<string, ChartData>()
const inflight = new Map<string, Promise<ChartData>>()
let activeQueries = 0
const queue: Array<() => void> = []

function withSlot<T>(run: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const start = () => {
      activeQueries += 1
      run().then(resolve, reject).finally(() => {
        activeQueries -= 1
        queue.shift()?.()
      })
    }
    if (activeQueries < 3) start()
    else queue.push(start)
  })
}

function utcDay() {
  return new Date().toISOString().slice(0, 10)
}

function lastFullUtcDay() {
  const end = new Date()
  // Whole UTC days only: today is still in progress, so a partial bucket would show as a false drop
  // (and as the period's lowest value). The window ends at the last second of yesterday, UTC.
  const today = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate())
  return { today, lastFull: new Date(today - 1000) }
}

function rangeWindow(range: RangeId) {
  const { today, lastFull } = lastFullUtcDay()
  if (range === "all") {
    return {
      start: new Date(currentNetwork() === "testnet" ? "2016-01-01T00:00:00Z" : "2015-10-13T00:00:00Z"),
      end: lastFull,
      index: `${opIndexPrefix()}-*`,
    }
  }
  const days = range === "1m" ? 30 : range === "6m" ? 182 : 365
  const start = new Date(today - days * 86400000)
  return { start, end: lastFull, index: monthIndexes(start, lastFull) }
}

function cacheKey(id: string, range: RangeId) {
  // v8: the All range of the fee charts is built from the precomputed fee history plus a live tail.
  // The UTC date is part of the key so a tab left open overnight does not keep serving yesterday's window.
  return `bitscan.chart.v9.${currentNetwork()}.${id}.${range}.${utcDay()}`
}

function readCache(id: string, range: RangeId) {
  const key = cacheKey(id, range)
  const hit = memory.get(key)
  if (hit) return hit
  try {
    const raw = sessionStorage.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as ChartData
    memory.set(key, parsed)
    return parsed
  } catch {
    return null
  }
}

function writeCache(id: string, range: RangeId, value: ChartData) {
  const key = cacheKey(id, range)
  memory.set(key, value)
  try {
    sessionStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* quota */
  }
}

async function oneHistogram(index: string, start: Date, end: Date, interval: "day" | "month", filters: unknown[], aggs: Record<string, unknown>) {
  const data = await esSearch<unknown>(index, {
    size: 0,
    query: {
      bool: {
        filter: [
          { range: { "block_data.block_time": { gte: start.toISOString(), lte: end.toISOString() } } },
          ...filters,
        ],
      },
    },
    aggs: {
      per_day: {
        date_histogram: {
          field: "block_data.block_time",
          calendar_interval: interval,
          min_doc_count: 0,
          extended_bounds: { min: start.toISOString(), max: end.toISOString() },
        },
        aggs,
      },
    },
  })
  return ((data.aggregations as { per_day?: { buckets?: DayBucket[] } } | undefined)?.per_day?.buckets ?? []) as DayBucket[]
}

async function mapPool<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  async function worker() {
    while (next < items.length) {
      const index = next
      next += 1
      out[index] = await fn(items[index] as T, index)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()))
  return out
}

async function histogram(range: RangeId, filters: unknown[], aggs: Record<string, unknown>, interval: "day" | "month" = "day") {
  const window = rangeWindow(range)
  if (range !== "all") return oneHistogram(window.index, window.start, window.end, interval, filters, aggs)
  const firstYear = currentNetwork() === "testnet" ? 2016 : 2015
  const years: number[] = []
  for (let year = firstYear; year <= window.end.getUTCFullYear(); year += 1) years.push(year)
  // Year-sized daily histograms keep each request small. A few years run at a time so the
  // full-history range stays around a few seconds instead of a long serial walk.
  const perYear = await mapPool(years, 3, async (year) => {
    const start = new Date(Date.UTC(year, 0, 1))
    const end = new Date(Date.UTC(year, 11, 31, 23, 59, 59))
    let buckets: DayBucket[] | null = null
    let lastError: unknown
    for (let attempt = 0; attempt < 2 && !buckets; attempt += 1) {
      try {
        buckets = await oneHistogram(yearOpIndexes(year), start, end > window.end ? window.end : end, interval, filters, aggs)
      } catch (error) {
        const message = error instanceof Error ? error.message : ""
        if (/index_not_found|no such index/i.test(message)) {
          buckets = []
          break
        }
        lastError = error
      }
    }
    if (!buckets) throw new Error(lastError instanceof Error ? "The full history query failed. Try again." : "The full history query failed. Try again.")
    return buckets.filter((bucket) => bucket.key_as_string)
  })
  return perYear.flat()
}

function pointsFrom(buckets: DayBucket[], pick: (bucket: DayBucket) => number): Point[] {
  return buckets
    .filter((bucket) => bucket.key_as_string)
    .map((bucket) => ({ date: (bucket.key_as_string ?? "").slice(0, 10), value: pick(bucket) }))
}

function trimLeadingZeros(points: Point[]): Point[] {
  const start = points.findIndex((point) => point.value > 0)
  return start <= 0 ? points : points.slice(start)
}

// Only the All view drops the empty days before an index starts. Fixed windows keep every day,
// and every series of a multi-series chart is cut at the same date so they stay aligned.
function finish(range: RangeId, points: Point[], series?: LineSeries[], bucket: "day" | "month" = "day"): ChartData {
  if (range !== "all") return { points, series, bucket, monthlyUnique: false }
  const first = (rows: Point[]) => rows.findIndex((point) => point.value > 0)
  const starts = [first(points), ...(series ?? []).map((row) => first(row.points))].filter((i) => i >= 0)
  const cut = starts.length ? Math.min(...starts) : 0
  return {
    points: points.slice(cut),
    series: series?.map((row) => ({ ...row, points: row.points.slice(cut) })),
    bucket,
    monthlyUnique: false,
  }
}

const card = { precision_threshold: 40000 }
const chainBuckets = new Map<string, Promise<DayBucket[]>>()

function loadChainBuckets(range: RangeId) {
  const key = `${range}.${utcDay()}`
  const cached = chainBuckets.get(key)
  if (cached) return cached
  const job = histogram(range, [], {
    ops: { cardinality: { field: "operation_id_num", ...card } },
    blocks: { cardinality: { field: "block_data.block_num", ...card } },
  })
  chainBuckets.set(key, job)
  job.catch(() => chainBuckets.delete(key))
  return job
}

type TermsBucket = {
  key: string | number
  doc_count?: number
  ops?: { value?: number }
  fee?: { value?: number }
  amt?: { value?: number }
  r?: { buckets?: TermsBucket[] }
}

function rankWindow(range: RangeId) {
  return range === "all" ? rangeWindow("1y") : rangeWindow(range)
}

async function termAgg(range: RangeId, filters: unknown[], aggs: Record<string, unknown>, fullHistory = false) {
  const window = range === "all" && !fullHistory ? rankWindow(range) : rangeWindow(range)
  const data = await esSearch<unknown>(window.index, {
    size: 0,
    query: {
      bool: {
        filter: [
          { range: { "block_data.block_time": { gte: window.start.toISOString(), lte: window.end.toISOString() } } },
          ...filters,
        ],
      },
    },
    aggs,
  })
  return (data.aggregations ?? {}) as Record<string, { buckets?: TermsBucket[] }>
}

function typeLabel(type: number) {
  return OPERATIONS[type]?.label ?? `Operation ${type}`
}

const DEFI_TYPES = OPERATIONS.map((op, type) => ({ type, slug: op.slug })).filter((op) => /^(liquidity_pool_|credit_|samet_)/.test(op.slug)).map((op) => op.type)


async function accountTermBuckets(index: string, query?: unknown) {
  const body: Record<string, unknown> = {
    size: 0,
    track_total_hits: false,
    aggs: { rows: { terms: { field: "account_history.account.keyword", size: 50 } } },
  }
  if (query) body.query = query
  const data = await esSearch<unknown>(index, body)
  return ((data.aggregations as { rows?: { buckets?: TermsBucket[] } } | undefined)?.rows?.buckets ?? [])
}

function untilLastFull(end: Date) {
  return { bool: { filter: [{ range: { "block_data.block_time": { lte: end.toISOString() } } }] } }
}

/** Years with hundreds of millions of operations time out as a single terms agg. */
function heavyAccountYears() {
  return currentNetwork() === "testnet" ? new Set<number>() : new Set([2018, 2019])
}

async function yearAccountTerms(year: number, lastFull: Date): Promise<TermsBucket[]> {
  const query = year === lastFull.getUTCFullYear() ? untilLastFull(lastFull) : undefined
  const months: Date[] = []
  for (let month = 0; month < 12; month += 1) {
    const start = new Date(Date.UTC(year, month, 1))
    if (start > lastFull) break
    months.push(start)
  }
  const byMonth = async () => {
    const parts = await mapPool(months, 4, async (start) => {
      const lastMonth = start.getUTCFullYear() === lastFull.getUTCFullYear() && start.getUTCMonth() === lastFull.getUTCMonth()
      try {
        return await accountTermBuckets(monthIndex(start), lastMonth ? untilLastFull(lastFull) : undefined)
      } catch (error) {
        const message = error instanceof Error ? error.message : ""
        if (/index_not_found|no such index/i.test(message)) return [] as TermsBucket[]
        throw error
      }
    })
    return parts.flat()
  }
  if (heavyAccountYears().has(year)) return byMonth()
  try {
    return await accountTermBuckets(yearOpIndexes(year), query)
  } catch (error) {
    const message = error instanceof Error ? error.message : ""
    if (/index_not_found|no such index/i.test(message)) return []
    return byMonth()
  }
}

function feeTypeRows(buckets: TermsBucket[], top = 8): RankRow[] {
  return buckets
    .map((bucket) => ({ key: String(bucket.key), label: typeLabel(Number(bucket.key)), value: (bucket.fee?.value ?? 0) / 1e5 }))
    .sort((a, b) => b.value - a.value)
    .slice(0, top)
}

async function feeTypeTermBuckets(index: string, start: Date, end: Date, filters: unknown[]): Promise<TermsBucket[]> {
  const body = {
    size: 0,
    track_total_hits: false,
    query: {
      bool: {
        filter: [
          { range: { "block_data.block_time": { gte: start.toISOString(), lte: end.toISOString() } } },
          ...filters,
        ],
      },
    },
    aggs: {
      rows: {
        terms: { field: "operation_type", size: 80, order: { fee: "desc" } },
        aggs: { fee: { sum: { field: "operation_history.op_object.fee.amount" } } },
      },
    },
  }
  let lastError: unknown
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const data = await esSearch<unknown>(index, body)
      return ((data.aggregations as { rows?: { buckets?: TermsBucket[] } } | undefined)?.rows?.buckets ?? [])
    } catch (error) {
      const message = error instanceof Error ? error.message : ""
      if (/index_not_found|no such index/i.test(message)) return []
      lastError = error
    }
  }
  throw lastError instanceof Error ? lastError : new Error("The full history query failed. Try again.")
}

/** Full-history top accounts cannot be queried in one ES request (the gateway times out
 *  on bitshares-*). Years are aggregated separately and merged; document counts are
 *  summed because one operation lives in a single year index. */
async function loadTopAccountsFullHistory(): Promise<ChartData> {
  const empty = { points: [] as Point[], bucket: "day" as const, monthlyUnique: false }
  const { lastFull } = lastFullUtcDay()
  const startYear = currentNetwork() === "testnet" ? 2016 : 2015
  const endYear = lastFull.getUTCFullYear()
  const years = Array.from({ length: endYear - startYear + 1 }, (_, index) => startYear + index)
  const parts = await mapPool(years, 2, (year) => yearAccountTerms(year, lastFull))
  const totals = new Map<string, number>()
  for (const buckets of parts) {
    for (const bucket of buckets) {
      const key = String(bucket.key)
      totals.set(key, (totals.get(key) ?? 0) + (bucket.doc_count ?? 0))
    }
  }
  const top = [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10)
  await resolveAccounts(top.map(([id]) => id))
  return { ...empty, rows: top.map(([key, value]) => ({ key, label: accountLabel(key), value })) }
}

type FeeHistoryFile = {
  generated_at?: string
  cutoff: string
  months: string[]
  fees: Record<string, number[]>
}

/** One month of core-asset fees by operation type, in BTS. */
type FeeMonth = { month: string; types: Record<string, number>; partialThrough?: string }

let feeHistoryJob: Promise<FeeHistoryFile> | null = null

/** Monthly fees by type, precomputed offline by scripts/build-fee-history.mjs through the last full month of the build. */
function loadFeeHistoryFile() {
  if (currentNetwork() !== "mainnet") return Promise.reject(new Error("Fee history file is mainnet only"))
  if (!feeHistoryJob) {
    feeHistoryJob = fetch(`${import.meta.env.BASE_URL}data/fee-history/fees-monthly.json`)
      .then((response) => {
        if (!response.ok) throw new Error(`Fee history HTTP ${response.status}`)
        return response.json() as Promise<FeeHistoryFile>
      })
      .then((body) => {
        if (!Array.isArray(body.months) || !body.fees || !body.months.length) throw new Error("Fee history file is empty")
        return body
      })
    feeHistoryJob.catch(() => {
      feeHistoryJob = null
    })
  }
  return feeHistoryJob
}

function withTimeout<T>(job: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms)
    job.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}

/** Live fees for every month after the history cutoff, up to the last full UTC day. */
async function loadFeeTail(cutoff: string): Promise<FeeMonth[]> {
  const { lastFull } = lastFullUtcDay()
  const [year, month] = cutoff.split("-").map(Number)
  const starts: Date[] = []
  for (let cursor = new Date(Date.UTC(year!, month!, 1)); cursor <= lastFull; cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1))) starts.push(cursor)
  const parts = await mapPool(starts, 2, async (start) => {
    const full = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0, 23, 59, 59))
    const end = full > lastFull ? lastFull : full
    const buckets = await feeTypeTermBuckets(monthIndex(start), start, end, FEE_PAYER_FILTERS_ALL)
    const types: Record<string, number> = {}
    for (const bucket of buckets) types[String(bucket.key)] = (bucket.fee?.value ?? 0) / 1e5
    return { month: start.toISOString().slice(0, 7), types, partialThrough: full > lastFull ? lastFull.toISOString().slice(0, 10) : undefined } satisfies FeeMonth
  })
  return parts
}

/**
 * Full fee history by month: the precomputed file plus a live tail for the months after its cutoff.
 * If the live part fails or is slow, the history is still returned with a note.
 */
async function loadFeeMonths(): Promise<{ months: FeeMonth[]; notice: ChartNotice }> {
  if (currentNetwork() !== "mainnet") {
    // The precomputed file holds mainnet fees; other networks aggregate every month live from their own index.
    const months = await withTimeout(loadFeeTail("2015-12"), 60_000)
    return { months, notice: { text: "Loaded live from the operation index." } }
  }
  const history = await loadFeeHistoryFile()
  const months: FeeMonth[] = history.months.map((month, index) => {
    const types: Record<string, number> = {}
    for (const [type, values] of Object.entries(history.fees)) {
      const value = values[index] ?? 0
      if (value) types[type] = value
    }
    return { month, types }
  })
  let notice: ChartNotice = { text: "All history is precomputed through {month}. Later days load live.", vars: { month: history.cutoff } }
  try {
    const tail = await withTimeout(loadFeeTail(history.cutoff), 30_000)
    months.push(...tail)
    const partial = tail.find((row) => row.partialThrough)
    if (partial) notice = { text: "All history is precomputed through {month}. {live} covers only up to {date}.", vars: { month: history.cutoff, live: partial.month, date: partial.partialThrough ?? "" } }
  } catch {
    notice = { text: "The latest months after {month} could not be loaded. Showing the precomputed history only.", vars: { month: history.cutoff } }
  }
  return { months, notice }
}

async function loadDailyFeesAll(): Promise<ChartData> {
  const { months, notice } = await loadFeeMonths()
  const points = months.map((row) => ({ date: `${row.month}-01`, value: Object.values(row.types).reduce((sum, value) => sum + value, 0) }))
  return { ...finish("all", points, undefined, "month"), notice }
}

async function loadFeesByTypeAll(): Promise<ChartData> {
  const { months, notice } = await loadFeeMonths()
  const totals = new Map<string, number>()
  for (const row of months) for (const [type, value] of Object.entries(row.types)) totals.set(type, (totals.get(type) ?? 0) + value)
  const rows = [...totals.entries()]
    .map(([key, value]) => ({ key, label: typeLabel(Number(key)), value }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 8)
  return { points: [], bucket: "day", monthlyUnique: false, rows, notice }
}

async function loadRank(id: string, range: RangeId): Promise<ChartData> {
  const empty = { points: [] as Point[], bucket: "day" as const, monthlyUnique: false }
  if (id === "ops-heatmap") {
    const end = new Date()
    const start = new Date(Date.now() - 7 * 86400000)
    const data = await esSearch<unknown>(monthIndexes(start, end), {
      size: 0,
      query: { bool: { filter: [{ range: { "block_data.block_time": { gte: start.toISOString(), lte: end.toISOString() } } }] } },
      aggs: {
        per_day: {
          date_histogram: { field: "block_data.block_time", calendar_interval: "hour", min_doc_count: 0, extended_bounds: { min: start.toISOString(), max: end.toISOString() } },
          aggs: { ops: { cardinality: { field: "operation_id_num" } } },
        },
      },
    })
    const grid = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0))
    const buckets = ((data.aggregations as { per_day?: { buckets?: DayBucket[] } } | undefined)?.per_day?.buckets ?? [])
    for (const bucket of buckets) {
      if (!bucket.key_as_string) continue
      const date = new Date(bucket.key_as_string)
      grid[date.getUTCDay()]![date.getUTCHours()]! += bucket.ops?.value ?? 0
    }
    return { ...empty, grid }
  }
  if (id === "op-type-share") {
    const data = await termAgg(range, [], { rows: { terms: { field: "operation_type", size: 8, order: { ops: "desc" } }, aggs: { ops: { cardinality: { field: "operation_id_num" } } } } })
    const rows = (data.rows?.buckets ?? []).map((bucket) => ({
      key: String(bucket.key),
      label: typeLabel(Number(bucket.key)),
      value: bucket.ops?.value ?? 0,
    }))
    return { ...empty, rows }
  }
  if (id === "top-accounts") {
    if (range === "all") return loadTopAccountsFullHistory()
    const data = await termAgg(range, [], { rows: { terms: { field: "account_history.account.keyword", size: 10 }, aggs: { ops: { cardinality: { field: "operation_id_num", ...card } } } } })
    const buckets = data.rows?.buckets ?? []
    await resolveAccounts(buckets.map((bucket) => String(bucket.key)))
    return { ...empty, rows: buckets.map((bucket) => ({ key: String(bucket.key), label: accountLabel(String(bucket.key)), value: bucket.ops?.value ?? bucket.doc_count ?? 0 })) }
  }
  if (id === "registrars") {
    const data = await termAgg(range, [{ term: { operation_type: 5 } }], { rows: { terms: { field: "operation_history.op_object.registrar.keyword", size: 10 }, aggs: { ops: { cardinality: { field: "operation_id_num", ...card } } } } }, true)
    const buckets = data.rows?.buckets ?? []
    await resolveAccounts(buckets.map((bucket) => String(bucket.key)))
    return { ...empty, rows: buckets.map((bucket) => ({ key: String(bucket.key), label: accountLabel(String(bucket.key)), value: bucket.ops?.value ?? bucket.doc_count ?? 0 })) }
  }
  if (id === "fees-by-type") {
    if (range === "all") return loadFeesByTypeAll()
    const data = await termAgg(range, FEE_PAYER_FILTERS, {
      rows: { terms: { field: "operation_type", size: 8, order: { fee: "desc" } }, aggs: { fee: { sum: { field: "operation_history.op_object.fee.amount" } } } },
    })
    return { ...empty, rows: feeTypeRows(data.rows?.buckets ?? []) }
  }
  if (id === "top-assets") {
    const data = await termAgg(range, [PAYER, { term: { operation_type: 0 } }], {
      rows: { terms: { field: "operation_history.op_object.amount_.asset_id.keyword", size: 8 }, aggs: { amt: { sum: { field: "operation_history.op_object.amount_.amount" } } } },
    })
    const buckets = data.rows?.buckets ?? []
    await resolveAssets(buckets.map((bucket) => String(bucket.key)))
    return {
      ...empty,
      rows: buckets.map((bucket) => {
        const id = String(bucket.key)
        const precision = peekAsset(id)?.precision ?? 5
        return { key: id, label: assetSymbol(id), value: (bucket.amt?.value ?? 0) / 10 ** precision }
      }),
    }
  }
  if (id === "fills-by-pair") {
    // Each trade writes maker + taker fills with pays/receives swapped. Keep makers only (one fill per
    // trade), then merge A/B with B/A into an unordered market so the rank list is not duplicated.
    const data = await termAgg(range, [{ term: { operation_type: 4 } }, { term: { "operation_history.op_object.is_maker": true } }], {
      rows: {
        terms: { field: "operation_history.op_object.pays.asset_id.keyword", size: 12 },
        aggs: { r: { terms: { field: "operation_history.op_object.receives.asset_id.keyword", size: 6 }, aggs: { ops: { cardinality: { field: "operation_id_num" } } } } },
      },
    })
    const merged = new Map<string, { a: string; b: string; value: number }>()
    const ids: string[] = []
    for (const pay of data.rows?.buckets ?? []) {
      for (const recv of pay.r?.buckets ?? []) {
        const a = String(pay.key)
        const b = String(recv.key)
        if (!a || !b || a === b) continue
        ids.push(a, b)
        const [lo, hi] = a < b ? [a, b] : [b, a]
        const key = `${lo}/${hi}`
        const row = merged.get(key) ?? { a: lo, b: hi, value: 0 }
        row.value += recv.ops?.value ?? recv.doc_count ?? 0
        merged.set(key, row)
      }
    }
    await resolveAssets(ids)
    const pairs = [...merged.values()]
      .map((row) => ({
        key: `${row.a}/${row.b}`,
        label: `${assetSymbol(row.a)}/${assetSymbol(row.b)}`,
        value: row.value,
      }))
      .sort((a, b) => b.value - a.value)
    return { ...empty, rows: pairs.slice(0, 8) }
  }
  if (id === "defi-activity") {
    const data = await termAgg(range, [{ terms: { operation_type: DEFI_TYPES } }], { rows: { terms: { field: "operation_type", size: 12 }, aggs: { ops: { cardinality: { field: "operation_id_num" } } } } })
    return {
      ...empty,
      rows: (data.rows?.buckets ?? []).map((bucket) => ({ key: String(bucket.key), label: typeLabel(Number(bucket.key)), value: bucket.ops?.value ?? 0 })),
    }
  }
  if (id === "top-pools") {
    const data = await termAgg(range, [{ term: { operation_type: 63 } }], {
      rows: {
        terms: { field: "operation_history.op_object.pool.keyword", size: 12 },
        aggs: { ops: { cardinality: { field: "operation_id_num" } } },
      },
    })
    const top = (data.rows?.buckets ?? [])
      .map((bucket) => ({ key: String(bucket.key), value: bucket.ops?.value ?? bucket.doc_count ?? 0 }))
      .filter((row) => row.key && row.value > 0)
      .sort((a, b) => b.value - a.value)
      .slice(0, 8)
    const poolIds = top.map((row) => row.key)
    const poolMap = new Map<string, { asset_a?: string; asset_b?: string }>()
    if (poolIds.length) {
      try {
        const objects = await db<Array<{ id?: string; asset_a?: string; asset_b?: string } | null>>("get_objects", [poolIds])
        const assetIds: string[] = []
        for (const obj of objects ?? []) {
          if (!obj?.id) continue
          poolMap.set(obj.id, obj)
          if (obj.asset_a) assetIds.push(obj.asset_a)
          if (obj.asset_b) assetIds.push(obj.asset_b)
        }
        if (assetIds.length) await resolveAssets(assetIds)
      } catch {
        /* fallback to pool id labels */
      }
    }
    return {
      ...empty,
      rows: top.map((row) => {
        const pool = poolMap.get(row.key)
        const pair = pool?.asset_a && pool?.asset_b ? assetSymbol(pool.asset_a) + "/" + assetSymbol(pool.asset_b) + " (" + row.key + ")" : row.key
        return { key: row.key, label: pair, value: row.value }
      }),
    }
  }
  throw new Error("Unknown chart")
}

type CmcSnapshot = {
  generated_at?: string
  points?: Array<{ date: string; price: number }>
}

async function loadBtsPriceFromSnapshot(range: RangeId): Promise<ChartData | null> {
  // CoinMarketCap snapshot of the mainnet BTS price; never shown on other networks.
  if (currentNetwork() !== "mainnet") return null
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}data/bts-price-history.json`)
    if (!response.ok) return null
    const body = await response.json() as CmcSnapshot
    const rows = (body.points ?? [])
      .map((row) => ({ date: row.date, value: Number(row.price) }))
      .filter((row) => typeof row.date === "string" && row.date.length >= 10 && row.value > 0)
    if (!rows.length) return null
    const start = range === "all" ? null : rangeWindow(range).start.toISOString().slice(0, 10)
    const points = start ? rows.filter((row) => row.date >= start) : rows
    if (!points.length) return null
    return { points: trimLeadingZeros(points), bucket: "day", monthlyUnique: false, updatedAt: body.generated_at }
  } catch {
    return null
  }
}

async function fetchCoinGeckoPriceHistory(days: number): Promise<Point[]> {
  try {
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), 8_000)
    const response = await fetch(`https://api.coingecko.com/api/v3/coins/bitshares/market_chart?vs_currency=usd&days=${days}`, {
      signal: controller.signal,
    })
    window.clearTimeout(timer)
    if (!response.ok) return []
    const body = await response.json() as { prices?: Array<[number, number]> }
    const prices = body.prices
    if (!Array.isArray(prices) || !prices.length) return []
    const byDate = new Map<string, number>()
    for (const row of prices) {
      const ms = Number(row?.[0])
      const price = Number(row?.[1])
      if (!(ms > 0) || !(price > 0)) continue
      byDate.set(new Date(ms).toISOString().slice(0, 10), price)
    }
    return [...byDate.entries()]
      .map(([date, value]) => ({ date, value }))
      .sort((a, b) => a.date.localeCompare(b.date))
  } catch {
    return []
  }
}

async function loadBtsPriceFromDex(range: RangeId): Promise<ChartData> {
  const core = coreSymbol()
  const quote = await fetchBtsUsd()
  const stable = quote.anchor || "XBTSX.USDT"
  const window = rangeWindow(range)
  const raw: Point[] = []
  let cursor = window.start
  while (cursor < window.end) {
    const chunkEnd = new Date(Math.min(window.end.getTime(), cursor.getTime() + 150 * 86400000))
    const closes = await fetchDailyCloses(stable, core, cursor, chunkEnd)
    raw.push(...closes.map((row) => ({ date: row.date, value: row.price })).filter((row) => row.value > 0))
    const next = new Date(chunkEnd.getTime() + 86400000)
    if (next.getTime() <= cursor.getTime()) break
    cursor = next
  }
  const seen = new Set<string>()
  const unique = raw.filter((row) => (seen.has(row.date) ? false : seen.add(row.date)))
  const mid = unique.map((row) => row.value).sort((a, b) => a - b)[Math.floor(unique.length / 2)] ?? 0
  const points = mid > 1 ? unique.map((row) => ({ ...row, value: 1 / row.value })) : unique
  return { points: trimLeadingZeros(points), bucket: "day", monthlyUnique: false }
}

async function loadRaw(id: string, range: RangeId): Promise<ChartData> {
  if (id === "bts-price") {
    const snapshot = await loadBtsPriceFromSnapshot(range)
    if (snapshot) return snapshot
    const gecko = currentNetwork() === "mainnet" ? await fetchCoinGeckoPriceHistory(range === "1m" ? 30 : range === "6m" ? 182 : 365) : []
    if (gecko.length) return { points: trimLeadingZeros(gecko), bucket: "day", monthlyUnique: false }
    return loadBtsPriceFromDex(range)
  }
  if (!networkHasEs()) throw new Error("This network has no public operation index. Blocks and accounts still load from the node.")
  if (chartById(id)?.view && chartById(id)?.view !== "line") return loadRank(id, range)
  if (id === "daily-ops" || id === "blocks-per-day" || id === "ops-per-block" || id === "block-utilization") {
    const buckets = await loadChainBuckets(range)
    if (id === "blocks-per-day") return finish(range, pointsFrom(buckets, (bucket) => bucket.blocks?.value ?? 0))
    if (id === "block-utilization") {
      return finish(range, pointsFrom(buckets, (bucket) => Math.min(100, ((bucket.blocks?.value ?? 0) / 28800) * 100)))
    }
    if (id === "ops-per-block") {
      return finish(range, pointsFrom(buckets, (bucket) => {
        const blocks = bucket.blocks?.value ?? 0
        const ops = bucket.ops?.value ?? 0
        return blocks ? ops / blocks : 0
      }))
    }
    return finish(range, pointsFrom(buckets, (bucket) => bucket.ops?.value ?? 0))
  }
  if (id === "ops-by-type") {
    const filters: Record<string, { term: { operation_type: number } }> = {}
    for (const row of TYPES) filters[row.id] = { term: { operation_type: row.type } }
    const buckets = await histogram(range, [], {
      kinds: { filters: { filters }, aggs: { ops: { cardinality: { field: "operation_id_num", ...card } } } },
    })
    const series = TYPES.map((row) => ({
      id: row.id,
      label: row.label,
      points: buckets.map((bucket) => ({ date: (bucket.key_as_string ?? "").slice(0, 10), value: bucket.kinds?.buckets?.[row.id]?.ops?.value ?? 0 })),
    }))
    return finish(range, series[0]?.points ?? [], series)
  }
  if (id === "active-accounts") {
    const buckets = await histogram(range, [], { accts: { cardinality: { field: "account_history.account.keyword", ...card } } })
    return finish(range, pointsFrom(buckets, (bucket) => bucket.accts?.value ?? 0))
  }
  if (id === "new-accounts") {
    const buckets = await histogram(range, [{ term: { operation_type: 5 } }], { ops: { cardinality: { field: "operation_id_num", ...card } } })
    return finish(range, pointsFrom(buckets, (bucket) => bucket.ops?.value ?? 0))
  }
  if (id === "transfers") {
    const buckets = await histogram(range, [{ term: { operation_type: 0 } }], { ops: { cardinality: { field: "operation_id_num", ...card } } })
    return finish(range, pointsFrom(buckets, (bucket) => bucket.ops?.value ?? 0))
  }
  if (id === "fills") {
    const buckets = await histogram(range, [{ term: { operation_type: 4 } }], { ops: { cardinality: { field: "operation_id_num", ...card } } })
    return finish(range, pointsFrom(buckets, (bucket) => bucket.ops?.value ?? 0))
  }
  if (id === "pool-exchanges") {
    const buckets = await histogram(range, [{ term: { operation_type: 63 } }], { ops: { cardinality: { field: "operation_id_num", ...card } } })
    return finish(range, pointsFrom(buckets, (bucket) => bucket.ops?.value ?? 0))
  }
  if (id === "credit-deals") {
    const buckets = await histogram(range, [{ term: { operation_type: 72 } }], { ops: { cardinality: { field: "operation_id_num", ...card } } })
    return finish(range, pointsFrom(buckets, (bucket) => bucket.ops?.value ?? 0))
  }
  if (id === "dex-order-flow") {
    const buckets = await histogram(range, [{ terms: { operation_type: [1, 2, 4] } }], {
      kinds: {
        filters: {
          filters: {
            create: { term: { operation_type: 1 } },
            cancel: { bool: { filter: [{ term: { operation_type: 2 } }, NOT_VIRTUAL] } },
            fill: { bool: { filter: [{ term: { operation_type: 4 } }, { term: { "operation_history.op_object.is_maker": true } }] } },
          },
        },
        aggs: { ops: { cardinality: { field: "operation_id_num", ...card } } },
      },
    })
    const created = pointsFrom(buckets, (bucket) => bucket.kinds?.buckets?.create?.ops?.value ?? 0)
    const canceled = pointsFrom(buckets, (bucket) => bucket.kinds?.buckets?.cancel?.ops?.value ?? 0)
    const filled = pointsFrom(buckets, (bucket) => bucket.kinds?.buckets?.fill?.ops?.value ?? 0)
    const series: LineSeries[] = [
      { id: "create", label: "Orders created", points: created },
      { id: "cancel", label: "Orders canceled", points: canceled },
      { id: "fill", label: "Matched fills", points: filled },
    ]
    return finish(range, created, series)
  }
  if (id === "pool-liquidity-flow") {
    const buckets = await histogram(range, [{ terms: { operation_type: [61, 62] } }], {
      kinds: {
        filters: {
          filters: {
            deposit: { term: { operation_type: 61 } },
            withdraw: { term: { operation_type: 62 } },
          },
        },
        aggs: { ops: { cardinality: { field: "operation_id_num", ...card } } },
      },
    })
    const deposits = pointsFrom(buckets, (bucket) => bucket.kinds?.buckets?.deposit?.ops?.value ?? 0)
    const withdrawals = pointsFrom(buckets, (bucket) => bucket.kinds?.buckets?.withdraw?.ops?.value ?? 0)
    const series: LineSeries[] = [
      { id: "deposit", label: "Deposits", points: deposits },
      { id: "withdraw", label: "Withdrawals", points: withdrawals },
    ]
    return finish(range, deposits, series)
  }
  if (id === "pool-volume-fees") {
    const buckets = await histogram(range, [PAYER, { term: { operation_type: 63 } }, NOT_VIRTUAL], {
      sell_bts: {
        filter: { term: { "operation_history.op_object.amount_to_sell.asset_id.keyword": "1.3.0" } },
        aggs: { metric: { sum: { field: "operation_history.op_object.amount_to_sell.amount" } } },
      },
      recv_bts: {
        filter: { term: { "operation_history.operation_result_object.data_object.received.asset_id.keyword": "1.3.0" } },
        aggs: {
          metric: { sum: { field: "operation_history.operation_result_object.data_object.received.amount" } },
          by_pool: {
            terms: { field: "operation_history.op_object.pool.keyword", size: 80 },
            aggs: { metric: { sum: { field: "operation_history.operation_result_object.data_object.received.amount" } } },
          },
        },
      },
    })
    const poolIds = new Set<string>()
    for (const bucket of buckets) {
      for (const p of bucket.recv_bts?.by_pool?.buckets ?? []) {
        if (p.key) poolIds.add(p.key)
      }
    }
    const feeRateByPool = new Map<string, number>()
    const idList = [...poolIds]
    for (let i = 0; i < idList.length; i += 100) {
      const chunk = idList.slice(i, i + 100)
      try {
        const objects = await db<Array<{ id?: string; taker_fee_percent?: number } | null>>("get_objects", [chunk])
        for (const obj of objects ?? []) {
          if (obj?.id && typeof obj.taker_fee_percent === "number") {
            feeRateByPool.set(obj.id, obj.taker_fee_percent)
          }
        }
      } catch {
        /* ignore RPC failures for fee estimation */
      }
    }
    const volumePoints = pointsFrom(buckets, (bucket) => ((bucket.sell_bts?.metric?.value ?? 0) + (bucket.recv_bts?.metric?.value ?? 0)) / 1e5)
    const feePoints = pointsFrom(buckets, (bucket) => {
      let totalFee = 0
      for (const p of bucket.recv_bts?.by_pool?.buckets ?? []) {
        const rate = p.key ? (feeRateByPool.get(p.key) ?? 0) : 0
        if (rate > 0 && rate < 10000) {
          totalFee += ((p.metric?.value ?? 0) / 1e5) * (rate / (10000 - rate))
        }
      }
      return totalFee
    })
    const series: LineSeries[] = [
      { id: "volume", label: "BTS pool volume", points: volumePoints, unit: "BTS", digits: 0, axis: "left" },
      { id: "fees", label: "LP taker fees (BTS)", points: feePoints, unit: "BTS", digits: 2, axis: "right" },
    ]
    return finish(range, volumePoints, series)
  }
  if (id === "daily-settlements") {
    const buckets = await histogram(
      range,
      [
        {
          bool: {
            should: [
              { term: { operation_type: 17 } },
              { term: { operation_type: 42 } },
              { bool: { filter: [{ term: { operation_type: 4 } }, { prefix: { "operation_history.op_object.order_id.keyword": "1.4." } }] } },
            ],
            minimum_should_match: 1,
          },
        },
      ],
      {
        kinds: {
          filters: {
            filters: {
              initiated: { term: { operation_type: 17 } },
              filled: { bool: { filter: [{ term: { operation_type: 4 } }, { prefix: { "operation_history.op_object.order_id.keyword": "1.4." } }] } },
              canceled: { term: { operation_type: 42 } },
            },
          },
          aggs: { ops: { cardinality: { field: "operation_id_num", ...card } } },
        },
      },
    )
    const initiated = pointsFrom(buckets, (bucket) => bucket.kinds?.buckets?.initiated?.ops?.value ?? 0)
    const filled = pointsFrom(buckets, (bucket) => bucket.kinds?.buckets?.filled?.ops?.value ?? 0)
    const canceled = pointsFrom(buckets, (bucket) => bucket.kinds?.buckets?.canceled?.ops?.value ?? 0)
    const series: LineSeries[] = [
      { id: "initiated", label: "Initiated", points: initiated },
      { id: "filled", label: "Settlement fills", points: filled },
      { id: "canceled", label: "Canceled / expired", points: canceled },
    ]
    return finish(range, initiated, series)
  }
  if (id === "daily-margin-updates") {
    const buckets = await histogram(range, [{ term: { operation_type: 3 } }], { ops: { cardinality: { field: "operation_id_num", ...card } } })
    return finish(range, pointsFrom(buckets, (bucket) => bucket.ops?.value ?? 0))
  }
  if (id === "credit-repayments") {
    const buckets = await histogram(range, [{ terms: { operation_type: [73, 74] } }], {
      kinds: {
        filters: {
          filters: {
            repaid: { term: { operation_type: 73 } },
            expired: { term: { operation_type: 74 } },
          },
        },
        aggs: { ops: { cardinality: { field: "operation_id_num", ...card } } },
      },
    })
    const repaid = pointsFrom(buckets, (bucket) => bucket.kinds?.buckets?.repaid?.ops?.value ?? 0)
    const expired = pointsFrom(buckets, (bucket) => bucket.kinds?.buckets?.expired?.ops?.value ?? 0)
    const series: LineSeries[] = [
      { id: "repaid", label: "Repayments", points: repaid },
      { id: "expired", label: "Expired (unpaid)", points: expired },
    ]
    return finish(range, repaid, series)
  }
  if (id === "daily-locking-tickets") {
    const buckets = await histogram(range, [{ terms: { operation_type: [57, 58] } }], {
      kinds: {
        filters: {
          filters: {
            create: { term: { operation_type: 57 } },
            update: { term: { operation_type: 58 } },
          },
        },
        aggs: { ops: { cardinality: { field: "operation_id_num", ...card } } },
      },
      bts_locked: {
        filter: {
          bool: {
            filter: [
              PAYER,
              { term: { operation_type: 57 } },
              { term: { "operation_history.op_object.amount_.asset_id.keyword": "1.3.0" } },
            ],
          },
        },
        aggs: { metric: { sum: { field: "operation_history.op_object.amount_.amount" } } },
      },
    })
    const created = pointsFrom(buckets, (bucket) => bucket.kinds?.buckets?.create?.ops?.value ?? 0)
    const updated = pointsFrom(buckets, (bucket) => bucket.kinds?.buckets?.update?.ops?.value ?? 0)
    const locked = pointsFrom(buckets, (bucket) => (bucket.bts_locked?.metric?.value ?? 0) / 1e5)
    const series: LineSeries[] = [
      { id: "create", label: "Tickets created", points: created, digits: 0, axis: "left" },
      { id: "update", label: "Tickets updated", points: updated, digits: 0, axis: "left" },
      { id: "bts", label: "BTS locked", points: locked, unit: "BTS", digits: 0, axis: "right" },
    ]
    return finish(range, created, series)
  }
  if (id === "daily-ltm-upgrades") {
    const buckets = await histogram(
      range,
      [{ term: { operation_type: 8 } }, { term: { "operation_history.op_object.upgrade_to_lifetime_member": true } }],
      { ops: { cardinality: { field: "operation_id_num", ...card } } },
    )
    return finish(range, pointsFrom(buckets, (bucket) => bucket.ops?.value ?? 0))
  }
  if (id === "bts-supply" || id === "bts-budget") return loadBudget(id, range)
  if (id === "daily-fees") {
    if (range === "all") return loadDailyFeesAll()
    const buckets = await histogram(
      range,
      FEE_PAYER_FILTERS,
      { metric: { sum: { field: "operation_history.op_object.fee.amount" } } },
    )
    return finish(range, pointsFrom(buckets, (bucket) => (bucket.metric?.value ?? 0) / 1e5))
  }
  if (id === "daily-margin-call-fees") {
    const FORCE_SETTLE = [
      { term: { operation_type: 4 } },
      { prefix: { "operation_history.op_object.order_id.keyword": "1.4." } },
      PAYER,
      NOT_REAL,
    ]
    const [buckets, settleBuckets, debt] = await Promise.all([
      histogram(range, MARGIN_CALL, {
        bts_fee: {
          filter: { term: { "operation_history.op_object.fee.asset_id.keyword": "1.3.0" } },
          aggs: { metric: { sum: { field: "operation_history.op_object.fee.amount" } } },
        },
        ops: { cardinality: { field: "operation_id_num", ...card } },
      }),
      // Each force settlement match writes one 1.4.x fill and one 1.8.x fill; subtract same-day 1.4.x counts.
      histogram(range, FORCE_SETTLE, {
        ops: { cardinality: { field: "operation_id_num", ...card } },
      }),
      termAgg(
        range,
        [...MARGIN_CALL, { term: { "operation_history.op_object.fee.asset_id.keyword": "1.3.0" } }],
        {
          rows: {
            terms: { field: "operation_history.op_object.receives.asset_id.keyword", size: 10, order: { fee: "desc" } },
            aggs: { fee: { sum: { field: "operation_history.op_object.fee.amount" } } },
          },
        },
      ),
    ])
    const feePoints = pointsFrom(buckets, (bucket) => (bucket.bts_fee?.metric?.value ?? 0) / 1e5)
    const settleByDate = new Map(pointsFrom(settleBuckets, (bucket) => bucket.ops?.value ?? 0).map((point) => [point.date, point.value]))
    const countPoints = pointsFrom(buckets, (bucket) => {
      const date = (bucket.key_as_string ?? "").slice(0, 10)
      return Math.max(0, (bucket.ops?.value ?? 0) - (settleByDate.get(date) ?? 0))
    })
    const series: LineSeries[] = [
      { id: "fees", label: "Margin-call fees (BTS)", points: feePoints, unit: "BTS", digits: 2, axis: "left" },
      { id: "count", label: "Margin-call fills", points: countPoints, unit: "fills", digits: 0, axis: "right" },
    ]
    const debtBuckets = debt.rows?.buckets ?? []
    await resolveAssets(debtBuckets.map((bucket) => String(bucket.key)))
    const rows = debtBuckets.map((bucket) => ({
      key: String(bucket.key),
      label: assetSymbol(String(bucket.key)),
      value: (bucket.fee?.value ?? 0) / 1e5,
    }))
    return { ...finish(range, feePoints, series), rows, rowsTitle: "BTS margin-call fees by debt asset" }
  }
  if (id === "transfer-volume") {
    const buckets = await histogram(
      range,
      [PAYER, { term: { operation_type: 0 } }, { term: { "operation_history.op_object.amount_.asset_id": "1.3.0" } }],
      { metric: { sum: { field: "operation_history.op_object.amount_.amount" } } },
    )
    return finish(range, pointsFrom(buckets, (bucket) => (bucket.metric?.value ?? 0) / 1e5))
  }
  if (id === "fees-by-type-series") return loadFeesByTypeSeries(range)
  if (id === "flash-loans") return loadFlashLoans(range)
  if (id === "flash-loan-fees") return loadFlashLoanFees(range)
  throw new Error("Unknown chart")
}

const FEE_STACK_TOP = 7

function feeSeriesInterval(range: RangeId): "day" | "month" {
  return range === "1m" || range === "6m" ? "day" : "month"
}

async function loadFeesByTypeSeries(range: RangeId): Promise<ChartData> {
  const interval = feeSeriesInterval(range)
  let notice: ChartNotice | undefined
  let buckets: DayBucket[]
  if (range === "all") {
    const all = await loadFeeMonths()
    notice = all.notice
    buckets = all.months.map((month) => ({
      key_as_string: `${month.month}-01`,
      types: { buckets: Object.entries(month.types).map(([key, value]) => ({ key, fee: { value: value * 1e5 } })) },
    }))
  } else {
    buckets = await histogram(
      range,
      FEE_PAYER_FILTERS,
      {
        types: {
          terms: { field: "operation_type", size: 40, order: { fee: "desc" } },
          aggs: { fee: { sum: { field: "operation_history.op_object.fee.amount" } } },
        },
      },
      interval,
    )
  }
  const totals = new Map<string, number>()
  for (const bucket of buckets) {
    for (const row of bucket.types?.buckets ?? []) {
      const key = String(row.key)
      totals.set(key, (totals.get(key) ?? 0) + (row.fee?.value ?? 0))
    }
  }
  const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1])
  const top = ranked.slice(0, FEE_STACK_TOP).map(([key]) => key)
  const topSet = new Set(top)
  const hasOther = ranked.length > top.length
  function typePoints(include: (type: string) => boolean): Point[] {
    return buckets
      .filter((bucket) => bucket.key_as_string)
      .map((bucket) => {
        let sum = 0
        for (const row of bucket.types?.buckets ?? []) {
          if (include(String(row.key))) sum += (row.fee?.value ?? 0) / 1e5
        }
        return { date: (bucket.key_as_string ?? "").slice(0, 10), value: sum }
      })
  }
  const series: LineSeries[] = top.map((key) => ({
    id: `type-${key}`,
    label: typeLabel(Number(key)),
    points: typePoints((type) => type === key),
    unit: "BTS",
    digits: 2,
  }))
  if (hasOther) {
    series.push({
      id: "other",
      label: "Other",
      points: typePoints((type) => !topSet.has(type)),
      unit: "BTS",
      digits: 2,
    })
  }
  const points = (series[0]?.points ?? []).map((point, index) => ({
    date: point.date,
    value: series.reduce((sum, row) => sum + (row.points[index]?.value ?? 0), 0),
  }))
  return { ...finish(range, points, series, interval), stack: true, notice }
}

// SameT funds first appear in the index in January 2022; the borrow and repay operations come later.
const FLASH_FIRST = new Date("2022-01-01T00:00:00Z")
const SAMET_BORROW = 67
const SAMET_REPAY = 68
const CORE_ID = "1.3.0"

/** Daily buckets for the SameT charts. The index holds few such operations, so one request covers even the All range. */
function flashHistogram(range: RangeId, filters: unknown[], aggs: Record<string, unknown>) {
  const window = rangeWindow(range)
  return oneHistogram(window.index, range === "all" ? FLASH_FIRST : window.start, window.end, "day", filters, aggs)
}

/** A long All range switches from daily to monthly sums so the chart stays readable. */
function rollupMonthly(data: ChartData): ChartData {
  const monthly = (points: Point[]) => {
    const sums = new Map<string, number>()
    for (const point of points) sums.set(point.date.slice(0, 7), (sums.get(point.date.slice(0, 7)) ?? 0) + point.value)
    return [...sums.entries()].map(([month, value]) => ({ date: month + "-01", value }))
  }
  return { ...data, points: monthly(data.points), series: data.series?.map((row) => ({ ...row, points: monthly(row.points) })), bucket: "month" }
}

async function flashAssetRows(range: RangeId, filters: unknown[], field: string, amountField: string): Promise<RankRow[]> {
  const data = await termAgg(range, filters, {
    rows: { terms: { field, size: 12, order: { amt: "desc" } }, aggs: { amt: { sum: { field: amountField } } } },
  }, true)
  const buckets = data.rows?.buckets ?? []
  await resolveAssets(buckets.map((bucket) => String(bucket.key)))
  // Convert to human units before ranking so a precision-8 dust asset cannot outrank a precision-5 BTS amount.
  return buckets
    .map((bucket) => {
      const assetId = String(bucket.key)
      return { key: assetId, label: assetSymbol(assetId), value: (bucket.amt?.value ?? 0) / 10 ** (peekAsset(assetId)?.precision ?? 5) }
    })
    .sort((a, b) => b.value - a.value)
}

async function loadFlashLoans(range: RangeId): Promise<ChartData> {
  const filters = [PAYER, { term: { operation_type: SAMET_BORROW } }]
  const [buckets, rows] = await Promise.all([
    flashHistogram(range, filters, {
      ops: { cardinality: { field: "operation_id_num", ...card } },
      bts: {
        filter: { term: { "operation_history.op_object.borrow_amount.asset_id.keyword": CORE_ID } },
        aggs: { metric: { sum: { field: "operation_history.op_object.borrow_amount.amount" } } },
      },
    }),
    flashAssetRows(range, filters, "operation_history.op_object.borrow_amount.asset_id.keyword", "operation_history.op_object.borrow_amount.amount"),
  ])
  const count = pointsFrom(buckets, (bucket) => bucket.ops?.value ?? 0)
  const borrowed = pointsFrom(buckets, (bucket) => (bucket.bts?.metric?.value ?? 0) / 1e5)
  const series: LineSeries[] = [
    { id: "count", label: "Flash loans", points: count, unit: "loans", digits: 0, axis: "left" },
    { id: "borrowed", label: "BTS borrowed", points: borrowed, unit: "BTS", digits: 0, axis: "right" },
  ]
  const data = { ...finish(range, count, series), rows, rowsTitle: "Flash loan volume by asset", rowsAllTime: true }
  return range === "all" && data.points.length > 730 ? rollupMonthly(data) : data
}

async function loadFlashLoanFees(range: RangeId): Promise<ChartData> {
  const filters = [PAYER, { term: { operation_type: SAMET_REPAY } }]
  const [buckets, rows] = await Promise.all([
    flashHistogram(range, filters, {
      bts: {
        filter: { term: { "operation_history.op_object.fund_fee.asset_id.keyword": CORE_ID } },
        aggs: { metric: { sum: { field: "operation_history.op_object.fund_fee.amount" } } },
      },
    }),
    flashAssetRows(range, filters, "operation_history.op_object.fund_fee.asset_id.keyword", "operation_history.op_object.fund_fee.amount"),
  ])
  const fees = pointsFrom(buckets, (bucket) => (bucket.bts?.metric?.value ?? 0) / 1e5)
  const series: LineSeries[] = [{ id: "fees", label: "Flash loan fees (BTS)", points: fees, unit: "BTS", digits: 2 }]
  const data = { ...finish(range, fees, series), rows, rowsTitle: "Flash loan fees by asset", rowsAllTime: true }
  return range === "all" && data.points.length > 730 ? rollupMonthly(data) : data
}

export async function loadChart(id: string, range: RangeId) {
  const cached = readCache(id, range)
  if (cached) return cached
  const key = cacheKey(id, range)
  const pending = inflight.get(key)
  if (pending) return pending
  const job = withSlot(() => loadRaw(id, range))
    .then((value) => {
      writeCache(id, range, value)
      return value
    })
    .finally(() => inflight.delete(key))
  inflight.set(key, job)
  return job
}

export function chartById(id: string) {
  return CHARTS.find((chart) => chart.id === id) ?? null
}

export type Snapshots = {
  supply: string
  accounts: string
  witnesses: string
  committee: string
  tvl: string
}

export async function loadSnapshots(): Promise<Snapshots> {
  const [supplyRaw, global, accounts, defi] = await Promise.all([
    coreSupply(),
    fetchGlobal(),
    db<number>("get_account_count", []).catch(() => 0),
    fetchDefiStats().catch(() => null),
  ])
  const supply = toFloat(supplyRaw, 5)
  return {
    supply: supply == null ? "—" : `${compactNumber(supply)} ${coreSymbol()}`,
    accounts: compactNumber(accounts || 0),
    witnesses: String(global.active_witnesses.length),
    committee: String(global.active_committee_members.length),
    tvl: defi ? `${compactNumber(defi.tvlBts)} ${coreSymbol()}` : "—",
  }
}

async function coreSupply() {
  const rows = await db<Array<{ current_supply?: string | number } | null>>("get_objects", [["2.3.0"]])
  return rows?.[0]?.current_supply ?? 0
}

type BudgetBucket = {
  key_as_string?: string
  doc_count?: number
  supply?: { value?: number | null }
  reserve?: { value?: number | null }
  witness?: { value?: number }
  worker?: { value?: number }
  fees?: { value?: number }
  delta?: { value?: number }
}

/** BTS supply and budget history from the hourly budget records in `objects-budget`. */
async function loadBudget(id: "bts-supply" | "bts-budget", range: RangeId): Promise<ChartData> {
  const window = range === "all"
    ? { start: new Date("2015-10-13T00:00:00Z"), end: lastFullUtcDay().lastFull }
    : rangeWindow(range)
  const precision = peekAsset("1.3.0")?.precision ?? 5
  const scale = 10 ** precision
  const data = await esSearch<unknown>(objectIndex("budget"), {
    size: 0,
    track_total_hits: false,
    query: { range: { time: { gte: window.start.toISOString(), lte: window.end.toISOString() } } },
    aggs: {
      per_day: {
        date_histogram: { field: "time", calendar_interval: "day", min_doc_count: 1 },
        aggs: id === "bts-supply"
          ? {
              // The day's last hourly record; top_metrics is much lighter than top_hits over years of buckets.
              supply: { top_metrics: { metrics: [{ field: "record.current_supply" }, { field: "record.max_supply" }], sort: { time: "desc" } } },
            }
          : {
              witness: { sum: { field: "record.witness_budget" } },
              worker: { sum: { field: "record.worker_budget" } },
              fees: { sum: { field: "record.from_accumulated_fees" } },
              delta: { sum: { field: "record.supply_delta" } },
            },
      },
    },
  })
  type TopBucket = BudgetBucket & { supply?: { top?: Array<{ metrics?: Record<string, number | null> }> } }
  const buckets = ((data.aggregations as { per_day?: { buckets?: TopBucket[] } } | undefined)?.per_day?.buckets ?? []).filter((bucket) => bucket.key_as_string)
  const day = (bucket: BudgetBucket) => (bucket.key_as_string ?? "").slice(0, 10)
  if (id === "bts-supply") {
    const supply: Point[] = []
    const reserve: Point[] = []
    for (const bucket of buckets) {
      const metrics = bucket.supply?.top?.[0]?.metrics ?? {}
      const current = Number(metrics["record.current_supply"])
      const max = Number(metrics["record.max_supply"])
      if (!Number.isFinite(current) || current <= 0) continue
      supply.push({ date: day(bucket), value: current / scale })
      reserve.push({ date: day(bucket), value: Number.isFinite(max) && max > 0 ? (max - current) / scale : 0 })
    }
    const series: LineSeries[] = [
      { id: "supply", label: "Current supply", points: supply, unit: "BTS", digits: 0, axis: "left" },
      { id: "reserve", label: "Reserve pool", points: reserve, unit: "BTS", digits: 0, axis: "right" },
    ]
    return { points: supply, series, bucket: "day", monthlyUnique: false }
  }
  const pick = (get: (bucket: BudgetBucket) => number | undefined) => buckets.map((bucket) => ({ date: day(bucket), value: (get(bucket) ?? 0) / scale }))
  const series: LineSeries[] = [
    { id: "witness", label: "Witness budget", points: pick((bucket) => bucket.witness?.value), unit: "BTS", digits: 2 },
    { id: "worker", label: "Worker budget", points: pick((bucket) => bucket.worker?.value), unit: "BTS", digits: 2 },
    { id: "fees", label: "Fees returned to reserve", points: pick((bucket) => bucket.fees?.value), unit: "BTS", digits: 2 },
    { id: "delta", label: "Net supply change", points: pick((bucket) => bucket.delta?.value), unit: "BTS", digits: 2 },
  ]
  return { points: series[0]!.points, series, bucket: "day", monthlyUnique: false }
}
