import { fetchBlockHeaders } from "./chain.ts"
import { asBig } from "./format.ts"
import { feePayerOf } from "./feePayer.ts"
import { asAmount, hydrateOps, isVirtualNodeOp } from "./ops.ts"
import type { OpKind } from "./ops.ts"
import type { OpView, SignedOp } from "./ops.ts"
import { db, hist } from "./node.ts"
import type { OpPage } from "./history.ts"
import { locKey, resolveTxIdsForLocations } from "./txid.ts"
import { rememberOpBlocks } from "./oploc.ts"
import { groupOpsByTx } from "./txGroups.ts"

/**
 * Account activity straight from the node's history API, for when the operation index (Elasticsearch)
 * is missing, as on a testnet, or down.
 *
 * - Newest-first browsing uses get_relative_account_history. Its numbers are the account's own operation
 *   sequence (1 = first ever), walked in windows so each page shows a full `pageSize` of transaction groups
 *   without splitting a transaction across page boundaries.
 * - A type filter uses get_account_history_by_operations. That call filters inside a window of
 *   sequence numbers (window = [start, start + limit - 1] on current nodes) and its `total_count` is the
 *   window size, not the number of matches, so matches are collected window by window over the newest
 *   operations (capped).
 * - Nodes only keep an account's newest operations (statistics.removed_ops of them are gone), so the
 *   history is shallow on busy accounts.
 */

type HistoryRow = {
  id: string
  op: SignedOp
  result?: [number, unknown]
  block_num: number
  trx_in_block?: number
  op_in_trx?: number
  virtual_op?: number
  is_virtual?: boolean
  block_time?: string
}

type Detail = { total_count?: number; operation_history_objs?: HistoryRow[] }
type Stats = { total_ops?: number | string; removed_ops?: number | string }

/** Sequence numbers covered by one node history call (the node allows 100). */
const WINDOW = 100
/** Windows scanned for one view: up to the newest 4,000 operations. */
const MAX_WINDOWS = 40
const PARALLEL = 3

export type NodeScan = { total: number; retained: number; scanned: number; partial: boolean }

type CachedScan = {
  views: OpView[]
  seen: Set<string>
  nextTop: number
  windows: number
  done: boolean
  lowest: number
  stamp: number
}

const scans = new Map<string, CachedScan>()

function statsId(accountId: string) {
  return `2.6.${accountId.split(".")[2] ?? ""}`
}

async function accountStats(accountId: string) {
  const rows = await db<Array<Stats | null>>("get_objects", [[statsId(accountId)]])
  const stats = rows?.[0]
  if (!stats) throw new Error(`No statistics object for ${accountId}`)
  const total = Number(asBig(stats.total_ops ?? 0))
  const removed = Number(asBig(stats.removed_ops ?? 0))
  return { total, removed, lowest: removed + 1 }
}

async function toViews(rows: HistoryRow[]): Promise<OpView[]> {
  if (!rows.length) return []
  const missing = [...new Set(rows.filter((row) => !row.block_time).map((row) => row.block_num))]
  const times = new Map<number, string>()
  if (missing.length) {
    try {
      for (const header of await fetchBlockHeaders(missing)) times.set(header.num, header.time)
    } catch {
      /* rows still show without a time */
    }
  }
  const views = rows.map((row): OpView => {
    const [type, body] = [row.op?.[0] ?? -1, row.op?.[1] ?? {}]
    const opNum = Number(row.id.split(".")[2] ?? 0)
    return {
      key: row.id,
      opId: row.id,
      opNum,
      type,
      virtual: isVirtualNodeOp(row, type),
      blockNum: row.block_num,
      time: row.block_time ?? times.get(row.block_num) ?? "",
      // The history API does not return the transaction id; filled in below from the node.
      trxId: "",
      trxInBlock: row.trx_in_block ?? 0,
      opInTrx: row.op_in_trx ?? 0,
      feePayer: feePayerOf(type, body),
      fee: asAmount(body.fee) ?? undefined,
      body,
      result: row.result ? { which: row.result[0], data: row.result[1] } : undefined,
      // Read from the node's history API: links to #/op carry the block for the no-index fallback.
      nodeTx: true,
    }
  })
  rememberOpBlocks(views)
  // Compute each transaction id from the node (get_transaction_hex_without_sig + SHA-256). Virtual operations
  // such as fills usually point at the signed transaction that caused them; block-level virtual operations
  // point past the block's transactions and stay without an id.
  try {
    const ids = await resolveTxIdsForLocations(rows.map((row) => ({ blockNum: row.block_num, trxInBlock: row.trx_in_block ?? 0 })))
    for (const view of views) {
      const id = ids.get(locKey(view.blockNum, view.trxInBlock))
      if (id) {
        view.trxId = id
        view.nodeTx = true
      }
    }
  } catch {
    /* rows still show, linked by operation id */
  }
  await hydrateOps(views)
  return views
}

function getOrCreateScan(key: string, stats: { total: number; lowest: number }, retained: number): CachedScan {
  let scan = scans.get(key)
  // A new operation moves "newest", so drop a scan made before it.
  if (!scan || scan.stamp !== stats.total) {
    scan = { views: [], seen: new Set(), nextTop: stats.total, windows: 0, done: retained === 0, lowest: stats.lowest, stamp: stats.total }
    scans.set(key, scan)
  }
  return scan
}

function matchesKind(view: OpView, kind: OpKind) {
  if (kind === "real") return !view.virtual
  if (kind === "virtual") return view.virtual
  return true
}

/** Views kept by the real/virtual toggle, before they are folded by transaction. */
function kindViews(views: OpView[], kind: OpKind) {
  return kind === "all" ? views : views.filter((view) => matchesKind(view, kind))
}

async function relativePage(accountId: string, page: number, pageSize: number, kind: OpKind) {
  const stats = await accountStats(accountId)
  const retained = Math.max(0, stats.total - stats.removed)
  const scan = getOrCreateScan(`${accountId}|all`, stats, retained)
  const wantedGroups = page * pageSize

  while (!scan.done && scan.windows < MAX_WINDOWS) {
    if (groupOpsByTx(kindViews(scan.views, kind)).length > wantedGroups) break
    const calls: Array<[number, number]> = []
    let top = scan.nextTop
    while (calls.length < PARALLEL && scan.windows + calls.length < MAX_WINDOWS && top >= scan.lowest) {
      const limit = Math.min(WINDOW, top - scan.lowest + 1)
      calls.push([limit, top])
      top -= limit
      if (top < scan.lowest) {
        scan.done = true
        break
      }
    }
    if (!calls.length) {
      scan.done = true
      break
    }
    const batches = await Promise.all(
      calls.map(([limit, start]) => hist<HistoryRow[]>("get_relative_account_history", [accountId, 0, limit, start])),
    )
    const fresh: HistoryRow[] = []
    let emptyBatch = false
    for (let i = 0; i < batches.length; i++) {
      const rows = batches[i] ?? []
      if (!rows.length) emptyBatch = true
      for (const row of rows) {
        if (scan.seen.has(row.id)) continue
        scan.seen.add(row.id)
        fresh.push(row)
      }
    }
    scan.windows += calls.length
    scan.nextTop = top
    if (fresh.length) {
      scan.views.push(...(await toViews(fresh)))
    } else if (emptyBatch) {
      scan.done = true
    }
  }

  const kept = kindViews(scan.views, kind)
  const groups = groupOpsByTx(kept)
  const slice = groups.slice((page - 1) * pageSize, page * pageSize)
  const hasNext = groups.length > wantedGroups || !scan.done
  return {
    rows: slice.flatMap((group) => group.ops),
    groupCount: slice.length,
    hasNext,
    stats,
    retained,
    matches: kept.length,
    windows: scan.windows,
    done: scan.done,
    partial: !scan.done,
  }
}

async function filteredPage(accountId: string, type: number, page: number, pageSize: number, kind: OpKind) {
  const stats = await accountStats(accountId)
  const retained = Math.max(0, stats.total - stats.removed)
  const scan = getOrCreateScan(`${accountId}|${type}`, stats, retained)
  const wantedGroups = page * pageSize

  while (!scan.done && scan.windows < MAX_WINDOWS) {
    if (groupOpsByTx(kindViews(scan.views, kind)).length > wantedGroups) break
    // Windows overlap by one sequence number so a node that counts the window edge differently still leaves no gap.
    const calls: Array<[number, number]> = []
    let top = scan.nextTop
    while (calls.length < PARALLEL && scan.windows + calls.length < MAX_WINDOWS) {
      const lower = Math.max(scan.lowest, top - (WINDOW - 1))
      calls.push([lower, top - lower + 1])
      if (lower <= scan.lowest) {
        scan.done = true
        break
      }
      top = lower
    }
    const details = await Promise.all(calls.map(([lower, limit]) => hist<Detail>("get_account_history_by_operations", [accountId, [type], lower, limit])))
    const fresh: HistoryRow[] = []
    for (const detail of details) {
      for (const row of detail.operation_history_objs ?? []) {
        if (scan.seen.has(row.id)) continue
        scan.seen.add(row.id)
        fresh.push(row)
      }
    }
    scan.windows += calls.length
    scan.nextTop = top
    if (fresh.length) {
      scan.views.push(...(await toViews(fresh)))
    }
  }

  const kept = kindViews(scan.views, kind)
  const groups = groupOpsByTx(kept)
  const slice = groups.slice((page - 1) * pageSize, page * pageSize)
  const hasNext = groups.length > wantedGroups || !scan.done
  const partial = !scan.done
  return {
    rows: slice.flatMap((group) => group.ops),
    groupCount: slice.length,
    hasNext,
    stats,
    retained,
    matches: kept.length,
    windows: scan.windows,
    done: scan.done,
    partial,
  }
}

/** Fallback for fetchAccountOps. `page` is 1-based. */
export async function fetchAccountOpsFromNode(accountId: string, page: number, pageSize: number, type: number | null, kind: OpKind = "all"): Promise<OpPage> {
  if (type == null && kind === "all") {
    const { rows, groupCount, hasNext, stats, retained } = await relativePage(accountId, page, pageSize, kind)
    return {
      rows,
      total: retained,
      relation: "eq",
      source: "node",
      hasNext,
      groupCount,
      node: { total: stats.total, retained, scanned: retained, partial: retained < stats.total },
    }
  }
  // A real/virtual filter walks the same cached windows as a type filter (all operation types when none is chosen).
  const result = type == null ? await relativePage(accountId, page, pageSize, kind) : await filteredPage(accountId, type, page, pageSize, kind)
  return {
    rows: result.rows,
    total: result.matches,
    relation: result.done ? "eq" : "gte",
    source: "node",
    hasNext: result.hasNext,
    groupCount: result.groupCount,
    node: { total: result.stats.total, retained: result.retained, scanned: Math.min(result.retained, result.windows * (WINDOW - 1)), partial: result.partial || result.retained < result.stats.total },
  }
}
