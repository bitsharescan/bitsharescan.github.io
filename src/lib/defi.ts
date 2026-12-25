import { peekAsset, resolveAccounts, resolveAssets } from "./directory.ts"
import { translate } from "./i18n.tsx"
import type { Amount } from "./directory.ts"
import { allOpIndexes, esSearch, esSearchDeep, esTotal, MAX_RESULT_WINDOW, monthIndexes, type EsHit, type EsResponse } from "./es.ts"
import { currentNetwork, networkHasEs } from "./network.ts"
import { registerCacheClearer } from "./queryCache.ts"
import { asBig, parseChainTime, toFloat } from "./format.ts"
import { dedupeOps, hydrateOps, toOpView } from "./ops.ts"
import type { OpView } from "./ops.ts"
import { db, hist } from "./node.ts"
import { locKey, resolveTxIdsForLocations } from "./txid.ts"
import { collectGroupedOps, collectGroupedPageAt, skipLeadingPartialTx } from "./txGroups.ts"

export type Pool = {
  id: string
  asset_a: string
  asset_b: string
  balance_a: string | number
  balance_b: string | number
  share_asset: string
  taker_fee_percent: number
  withdrawal_fee_percent: number
  virtual_value: string | number
}

export type CreditOffer = {
  id: string
  owner_account: string
  asset_type: string
  total_balance: string | number
  current_balance: string | number
  fee_rate: number
  max_duration_seconds: number
  min_deal_amount: string | number
  enabled: boolean
  auto_disable_time: string
  acceptable_collateral: Array<[string, { base: Amount; quote: Amount }]>
  acceptable_borrowers: Array<[string, number] | string>
}

export type CreditDeal = {
  id: string
  borrower: string
  offer_id: string
  offer_owner: string
  debt_asset: string
  debt_amount: string | number
  collateral_asset: string
  collateral_amount: string | number
  fee_rate: number
  latest_repay_time: string
  auto_repay: number | string
}

export type SametFund = {
  id: string
  owner_account: string
  asset_type: string
  balance: string | number
  fee_rate: number
  unpaid_amount: string | number
}

export type Ticket = {
  id: string
  account: string
  target_type: string
  amount: Amount
  current_type: string
  status: string
  value: string | number
  next_auto_update_time: string
  next_type_downgrade_time: string
}

export const LOCKS: Record<string, { label: string; power: string }> = {
  liquid: { label: "Liquid", power: "1×" },
  lock_180_days: { label: "180 days", power: "2×" },
  lock_360_days: { label: "360 days", power: "4×" },
  lock_720_days: { label: "720 days", power: "8×" },
  lock_forever: { label: "Forever", power: "8×" },
}

export function lockInfo(type: string | undefined): { label: string; power: string } {
  if (!type) return { label: "—", power: "—" }
  const known = LOCKS[type]
  if (!known) return { label: translate(type.replaceAll("_", " ")), power: "—" }
  return { label: translate(known.label), power: known.power }
}

export type PoolEvent = {
  id: string
  time: string
  opType: number
  body: Record<string, unknown>
  result: unknown
  resultWhich?: number
  /** Transaction id. Elasticsearch stores it as block_data.trx_id; the node history API does not return it. */
  trxId?: string
  blockNum?: number
  trxInBlock?: number
  /** True when the id was computed from the node because the operation index was unavailable. */
  nodeTx?: boolean
}

async function loadAll<T extends { id: string }>(method: string): Promise<T[]> {
  const out: T[] = []
  let start: string | undefined
  for (let page = 0; page < 40; page += 1) {
    const rows = await db<T[]>(method, start ? [100, start] : [100])
    if (!rows?.length) break
    const fresh = start && rows[0]?.id === start ? rows.slice(1) : rows
    out.push(...fresh)
    if (rows.length < 100) break
    const next = rows[rows.length - 1]?.id
    if (!next || next === start) break
    start = next
  }
  return out
}

type ListSlot<T> = { at: number; network: string; promise: Promise<T> } | null

/** Full DeFi lists are reused for a short while, then fetched again so open tabs see new pools, offers and deals. */
const LIST_CACHE_TTL_MS = 45_000

let poolsCache: ListSlot<Pool[]> = null
let offersCache: ListSlot<CreditOffer[]> = null
let dealsCache: ListSlot<CreditDeal[]> = null
let fundsCache: ListSlot<SametFund[]> = null
let ticketsCache: ListSlot<Ticket[]> = null

registerCacheClearer(() => {
  poolsCache = null
  offersCache = null
  dealsCache = null
  fundsCache = null
  ticketsCache = null
})

function cached<T>(
  slot: ListSlot<T>,
  set: (value: ListSlot<T>) => void,
  get: () => ListSlot<T>,
  load: () => Promise<T>,
): Promise<T> {
  const network = currentNetwork()
  if (slot && slot.network === network && Date.now() - slot.at < LIST_CACHE_TTL_MS) return slot.promise
  const entry = { at: Date.now(), network, promise: null as unknown as Promise<T> }
  entry.promise = load().catch((error: unknown) => {
    // Forget failed loads so the next call retries.
    if (get() === entry) set(null)
    throw error
  })
  set(entry)
  return entry.promise
}

export function fetchAllPools() {
  return cached(poolsCache, (value) => { poolsCache = value }, () => poolsCache, () => loadAll<Pool>("list_liquidity_pools"))
}
export function fetchAllOffers() {
  return cached(offersCache, (value) => { offersCache = value }, () => offersCache, () => loadAll<CreditOffer>("list_credit_offers"))
}
export function fetchAllDeals() {
  return cached(dealsCache, (value) => { dealsCache = value }, () => dealsCache, () => loadAll<CreditDeal>("list_credit_deals"))
}
export function fetchAllFunds() {
  return cached(fundsCache, (value) => { fundsCache = value }, () => fundsCache, () => loadAll<SametFund>("list_samet_funds"))
}
export function fetchAllTickets() {
  return cached(ticketsCache, (value) => { ticketsCache = value }, () => ticketsCache, () => loadAll<Ticket>("list_tickets"))
}

/** Constant-product estimate: both sides are equal value, so TVL is twice the BTS side. */
export function poolTvlBts(pool: Pool): number | null {
  if (pool.asset_a === "1.3.0") return 2 * toFloat(pool.balance_a, 5)
  if (pool.asset_b === "1.3.0") return 2 * toFloat(pool.balance_b, 5)
  return null
}

/**
 * Estimated TVL in BTS for every pool. A BTS-paired pool is worth twice its BTS side. Any other pool is priced
 * through the deepest BTS pool of one of its assets (BTS per asset = BTS balance / asset balance); with both
 * assets priced the two sides are added, with one priced it is doubled. Pools with no BTS route stay null.
 */
export function poolTvlTable(pools: Pool[], precision: (assetId: string) => number): Map<string, number | null> {
  const btsPerAsset = new Map<string, { price: number; depth: number }>()
  for (const pool of pools) {
    const btsSide = pool.asset_a === "1.3.0" ? "a" : pool.asset_b === "1.3.0" ? "b" : null
    if (!btsSide) continue
    const other = btsSide === "a" ? pool.asset_b : pool.asset_a
    const btsAmount = toFloat(btsSide === "a" ? pool.balance_a : pool.balance_b, 5)
    const otherAmount = toFloat(btsSide === "a" ? pool.balance_b : pool.balance_a, precision(other))
    // Very shallow BTS pools give unreliable prices.
    if (!(btsAmount >= 1000) || !(otherAmount > 0)) continue
    const known = btsPerAsset.get(other)
    if (!known || btsAmount > known.depth) btsPerAsset.set(other, { price: btsAmount / otherAmount, depth: btsAmount })
  }
  const out = new Map<string, number | null>()
  for (const pool of pools) {
    const direct = poolTvlBts(pool)
    if (direct != null) {
      out.set(pool.id, direct)
      continue
    }
    const a = btsPerAsset.get(pool.asset_a)
    const b = btsPerAsset.get(pool.asset_b)
    const valueA = a ? toFloat(pool.balance_a, precision(pool.asset_a)) * a.price : null
    const valueB = b ? toFloat(pool.balance_b, precision(pool.asset_b)) * b.price : null
    out.set(pool.id, valueA != null && valueB != null ? valueA + valueB : valueA != null ? valueA * 2 : valueB != null ? valueB * 2 : null)
  }
  return out
}

/** Resolve the assets involved, then estimate every pool's TVL (see poolTvlTable). */
export async function estimatePoolTvls(pools: Pool[]): Promise<Map<string, number | null>> {
  await resolveAssets(pools.flatMap((pool) => [pool.asset_a, pool.asset_b])).catch(() => undefined)
  return poolTvlTable(pools, (id) => peekAsset(id)?.precision ?? 5)
}

export function poolPrice(pool: Pool, precA: number, precB: number): number | null {
  const a = toFloat(pool.balance_a, precA)
  const b = toFloat(pool.balance_b, precB)
  if (!a || !b) return null
  return a / b
}

export type DefiStats = {
  pools: number
  tvlBts: number
  pricedPools: number
  offers: number
  enabledOffers: number
  deals: number
  funds: number
  tickets: number
  lockedBts: number
  votingPower: number
  byLock: Array<{ type: string; count: number; amount: number; power: number }>
}

/* Home page cards: each reads only what it shows, so the quick ones do not wait for the slow ones. */

export async function fetchPoolCard(): Promise<{ pools: number; tvlBts: number }> {
  const pools = await fetchAllPools()
  const tvls = await estimatePoolTvls(pools)
  return { pools: pools.length, tvlBts: [...tvls.values()].reduce<number>((sum, value) => sum + (value ?? 0), 0) }
}

export async function fetchLendingCard(): Promise<{ deals: number; enabledOffers: number }> {
  const [offers, deals] = await Promise.all([fetchAllOffers(), fetchAllDeals()])
  return { deals: deals.length, enabledOffers: offers.filter((offer) => offer.enabled).length }
}

export async function fetchFlashCard(): Promise<{ funds: number }> {
  return { funds: (await fetchAllFunds()).length }
}

export async function fetchLockCard(): Promise<{ lockedBts: number; votingPower: number }> {
  const tickets = await fetchAllTickets()
  let lockedBts = 0
  let votingPower = 0
  for (const ticket of tickets) {
    if (ticket.amount?.asset_id === "1.3.0") lockedBts += toFloat(ticket.amount.amount, 5)
    votingPower += toFloat(ticket.value, 5)
  }
  return { lockedBts, votingPower }
}

export async function fetchDefiStats(): Promise<DefiStats> {
  const [pools, offers, deals, funds, tickets] = await Promise.all([
    fetchAllPools(),
    fetchAllOffers(),
    fetchAllDeals(),
    fetchAllFunds(),
    fetchAllTickets(),
  ])
  const byType = new Map<string, { count: number; amount: number; power: number }>()
  let lockedBts = 0
  let votingPower = 0
  for (const ticket of tickets) {
    const asset = ticket.amount?.asset_id
    const amount = asset === "1.3.0" ? toFloat(ticket.amount.amount, 5) : 0
    const power = toFloat(ticket.value, 5)
    lockedBts += amount
    votingPower += power
    const row = byType.get(ticket.current_type) ?? { count: 0, amount: 0, power: 0 }
    row.count += 1
    row.amount += amount
    row.power += power
    byType.set(ticket.current_type, row)
  }
  const tvls = await estimatePoolTvls(pools)
  const tvlBts = [...tvls.values()].reduce<number>((sum, value) => sum + (value ?? 0), 0)
  return {
    pools: pools.length,
    tvlBts,
    pricedPools: [...tvls.values()].filter((value) => value != null).length,
    offers: offers.length,
    enabledOffers: offers.filter((offer) => offer.enabled).length,
    deals: deals.length,
    funds: funds.length,
    tickets: tickets.length,
    lockedBts,
    votingPower,
    byLock: [...byType.entries()]
      .map(([type, row]) => ({ type, ...row }))
      .sort((a, b) => b.amount - a.amount),
  }
}

export async function fetchPool(id: string): Promise<Pool | null> {
  const rows = await db<Array<Pool | null>>("get_objects", [[id]])
  const pool = rows?.[0]
  if (!pool?.asset_a) return null
  await resolveAssets([pool.asset_a, pool.asset_b, pool.share_asset])
  return pool
}

export async function fetchOffer(id: string): Promise<CreditOffer | null> {
  const rows = await db<Array<CreditOffer | null>>("get_objects", [[id]])
  const offer = rows?.[0]
  if (!offer?.owner_account) return null
  const collateral = (offer.acceptable_collateral ?? []).map((row) => row[0])
  await Promise.all([
    resolveAccounts([offer.owner_account, ...borrowerIds(offer)]),
    resolveAssets([offer.asset_type, ...collateral]),
  ])
  return offer
}

export function borrowerIds(offer: CreditOffer): string[] {
  return (offer.acceptable_borrowers ?? [])
    .map((row) => (Array.isArray(row) ? row[0] : row))
    .filter((id): id is string => typeof id === "string")
}

export async function fetchDealsForOffer(offerId: string): Promise<CreditDeal[]> {
  const rows = await db<CreditDeal[]>("get_credit_deals_by_offer_id", [offerId])
  const deals = rows ?? []
  await Promise.all([
    resolveAccounts(deals.flatMap((deal) => [deal.borrower, deal.offer_owner])),
    resolveAssets(deals.flatMap((deal) => [deal.debt_asset, deal.collateral_asset])),
  ])
  return deals
}

export async function fetchDeal(id: string): Promise<CreditDeal | null> {
  const rows = await db<Array<CreditDeal | null>>("get_objects", [[id]])
  const deal = rows?.[0]
  if (!deal?.borrower) return null
  await Promise.all([
    resolveAccounts([deal.borrower, deal.offer_owner]),
    resolveAssets([deal.debt_asset, deal.collateral_asset]),
  ])
  return deal
}

export async function fetchFund(id: string): Promise<SametFund | null> {
  const rows = await db<Array<SametFund | null>>("get_objects", [[id]])
  const fund = rows?.[0]
  if (!fund?.owner_account) return null
  await Promise.all([resolveAccounts([fund.owner_account]), resolveAssets([fund.asset_type])])
  return fund
}

export async function fetchTicket(id: string): Promise<Ticket | null> {
  const rows = await db<Array<Ticket | null>>("get_objects", [[id]])
  const ticket = rows?.[0]
  if (!ticket?.account) return null
  await Promise.all([resolveAccounts([ticket.account]), resolveAssets([ticket.amount?.asset_id])])
  return ticket
}

export async function fetchPoolHistory(id: string, limit = 30): Promise<PoolEvent[]> {
  const now = new Date().toISOString().slice(0, 19)
  const rows = await hist<Array<Record<string, unknown>>>("get_liquidity_pool_history", [id, now, "2019-01-01T00:00:00", limit])
  if (!Array.isArray(rows)) return []
  const events = rows.map((row) => {
    const wrapped = row.op as { op?: [number, Record<string, unknown>]; result?: [number, unknown] } | undefined
    return {
      id: String(row.id ?? ""),
      time: String(row.time ?? ""),
      opType: Number(row.op_type ?? wrapped?.op?.[0] ?? -1),
      body: wrapped?.op?.[1] ?? {},
      result: wrapped?.result?.[1],
      resultWhich: Number(wrapped?.result?.[0] ?? 0),
    }
  })
  const accounts = new Set<string>()
  const assets = new Set<string>()
  for (const event of events) {
    const received = (event.result as { received?: unknown } | undefined)?.received
    if (Array.isArray(received)) for (const item of received as Amount[]) if (item?.asset_id) assets.add(item.asset_id)
    for (const value of Object.values(event.body)) {
      if (typeof value === "string" && /^1\.2\.\d+$/.test(value)) accounts.add(value)
      const amount = value as Amount
      if (amount && typeof amount === "object" && typeof amount.asset_id === "string") assets.add(amount.asset_id)
    }
  }
  await Promise.all([resolveAccounts([...accounts]), resolveAssets([...assets])])
  return events
}

export type PoolHistoryKind = "all" | "swap" | "deposit" | "withdraw"

/** Operation types per pool activity filter. "all" also covers pool create (59), delete (60) and update (75). */
export const POOL_HISTORY_TYPES: Record<PoolHistoryKind, number[]> = {
  all: [59, 60, 61, 62, 63, 75],
  swap: [63],
  deposit: [61],
  withdraw: [62],
}

export type PoolHistoryPage = {
  events: PoolEvent[]
  /** Total matching operations, or null when unknown (node fallback that stopped early). */
  total: number | null
  hasNext: boolean
  source: "es" | "node"
}

function poolEventFromHistoryRow(row: Record<string, unknown>): PoolEvent {
  const wrapped = row.op as { op?: [number, Record<string, unknown>]; result?: [number, unknown]; block_num?: number; trx_in_block?: number } | undefined
  return {
    id: String(row.id ?? ""),
    time: String(row.time ?? ""),
    opType: Number(row.op_type ?? wrapped?.op?.[0] ?? -1),
    body: wrapped?.op?.[1] ?? {},
    result: wrapped?.result?.[1],
    resultWhich: Number(wrapped?.result?.[0] ?? 0),
    blockNum: Number(wrapped?.block_num ?? 0),
    trxInBlock: Number(wrapped?.trx_in_block ?? 0),
    nodeTx: true,
  }
}

/** get_liquidity_pool_history has the block and transaction index but no transaction id; compute the ids from the node. */
async function fillPoolEventTxIds(events: PoolEvent[]): Promise<void> {
  const missing = events.filter((event) => !event.trxId && (event.blockNum ?? 0) > 0)
  if (!missing.length) return
  try {
    const ids = await resolveTxIdsForLocations(missing.map((event) => ({ blockNum: event.blockNum ?? 0, trxInBlock: event.trxInBlock ?? 0 })))
    for (const event of missing) {
      const id = ids.get(locKey(event.blockNum ?? 0, event.trxInBlock ?? 0))
      if (id) event.trxId = id
    }
  } catch {
    /* rows still show, without a transaction link */
  }
}

async function fetchPoolHistoryFromEs(id: string, page: number, pageSize: number, kind: PoolHistoryKind): Promise<PoolHistoryPage> {
  const should: Record<string, unknown>[] = [{ term: { "operation_history.op_object.pool": id } }]
  // liquidity_pool_create names the new pool only in its result.
  if (kind === "all") should.push({ term: { "operation_history.operation_result_object.data_object.new_objects": id } })
  const data = await esSearchDeep<Record<string, unknown>>(allOpIndexes(), {
    size: pageSize,
    track_total_hits: true,
    sort: [{ operation_id_num: "desc" }],
    collapse: { field: "operation_id_num" },
    query: {
      bool: {
        filter: [
          { terms: { operation_type: POOL_HISTORY_TYPES[kind] } },
          { bool: { should, minimum_should_match: 1 } },
        ],
      },
    },
  }, (page - 1) * pageSize)
  const ops = dedupeOps((data.hits?.hits ?? []).map((hit, index) => toOpView(hit._source ?? {}, index)))
  await hydrateOps(ops)
  const events: PoolEvent[] = ops.map((op) => ({
    id: op.opId || op.key,
    time: op.time,
    opType: op.type,
    body: op.body,
    result: op.result?.data,
    resultWhich: op.result?.which ?? 0,
    trxId: op.trxId || undefined,
    blockNum: op.blockNum,
    trxInBlock: op.trxInBlock,
  }))
  await fillPoolEventTxIds(events)
  const total = esTotal(data).value
  return { events, total, hasNext: page * pageSize < total, source: "es" }
}

const NODE_POOL_HISTORY_BATCH = 100
const NODE_POOL_HISTORY_MAX_BATCHES = 30

/**
 * Node fallback through get_liquidity_pool_history, which has no type filter: walk back in time,
 * keep the operations of the requested type, and page through what was read.
 */
async function fetchPoolHistoryFromNode(id: string, page: number, pageSize: number, kind: PoolHistoryKind): Promise<PoolHistoryPage> {
  const types = new Set(POOL_HISTORY_TYPES[kind])
  const need = page * pageSize + 1
  const seen = new Set<string>()
  const matched: PoolEvent[] = []
  let stop = new Date().toISOString().slice(0, 19)
  let exhausted = false
  for (let batch = 0; batch < NODE_POOL_HISTORY_MAX_BATCHES && matched.length < need; batch += 1) {
    const rows = await hist<Array<Record<string, unknown>>>("get_liquidity_pool_history", [id, stop, "2019-01-01T00:00:00", NODE_POOL_HISTORY_BATCH])
    if (!Array.isArray(rows) || !rows.length) { exhausted = true; break }
    let fresh = 0
    for (const row of rows) {
      const key = String(row.id ?? "")
      if (seen.has(key)) continue
      seen.add(key)
      fresh += 1
      const event = poolEventFromHistoryRow(row)
      if (types.has(event.opType)) matched.push(event)
    }
    if (rows.length < NODE_POOL_HISTORY_BATCH) { exhausted = true; break }
    const last = String(rows[rows.length - 1]?.time ?? "")
    if (!fresh || !last) break
    if (last === stop) {
      // More than one batch shares this second; step back one second.
      stop = new Date(parseChainTime(last) - 1000).toISOString().slice(0, 19)
    } else stop = last
  }
  const events = matched.slice((page - 1) * pageSize, page * pageSize)
  const accounts = new Set<string>()
  const assets = new Set<string>()
  for (const event of events) {
    const received = (event.result as { received?: unknown } | undefined)?.received
    if (Array.isArray(received)) for (const item of received as Amount[]) if (item?.asset_id) assets.add(item.asset_id)
    for (const value of Object.values(event.body)) {
      if (typeof value === "string" && /^1\.2\.\d+$/.test(value)) accounts.add(value)
      const amount = value as Amount
      if (amount && typeof amount === "object" && typeof amount.asset_id === "string") assets.add(amount.asset_id)
    }
  }
  await Promise.all([resolveAccounts([...accounts]), resolveAssets([...assets]), fillPoolEventTxIds(events)])
  return {
    events,
    total: exhausted ? matched.length : null,
    hasNext: matched.length > page * pageSize,
    source: "node",
  }
}

/** One page of a pool's activity, filtered by type in the query itself (operation index), with a node fallback. */
export async function fetchPoolHistoryPage(id: string, page: number, pageSize: number, kind: PoolHistoryKind): Promise<PoolHistoryPage> {
  if (networkHasEs()) {
    try {
      return await fetchPoolHistoryFromEs(id, page, pageSize, kind)
    } catch {
      // Fall through to the node history API.
    }
  }
  return fetchPoolHistoryFromNode(id, page, pageSize, kind)
}

export type RecentOpsPage = {
  rows: OpView[]
  total: number
  hasNext?: boolean
  groupCount?: number
}

/**
 * One page of the newest operations of the given types (for example the pool operations listed on the pools page),
 * newest first, over the whole operation index. Grouped by transaction so each page shows `pageSize` visible rows.
 */
export async function fetchRecentOpsPage(types: number[], page: number, pageSize: number): Promise<RecentOpsPage> {
  if (!networkHasEs()) return { rows: [], total: 0, hasNext: false, groupCount: 0 }
  const query = { terms: { operation_type: types } }
  const src = ["block_data", "operation_type", "operation_id_num", "operation_history", "account_history"]
  const fetchChunk = async (cursor: number | null, size: number) => {
    const q = cursor != null ? { bool: { filter: [query, { range: { operation_id_num: { lt: cursor } } }] } } : query
    const data = await esSearch<Parameters<typeof toOpView>[0]>(allOpIndexes(), {
      size,
      track_total_hits: false,
      sort: [{ operation_id_num: "desc" }],
      query: q,
      collapse: { field: "operation_id_num" },
      _source: src,
    })
    const hits = data.hits?.hits ?? []
    return {
      rows: dedupeOps(hits.map((hit, index) => toOpView(hit._source ?? {}, index))),
      done: hits.length < size,
    }
  }
  const cacheKey = `${currentNetwork()}|recent-ops|${types.join(",")}|p${pageSize}`
  const [count, grouped] = await Promise.all([
    esSearch<unknown>(allOpIndexes(), {
      size: 0,
      track_total_hits: false,
      query,
      aggs: { ops: { cardinality: { field: "operation_id_num", precision_threshold: 40000 } } },
    }),
    collectGroupedPageAt({
      cacheKey,
      page,
      pageSize,
      fetchChunk,
      deepJump: async (targetPage, limit) => {
        const offset = (targetPage - 1) * limit
        const fetchFrom = Math.max(0, offset - 1)
        const rawSize = Math.min(500, Math.max(limit * 4, 150)) + (offset > 0 ? 1 : 0)
        const data = await searchCollapsedByIdDeep<Parameters<typeof toOpView>[0]>(
          { size: rawSize, track_total_hits: false, query, _source: src },
          fetchFrom,
        )
        const raw = dedupeOps((data.hits?.hits ?? []).map((hit, index) => toOpView(hit._source ?? {}, index)))
        const prev = offset > 0 ? raw[0] : undefined
        const seed = skipLeadingPartialTx(offset > 0 ? raw.slice(1) : raw, prev)
        const lastRaw = raw[raw.length - 1]
        const res = await collectGroupedOps(limit, fetchChunk, lastRaw && lastRaw.opNum > 0 ? lastRaw.opNum : null, seed)
        return { rows: res.rows, groupCount: res.groupCount, hasNext: res.hasNext, nextCursor: res.nextCursor }
      },
    }),
  ])
  await hydrateOps(grouped.rows)
  const distinct = Number((count.aggregations as { ops?: { value?: number } } | undefined)?.ops?.value ?? 0)
  const offset = (Math.max(1, page) - 1) * pageSize
  // Cardinality is approximate for very large sets; never report fewer rows than this page already shows.
  const total = Math.max(distinct, offset + grouped.groupCount)
  return { rows: grouped.rows, total, hasNext: grouped.hasNext, groupCount: grouped.groupCount }
}

export type RecentOpFilter = {
  /** Object id such as 1.3.0. */
  assetId?: string
  /** SameT fund ids that currently hold this asset, used for delete/update ops that only store fund_id. */
  fundIds?: string[]
}

export async function fetchRecentOps(types: number[], limit = 12, filter?: RecentOpFilter): Promise<OpView[]> {
  const end = new Date()
  const start = new Date(end.getTime() - 120 * 86400000)
  const assetClauses: Record<string, unknown>[] = []
  if (filter?.assetId) {
    const id = filter.assetId
    assetClauses.push(
      { term: { "operation_history.op_object.asset_type.keyword": id } },
      { term: { "operation_history.op_object.borrow_amount.asset_id.keyword": id } },
      { term: { "operation_history.op_object.repay_amount.asset_id.keyword": id } },
    )
    if (filter.fundIds?.length) {
      assetClauses.push({ terms: { "operation_history.op_object.fund_id.keyword": filter.fundIds } })
    }
  }
  const baseFilter: Record<string, unknown>[] = [{ terms: { operation_type: types } }]
  if (assetClauses.length) baseFilter.push({ bool: { should: assetClauses, minimum_should_match: 1 } })
  const tiers = [monthIndexes(start, end), allOpIndexes()]
  let tier = 0
  const res = await collectGroupedOps(limit, async (cursor, size) => {
    while (tier < tiers.length) {
      const index = tiers[tier]!
      const filter = cursor != null ? [...baseFilter, { range: { operation_id_num: { lt: cursor } } }] : baseFilter
      const data = await esSearch<Parameters<typeof toOpView>[0]>(index, {
        size,
        track_total_hits: false,
        sort: [{ operation_id_num: "desc" }],
        query: { bool: { filter } },
        collapse: { field: "operation_id_num" },
        _source: ["block_data", "operation_type", "operation_id_num", "operation_history", "account_history"],
      })
      const hits = data.hits?.hits ?? []
      const rows = dedupeOps(hits.map((hit, index) => toOpView(hit._source ?? {}, index)))
      if (hits.length < size) tier += 1
      if (rows.length) return { rows, done: tier >= tiers.length }
    }
    return { rows: [], done: true }
  })
  await hydrateOps(res.rows)
  return res.rows
}

export const SAMET_OP_TYPES = [64, 65, 66, 67, 68]

export type SametOpsPage = {
  rows: OpView[]
  /** Distinct operations matching the asset and type filters, over the full indexed history. */
  total: number
  /** Distinct operations per operation type for the asset filter alone. */
  byType: Record<number, number>
  hasNext?: boolean
  groupCount?: number
}

/**
 * SameT fund ids that ever held this asset: the funds that still exist plus every fund created for it.
 * Update and delete operations only store fund_id, so the filter needs the ids to find them.
 */
export async function fetchSametFundIdsForAsset(assetId: string, liveFundIds: string[] = []): Promise<string[]> {
  const ids = new Set(liveFundIds)
  try {
    const data = await esSearch<{ operation_history?: { operation_result_object?: { data_string?: string } } }>(allOpIndexes(), {
      size: 1000,
      track_total_hits: false,
      query: { bool: { filter: [{ term: { operation_type: 64 } }, { term: { "operation_history.op_object.asset_type.keyword": assetId } }] } },
      _source: ["operation_history.operation_result_object"],
    })
    for (const hit of data.hits?.hits ?? []) {
      const id = hit._source?.operation_history?.operation_result_object?.data_string
      if (id && /^1\.20\.\d+$/.test(id)) ids.add(id)
    }
  } catch {
    /* keep the live funds */
  }
  return [...ids]
}

/**
 * One page of SameT (flash loan fund) operations over the whole operation index, newest first.
 * Types: 64 create fund, 65 update fund, 66 delete fund, 67 borrow, 68 repay.
 */
export async function fetchSametOpsPage(
  page: number,
  pageSize: number,
  options: { types?: number[]; assetId?: string; fundIds?: string[] } = {},
): Promise<SametOpsPage> {
  const types = options.types?.length ? options.types : SAMET_OP_TYPES
  const clauses: Record<string, unknown>[] = []
  if (options.assetId) {
    const id = options.assetId
    clauses.push(
      { term: { "operation_history.op_object.asset_type.keyword": id } },
      { term: { "operation_history.op_object.borrow_amount.asset_id.keyword": id } },
      { term: { "operation_history.op_object.repay_amount.asset_id.keyword": id } },
    )
    if (options.fundIds?.length) clauses.push({ terms: { "operation_history.op_object.fund_id.keyword": options.fundIds } })
  }
  const base = { terms: { operation_type: SAMET_OP_TYPES } }
  const scope = clauses.length ? { bool: { filter: [base, { bool: { should: clauses, minimum_should_match: 1 } }] } } : base
  const subset = types.length !== SAMET_OP_TYPES.length
  const srcFields = ["block_data", "operation_type", "operation_id_num", "operation_history", "account_history"]
  const rowFilter: Record<string, unknown>[] = [scope, ...(subset ? [{ terms: { operation_type: types } }] : [])]
  const fetchChunk = async (cursor: number | null, size: number) => {
    const filter = cursor != null ? [...rowFilter, { range: { operation_id_num: { lt: cursor } } }] : rowFilter
    const data = await esSearch<Parameters<typeof toOpView>[0]>(allOpIndexes(), {
      size,
      track_total_hits: false,
      sort: [{ operation_id_num: "desc" }],
      query: { bool: { filter } },
      collapse: { field: "operation_id_num" },
      _source: srcFields,
    })
    const hits = data.hits?.hits ?? []
    return {
      rows: dedupeOps(hits.map((hit, index) => toOpView(hit._source ?? {}, index))),
      done: hits.length < size,
    }
  }
  const cacheKey = `${currentNetwork()}|samet|${options.assetId ?? "all"}|${types.join(",")}|p${pageSize}`
  const [aggRes, grouped] = await Promise.all([
    esSearch<never>(allOpIndexes(), {
      size: 0,
      track_total_hits: false,
      query: scope,
      aggs: {
        kinds: { terms: { field: "operation_type", size: 10 }, aggs: { ops: { cardinality: { field: "operation_id_num", precision_threshold: 40000 } } } },
      },
    }),
    collectGroupedPageAt({
      cacheKey,
      page,
      pageSize,
      fetchChunk,
      deepJump: async (targetPage, limit) => {
        const offset = (targetPage - 1) * limit
        const fetchFrom = Math.max(0, offset - 1)
        const rawSize = Math.min(500, Math.max(limit * 4, 150)) + (offset > 0 ? 1 : 0)
        const data = await searchCollapsedByIdDeep<Parameters<typeof toOpView>[0]>(
          { size: rawSize, track_total_hits: false, query: { bool: { filter: rowFilter } }, _source: srcFields },
          fetchFrom,
        )
        const raw = dedupeOps((data.hits?.hits ?? []).map((hit, index) => toOpView(hit._source ?? {}, index)))
        const prev = offset > 0 ? raw[0] : undefined
        const seed = skipLeadingPartialTx(offset > 0 ? raw.slice(1) : raw, prev)
        const lastRaw = raw[raw.length - 1]
        const res = await collectGroupedOps(limit, fetchChunk, lastRaw && lastRaw.opNum > 0 ? lastRaw.opNum : null, seed)
        return { rows: res.rows, groupCount: res.groupCount, hasNext: res.hasNext, nextCursor: res.nextCursor }
      },
    }),
  ])
  const aggs = aggRes.aggregations as { kinds?: { buckets?: Array<{ key: number; ops?: { value?: number } }> } } | undefined
  const byType: Record<number, number> = {}
  for (const bucket of aggs?.kinds?.buckets ?? []) byType[Number(bucket.key)] = bucket.ops?.value ?? 0
  await hydrateOps(grouped.rows)
  const total = types.reduce((sum, type) => sum + (byType[type] ?? 0), 0)
  return { rows: grouped.rows, total, byType, hasNext: grouped.hasNext, groupCount: grouped.groupCount }
}

export const LENDING_OP_TYPES = [69, 70, 71, 72, 73, 74]

export type LendingOpsPage = {
  rows: OpView[]
  /** Distinct operations matching the type filter, over the full indexed history. */
  total: number
  /** Distinct operations per operation type, over the full indexed history. */
  byType: Record<number, number>
  hasNext?: boolean
  groupCount?: number
}

const LENDING_COUNT_TTL_MS = 60_000
let lendingCountCache: { at: number; network: string; promise: Promise<Record<number, number>> } | null = null

/**
 * Exact number of distinct operations per lending operation type.
 * Cardinality aggregations are approximate for the larger types, so this walks composite
 * buckets of (operation_type, operation_id_num); each bucket is one distinct operation.
 */
function countLendingOpsByType(): Promise<Record<number, number>> {
  const network = currentNetwork()
  if (lendingCountCache && lendingCountCache.network === network && Date.now() - lendingCountCache.at < LENDING_COUNT_TTL_MS) {
    return lendingCountCache.promise
  }
  const promise = (async () => {
    const byType: Record<number, number> = {}
    for (const type of LENDING_OP_TYPES) byType[type] = 0
    let after: Record<string, unknown> | undefined
    for (;;) {
      const data = await esSearch<unknown>(allOpIndexes(), {
        size: 0,
        track_total_hits: false,
        query: { terms: { operation_type: LENDING_OP_TYPES } },
        aggs: {
          pairs: {
            composite: {
              size: 10000,
              sources: [{ t: { terms: { field: "operation_type" } } }, { id: { terms: { field: "operation_id_num" } } }],
              ...(after ? { after } : {}),
            },
          },
        },
      })
      const pairs = (data.aggregations as { pairs?: { buckets?: Array<{ key: { t: number; id: number } }>; after_key?: Record<string, unknown> } } | undefined)?.pairs
      const buckets = pairs?.buckets ?? []
      for (const bucket of buckets) {
        const type = Number(bucket.key.t)
        byType[type] = (byType[type] ?? 0) + 1
      }
      if (buckets.length < 10000 || !pairs?.after_key) break
      after = pairs.after_key
    }
    return byType
  })()
  lendingCountCache = { at: Date.now(), network, promise }
  promise.catch(() => {
    if (lendingCountCache?.promise === promise) lendingCountCache = null
  })
  return promise
}

/**
 * One page of collapsed operations sorted by operation_id_num descending, past the 10,000 window if needed.
 * esSearchDeep cannot be used here: Elasticsearch rejects collapse together with search_after unless the
 * search is sorted on the collapse field alone. Operation ids grow with time, so this order is newest first.
 */
async function searchCollapsedByIdDeep<T>(
  body: Record<string, unknown> & { size: number; query: unknown },
  offset: number,
): Promise<EsResponse<T>> {
  const sorted = { ...body, sort: [{ operation_id_num: "desc" }], collapse: { field: "operation_id_num" } }
  if (offset + body.size <= MAX_RESULT_WINDOW) return esSearch<T>(allOpIndexes(), { ...sorted, from: offset })
  let after: unknown[] | null = null
  let remaining = offset
  while (remaining > 0) {
    const chunk = Math.min(remaining, MAX_RESULT_WINDOW)
    const keys: EsResponse<never> = await esSearch<never>(
      allOpIndexes(),
      {
        size: chunk,
        sort: sorted.sort,
        collapse: sorted.collapse,
        query: body.query,
        _source: false,
        track_total_hits: false,
        ...(after ? { search_after: after } : {}),
      },
      "&filter_path=hits.hits.sort",
    )
    const hits: EsHit<never>[] = keys.hits?.hits ?? []
    if (!hits.length) break
    after = hits[hits.length - 1].sort ?? null
    remaining -= hits.length
    if (hits.length < chunk || !after) break
  }
  if (remaining > 0) return { hits: { hits: [] } }
  return esSearch<T>(allOpIndexes(), { ...sorted, search_after: after })
}

/**
 * One page of credit offer / credit deal operations over the whole operation index, newest first.
 * Types: 69 create offer, 70 delete offer, 71 update offer, 72 accept offer, 73 repay deal, 74 deal expired.
 */
export async function fetchLendingOpsPage(page: number, pageSize: number, options: { types?: number[] } = {}): Promise<LendingOpsPage> {
  const types = options.types?.length ? options.types.filter((type) => LENDING_OP_TYPES.includes(type)) : LENDING_OP_TYPES
  const selected = types.length ? types : LENDING_OP_TYPES
  const query = { terms: { operation_type: selected } }
  const srcFields = ["block_data", "operation_type", "operation_id_num", "operation_history", "account_history"]
  const fetchChunk = async (cursor: number | null, size: number) => {
    const q = cursor != null ? { bool: { filter: [query, { range: { operation_id_num: { lt: cursor } } }] } } : query
    const data = await esSearch<Parameters<typeof toOpView>[0]>(allOpIndexes(), {
      size,
      track_total_hits: false,
      sort: [{ operation_id_num: "desc" }],
      query: q,
      collapse: { field: "operation_id_num" },
      _source: srcFields,
    })
    const hits = data.hits?.hits ?? []
    return {
      rows: dedupeOps(hits.map((hit, index) => toOpView(hit._source ?? {}, index))),
      done: hits.length < size,
    }
  }
  const cacheKey = `${currentNetwork()}|lending|${selected.join(",")}|p${pageSize}`
  const [byType, grouped] = await Promise.all([
    countLendingOpsByType(),
    collectGroupedPageAt({
      cacheKey,
      page,
      pageSize,
      fetchChunk,
      deepJump: async (targetPage, limit) => {
        const offset = (targetPage - 1) * limit
        const fetchFrom = Math.max(0, offset - 1)
        const rawSize = Math.min(500, Math.max(limit * 4, 150)) + (offset > 0 ? 1 : 0)
        const data = await searchCollapsedByIdDeep<Parameters<typeof toOpView>[0]>(
          { size: rawSize, track_total_hits: false, query, _source: srcFields },
          fetchFrom,
        )
        const raw = dedupeOps((data.hits?.hits ?? []).map((hit, index) => toOpView(hit._source ?? {}, index)))
        const prev = offset > 0 ? raw[0] : undefined
        const seed = skipLeadingPartialTx(offset > 0 ? raw.slice(1) : raw, prev)
        const lastRaw = raw[raw.length - 1]
        const res = await collectGroupedOps(limit, fetchChunk, lastRaw && lastRaw.opNum > 0 ? lastRaw.opNum : null, seed)
        return { rows: res.rows, groupCount: res.groupCount, hasNext: res.hasNext, nextCursor: res.nextCursor }
      },
    }),
  ])
  await hydrateOps(grouped.rows)
  const total = selected.reduce((sum, type) => sum + (byType[type] ?? 0), 0)
  return { rows: grouped.rows, total, byType, hasNext: grouped.hasNext, groupCount: grouped.groupCount }
}

export async function countPoolSwaps(poolId: string): Promise<number | null> {
  try {
    const end = new Date()
    const start = new Date(end.getTime() - 7 * 86400000)
    const data = await esSearch(monthIndexes(start, end), {
      size: 0,
      track_total_hits: true,
      query: {
        bool: {
          filter: [
            { term: { operation_type: 63 } },
            { term: { "operation_history.op_object.pool": poolId } },
            { range: { "block_data.block_time": { gte: start.toISOString() } } },
          ],
        },
      },
    })
    return esTotal(data).value
  } catch {
    return null
  }
}

export async function fetchAccountPools(account: string) {
  const rows = await db<Pool[]>("get_liquidity_pools_by_owner", [account])
  await resolveAssets((rows ?? []).flatMap((pool) => [pool.asset_a, pool.asset_b, pool.share_asset]))
  return rows ?? []
}

export async function fetchAccountOffers(account: string) {
  const rows = await db<CreditOffer[]>("get_credit_offers_by_owner", [account])
  await Promise.all([
    resolveAccounts((rows ?? []).map((row) => row.owner_account)),
    resolveAssets((rows ?? []).map((row) => row.asset_type)),
  ])
  return rows ?? []
}

export async function fetchAccountDeals(account: string) {
  const [borrowed, lent] = await Promise.all([
    db<CreditDeal[]>("get_credit_deals_by_borrower", [account]).catch(() => [] as CreditDeal[]),
    db<CreditDeal[]>("get_credit_deals_by_offer_owner", [account]).catch(() => [] as CreditDeal[]),
  ])
  const map = new Map<string, CreditDeal & { role: string }>()
  for (const deal of borrowed ?? []) map.set(deal.id, { ...deal, role: "Borrower" })
  for (const deal of lent ?? []) {
    const existing = map.get(deal.id)
    map.set(deal.id, { ...deal, role: existing ? "Borrower and lender" : "Lender" })
  }
  const rows = [...map.values()]
  await Promise.all([
    resolveAccounts(rows.flatMap((row) => [row.borrower, row.offer_owner])),
    resolveAssets(rows.flatMap((row) => [row.debt_asset, row.collateral_asset])),
  ])
  return rows
}

export async function fetchAccountFunds(account: string) {
  const rows = await db<SametFund[]>("get_samet_funds_by_owner", [account])
  await Promise.all([
    resolveAccounts((rows ?? []).map((row) => row.owner_account)),
    resolveAssets((rows ?? []).map((row) => row.asset_type)),
  ])
  return rows ?? []
}

export async function fetchAccountTickets(account: string) {
  const rows = await db<Ticket[]>("get_tickets_by_account", [account])
  await Promise.all([
    resolveAccounts((rows ?? []).map((row) => row.account)),
    resolveAssets((rows ?? []).map((row) => row.amount?.asset_id)),
  ])
  return rows ?? []
}

export type Htlc = {
  id: string
  transfer?: { from?: string; to?: string; amount?: string | number; asset_id?: string }
  conditions?: {
    hash_lock?: { preimage_hash?: [number, string]; preimage_size?: number }
    time_lock?: { expiration?: string }
  }
}

export type WithdrawPermission = {
  id: string
  withdraw_from_account?: string
  authorized_account?: string
  withdrawal_limit?: Amount
  withdrawal_period_sec?: number
  period_start_time?: string
  expiration?: string
  claimed_this_period?: string | number
}

function mergeById<T extends { id: string }>(...lists: Array<T[] | null | undefined>): T[] {
  const seen = new Map<string, T>()
  for (const list of lists) for (const row of list ?? []) seen.set(row.id, row)
  return [...seen.values()].sort((a, b) => Number(a.id.split(".")[2]) - Number(b.id.split(".")[2]))
}

export async function fetchAccountHtlcs(account: string): Promise<Htlc[]> {
  const [from, to] = await Promise.all([
    db<Htlc[]>("get_htlc_by_from", [account, "1.16.0", 100]),
    db<Htlc[]>("get_htlc_by_to", [account, "1.16.0", 100]),
  ])
  const rows = mergeById(from, to)
  await Promise.all([
    resolveAccounts(rows.flatMap((row) => [row.transfer?.from, row.transfer?.to])),
    resolveAssets(rows.map((row) => row.transfer?.asset_id)),
  ])
  return rows
}

export async function fetchAccountWithdrawPermissions(account: string): Promise<WithdrawPermission[]> {
  const [giver, recipient] = await Promise.all([
    db<WithdrawPermission[]>("get_withdraw_permissions_by_giver", [account, "1.12.0", 100]),
    db<WithdrawPermission[]>("get_withdraw_permissions_by_recipient", [account, "1.12.0", 100]),
  ])
  const rows = mergeById(giver, recipient)
  await Promise.all([
    resolveAccounts(rows.flatMap((row) => [row.withdraw_from_account, row.authorized_account])),
    resolveAssets(rows.map((row) => row.withdrawal_limit?.asset_id)),
  ])
  return rows
}

export function coreAmount(value: string | number | bigint | undefined): number {
  return toFloat(asBig(value ?? 0), 5)
}

export type PoolVolumes = {
  /** Raw 24h volume per pool and asset id: amounts sold into the pool plus amounts paid out of it. */
  byPool: Map<string, { swaps: number; raw: Map<string, number> }>
  swaps: number
}

type VolumeBucket = { key: string; s?: { value?: number } }
type PoolBucket = {
  key: string
  doc_count: number
  sold?: { buckets?: VolumeBucket[] }
  recv?: { buckets?: VolumeBucket[] }
}

/** Last 24 hours of liquidity_pool_exchange operations, grouped by pool. Null when the network has no operation index. */
export async function fetchPoolVolumes(): Promise<PoolVolumes | null> {
  if (!networkHasEs()) return null
  const end = new Date()
  const start = new Date(end.getTime() - 24 * 60 * 60 * 1000)
  const op = "operation_history.op_object"
  const result = "operation_history.operation_result_object.data_object"
  const sum = (field: string) => ({ sum: { field } })
  // Fee-payer filter keeps one document per exchange if the index ever duplicates by account.
  const data = await esSearch<never>(monthIndexes(start, end), {
    size: 0,
    track_total_hits: true,
    query: {
      bool: {
        filter: [
          { term: { operation_type: 63 } },
          { range: { "block_data.block_time": { gte: start.toISOString().slice(0, 19) } } },
          {
            script: {
              script: {
                source:
                  "doc['operation_history.fee_payer.keyword'].size()!=0 && doc['account_history.account.keyword'].size()!=0 && doc['operation_history.fee_payer.keyword'].value==doc['account_history.account.keyword'].value",
              },
            },
          },
        ],
      },
    },
    aggs: {
      pools: {
        terms: { field: `${op}.pool.keyword`, size: 2000 },
        aggs: {
          sold: { terms: { field: `${op}.amount_to_sell.asset_id.keyword`, size: 4 }, aggs: { s: sum(`${op}.amount_to_sell.amount`) } },
          recv: { terms: { field: `${result}.received.asset_id.keyword`, size: 4 }, aggs: { s: sum(`${result}.received.amount`) } },
        },
      },
    },
  })
  const buckets = ((data.aggregations as unknown as { pools?: { buckets?: PoolBucket[] } } | undefined)?.pools?.buckets) ?? []
  const byPool: PoolVolumes["byPool"] = new Map()
  for (const bucket of buckets) {
    const raw = new Map<string, number>()
    for (const row of [...(bucket.sold?.buckets ?? []), ...(bucket.recv?.buckets ?? [])]) {
      raw.set(row.key, (raw.get(row.key) ?? 0) + (row.s?.value ?? 0))
    }
    byPool.set(bucket.key, { swaps: bucket.doc_count, raw })
  }
  return { byPool, swaps: esTotal(data).value }
}

/* ---------------------------------------------------------------- per-pool volume and fee income */

export type PoolWindowStats = {
  days: number
  swaps: number
  /** Raw amounts per asset id: sold into the pool plus paid out of it (both directions, like the pool list). */
  volume: Map<string, bigint>
  /** Raw pool taker fees per asset id. They stay in the pool, so they are the liquidity providers' income. */
  fees: Map<string, bigint>
}

export type PoolDailyStats = {
  date: string
  swaps: number
  volume: Map<string, bigint>
  fees: Map<string, bigint>
}

export type PoolActivity = {
  windows: PoolWindowStats[]
  /** One row per UTC day in the history window, including empty days. */
  daily: PoolDailyStats[]
  /** Operations read; true when the cap stopped the scan before the oldest window was complete. */
  scanned: number
  capped: boolean
  since: string
}

export const POOL_ACTIVITY_WINDOWS = [1, 7, 30] as const
export const POOL_LIST_YIELD_DAYS = 7
export const POOL_DAILY_HISTORY_DAYS = 90
const POOL_ACTIVITY_CAP = 20000

/** Same fee-payer script used by the daily-fees and fees-by-type charts, so each exchange is counted once. */
const POOL_PAYER = {
  script: {
    script: {
      source:
        "doc['operation_history.fee_payer.keyword'].size()!=0 && doc['account_history.account.keyword'].size()!=0 && doc['operation_history.fee_payer.keyword'].value==doc['account_history.account.keyword'].value",
    },
  },
}

type PoolExchangeSource = {
  operation_id_num?: number
  block_data?: { block_time?: string }
  operation_history?: {
    op_object?: { amount_to_sell?: Amount }
    operation_result_object?: { data_object?: { received?: Amount[]; fees?: Amount[] } }
  }
}

function addRaw(map: Map<string, bigint>, amount: Amount | undefined) {
  if (!amount?.asset_id) return
  map.set(amount.asset_id, (map.get(amount.asset_id) ?? 0n) + asBig(amount.amount ?? 0))
}

/**
 * liquidity_pool_exchange (op 63) operations of one pool over the last 30 days, one row per operation
 * (duplicate index documents are collapsed on operation_id_num), summed into 24 h / 7 d / 30 d windows.
 * The result's `fees` list is [maker market fee, taker market fee, pool taker fee]; only the last stays in the pool.
 */
export async function fetchPoolActivity(poolId: string): Promise<PoolActivity | null> {
  if (!networkHasEs()) return null
  const end = new Date()
  const longest = Math.max(...POOL_ACTIVITY_WINDOWS, POOL_DAILY_HISTORY_DAYS)
  const start = new Date(end.getTime() - longest * 86400000)
  const windows: PoolWindowStats[] = POOL_ACTIVITY_WINDOWS.map((days) => ({ days, swaps: 0, volume: new Map(), fees: new Map() }))
  const cutoffs = POOL_ACTIVITY_WINDOWS.map((days) => end.getTime() - days * 86400000)
  const dailyMap = new Map<string, PoolDailyStats>()
  let after: unknown[] | null = null
  let scanned = 0
  let capped = false
  for (;;) {
    const data: EsResponse<PoolExchangeSource> = await esSearch<PoolExchangeSource>(monthIndexes(start, end), {
      size: 1000,
      track_total_hits: false,
      sort: [{ operation_id_num: "desc" }],
      collapse: { field: "operation_id_num" },
      query: {
        bool: {
          filter: [
            { term: { operation_type: 63 } },
            { term: { "operation_history.op_object.pool.keyword": poolId } },
            { range: { "block_data.block_time": { gte: start.toISOString().slice(0, 19) } } },
          ],
        },
      },
      _source: [
        "operation_id_num",
        "block_data.block_time",
        "operation_history.op_object.amount_to_sell",
        "operation_history.operation_result_object.data_object.received",
        "operation_history.operation_result_object.data_object.fees",
      ],
      ...(after ? { search_after: after } : {}),
    })
    const hits: EsHit<PoolExchangeSource>[] = data.hits?.hits ?? []
    for (const hit of hits) {
      const src = hit._source ?? {}
      const at = parseChainTime(src.block_data?.block_time)
      const result = src.operation_history?.operation_result_object?.data_object
      const fees = result?.fees ?? []
      const poolFee = fees.length >= 3 ? fees[fees.length - 1] : undefined
      const sold = src.operation_history?.op_object?.amount_to_sell
      const received = result?.received ?? []
      windows.forEach((window, index) => {
        if (!(at >= cutoffs[index]!)) return
        window.swaps += 1
        addRaw(window.volume, sold)
        for (const item of received) addRaw(window.volume, item)
        addRaw(window.fees, poolFee)
      })
      const date = new Date(at).toISOString().slice(0, 10)
      let day = dailyMap.get(date)
      if (!day) {
        day = { date, swaps: 0, volume: new Map(), fees: new Map() }
        dailyMap.set(date, day)
      }
      day.swaps += 1
      addRaw(day.volume, sold)
      for (const item of received) addRaw(day.volume, item)
      addRaw(day.fees, poolFee)
    }
    scanned += hits.length
    if (hits.length < 1000) break
    if (scanned >= POOL_ACTIVITY_CAP) {
      capped = true
      break
    }
    after = hits[hits.length - 1]?.sort ?? null
    if (!after) break
  }
  const daily: PoolDailyStats[] = []
  const startUtc = Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate())
  const endUtc = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate())
  for (let stamp = startUtc; stamp <= endUtc; stamp += 86400000) {
    const date = new Date(stamp).toISOString().slice(0, 10)
    daily.push(dailyMap.get(date) ?? { date, swaps: 0, volume: new Map(), fees: new Map() })
  }
  return { windows, daily, scanned, capped, since: start.toISOString().slice(0, 19) }
}

type PoolExchangeHit = PoolExchangeSource & { operation_history?: PoolExchangeSource["operation_history"] & { op_object?: { pool?: string; amount_to_sell?: Amount } } }

/**
 * Pool taker fees over a rolling window, one row per pool, for list APY.
 * Uses the fee-payer filter so each exchange is counted once, then takes the last
 * item of the result `fees` list (the pool taker fee that stays in the pool).
 */
const FEE_SLICE_MS = 6 * 3600_000
const FEE_SLICE_PARALLEL = 12
const FEE_PAGE = 3000
const FEE_CACHE_TTL_MS = 2 * 60_000
const feeWindowCache = new Map<string, { at: number; value: Promise<Map<string, PoolWindowStats> | null> }>()

export function fetchPoolFeeWindows(days = POOL_LIST_YIELD_DAYS): Promise<Map<string, PoolWindowStats> | null> {
  const hit = feeWindowCache.get(`${currentNetwork()}:${days}`)
  if (hit && Date.now() - hit.at < FEE_CACHE_TTL_MS) return hit.value
  const value = loadPoolFeeWindows(days).catch((error: unknown) => {
    feeWindowCache.delete(`${currentNetwork()}:${days}`)
    throw error
  })
  feeWindowCache.set(`${currentNetwork()}:${days}`, { at: Date.now(), value })
  return value
}

/**
 * Pool taker fees over a rolling window, one row per pool, for list APY.
 * Uses the fee-payer filter so each exchange is counted once, then takes the last
 * item of the result `fees` list (the pool taker fee that stays in the pool).
 *
 * The window is cut into 6-hour slices that are read in parallel (12 at a time), each paged with search_after.
 * Read one page after another, a week of exchanges took about 30 s; in slices it takes about 6 s.
 */
async function loadPoolFeeWindows(days: number): Promise<Map<string, PoolWindowStats> | null> {
  if (!networkHasEs()) return null
  const end = new Date()
  const start = new Date(end.getTime() - days * 86400000)
  const byPool = new Map<string, PoolWindowStats>()
  function rowOf(id: string): PoolWindowStats {
    let row = byPool.get(id)
    if (!row) {
      row = { days, swaps: 0, volume: new Map(), fees: new Map() }
      byPool.set(id, row)
    }
    return row
  }
  const slices: Array<{ from: number; to: number | null }> = []
  for (let from = start.getTime(); from < end.getTime(); from += FEE_SLICE_MS) {
    slices.push({ from, to: from + FEE_SLICE_MS < end.getTime() ? from + FEE_SLICE_MS : null })
  }
  const stamp = (ms: number) => new Date(ms).toISOString().slice(0, 19)
  const indexes = monthIndexes(start, end)
  async function scan(slice: { from: number; to: number | null }) {
    let after: unknown[] | null = null
    for (;;) {
      const data: EsResponse<PoolExchangeHit> = await esSearch<PoolExchangeHit>(indexes, {
        size: FEE_PAGE,
        track_total_hits: false,
        sort: [{ operation_id_num: "desc" }],
        query: {
          bool: {
            filter: [
              { term: { operation_type: 63 } },
              { range: { "block_data.block_time": slice.to == null ? { gte: stamp(slice.from) } : { gte: stamp(slice.from), lt: stamp(slice.to) } } },
              POOL_PAYER,
            ],
          },
        },
        _source: [
          "operation_id_num",
          "block_data.block_time",
          "operation_history.op_object.pool",
          "operation_history.op_object.amount_to_sell",
          "operation_history.operation_result_object.data_object.received",
          "operation_history.operation_result_object.data_object.fees",
        ],
        ...(after ? { search_after: after } : {}),
      })
      const hits: EsHit<PoolExchangeHit>[] = data.hits?.hits ?? []
      for (const hit of hits) {
        const src = hit._source ?? {}
        const poolId = src.operation_history?.op_object?.pool
        if (!poolId) continue
        const result = src.operation_history?.operation_result_object?.data_object
        const fees = result?.fees ?? []
        const poolFee = fees.length >= 3 ? fees[fees.length - 1] : undefined
        const row = rowOf(poolId)
        row.swaps += 1
        addRaw(row.volume, src.operation_history?.op_object?.amount_to_sell)
        for (const item of result?.received ?? []) addRaw(row.volume, item)
        addRaw(row.fees, poolFee)
      }
      if (hits.length < FEE_PAGE) break
      after = hits[hits.length - 1]?.sort ?? null
      if (!after) break
    }
  }
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(FEE_SLICE_PARALLEL, slices.length) }, async () => {
      while (next < slices.length) {
        const slice = slices[next]!
        next += 1
        await scan(slice)
      }
    }),
  )
  return byPool
}

/**
 * Value of a raw pool-asset amount in BTS, using current TVL and the equal-value both-sides assumption.
 * Null when TVL is unknown or the asset is not one of the pool's two sides.
 */
export function poolAssetValueBts(pool: Pool, tvlBts: number | null, assetId: string, raw: bigint | number, precision: (assetId: string) => number): number | null {
  if (tvlBts == null || !(tvlBts > 0)) return null
  const balance = assetId === pool.asset_a ? pool.balance_a : assetId === pool.asset_b ? pool.balance_b : null
  if (balance == null) return null
  const units = toFloat(asBig(balance), precision(assetId))
  if (!(units > 0)) return null
  return toFloat(asBig(raw), precision(assetId)) * (tvlBts / 2 / units)
}

/**
 * Fee income of a window as a share of the pool, annualized (simple, not compounded).
 * A constant-product pool holds equal value on both sides, so with TVL in BTS each side is worth TVL/2 and
 * one unit of asset X is worth (TVL/2)/balance_X BTS. Null when TVL is unknown.
 */
export function poolFeeYield(pool: Pool, window: PoolWindowStats, tvlBts: number | null, precision: (assetId: string) => number): { feeBts: number; apr: number } | null {
  if (tvlBts == null || !(tvlBts > 0)) return null
  let feeBts = 0
  for (const [assetId, raw] of window.fees) {
    const value = poolAssetValueBts(pool, tvlBts, assetId, raw, precision)
    if (value == null) continue
    feeBts += value
  }
  return { feeBts, apr: (feeBts / tvlBts) * (365 / window.days) }
}

/** Both-direction volume converted to BTS, then halved so one swap is not counted twice. */
export function poolVolumeBts(pool: Pool, tvlBts: number | null, volume: Map<string, bigint>, precision: (assetId: string) => number): number | null {
  if (tvlBts == null || !(tvlBts > 0)) return null
  let sum = 0
  let priced = false
  for (const [assetId, raw] of volume) {
    const value = poolAssetValueBts(pool, tvlBts, assetId, raw, precision)
    if (value == null) continue
    priced = true
    sum += value
  }
  return priced ? sum / 2 : null
}

/** All live HTLC objects (1.16.x), paged with list_htlcs. Redeemed and refunded HTLCs are deleted from state. */
export async function fetchAllHtlcs(): Promise<Htlc[]> {
  const out: Htlc[] = []
  let start = "1.16.0"
  for (let page = 0; page < 50; page += 1) {
    const rows = (await db<Htlc[]>("list_htlcs", [start, 100])) ?? []
    const fresh = out.length && rows[0]?.id === start ? rows.slice(1) : rows
    out.push(...fresh)
    if (rows.length < 100) break
    const last = rows[rows.length - 1]!.id
    start = last
  }
  await Promise.all([
    resolveAccounts(out.flatMap((row) => [row.transfer?.from, row.transfer?.to])),
    resolveAssets(out.map((row) => row.transfer?.asset_id)),
  ])
  return out
}

/** Highest object id an op type has created, from its newest operation_result in Elasticsearch. */
async function newestCreatedId(type: number): Promise<number | null> {
  if (!networkHasEs()) return null
  try {
    const data = await esSearch<{ operation_history?: { operation_result?: string } }>(allOpIndexes(), {
      size: 1,
      sort: [{ "block_data.block_time": "desc" }],
      query: { term: { operation_type: type } },
      _source: ["operation_history.operation_result"],
    })
    const raw = data.hits?.hits?.[0]?._source?.operation_history?.operation_result ?? ""
    const match = /"1\.\d+\.(\d+)"/.exec(raw)
    return match ? Number(match[1]) : null
  } catch {
    return null
  }
}

/**
 * All live withdraw permissions (1.12.x). There is no list API, so ids are read with get_objects up to the newest id
 * withdraw_permission_create has returned (from Elasticsearch), or the first 2,000 ids when the index is unavailable.
 */
export async function fetchAllWithdrawPermissions(): Promise<WithdrawPermission[]> {
  const newest = await newestCreatedId(25)
  const last = newest != null ? newest + 20 : 2000
  const ids = Array.from({ length: last + 1 }, (_, index) => `1.12.${index}`)
  const out: WithdrawPermission[] = []
  for (let i = 0; i < ids.length; i += 100) {
    const rows = (await db<Array<WithdrawPermission | null>>("get_objects", [ids.slice(i, i + 100)])) ?? []
    for (const row of rows) if (row?.id) out.push(row)
  }
  await Promise.all([
    resolveAccounts(out.flatMap((row) => [row.withdraw_from_account, row.authorized_account])),
    resolveAssets(out.map((row) => row.withdrawal_limit?.asset_id)),
  ])
  return out
}

/** All-time operation count per type from Elasticsearch, or null without an index. */
export async function countOpsByType(types: number[]): Promise<Record<number, number> | null> {
  if (!networkHasEs()) return null
  try {
    const data = await esSearch<unknown>(allOpIndexes(), {
      size: 0,
      query: { terms: { operation_type: types } },
      aggs: { types: { terms: { field: "operation_type", size: types.length }, aggs: { ops: { cardinality: { field: "operation_id_num", precision_threshold: 40000 } } } } },
    })
    const out: Record<number, number> = {}
    for (const type of types) out[type] = 0
    // One document per account involved in an operation, so count distinct operation ids.
    const buckets = (data.aggregations as unknown as { types?: { buckets?: Array<{ key: number; ops?: { value?: number } }> } } | undefined)?.types?.buckets ?? []
    for (const bucket of buckets) out[Number(bucket.key)] = bucket.ops?.value ?? 0
    return out
  } catch {
    return null
  }
}
