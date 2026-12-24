import type { Amount } from "./directory.ts"
import { isVirtualType, type OpView } from "./ops.ts"

export type OpGroup = { key: string; ops: OpView[] }

export type GroupedChunk = {
  rows: OpView[]
  /** True when the underlying source has no more operations after this chunk. */
  done: boolean
}

export type GroupedPageResult = {
  /** Flat raw operations of the collected complete groups (up to pageSize groups), newest first. */
  rows: OpView[]
  /** Number of visible rows after folding same-transaction operations. */
  groupCount: number
  /** True when at least one more group exists after this page. */
  hasNext: boolean
  /** Exclusive upper operation_id_num cursor for the next page, or null when no next page exists. */
  nextCursor: number | null
}

const TXID = /^[0-9a-f]{40}$/i
const MAX_CHUNKS = 12
const WALK_MAX_PAGES = 5
const CACHE_TTL_MS = 5 * 60 * 1000
const MAX_CACHE_KEYS = 80

type BoundaryCache = {
  /** 1-based page number -> exclusive upper operation_id_num cursor (null for page 1). */
  cursors: Map<number, number | null>
  at: number
}

const boundaryCache = new Map<string, BoundaryCache>()

/**
 * Transaction identity of one history row, or null when the row cannot be tied to a transaction.
 *
 * - A real transaction id groups the row with every other row of that transaction.
 * - Virtual operations that the chain applied outside any signed transaction (expired orders and credit
 *   deals, margin calls at maintenance) carry an empty transaction id and trx_in_block 0, which is also the
 *   index of the block's first transaction, so they are never grouped by location.
 * - Otherwise the block number and transaction index identify the transaction (node history whose
 *   transaction ids could not be computed).
 */
export function txGroupKey(op: OpView): string | null {
  if (op.trxId && TXID.test(op.trxId)) return `tx:${op.trxId.toLowerCase()}`
  if (op.virtual) return null
  if (!Number.isInteger(op.blockNum) || op.blockNum <= 0) return null
  if (!Number.isInteger(op.trxInBlock) || op.trxInBlock < 0) return null
  return `loc:${op.blockNum}:${op.trxInBlock}`
}

/**
 * Fold rows of the same transaction that are listed next to each other into one group, keeping the list order.
 * Operations inside a group are ordered as they executed: op_in_trx, then operation id.
 */
export function groupOpsByTx(rows: OpView[]): OpGroup[] {
  const groups: OpGroup[] = []
  let current: OpGroup | null = null
  let currentKey: string | null = null
  for (const row of rows) {
    const key = txGroupKey(row)
    if (current && key && key === currentKey) {
      current.ops.push(row)
      continue
    }
    current = { key: key ? `${key}@${row.key}` : `row:${row.key}`, ops: [row] }
    currentKey = key
    groups.push(current)
  }
  for (const group of groups) {
    if (group.ops.length < 2) continue
    group.ops = [...group.ops].sort(
      (a, b) => a.opInTrx - b.opInTrx || a.opNum - b.opNum,
    )
  }
  return groups
}

/**
 * Summed fee of the grouped rows when every fee is in the same asset; null when assets differ or no fee is known.
 * A zero fee does not decide the asset: virtual fills can record a zero fee in the asset that paid it.
 */
export function sumGroupFees(ops: OpView[]): Amount | null {
  // Virtual operations inside a transaction (order fills, cancellations) record the market fee in the
  // asset received, not the transaction fee. Counting them made the assets differ, so the merged row
  // showed "—". Sum only the real operations' fees; a group of only virtual operations keeps its own fees.
  const real = ops.filter((op) => !(op.virtual || isVirtualType(op.type)))
  return sumFees(real.length ? real : ops)
}

/**
 * Nonzero fees of the virtual operations in a group that also has real operations, summed per asset.
 * These are market fees charged in the asset received by the fill, so they are listed beside the
 * transaction fee instead of being added to it. Empty when the group has no real operation.
 */
export function groupVirtualFees(ops: OpView[]): Amount[] {
  const isVirtual = (op: OpView) => op.virtual || isVirtualType(op.type)
  if (!ops.some((op) => !isVirtual(op))) return []
  const byAsset = new Map<string, bigint>()
  for (const op of ops) {
    if (!isVirtual(op) || !op.fee) continue
    let value: bigint
    try {
      value = BigInt(String(op.fee.amount))
    } catch {
      continue
    }
    if (value <= 0n) continue
    byAsset.set(op.fee.asset_id, (byAsset.get(op.fee.asset_id) ?? 0n) + value)
  }
  return [...byAsset].map(([asset_id, amount]) => ({ amount: amount.toString(), asset_id }))
}

function sumFees(ops: OpView[]): Amount | null {
  let asset: string | null = null
  let total = 0n
  let seen = false
  let zeroAsset: string | null = null
  for (const op of ops) {
    if (!op.fee) continue
    seen = true
    let value: bigint
    try {
      value = BigInt(String(op.fee.amount))
    } catch {
      return null
    }
    if (value === 0n) {
      zeroAsset ??= op.fee.asset_id
      continue
    }
    if (asset == null) asset = op.fee.asset_id
    else if (asset !== op.fee.asset_id) return null
    total += value
  }
  const id = asset ?? zeroAsset
  return seen && id ? { amount: total.toString(), asset_id: id } : null
}

/**
 * Collect up to `limit` complete transaction groups from a newest-first stream of raw operations.
 *
 * We keep reading until the first operation of group `limit + 1` arrives (or the stream ends).
 * That guarantees group `limit` is never split across a page boundary and gives an exact `hasNext`
 * and `nextCursor` (the oldest `opNum` of group `limit`).
 */
export async function collectGroupedOps(
  limit: number,
  fetchChunk: (cursor: number | null, size: number) => Promise<GroupedChunk>,
  initialCursor: number | null = null,
  seed: OpView[] = [],
): Promise<GroupedPageResult & { leftover: OpView[] }> {
  const target = Math.max(1, limit)
  const groups: OpView[][] = []
  let lastKey: string | null = null
  let cursor = initialCursor
  const seen = new Set<string>()
  let done = false
  let totalFetched = 0
  let chunks = 0
  let leftover: OpView[] = []

  const absorb = (batch: OpView[]): boolean => {
    let progressed = false
    for (let i = 0; i < batch.length; i++) {
      const row = batch[i]!
      if (row.opNum > 0 && (cursor == null || row.opNum < cursor)) {
        cursor = row.opNum
        progressed = true
      }
      if (seen.has(row.key)) continue
      seen.add(row.key)
      totalFetched += 1
      const key = txGroupKey(row)
      if (groups.length > 0 && key != null && key === lastKey) {
        groups[groups.length - 1]!.push(row)
      } else {
        if (groups.length >= target) {
          // We just saw the first op of group target + 1: the first `target` groups are complete.
          leftover = batch.slice(i)
          groups.push([row])
          lastKey = key
          return progressed
        }
        groups.push([row])
        lastKey = key
      }
    }
    return progressed
  }

  if (seed.length) {
    absorb(seed)
  }

  while (groups.length <= target && !done && chunks < MAX_CHUNKS) {
    const remainingGroups = target + 1 - groups.length
    const chunkSize =
      chunks === 0
        ? Math.min(500, Math.max(target * 5, 120))
        : Math.min(600, Math.max(60, Math.ceil(remainingGroups * Math.max(1, totalFetched / Math.max(1, groups.length)) * 1.3)))
    const res = await fetchChunk(cursor, chunkSize)
    chunks += 1
    done = res.done || res.rows.length === 0
    const progressed = absorb(res.rows)
    if (!progressed && !done) done = true
  }

  const hasNext = groups.length > target || !done
  const pageGroups = groups.slice(0, target)
  const rows = pageGroups.flat()
  const lastRow = rows[rows.length - 1]
  const nextCursor = hasNext && lastRow && lastRow.opNum > 0 ? lastRow.opNum : null
  return { rows, groupCount: pageGroups.length, hasNext, nextCursor, leftover }
}

function getBoundaryCache(cacheKey: string, reset = false): BoundaryCache {
  const now = Date.now()
  const existing = boundaryCache.get(cacheKey)
  if (!reset && existing && now - existing.at < CACHE_TTL_MS) {
    existing.at = now
    return existing
  }
  if (boundaryCache.size >= MAX_CACHE_KEYS) {
    const oldest = boundaryCache.keys().next().value
    if (oldest !== undefined) boundaryCache.delete(oldest)
  }
  const fresh: BoundaryCache = { cursors: new Map([[1, null]]), at: now }
  boundaryCache.set(cacheKey, fresh)
  return fresh
}

/**
 * Fetch 1-based `page` of `pageSize` complete transaction groups using cached page-boundary cursors.
 *
 * - Page 1 always starts fresh from the newest operation and refreshes the cached boundary for page 2.
 * - Navigating forward/backward hits the cached boundary directly (zero duplicate or split transactions).
 * - Direct loads of nearby pages (within 5 pages of a cached boundary) walk forward while reusing leftover ops.
 * - Deep jumps fall back to `deepJump` when provided.
 */
export async function collectGroupedPageAt(options: {
  cacheKey: string
  page: number
  pageSize: number
  fetchChunk: (cursor: number | null, size: number) => Promise<GroupedChunk>
  deepJump?: (page: number, pageSize: number) => Promise<GroupedPageResult>
}): Promise<GroupedPageResult> {
  const page = Math.max(1, Math.floor(options.page))
  const pageSize = Math.max(1, Math.floor(options.pageSize))

  if (page === 1) {
    const cache = getBoundaryCache(options.cacheKey, true)
    const res = await collectGroupedOps(pageSize, options.fetchChunk, null)
    if (res.hasNext && res.nextCursor != null) cache.cursors.set(2, res.nextCursor)
    return { rows: res.rows, groupCount: res.groupCount, hasNext: res.hasNext, nextCursor: res.nextCursor }
  }

  const cache = getBoundaryCache(options.cacheKey, false)
  if (cache.cursors.has(page)) {
    const cursor = cache.cursors.get(page) ?? null
    const res = await collectGroupedOps(pageSize, options.fetchChunk, cursor)
    if (res.hasNext && res.nextCursor != null) cache.cursors.set(page + 1, res.nextCursor)
    return { rows: res.rows, groupCount: res.groupCount, hasNext: res.hasNext, nextCursor: res.nextCursor }
  }

  // Find the highest cached page below the requested page.
  let startPage = 1
  for (const cachedPage of cache.cursors.keys()) {
    if (cachedPage < page && cachedPage > startPage) startPage = cachedPage
  }

  if (page - startPage <= WALK_MAX_PAGES || !options.deepJump) {
    let cursor = cache.cursors.get(startPage) ?? null
    let seed: OpView[] = []
    let last: GroupedPageResult = { rows: [], groupCount: 0, hasNext: false, nextCursor: null }
    for (let p = startPage; p <= page; p++) {
      const res = await collectGroupedOps(pageSize, options.fetchChunk, cursor, seed)
      if (res.hasNext && res.nextCursor != null) cache.cursors.set(p + 1, res.nextCursor)
      last = { rows: res.rows, groupCount: res.groupCount, hasNext: res.hasNext, nextCursor: res.nextCursor }
      if (!res.hasNext) {
        if (p < page) return { rows: [], groupCount: 0, hasNext: false, nextCursor: null }
        break
      }
      cursor = res.nextCursor
      seed = res.leftover
    }
    return last
  }

  const jumped = await options.deepJump(page, pageSize)
  if (jumped.hasNext && jumped.nextCursor != null) cache.cursors.set(page + 1, jumped.nextCursor)
  return jumped
}

/**
 * Drop the leading partial transaction from a raw-offset jump when `prevOp` (the op immediately before
 * the offset) belongs to the same transaction as `rows[0]`.
 */
export function skipLeadingPartialTx(rows: OpView[], prevOp?: OpView): OpView[] {
  if (!prevOp || !rows.length) return rows
  const prevKey = txGroupKey(prevOp)
  if (!prevKey) return rows
  let start = 0
  while (start < rows.length && txGroupKey(rows[start]!) === prevKey) start += 1
  return start > 0 ? rows.slice(start) : rows
}
