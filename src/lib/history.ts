import { peekAsset, resolveAssets } from "./directory.ts"
import { currentNetwork, networkHasEs } from "./network.ts"
import type { Amount } from "./directory.ts"
import { allOpIndexes, esSearch, esSearchDeep, esTotal, isIndexUnavailable, MAX_RESULT_WINDOW, monthIndex, monthIndexes, objectIndex } from "./es.ts"
import type { EsResponse } from "./es.ts"
import { parseChainTime, toFloat } from "./format.ts"
import { dedupeOps, esVirtualClauses, hydrateOps, toOpView } from "./ops.ts"
import type { OpKind, OpView } from "./ops.ts"
import { fetchAccountOpsFromNode } from "./accountHistoryNode.ts"
import { db, hist } from "./node.ts"
import { feePayerOf } from "./feePayer.ts"
import { asAmount, fromSignedOp, isVirtualNodeOp } from "./ops.ts"
import type { SignedOp } from "./ops.ts"
import { computeTxId, locKey, lookupTxLocation, rememberTxLocation, resolveTxIdsForLocations, type TxLocation, type UnsignedTxLike } from "./txid.ts"
import { lookupOpBlock, rememberOpBlock, rememberOpBlocks } from "./oploc.ts"
import { collectGroupedOps, collectGroupedPageAt, skipLeadingPartialTx } from "./txGroups.ts"

const SOURCE = ["block_data", "operation_type", "operation_id_num", "operation_history", "account_history"]

export type OpPage = {
  rows: OpView[]
  total: number
  relation: "eq" | "gte"
  /** The total comes from an approximate distinct count. */
  approx?: boolean
  /** Set when the rows came from the node's history API because the operation index was unavailable. */
  source?: "node"
  node?: { total: number; retained: number; scanned: number; partial: boolean }
  /** Node block scan only: how far back the scan went and whether it stopped at its block limit. */
  scan?: { fromBlock: number; toBlock: number; blocks: number; limited: boolean }
  /** Why the fallback was used. */
  fallback?: "no-index" | "error" | "forced"
  /** Whether another page of grouped rows follows this one. */
  hasNext?: boolean
  /** Number of visible rows on this page after folding operations by transaction. */
  groupCount?: number
}

const PAYER_ONCE = {
  script: {
    script: {
      source:
        "doc['operation_history.fee_payer.keyword'].size()!=0 && doc['account_history.account.keyword'].size()!=0 && doc['operation_history.fee_payer.keyword'].value==doc['account_history.account.keyword'].value",
    },
  },
}

type TrxBucket = { key: string; doc_count: number; fees?: { buckets?: Array<{ key: string; s?: { value?: number } }> } }

/** Operation count and summed fee per transaction. The index holds one document per account, so only the fee payer's copy counts. */
async function annotateTransactions(rows: OpView[], index: string): Promise<void> {
  const ids = [...new Set(rows.map((row) => row.trxId).filter(Boolean))]
  if (!ids.length) return
  const data = await esSearch<never>(index, {
    size: 0,
    track_total_hits: false,
    query: {
      bool: {
        filter: [
          { terms: { "block_data.trx_id.keyword": ids } },
          { term: { "operation_history.is_virtual": false } },
          PAYER_ONCE,
        ],
      },
    },
    aggs: {
      trx: {
        terms: { field: "block_data.trx_id.keyword", size: ids.length },
        aggs: {
          fees: {
            terms: { field: "operation_history.op_object.fee.asset_id.keyword", size: 5 },
            aggs: { s: { sum: { field: "operation_history.op_object.fee.amount" } } },
          },
        },
      },
    },
  })
  const buckets = ((data.aggregations as unknown as { trx?: { buckets?: TrxBucket[] } } | undefined)?.trx?.buckets) ?? []
  const byId = new Map(buckets.map((bucket) => [bucket.key, bucket]))
  for (const row of rows) {
    const bucket = byId.get(row.trxId)
    if (!bucket || bucket.doc_count < 2) continue
    row.trxOpCount = bucket.doc_count
    const fees = bucket.fees?.buckets ?? []
    // Only a single fee asset can be summed honestly.
    if (fees.length === 1 && fees[0]?.s?.value != null) row.trxFee = { amount: String(Math.round(fees[0].s.value)), asset_id: fees[0].key }
  }
}

type EsOp = Parameters<typeof toOpView>[0]

function rowsFrom(data: EsResponse<EsOp>): OpView[] {
  return (data.hits?.hits ?? []).map((hit, index) => toOpView(hit._source ?? {}, index))
}

export async function fetchDailyOps(days = 14): Promise<{ date: string; ops: number }[]> {
  // Whole UTC days: today's partial count would always look like a sudden drop.
  const now = new Date()
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  const start = new Date(today - days * 86400000)
  const end = new Date(today - 1000)
  const data = await esSearch<EsOp>(monthIndexes(start, end), {
    size: 0,
    query: {
      range: {
        "block_data.block_time": {
          gte: start.toISOString(),
          lte: end.toISOString(),
        },
      },
    },
    aggs: {
      per_day: {
        date_histogram: {
          field: "block_data.block_time",
          calendar_interval: "day",
          min_doc_count: 0,
          extended_bounds: { min: start.toISOString(), max: end.toISOString() },
        },
        aggs: { ops: { cardinality: { field: "operation_id_num" } } },
      },
    },
  })
  const buckets = data.aggregations?.per_day?.buckets ?? []
  return buckets.map((bucket) => ({
    date: (bucket.key_as_string ?? "").slice(0, 10),
    ops: bucket.ops?.value ?? 0,
  }))
}

const TOTAL_KEY = "bitscan.op-total.v2"

/** Cache key per network, so testnet never shows the mainnet total (or the reverse). */
function totalKey() {
  return `${TOTAL_KEY}.${currentNetwork()}`
}

export async function fetchOperationTotal(): Promise<number | null> {
  if (!networkHasEs()) return null
  const network = currentNetwork()
  try {
    // Drop the old key that was shared by both networks.
    sessionStorage.removeItem(TOTAL_KEY)
    const raw = sessionStorage.getItem(totalKey())
    if (raw) {
      const saved = JSON.parse(raw) as { at?: number; value?: number; network?: string }
      if (saved.at && saved.network === network && typeof saved.value === "number" && Date.now() - saved.at < 5 * 60_000) return saved.value
    }
  } catch {
    /* ignore a full or private session store */
  }
  // Operation ids (1.11.x) are issued one per operation, real or virtual, starting at 0, so the newest id plus one
  // is the exact all-time count. A distinct count over the whole index took ~45 s and was approximate.
  const data = await esSearch<EsOp>(allOpIndexes(), {
    size: 0,
    track_total_hits: false,
    aggs: { newest: { max: { field: "operation_id_num" } } },
  })
  const newest = (data.aggregations as { newest?: { value?: number } } | undefined)?.newest?.value
  if (typeof newest !== "number") return null
  const value = newest + 1
  try {
    sessionStorage.setItem(totalKey(), JSON.stringify({ at: Date.now(), value, network }))
  } catch {
    /* ignore */
  }
  return value
}

/**
 * Elasticsearch filter for the real/virtual toggle. Virtual operations are those marked by `is_virtual`,
 * `virtual_op` > 0, an always-virtual operation type, or an empty transaction id (see isVirtualEsOp in ops.ts).
 */
function operationKindClauses(kind: OpKind): { filter: Record<string, unknown>[]; mustNot: Record<string, unknown>[] } {
  if (kind === "virtual") return { filter: [{ bool: { should: esVirtualClauses(), minimum_should_match: 1 } }], mustNot: [] }
  if (kind === "real") return { filter: [], mustNot: esVirtualClauses() }
  return { filter: [], mustNot: [] }
}

function operationTypeFilter(types: number[]): Record<string, unknown> | null {
  const unique = [...new Set(types.filter((type) => Number.isInteger(type) && type >= 0))]
  if (!unique.length) return null
  if (unique.length === 1) return { term: { operation_type: unique[0] } }
  return { terms: { operation_type: unique } }
}

async function fetchLatestTransactionsFromIndex(limit: number, page = 1, types: number[] = [], withTotal = true): Promise<OpPage> {
  const end = new Date()
  const start = new Date(end.getTime() - 3 * 86400000)
  const typeFilter = operationTypeFilter(types)
  const index = monthIndexes(start, end)
  const data = await esSearch<EsOp>(index, {
    from: (page - 1) * limit,
    size: limit,
    track_total_hits: false,
    sort: [{ "block_data.block_time": "desc" }, { operation_id_num: "desc" }],
    query: {
      bool: {
        filter: [
          { term: { "operation_history.is_virtual": false } },
          { range: { "block_data.block_time": { gte: start.toISOString().slice(0, 19) } } },
          ...(typeFilter ? [typeFilter] : []),
        ],
        must_not: [{ term: { "block_data.trx_id.keyword": "" } }],
      },
    },
    collapse: { field: "block_data.trx_id.keyword" },
    ...(withTotal ? { aggs: { trx_count: { cardinality: { field: "block_data.trx_id.keyword", precision_threshold: 40000 } } } } : {}),
    _source: SOURCE,
  })
  const rows = dedupeOps(rowsFrom(data))
  await Promise.all([hydrateOps(rows), annotateTransactions(rows, index).catch(() => undefined)])
  const count = Number((data.aggregations as { trx_count?: { value?: number } } | undefined)?.trx_count?.value ?? 0)
  return { rows, total: count, relation: "eq", approx: count > 40000 }
}

async function fetchLatestOperationsFromIndex(limit: number, page = 1, types: number[] = [], kind: OpKind = "all"): Promise<OpPage> {
  const end = new Date()
  const start = new Date(end.getTime() - 3 * 86400000)
  const startIso = start.toISOString().slice(0, 19)
  const typeFilter = operationTypeFilter(types)
  const index = monthIndexes(start, end)
  const kindClauses = operationKindClauses(kind)
  const baseFilter: Record<string, unknown>[] = [
    { range: { "block_data.block_time": { gte: startIso } } },
    ...(typeFilter ? [typeFilter] : []),
    ...kindClauses.filter,
  ]
  const kindQuery = (filter: Record<string, unknown>[]) =>
    kindClauses.mustNot.length ? { bool: { filter, must_not: kindClauses.mustNot } } : { bool: { filter } }
  const fetchChunk = async (cursor: number | null, size: number) => {
    const filter = cursor != null ? [...baseFilter, { range: { operation_id_num: { lt: cursor } } }] : baseFilter
    const data = await esSearch<EsOp>(index, {
      size,
      track_total_hits: false,
      sort: [{ operation_id_num: "desc" }],
      query: kindQuery(filter),
      collapse: { field: "operation_id_num" },
      _source: SOURCE,
    })
    const hits = data.hits?.hits ?? []
    return { rows: dedupeOps(rowsFrom(data)), done: hits.length < size }
  }
  const cacheKey = `${currentNetwork()}|latest-ops|${types.join(",") || "all"}|${kind}|${limit}`
  const [countRes, grouped] = await Promise.all([
    esSearch<never>(index, {
      size: 0,
      track_total_hits: false,
      query: kindQuery(baseFilter),
      aggs: { op_count: { cardinality: { field: "operation_id_num", precision_threshold: 40000 } } },
    }),
    collectGroupedPageAt({
      cacheKey,
      page,
      pageSize: limit,
      fetchChunk,
      deepJump: async (targetPage, pageSize) => {
        const offset = (targetPage - 1) * pageSize
        const fetchFrom = Math.max(0, offset - 1)
        const rawSize = Math.min(500, Math.max(pageSize * 4, 150)) + (offset > 0 ? 1 : 0)
        const data = await esSearch<EsOp>(index, {
          from: fetchFrom,
          size: rawSize,
          track_total_hits: false,
          sort: [{ operation_id_num: "desc" }],
          query: kindQuery(baseFilter),
          collapse: { field: "operation_id_num" },
          _source: SOURCE,
        })
        const raw = dedupeOps(rowsFrom(data))
        const prev = offset > 0 ? raw[0] : undefined
        const seed = skipLeadingPartialTx(offset > 0 ? raw.slice(1) : raw, prev)
        const lastRaw = raw[raw.length - 1]
        const res = await collectGroupedOps(pageSize, fetchChunk, lastRaw && lastRaw.opNum > 0 ? lastRaw.opNum : null, seed)
        return { rows: res.rows, groupCount: res.groupCount, hasNext: res.hasNext, nextCursor: res.nextCursor }
      },
    }),
  ])
  await hydrateOps(grouped.rows)
  const count = Number((countRes.aggregations as { op_count?: { value?: number } } | undefined)?.op_count?.value ?? 0)
  return {
    rows: grouped.rows,
    total: count,
    relation: "eq",
    approx: count > 40000,
    hasNext: grouped.hasNext,
    groupCount: grouped.groupCount,
  }
}

/**
 * Newest transactions, one row per transaction. Reads the operation index; when this network has none, it is
 * known to be down, or the request fails, the newest blocks are scanned from the node instead and each
 * transaction id is computed (see scanRecentFromNode).
 */
export async function fetchLatestTransactions(limit: number, page = 1, types: number[] = [], withTotal = true): Promise<OpPage> {
  return latestWithNodeFallback("tx", limit, page, types, () => fetchLatestTransactionsFromIndex(limit, page, types, withTotal), "all")
}

/** Newest operations, including virtual ones. Same node fallback as fetchLatestTransactions. */
export async function fetchLatestOperations(limit: number, page = 1, types: number[] = [], kind: OpKind = "all"): Promise<OpPage> {
  return latestWithNodeFallback("ops", limit, page, types, () => fetchLatestOperationsFromIndex(limit, page, types, kind), kind)
}

async function latestWithNodeFallback(
  view: "tx" | "ops",
  limit: number,
  page: number,
  types: number[],
  fromIndex: () => Promise<OpPage>,
  kind: OpKind,
): Promise<OpPage> {
  const fallback = async (reason: NonNullable<OpPage["fallback"]>) => ({ ...(await scanRecentFromNode(view, limit, page, types, kind)), fallback: reason })
  if (!networkHasEs()) return fallback("no-index")
  if (Date.now() < indexDownUntil) return fallback("error")
  try {
    return await withTimeout(fromIndex(), INDEX_TIMEOUT_MS)
  } catch (error) {
    indexDownUntil = Date.now() + 60000
    try {
      return await fallback("error")
    } catch {
      throw error
    }
  }
}

/** After an index failure, go straight to the node for a minute instead of waiting on a dead index again. */
let indexDownUntil = 0
const INDEX_TIMEOUT_MS = 15000

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("The operation index timed out")), ms)
    promise.then(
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

/**
 * One account's operations, newest first. Reads the operation index; when there is none for this network
 * or it fails, falls back to the node's history API (see accountHistoryNode.ts). `source: "node"` forces that.
 */
/** Optional Elasticsearch-only filters for one account's operations. */
export type AccountOpsFilter = {
  /** Asset id (1.3.x). Matches operations that name this asset in one of their amount fields. */
  assetId?: string | null
  /** Inclusive start, chain time "YYYY-MM-DDTHH:mm:ss" (UTC). */
  from?: string | null
  /** Exclusive end, chain time "YYYY-MM-DDTHH:mm:ss" (UTC). */
  to?: string | null
}

function hasOpsFilter(filter: AccountOpsFilter | undefined): boolean {
  return Boolean(filter && (filter.assetId || filter.from || filter.to))
}

export async function fetchAccountOps(
  accountId: string,
  page: number,
  pageSize: number,
  type: number | null,
  source: "auto" | "node" = "auto",
  kind: OpKind = "all",
  filter?: AccountOpsFilter,
): Promise<OpPage> {
  const fallback = async (reason: NonNullable<OpPage["fallback"]>) => ({ ...(await fetchAccountOpsFromNode(accountId, page, pageSize, type, kind)), fallback: reason })
  if (source === "node") return fallback("forced")
  if (!networkHasEs()) return fallback("no-index")
  // Asset and date filters only exist in the index; do not silently drop them by falling back to the node.
  const filtered = hasOpsFilter(filter)
  if (Date.now() < indexDownUntil && !filtered) return fallback("error")
  try {
    return await withTimeout(fetchAccountOpsFromIndex(accountId, page, pageSize, type, kind, filter), INDEX_TIMEOUT_MS)
  } catch (error) {
    if (filtered) throw error
    indexDownUntil = Date.now() + 60000
    try {
      return await fallback("error")
    } catch {
      throw error
    }
  }
}

async function fetchAccountOpsFromIndex(
  accountId: string,
  page: number,
  pageSize: number,
  type: number | null,
  kind: OpKind,
  extra?: AccountOpsFilter,
): Promise<OpPage> {
  const kindClauses = operationKindClauses(kind)
  const baseFilter: Record<string, unknown>[] = [{ term: { "account_history.account": accountId } }, ...kindClauses.filter]
  if (type != null) baseFilter.push({ term: { operation_type: type } })
  if (extra?.assetId) {
    baseFilter.push({
      bool: {
        should: ASSET_OP_FIELDS.map((field) => ({ term: { [field]: extra.assetId } })),
        minimum_should_match: 1,
      },
    })
  }
  if (extra?.from || extra?.to) {
    const range: Record<string, string> = {}
    if (extra.from) range.gte = extra.from
    if (extra.to) range.lt = extra.to
    baseFilter.push({ range: { "block_data.block_time": range } })
  }
  const narrowed = type != null || hasOpsFilter(extra)
  const kindQuery = (filter: Record<string, unknown>[]) =>
    kindClauses.mustNot.length ? { bool: { filter, must_not: kindClauses.mustNot } } : { bool: { filter } }
  let total: { value: number; relation: "eq" | "gte" } | null = null
  const fetchChunk = async (cursor: number | null, size: number) => {
    const filter = cursor != null ? [...baseFilter, { range: { operation_id_num: { lt: cursor } } }] : baseFilter
    const data = await esSearch<EsOp>(allOpIndexes(), {
      size,
      track_total_hits: cursor == null,
      sort: [{ operation_id_num: "desc" }],
      query: kindQuery(filter),
      _source: SOURCE,
    })
    if (cursor == null && !total) total = esTotal(data)
    const hits = data.hits?.hits ?? []
    return { rows: rowsFrom(data), done: hits.length < size }
  }
  const cacheKey = `${currentNetwork()}|acct|${accountId}|${type ?? "all"}|${kind}|${pageSize}|${extra?.assetId ?? ""}|${extra?.from ?? ""}|${extra?.to ?? ""}`
  const countPromise =
    page > 1
      ? esSearch<never>(allOpIndexes(), { size: 0, track_total_hits: true, query: kindQuery(baseFilter) }).then((d) => esTotal(d))
      : null
  const grouped = await collectGroupedPageAt({
    cacheKey,
    page,
    pageSize,
    fetchChunk,
    deepJump: async (targetPage, limit) => {
      const offset = (targetPage - 1) * limit
      const fetchFrom = Math.max(0, offset - 1)
      const rawSize = Math.min(500, Math.max(limit * 4, 150)) + (offset > 0 ? 1 : 0)
      const data =
        fetchFrom + rawSize > MAX_RESULT_WINDOW && !narrowed
          ? await accountOpsBySequence(baseFilter, fetchFrom, rawSize, kind)
          : await esSearchDeep<EsOp>(
              allOpIndexes(),
              {
                size: rawSize,
                track_total_hits: true,
                sort: [{ operation_id_num: "desc" }],
                query: kindQuery(baseFilter),
                _source: SOURCE,
              },
              fetchFrom,
            )
      if (!total) total = esTotal(data)
      const raw = rowsFrom(data)
      const prev = offset > 0 ? raw[0] : undefined
      const seed = skipLeadingPartialTx(offset > 0 ? raw.slice(1) : raw, prev)
      const lastRaw = raw[raw.length - 1]
      const res = await collectGroupedOps(limit, fetchChunk, lastRaw && lastRaw.opNum > 0 ? lastRaw.opNum : null, seed)
      return { rows: res.rows, groupCount: res.groupCount, hasNext: res.hasNext, nextCursor: res.nextCursor }
    },
  })
  const [resolvedTotal] = await Promise.all([
    countPromise ?? Promise.resolve(total ?? { value: grouped.rows.length, relation: "eq" as const }),
    hydrateOps(grouped.rows),
  ])
  const finalTotal = total ?? resolvedTotal
  return {
    rows: grouped.rows,
    total: finalTotal.value,
    relation: finalTotal.relation,
    hasNext: grouped.hasNext,
    groupCount: grouped.groupCount,
  }
}

/**
 * Deep pages of one account's full history. `account_history.sequence` counts that
 * account's operations 1..N, so page k is a sequence range and needs no deep paging.
 */
async function accountOpsBySequence(
  filter: Record<string, unknown>[],
  offset: number,
  pageSize: number,
  kind: OpKind = "all",
): Promise<EsResponse<EsOp>> {
  const kindClauses = operationKindClauses(kind)
  const kindQuery = (clauses: Record<string, unknown>[]) =>
    kindClauses.mustNot.length ? { bool: { filter: clauses, must_not: kindClauses.mustNot } } : { bool: { filter: clauses } }
  const top = await esSearch<{ account_history?: { sequence?: number } }>(allOpIndexes(), {
    size: 1,
    sort: [{ "account_history.sequence": "desc" }],
    query: kindQuery(filter),
    _source: ["account_history.sequence"],
  })
  const newest = Number(top.hits?.hits?.[0]?._source?.account_history?.sequence)
  const upper = newest - offset
  const [data, count] = await Promise.all([
    esSearch<EsOp>(allOpIndexes(), {
      size: pageSize,
      sort: [{ "account_history.sequence": "desc" }],
      query: kindQuery([...filter, { range: { "account_history.sequence": { lte: upper, gt: upper - pageSize } } }]),
      _source: SOURCE,
    }),
    esSearch<EsOp>(allOpIndexes(), { size: 0, track_total_hits: true, query: kindQuery(filter) }),
  ])
  if (data.hits) data.hits.total = count.hits?.total
  return data
}

/**
 * Transactions whose id starts with `prefix`. The last two monthly indexes are searched first;
 * when nothing matches and the prefix is at least 8 characters, every index is searched (about 2 s).
 */
export async function searchTxIdPrefix(prefix: string, limit = 5): Promise<string[]> {
  const id = prefix.toLowerCase().replace(/^0x/, "")
  if (!/^[0-9a-f]{4,39}$/.test(id)) return []
  const now = new Date()
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1))
  const run = async (index: string) => {
    const data = await esSearch<{ block_data?: { trx_id?: string } }>(index, {
      size: limit,
      _source: ["block_data.trx_id"],
      query: { prefix: { "block_data.trx_id": id } },
      collapse: { field: "block_data.trx_id.keyword" },
    })
    const ids = (data.hits?.hits ?? []).map((hit) => hit._source?.block_data?.trx_id ?? "").filter(Boolean)
    return [...new Set(ids)]
  }
  try {
    const recent = await run(monthIndexes(start, now))
    if (recent.length || id.length < 8) return recent
    return await run(allOpIndexes())
  } catch (error) {
    if (isIndexUnavailable(error)) return []
    throw error
  }
}

/**
 * Every operation matching `query`, once per operation. The index holds one document per
 * (operation, account), so documents are collapsed on operation_id_num and paged until exhausted.
 */
async function fetchAllOps(index: string, query: unknown): Promise<OpView[]> {
  const PAGE = 500
  const rows: OpView[] = []
  for (let from = 0; from + PAGE <= MAX_RESULT_WINDOW; from += PAGE) {
    const data = await esSearch<EsOp>(index, {
      from,
      size: PAGE,
      query,
      sort: [{ operation_id_num: "asc" }],
      collapse: { field: "operation_id_num" },
      _source: SOURCE,
    })
    const count = data.hits?.hits?.length ?? 0
    rows.push(...rowsFrom(data))
    if (count < PAGE) break
  }
  return rows
}

type NodeTx = Omit<UnsignedTxLike, "operations"> & { operations: SignedOp[]; operation_results?: Array<[number, unknown] | undefined> }
type NodeBlockFull = { timestamp: string; transactions?: NodeTx[] }
type BlockOpRow = {
  id: string
  op: SignedOp
  result?: [number, unknown]
  block_num: number
  trx_in_block?: number
  op_in_trx?: number
  virtual_op?: number
  is_virtual?: boolean
}

/** Blocks fetched per parallel batch while scanning back from the head. */
const SCAN_BATCH = 20
/** Most blocks one page scans; mainnet has a signed transaction roughly every 20 blocks. */
const SCAN_MAX_BLOCKS = 3000
/** The operations view also reads each block's operation history, so it scans fewer blocks. */
const SCAN_MAX_BLOCKS_OPS = 1500

type ScanTx = { blockNum: number; trxInBlock: number; time: string; tx: NodeTx; id: string }
type ScanOp = { blockNum: number; time: string; row: BlockOpRow; groupKey: string | null }

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++
        out[i] = await fn(items[i]!)
      }
    }),
  )
  return out
}

function feeSum(ops: OpView[]): Amount | undefined {
  const assets = new Set(ops.map((op) => op.fee?.asset_id).filter(Boolean))
  if (assets.size !== 1) return undefined
  let sum = 0n
  for (const op of ops) {
    try {
      sum += BigInt(String(op.fee?.amount ?? 0))
    } catch {
      return undefined
    }
  }
  return { amount: sum.toString(), asset_id: [...assets][0]! }
}

/**
 * Recent transactions or operations read straight from the node, newest first.
 * Walks back from the head block in parallel batches of get_block, computes each transaction id, and keeps
 * scanning until the requested page is full or the block limit is reached. The operations view also asks the
 * history API for each block's operations (get_block_operation_history) so virtual operations are included;
 * if that call is unavailable, only the signed operations in the blocks are listed.
 */
async function scanRecentFromNode(view: "tx" | "ops", limit: number, page: number, types: number[], kind: OpKind = "all"): Promise<OpPage> {
  const wanted = page * limit
  const typeSet = new Set(types.filter((type) => Number.isInteger(type) && type >= 0))
  const kindOf = (row: BlockOpRow, blockTxCount: number) =>
    isVirtualNodeOp(row, row.op?.[0] ?? -1) || (row.trx_in_block ?? 0) >= blockTxCount
  const kindOk = (row: BlockOpRow, blockTxCount: number) =>
    kind === "all" || (kind === "virtual") === kindOf(row, blockTxCount)
  const dgp = await db<{ head_block_number: number }>("get_dynamic_global_properties", [])
  const head = dgp.head_block_number
  const maxBlocks = view === "ops" ? SCAN_MAX_BLOCKS_OPS : SCAN_MAX_BLOCKS
  const floor = Math.max(1, head - maxBlocks + 1)
  const txs: ScanTx[] = []
  const opGroups: ScanOp[][] = []
  let lastOpGroupKey: string | null = null
  const pushOp = (item: ScanOp) => {
    if (opGroups.length && item.groupKey != null && item.groupKey === lastOpGroupKey) {
      opGroups[opGroups.length - 1]!.push(item)
    } else {
      opGroups.push([item])
      lastOpGroupKey = item.groupKey
    }
  }
  let historyOk = true
  let next = head
  let scanned = 0
  const count = () => (view === "tx" ? txs.length : opGroups.length)

  while (next >= floor && count() < wanted + 1) {
    const nums: number[] = []
    for (let n = next; n >= floor && nums.length < SCAN_BATCH; n--) nums.push(n)
    next = nums[nums.length - 1]! - 1
    scanned += nums.length
    const blocks = await mapLimit(nums, SCAN_BATCH, async (n) => {
      const block = await db<NodeBlockFull | null>("get_block", [n]).catch(() => null)
      let blockOps: BlockOpRow[] | null = null
      if (view === "ops" && historyOk) {
        blockOps = await hist<BlockOpRow[]>("get_block_operation_history", [n]).catch(() => null)
      }
      return { n, block, blockOps }
    })
    for (const { n, block, blockOps } of blocks) {
      if (!block) continue
      const list = block.transactions ?? []
      if (view === "tx") {
        for (let i = list.length - 1; i >= 0; i--) {
          const tx = list[i]!
          if (typeSet.size && !tx.operations.some((op) => typeSet.has(op?.[0] ?? -1))) continue
          txs.push({ blockNum: n, trxInBlock: i, time: block.timestamp, tx, id: "" })
        }
      } else if (blockOps) {
        for (let k = blockOps.length - 1; k >= 0; k--) {
          const row = blockOps[k]!
          if (typeSet.size && !typeSet.has(row.op?.[0] ?? -1)) continue
          if (!kindOk(row, list.length)) continue
          const tib = row.trx_in_block ?? -1
          const groupKey = tib >= 0 && tib < list.length ? `${n}:${tib}` : null
          pushOp({ blockNum: n, time: block.timestamp, row, groupKey })
        }
      } else {
        historyOk = false
        for (let i = list.length - 1; i >= 0; i--) {
          const tx = list[i]!
          for (let k = tx.operations.length - 1; k >= 0; k--) {
            const op = tx.operations[k]!
            if (typeSet.size && !typeSet.has(op?.[0] ?? -1)) continue
            // Without the history API only signed operations are listed.
            if (kind === "virtual") continue
            pushOp({
              blockNum: n,
              time: block.timestamp,
              row: { id: `${n}-${i}-${k}`, op, block_num: n, trx_in_block: i, op_in_trx: k },
              groupKey: `${n}:${i}`,
            })
          }
        }
      }
    }
  }

  const start = (page - 1) * limit
  const rows: OpView[] = []
  if (view === "tx") {
    const slice = txs.slice(start, start + limit)
    await mapLimit(slice, 8, async (item) => {
      item.id = (await computeTxId(item.tx)) ?? ""
      if (item.id) rememberTxLocation(item.id, { blockNum: item.blockNum, trxInBlock: item.trxInBlock })
    })
    for (const item of slice) {
      const operations = item.tx.operations
      // Show the newest operation of the transaction that matches the type filter, as the index listing does.
      let pick = operations.length - 1
      if (typeSet.size) {
        for (let k = operations.length - 1; k >= 0; k--) {
          if (typeSet.has(operations[k]?.[0] ?? -1)) {
            pick = k
            break
          }
        }
      }
      const row = fromSignedOp(item.blockNum, item.time, item.id, item.trxInBlock, Math.max(0, pick), operations[Math.max(0, pick)] ?? [-1, {}])
      row.key = `${item.blockNum}-${item.trxInBlock}`
      row.nodeTx = Boolean(item.id)
      if (operations.length > 1) {
        row.trxOpCount = operations.length
        const fee = feeSum(operations.map((op, k) => fromSignedOp(item.blockNum, item.time, item.id, item.trxInBlock, k, op)))
        if (fee) row.trxFee = fee
      }
      rows.push(row)
    }
  } else {
    const sliceGroups = opGroups.slice(start, start + limit)
    const slice = sliceGroups.flat()
    const ids = await resolveTxIdsForLocations(slice.map((item) => ({ blockNum: item.blockNum, trxInBlock: item.row.trx_in_block ?? 0 })))
    for (const item of slice) {
      const row = item.row
      const type = row.op?.[0] ?? -1
      const body = row.op?.[1] ?? {}
      const trxInBlock = row.trx_in_block ?? 0
      const id = ids.get(locKey(item.blockNum, trxInBlock)) ?? ""
      const opId = row.id.startsWith("1.11.") ? row.id : ""
      rows.push({
        key: row.id,
        opId,
        opNum: opId ? Number(opId.slice(5)) : 0,
        type,
        // Block-level virtual operations (expired orders and the like) sit past the block's signed transactions.
        virtual: isVirtualNodeOp(row, type) || item.groupKey == null,
        blockNum: item.blockNum,
        time: item.time,
        trxId: id,
        trxInBlock,
        opInTrx: row.op_in_trx ?? 0,
        // Read from the node: links to #/op carry the block for the no-index fallback.
        nodeTx: true,
        feePayer: feePayerOf(type, body),
        fee: asAmount(body.fee) ?? undefined,
        body,
        result: row.result ? { which: row.result[0], data: row.result[1] } : undefined,
      })
    }
    rememberOpBlocks(rows)
  }
  await hydrateOps(rows)
  const limited = next < floor && count() < wanted + 1
  const groupCount = view === "tx" ? rows.length : opGroups.slice(start, start + limit).length
  return {
    rows,
    total: count(),
    relation: limited || count() > wanted ? "gte" : "eq",
    source: "node",
    hasNext: count() > wanted,
    groupCount,
    scan: { fromBlock: head, toBlock: next + 1, blocks: scanned, limited },
  }
}

export type TransactionLookup = {
  rows: OpView[]
  /** Set when the transaction was read from the node because the operation index was unavailable. */
  source?: "node"
  signed?: NodeTx | null
}

export class TxLocationUnknown extends Error {
  constructor() {
    super("The operation index is not available, and the block of this transaction is not known.")
    this.name = "TxLocationUnknown"
  }
}

function parseLocation(hint?: { block?: string | null; trx?: string | null } | null): TxLocation | null {
  if (!hint || hint.block == null || hint.block === "") return null
  const blockNum = Number(hint.block)
  const trxInBlock = hint.trx == null || hint.trx === "" ? 0 : Number(hint.trx)
  if (!Number.isInteger(blockNum) || blockNum <= 0 || !Number.isInteger(trxInBlock) || trxInBlock < 0) return null
  return { blockNum, trxInBlock }
}

function idMatches(want: string, got: string) {
  if (want === got) return true
  return want.length >= 8 && want.length < 40 && got.startsWith(want)
}

/** A transaction from the node by block and index, accepted only if its computed id matches `trxId`. */
async function fetchTransactionFromNode(trxId: string, loc: TxLocation): Promise<{ rows: OpView[]; signed: NodeTx } | null> {
  let signed: NodeTx | null = null
  try {
    signed = await db<NodeTx | null>("get_transaction", [loc.blockNum, loc.trxInBlock])
  } catch {
    return null
  }
  if (!signed || !Array.isArray(signed.operations)) return null
  const id = await computeTxId(signed)
  if (!id || !idMatches(trxId, id)) return null
  rememberTxLocation(id, loc)
  const header = await db<{ timestamp?: string } | null>("get_block_header", [loc.blockNum]).catch(() => null)
  const time = header?.timestamp ?? ""
  const results = Array.isArray(signed.operation_results) ? signed.operation_results : []
  const rows = signed.operations.map((op, index) => {
    const row = fromSignedOp(loc.blockNum, time, id, loc.trxInBlock, index, op)
    row.nodeTx = true
    const result = results[index]
    if (Array.isArray(result)) row.result = { which: result[0], data: result[1] }
    return row
  })
  await attachBlockOpIds(rows, loc.blockNum)
  await hydrateOps(rows)
  return { rows, signed }
}

/**
 * Adds the 1.11.x operation ids of a block's records to node-built rows of that block, when the node's
 * history API offers get_block_operation_history. Rows keep their computed transaction ids.
 */
async function attachBlockOpIds(rows: OpView[], blockNum: number) {
  let blockOps: BlockOpRow[] | null = null
  try {
    const got = await hist<BlockOpRow[] | null>("get_block_operation_history", [blockNum])
    if (Array.isArray(got)) blockOps = got
  } catch {
    return
  }
  if (!blockOps) return
  const byPos = new Map<string, BlockOpRow>()
  for (const row of blockOps) byPos.set(`${row.trx_in_block ?? 0}:${row.op_in_trx ?? 0}`, row)
  for (const view of rows) {
    if (view.opId) continue
    const hit = byPos.get(`${view.trxInBlock}:${view.opInTrx}`)
    if (!hit || !hit.id?.startsWith("1.11.")) continue
    // Virtual operations (fills) reuse the trx_in_block / op_in_trx of the signed operation that caused them.
    if (Boolean(hit.virtual_op) !== view.virtual) continue
    view.opId = hit.id
    view.opNum = Number(hit.id.slice(5))
    if (!view.result && hit.result) view.result = { which: hit.result[0], data: hit.result[1] }
    rememberOpBlock(hit.id, blockNum)
  }
}

/**
 * The operations of one transaction. Reads the operation index; when it is unavailable or does not know the
 * transaction, uses the block location from the URL (`?block=..&trx=..`) or from ids this browser computed
 * earlier, and reads the transaction from the node, checking that its computed id matches.
 */
export async function fetchTransaction(trxId: string, hint?: { block?: string | null; trx?: string | null } | null): Promise<TransactionLookup> {
  const id = trxId.toLowerCase().replace(/^0x/, "")
  const hinted = parseLocation(hint)
  const viaNode = async (): Promise<TransactionLookup | null> => {
    const candidates = [hinted, lookupTxLocation(id)].filter((loc): loc is TxLocation => Boolean(loc))
    for (const loc of candidates) {
      const found = await fetchTransactionFromNode(id, loc)
      if (found) return { rows: found.rows, source: "node", signed: found.signed }
    }
    return null
  }
  if (!networkHasEs() || Date.now() < indexDownUntil) {
    const found = await viaNode()
    if (found) return found
    throw new TxLocationUnknown()
  }
  let rows: OpView[]
  try {
    rows = await withTimeout(fetchTransactionOps(id), INDEX_TIMEOUT_MS)
  } catch (error) {
    indexDownUntil = Date.now() + 60000
    const found = await viaNode()
    if (found) return found
    if (isIndexUnavailable(error) || error instanceof Error) throw new TxLocationUnknown()
    throw error
  }
  if (rows.length) return { rows }
  const found = await viaNode()
  if (found) return found
  return { rows }
}

export async function fetchTransactionOps(trxId: string): Promise<OpView[]> {
  const id = trxId.toLowerCase().replace(/^0x/, "")
  const query = { term: { "block_data.trx_id": id } }
  let data = await fetchAllOps(monthIndex(new Date()), query)
  if (!data.length) data = await fetchAllOps(allOpIndexes(), query)
  const rows = dedupeOps(data)
  await hydrateOps(rows)
  return rows
}

type HistoryObject = BlockOpRow

function viewFromHistoryRow(row: HistoryObject, blockNum: number, time: string): OpView {
  const type = row.op?.[0] ?? -1
  const body = row.op?.[1] ?? {}
  const opId = typeof row.id === "string" && row.id.startsWith("1.11.") ? row.id : ""
  return {
    key: opId || `${blockNum}-${row.trx_in_block ?? 0}-${row.op_in_trx ?? 0}`,
    opId,
    opNum: opId ? Number(opId.slice(5)) : 0,
    type,
    virtual: isVirtualNodeOp(row, type),
    blockNum,
    time,
    trxId: "",
    trxInBlock: row.trx_in_block ?? 0,
    opInTrx: row.op_in_trx ?? 0,
    nodeTx: true,
    feePayer: feePayerOf(type, body),
    fee: asAmount(body.fee) ?? undefined,
    body,
    result: row.result ? { which: row.result[0], data: row.result[1] } : undefined,
  }
}

/** Fills computed transaction ids on node-built rows and remembers where each operation id lives. */
async function finishNodeRows(rows: OpView[]): Promise<OpView[]> {
  try {
    const ids = await resolveTxIdsForLocations(rows.map((row) => ({ blockNum: row.blockNum, trxInBlock: row.trxInBlock })))
    for (const row of rows) {
      const id = ids.get(locKey(row.blockNum, row.trxInBlock))
      if (id) row.trxId = id
    }
  } catch {
    /* rows still show, linked by operation id */
  }
  rememberOpBlocks(rows)
  await hydrateOps(rows)
  return rows
}

async function blockTimeOf(blockNum: number, fallback = ""): Promise<string> {
  if (fallback) return fallback
  const header = await db<{ timestamp?: string } | null>("get_block_header", [blockNum]).catch(() => null)
  return header?.timestamp ?? ""
}

async function fetchBlockOpsFromIndex(blockNum: number, blockTime: string): Promise<OpView[]> {
  const when = Number.isFinite(parseChainTime(blockTime)) ? new Date(parseChainTime(blockTime)) : new Date()
  const rows = dedupeOps(await fetchAllOps(monthIndex(when), { term: { "block_data.block_num": blockNum } }))
  await hydrateOps(rows)
  return rows
}

export type BlockOpsResult = {
  rows: OpView[]
  /** Set when the rows were read from the node because the operation index was unavailable. */
  source?: "node"
}

/**
 * One block's operations from the node: get_block_operation_history when the history API offers it (includes
 * virtual operations and 1.11.x ids), otherwise the signed operations of the block's transactions.
 */
async function fetchBlockOpsFromNode(blockNum: number, blockTime: string, block?: { transactions?: NodeTx[]; timestamp?: string } | null): Promise<BlockOpsResult> {
  let blockOps: BlockOpRow[] | null = null
  try {
    const got = await hist<BlockOpRow[] | null>("get_block_operation_history", [blockNum])
    if (Array.isArray(got)) blockOps = got
  } catch {
    blockOps = null
  }
  const time = await blockTimeOf(blockNum, blockTime || block?.timestamp || "")
  let rows: OpView[]
  // An empty list can also mean the node's history does not cover this block, so only trust a non-empty answer.
  if (blockOps && blockOps.length) {
    rows = blockOps.map((row) => viewFromHistoryRow(row, row.block_num || blockNum, time))
  } else {
    const full = block ?? (await db<NodeBlockFull | null>("get_block", [blockNum]).catch(() => null))
    rows = []
    ;(full?.transactions ?? []).forEach((tx, trxIndex) => {
      tx.operations.forEach((op, opIndex) => {
        const row = fromSignedOp(blockNum, time, "", trxIndex, opIndex, op)
        row.nodeTx = true
        rows.push(row)
      })
    })
  }
  return { rows: await finishNodeRows(rows), source: "node" }
}

/**
 * The operations of one block. Reads the operation index; when there is none for this network or it fails,
 * falls back to the node's history API (see fetchBlockOpsFromNode).
 */
export async function fetchBlockOps(blockNum: number, blockTime: string, block?: { transactions?: NodeTx[]; timestamp?: string } | null): Promise<BlockOpsResult> {
  const fallback = () => fetchBlockOpsFromNode(blockNum, blockTime, block)
  if (!networkHasEs() || Date.now() < indexDownUntil) return fallback()
  try {
    return { rows: await withTimeout(fetchBlockOpsFromIndex(blockNum, blockTime), INDEX_TIMEOUT_MS) }
  } catch {
    indexDownUntil = Date.now() + 60000
    return fallback().catch(() => ({ rows: [] }))
  }
}

export class OpLocationUnknown extends Error {
  constructor() {
    super("The operation index is not available, and the block of this operation is not known.")
    this.name = "OpLocationUnknown"
  }
}

async function fetchOperationFromIndex(opId: string): Promise<OpView[]> {
  const numeric = opId.startsWith("1.11.") ? opId.slice(5) : opId
  const data = await esSearch<EsOp>(allOpIndexes(), {
    size: 20,
    query: {
      bool: {
        should: [
          { term: { "account_history.operation_id": opId.startsWith("1.11.") ? opId : `1.11.${numeric}` } },
          { term: { operation_id_num: Number(numeric) } },
        ],
        minimum_should_match: 1,
      },
    },
    sort: [{ "account_history.sequence": "asc" }],
    _source: SOURCE,
  })
  const rows = dedupeOps(rowsFrom(data))
  await hydrateOps(rows)
  return rows
}

/** Some nodes still serve recent operation history records (1.11.x) as objects. */
async function operationFromObject(opId: string): Promise<OpView[] | null> {
  try {
    const objects = await db<Array<HistoryObject | null>>("get_objects", [[opId]])
    const obj = objects?.[0]
    if (!obj || typeof obj !== "object" || !Array.isArray(obj.op) || !Number.isInteger(obj.block_num) || obj.block_num <= 0) return null
    const time = await blockTimeOf(obj.block_num)
    return finishNodeRows([viewFromHistoryRow({ ...obj, id: obj.id ?? opId }, obj.block_num, time)])
  } catch {
    return null
  }
}

async function operationFromBlock(opId: string, blockNum: number): Promise<OpView[] | null> {
  let blockOps: BlockOpRow[] | null = null
  try {
    const got = await hist<BlockOpRow[] | null>("get_block_operation_history", [blockNum])
    if (Array.isArray(got)) blockOps = got
  } catch {
    return null
  }
  const row = blockOps?.find((item) => item.id === opId)
  if (!row) return null
  const time = await blockTimeOf(blockNum)
  return finishNodeRows([viewFromHistoryRow(row, blockNum, time)])
}

/**
 * One operation by its history id (1.11.x). Reads the operation index; when it is unavailable, tries the
 * node directly (get_objects on the 1.11.x id), then the block from the URL (`?block=..`) or from operation
 * ids this browser listed from the node earlier, reading that block's operation history.
 */
export async function fetchOperation(opId: string, hint?: { block?: string | null } | null): Promise<OpView[]> {
  const id = opId.startsWith("1.11.") ? opId : `1.11.${opId}`
  const viaNode = async (): Promise<OpView[] | null> => {
    if (!/^1\.11\.\d+$/.test(id)) return null
    const direct = await operationFromObject(id)
    if (direct?.length) return direct
    const hinted = hint?.block != null && hint.block !== "" ? Number(hint.block) : NaN
    const blocks = [hinted, lookupOpBlock(id) ?? NaN].filter((n, i, all) => Number.isInteger(n) && n > 0 && all.indexOf(n) === i)
    for (const blockNum of blocks) {
      const found = await operationFromBlock(id, blockNum)
      if (found?.length) return found
    }
    return null
  }
  if (!networkHasEs() || Date.now() < indexDownUntil) {
    const found = await viaNode()
    if (found) return found
    throw new OpLocationUnknown()
  }
  let rows: OpView[]
  try {
    rows = await withTimeout(fetchOperationFromIndex(id), INDEX_TIMEOUT_MS)
  } catch (error) {
    indexDownUntil = Date.now() + 60000
    const found = await viaNode()
    if (found) return found
    if (error instanceof Error) throw new OpLocationUnknown()
    throw error
  }
  if (rows.length) return rows
  const found = await viaNode()
  if (found) return found
  return rows
}

export type HolderRow = { owner: string; balance: string | number }

export async function fetchHolders(assetId: string, page: number, pageSize = 50): Promise<{
  rows: HolderRow[]
  total: number
  relation: "eq" | "gte"
}> {
  const data = await esSearch<{ owner_?: string; balance?: string | number }>(objectIndex("balance"), {
    from: (page - 1) * pageSize,
    size: pageSize,
    track_total_hits: true,
    query: {
      bool: {
        filter: [{ term: { asset_type: assetId } }, { range: { balance: { gt: 0 } } }],
      },
    },
    sort: [{ balance: "desc" }],
    _source: ["owner_", "balance", "asset_type"],
  })
  const total = esTotal(data)
  return {
    total: total.value,
    relation: total.relation,
    rows: (data.hits?.hits ?? []).map((hit) => ({
      owner: hit._source?.owner_ ?? "",
      balance: hit._source?.balance ?? 0,
    })),
  }
}

export type AuthorityAsset = { id: string; symbol: string; role: "whitelist" | "blacklist" }

export async function fetchAuthorityAssets(accountId: string): Promise<AuthorityAsset[]> {
  const data = await esSearch<{ id?: string; symbol?: string; options?: { whitelist_authorities?: string[]; blacklist_authorities?: string[] } }>(objectIndex("asset"), {
    size: 100,
    _source: ["id", "symbol", "options.whitelist_authorities", "options.blacklist_authorities"],
    query: {
      bool: {
        should: [
          { term: { "options.whitelist_authorities.keyword": accountId } },
          { term: { "options.blacklist_authorities.keyword": accountId } },
        ],
        minimum_should_match: 1,
      },
    },
  })
  const rows: AuthorityAsset[] = []
  for (const hit of data.hits?.hits ?? []) {
    const source = hit._source ?? {}
    const id = source.id || ""
    const symbol = source.symbol || id
    if (!id) continue
    if ((source.options?.whitelist_authorities ?? []).includes(accountId)) rows.push({ id, symbol, role: "whitelist" })
    if ((source.options?.blacklist_authorities ?? []).includes(accountId)) rows.push({ id, symbol, role: "blacklist" })
  }
  return rows.sort((a, b) => a.symbol.localeCompare(b.symbol))
}

export async function fetchWhitelistOps(accountId: string): Promise<OpView[]> {
  const baseFilter: Record<string, unknown>[] = [
    { term: { operation_type: 7 } },
    { term: { "account_history.account": accountId } },
  ]
  const res = await collectGroupedOps(40, async (cursor, size) => {
    const filter = cursor != null ? [...baseFilter, { range: { operation_id_num: { lt: cursor } } }] : baseFilter
    const data = await esSearch<EsOp>(allOpIndexes(), {
      size,
      track_total_hits: false,
      sort: [{ operation_id_num: "desc" }],
      query: { bool: { filter } },
      _source: SOURCE,
    })
    const hits = data.hits?.hits ?? []
    return { rows: dedupeOps(rowsFrom(data)), done: hits.length < size }
  })
  await hydrateOps(res.rows)
  return res.rows
}

/**
 * Operation fields that can name an asset. Each is matched with a term query on its `.keyword`
 * sub-field (the value is stored verbatim there). Transfers keep their amount under `amount_`
 * in the index; other operations use `amount`.
 */
const ASSET_OP_FIELDS = [
  "amount.asset_id",
  "amount_.asset_id",
  "amount_to_sell.asset_id",
  "min_to_receive.asset_id",
  "asset_to_issue.asset_id",
  "pays.asset_id",
  "receives.asset_id",
  "asset_id",
  "delta_collateral.asset_id",
  "delta_debt.asset_id",
  "amount_to_reserve.asset_id",
  "asset_to_update",
  // Global settlement (18), collateral bids (45), bid execution / revival (46), fee claims (43).
  "asset_to_settle",
  "debt_covered.asset_id",
  "additional_collateral.asset_id",
  "debt.asset_id",
  "collateral.asset_id",
  "amount_to_claim.asset_id",
  // Liquidity pools, same-T funds, credit offers and deals.
  "amount_a.asset_id",
  "amount_b.asset_id",
  "asset_type",
  "borrow_amount.asset_id",
  "repay_amount.asset_id",
].map((field) => `operation_history.op_object.${field}.keyword`)

export type AssetOpPage = {
  rows: OpView[]
  /** operation_id_num to pass as `before` for the next (older) page; null at the end of the index. */
  next: number | null
}

/**
 * One page of operations touching an asset, newest first, older than `before` (an
 * operation_id_num). Paging uses an operation-number cursor instead of `from`, so it is not
 * limited by the 10,000-hit window and reaches the first indexed operation. The recent monthly
 * indexes are searched first and older ones only when the page is still short.
 */
export async function fetchAssetOps(assetId: string, limit = 25, before: number | null = null, kind: OpKind = "all"): Promise<AssetOpPage> {
  const kindClauses = operationKindClauses(kind)
  const now = new Date()
  const monthsAgo = (n: number) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - n, 1))
  const tiers = [
    monthIndexes(monthsAgo(1), now),
    monthIndexes(monthsAgo(13), monthsAgo(2)),
    allOpIndexes(),
  ]
  const should = ASSET_OP_FIELDS.map((field) => ({ term: { [field]: assetId } }))
  let tier = 0
  const res = await collectGroupedOps(
    limit,
    async (cursor, size) => {
      while (tier < tiers.length) {
        const index = tiers[tier]!
        const filter: unknown[] = [{ bool: { should, minimum_should_match: 1 } }, ...kindClauses.filter]
        if (cursor != null) filter.push({ range: { operation_id_num: { lt: cursor } } })
        const data = await esSearch<EsOp>(index, {
          size,
          track_total_hits: false,
          sort: [{ operation_id_num: "desc" }],
          query: kindClauses.mustNot.length ? { bool: { filter, must_not: kindClauses.mustNot } } : { bool: { filter } },
          collapse: { field: "operation_id_num" },
          _source: SOURCE,
        })
        const hits = data.hits?.hits ?? []
        const rows = dedupeOps(rowsFrom(data))
        if (hits.length < size) tier += 1
        if (rows.length) return { rows, done: tier >= tiers.length }
      }
      return { rows: [], done: true }
    },
    before,
  )
  await hydrateOps(res.rows)
  return { rows: res.rows, next: res.hasNext ? res.nextCursor : null }
}

/** Global settlement (18), collateral bid (45) and bid execution that revives the asset (46). */
export const SETTLEMENT_TYPES = [18, 45, 46] as const

/**
 * Every indexed global-settlement, collateral-bid and bid-execution operation for a smart asset,
 * oldest first. Feed-driven black swans have no operation, so they are not in this list.
 */
export async function fetchSettlementHistory(assetId: string): Promise<OpView[]> {
  const query = {
    bool: {
      filter: [
        { terms: { operation_type: [...SETTLEMENT_TYPES] } },
        {
          bool: {
            should: [
              { term: { "operation_history.op_object.asset_to_settle.keyword": assetId } },
              { term: { "operation_history.op_object.debt_covered.asset_id.keyword": assetId } },
              { term: { "operation_history.op_object.debt.asset_id.keyword": assetId } },
            ],
            minimum_should_match: 1,
          },
        },
      ],
    },
  }
  const rows = dedupeOps(await fetchAllOps(allOpIndexes(), query))
  await hydrateOps(rows)
  return rows
}

export type NormalizedFill = {
  id: string
  time: string
  account: string
  pays: Amount
  receives: Amount
  maker: boolean
  price: number
}

export async function fetchEsFills(baseId: string, quoteId: string, limit = 25): Promise<NormalizedFill[]> {
  await resolveAssets([baseId, quoteId])
  const end = new Date()
  const start = new Date(end.getTime() - 40 * 86400000)
  const data = await esSearch<EsOp>(monthIndexes(start, end), {
    size: limit,
    sort: [{ "block_data.block_time": "desc" }],
    query: {
      bool: {
        filter: [{ term: { operation_type: 4 } }],
        should: [
          {
            bool: {
              filter: [
                { term: { "operation_history.op_object.pays.asset_id": baseId } },
                { term: { "operation_history.op_object.receives.asset_id": quoteId } },
              ],
            },
          },
          {
            bool: {
              filter: [
                { term: { "operation_history.op_object.pays.asset_id": quoteId } },
                { term: { "operation_history.op_object.receives.asset_id": baseId } },
              ],
            },
          },
        ],
        minimum_should_match: 1,
      },
    },
    _source: SOURCE,
  })
  return (data.hits?.hits ?? []).map((hit, index) => {
    const op = toOpView(hit._source ?? {}, index)
    const pays = (op.body.pays as Amount) ?? { amount: 0, asset_id: baseId }
    const receives = (op.body.receives as Amount) ?? { amount: 0, asset_id: quoteId }
    return {
      id: op.opId || op.key,
      time: op.time,
      account: typeof op.body.account_id === "string" ? op.body.account_id : op.feePayer,
      pays,
      receives,
      maker: Boolean(op.body.is_maker),
      price: pairPrice(pays, receives, baseId, quoteId),
    }
  })
}

export function pairPrice(pays: Amount, receives: Amount, baseId: string, quoteId: string): number {
  const baseAmt = pays.asset_id === baseId ? pays : receives.asset_id === baseId ? receives : null
  const quoteAmt = pays.asset_id === quoteId ? pays : receives.asset_id === quoteId ? receives : null
  if (!baseAmt || !quoteAmt) return Number.NaN
  const b = toFloat(baseAmt.amount, peekAsset(baseAmt.asset_id)?.precision ?? 0)
  const q = toFloat(quoteAmt.amount, peekAsset(quoteAmt.asset_id)?.precision ?? 0)
  if (!q) return Number.NaN
  return b / q
}

export type ActivityDay = { date: string; ops: number }

/** ES `time_zone` for the user's UTC / Local time setting. */
function esZone(zone: string): string {
  return zone === "UTC" ? "+00:00" : zone
}

/**
 * Operations per calendar day for one account, from the operation index.
 * `start` and `end` are inclusive `YYYY-MM-DD` dates in `zone` (an IANA name or "UTC").
 */
export async function fetchAccountActivityDays(accountId: string, start: string, end: string, zone: string): Promise<ActivityDay[]> {
  const data = await esSearch(allOpIndexes(), {
    size: 0,
    track_total_hits: false,
    query: {
      bool: {
        filter: [
          { term: { "account_history.account": accountId } },
          { range: { "block_data.block_time": { gte: start, lte: end, format: "yyyy-MM-dd", time_zone: esZone(zone) } } },
        ],
      },
    },
    aggs: {
      per_day: {
        date_histogram: { field: "block_data.block_time", calendar_interval: "day", min_doc_count: 1, time_zone: esZone(zone) },
      },
    },
  })
  const buckets = data.aggregations?.per_day?.buckets ?? []
  return buckets.flatMap((bucket) => {
    const date = (bucket.key_as_string ?? "").slice(0, 10)
    return date ? [{ date, ops: bucket.doc_count ?? 0 }] : []
  })
}

/** Calendar years (in `zone`) in which the account has at least one indexed operation. */
export async function fetchAccountActiveYears(accountId: string, zone: string): Promise<number[]> {
  const data = await esSearch(allOpIndexes(), {
    size: 0,
    track_total_hits: false,
    query: { term: { "account_history.account": accountId } },
    aggs: {
      per_year: {
        date_histogram: { field: "block_data.block_time", calendar_interval: "year", min_doc_count: 1, time_zone: esZone(zone) },
      },
    },
  })
  const buckets = data.aggregations?.per_year?.buckets ?? []
  return buckets
    .map((bucket) => Number((bucket.key_as_string ?? "").slice(0, 4)))
    .filter((year) => Number.isFinite(year) && year > 2000)
    .sort((a, b) => b - a)
}

/**
 * Every create, fill, update and cancel of one limit order (1.7.x), oldest first. The node drops
 * the order object once it is filled, canceled or expired; the operation index keeps its history.
 */
export async function fetchOrderHistory(orderId: string, limit = 300): Promise<OpView[]> {
  const data = await esSearch<EsOp>(allOpIndexes(), {
    size: limit,
    track_total_hits: false,
    query: {
      bool: {
        filter: [{ terms: { operation_type: [1, 2, 4, 77] } }],
        should: [
          { term: { "operation_history.operation_result_object.data_string.keyword": orderId } },
          { term: { "operation_history.op_object.order_id.keyword": orderId } },
          { term: { "operation_history.op_object.order.keyword": orderId } },
        ],
        minimum_should_match: 1,
      },
    },
    collapse: { field: "operation_id_num" },
    sort: [{ operation_id_num: "asc" }],
    _source: SOURCE,
  })
  const rows = dedupeOps(rowsFrom(data))
  await hydrateOps(rows)
  return rows
}

export type FeedWindow = "1d" | "7d" | "30d" | "1y"

export const FEED_WINDOWS: FeedWindow[] = ["1d", "7d", "30d", "1y"]

const FEED_WINDOW_SPEC: Record<FeedWindow, { ms: number; interval: string }> = {
  "1d": { ms: 86400000, interval: "1h" },
  "7d": { ms: 7 * 86400000, interval: "4h" },
  "30d": { ms: 30 * 86400000, interval: "1d" },
  "1y": { ms: 365 * 86400000, interval: "7d" },
}

export type FeedBucket = { time: string; median: number; low: number; high: number; count: number; cer: number | null }

/** Start of the selected feed window and the matching market-history bucket width in seconds. */
export function feedWindowRange(window: FeedWindow): { start: Date; end: Date; bucketSec: number } {
  const end = new Date()
  const spec = FEED_WINDOW_SPEC[window]
  const bucketSec = { "1d": 3600, "7d": 14400, "30d": 86400, "1y": 604800 }[window]
  return { start: new Date(end.getTime() - spec.ms), end, bucketSec }
}

/** Raw units of the other asset per raw unit of this asset, whichever way the price was published. */
function feedPriceScript(field: "settlement_price" | "core_exchange_rate"): string {
  const path = `operation_history.op_object.feed.${field}`
  return [
    `def b=doc['${path}.base.amount'];`,
    `def q=doc['${path}.quote.amount'];`,
    "if (b.size()==0 || q.size()==0) return null;",
    "double ba=b.value; double qa=q.value; if (ba<=0 || qa<=0) return null;",
    `def id=doc['${path}.base.asset_id.keyword'];`,
    "if (id.size()!=0 && id.value==params.asset) return qa/ba; return ba/qa;",
  ].join(" ")
}

const FEED_PRICE_SCRIPT = feedPriceScript("settlement_price")
const CER_PRICE_SCRIPT = feedPriceScript("core_exchange_rate")

function feedFilter(assetId: string, start: Date): unknown[] {
  return [
    { term: { operation_type: 19 } },
    { term: { "operation_history.op_object.asset_id.keyword": assetId } },
    { range: { "block_data.block_time": { gte: start.toISOString().slice(0, 19) } } },
  ]
}

/**
 * Feed prices of one smart asset over a recent window, bucketed in Elasticsearch so a busy asset
 * (1.3.113 has millions of feeds) never pulls raw rows. Prices are in the backing asset per
 * 1 unit of this asset; `scale` converts raw units (10^(assetPrecision - backingPrecision)).
 */
export async function fetchFeedHistory(assetId: string, window: FeedWindow, scale: number): Promise<{ buckets: FeedBucket[]; total: number; publishers: number }> {
  const spec = FEED_WINDOW_SPEC[window]
  const end = new Date()
  const start = new Date(end.getTime() - spec.ms)
  const script = { source: FEED_PRICE_SCRIPT, params: { asset: assetId } }
  const cerScript = { source: CER_PRICE_SCRIPT, params: { asset: assetId } }
  const data = await esSearch<never>(monthIndexes(start, end), {
    size: 0,
    track_total_hits: false,
    query: { bool: { filter: feedFilter(assetId, start) } },
    aggs: {
      ops: { cardinality: { field: "operation_id_num" } },
      publishers: { cardinality: { field: "operation_history.op_object.publisher.keyword" } },
      per: {
        date_histogram: { field: "block_data.block_time", fixed_interval: spec.interval, min_doc_count: 1 },
        aggs: {
          mid: { percentiles: { percents: [50], script } },
          lo: { min: { script } },
          hi: { max: { script } },
          cer: { percentiles: { percents: [50], script: cerScript } },
          n: { cardinality: { field: "operation_id_num" } },
        },
      },
    },
  })
  type Agg = {
    ops?: { value?: number }
    publishers?: { value?: number }
    per?: { buckets?: Array<{ key_as_string?: string; mid?: { values?: Record<string, number | null> }; lo?: { value?: number | null }; hi?: { value?: number | null }; cer?: { values?: Record<string, number | null> }; n?: { value?: number } }> }
  }
  const aggs = data.aggregations as unknown as Agg | undefined
  const buckets = (aggs?.per?.buckets ?? []).flatMap((bucket) => {
    const median = Number(bucket.mid?.values?.["50.0"])
    const low = Number(bucket.lo?.value)
    const high = Number(bucket.hi?.value)
    const cerRaw = Number(bucket.cer?.values?.["50.0"])
    if (!bucket.key_as_string || !Number.isFinite(median) || median <= 0) return []
    return [{
      time: bucket.key_as_string.slice(0, 19),
      median: median * scale,
      low: low * scale,
      high: high * scale,
      count: bucket.n?.value ?? 0,
      cer: Number.isFinite(cerRaw) && cerRaw > 0 ? cerRaw * scale : null,
    }]
  })
  return { buckets, total: Number(aggs?.ops?.value ?? 0), publishers: Number(aggs?.publishers?.value ?? 0) }
}

/** One page of the newest publish-feed operations of an asset inside the same window. */
export async function fetchFeedOps(assetId: string, window: FeedWindow, page: number, pageSize = 25): Promise<OpPage> {
  const spec = FEED_WINDOW_SPEC[window]
  const end = new Date()
  const start = new Date(end.getTime() - spec.ms)
  const from = Math.min((page - 1) * pageSize, MAX_RESULT_WINDOW - pageSize)
  const data = await esSearch<EsOp>(monthIndexes(start, end), {
    from,
    size: pageSize,
    track_total_hits: MAX_RESULT_WINDOW,
    sort: [{ "block_data.block_time": "desc" }, { operation_id_num: "desc" }],
    query: { bool: { filter: feedFilter(assetId, start) } },
    collapse: { field: "operation_id_num" },
    _source: SOURCE,
  })
  const rows = dedupeOps(rowsFrom(data))
  await hydrateOps(rows)
  const total = esTotal(data)
  return { rows, total: Math.min(total.value, MAX_RESULT_WINDOW), relation: total.value >= MAX_RESULT_WINDOW ? "gte" : total.relation }
}
