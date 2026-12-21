import { fetchBlockHeaders } from "./chain.ts"
import { asBig } from "./format.ts"
import { feePayerOf } from "./feePayer.ts"
import { asAmount, hydrateOps, isVirtualType } from "./ops.ts"
import type { OpView, SignedOp } from "./ops.ts"
import { db, hist } from "./node.ts"
import type { OpPage } from "./history.ts"
import { locKey, resolveTxIdsForLocations } from "./txid.ts"
import { rememberOpBlocks } from "./oploc.ts"

/**
 * Account activity straight from the node's history API, for when the operation index (Elasticsearch)
 * is missing, as on a testnet, or down.
 *
 * - Newest-first browsing uses get_relative_account_history. Its numbers are the account's own operation
 *   sequence (1 = first ever), so page k starts at `total_ops - (k - 1) * size`.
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

/** Sequence numbers covered by one get_account_history_by_operations call (the node allows 100). */
const WINDOW = 100
/** Windows scanned for one type-filtered view: the newest 4,000 operations. */
const MAX_WINDOWS = 40
const PARALLEL = 4

export type NodeScan = { total: number; retained: number; scanned: number; partial: boolean }

const scans = new Map<string, { matches: HistoryRow[]; seen: Set<string>; nextTop: number; windows: number; done: boolean; lowest: number; stamp: number }>()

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
      virtual: Boolean(row.is_virtual) || isVirtualType(type),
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

async function relativePage(accountId: string, page: number, size: number) {
  const stats = await accountStats(accountId)
  const retained = Math.max(0, stats.total - stats.removed)
  const start = stats.total - (page - 1) * size
  let rows: HistoryRow[] = []
  if (start >= stats.lowest && retained > 0) {
    rows = await hist<HistoryRow[]>("get_relative_account_history", [accountId, 0, size, start])
    // The node may return rows from before its retention floor on some builds; keep what it gave.
  }
  const out = await toViews(rows ?? [])
  return { rows: out, stats, retained }
}

async function filteredPage(accountId: string, type: number, page: number, size: number) {
  const stats = await accountStats(accountId)
  const retained = Math.max(0, stats.total - stats.removed)
  const key = `${accountId}|${type}`
  let scan = scans.get(key)
  // A new operation moves "newest", so drop a scan made before it.
  if (!scan || scan.stamp !== stats.total) {
    scan = { matches: [], seen: new Set(), nextTop: stats.total, windows: 0, done: retained === 0, lowest: stats.lowest, stamp: stats.total }
    scans.set(key, scan)
  }
  const wanted = page * size
  while (!scan.done && scan.matches.length < wanted && scan.windows < MAX_WINDOWS) {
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
    for (const detail of details) {
      for (const row of detail.operation_history_objs ?? []) {
        if (scan.seen.has(row.id)) continue
        scan.seen.add(row.id)
        scan.matches.push(row)
      }
    }
    scan.windows += calls.length
    scan.nextTop = top
  }
  const partial = !scan.done
  const slice = scan.matches.slice((page - 1) * size, page * size)
  return { rows: await toViews(slice), stats, retained, matches: scan.matches.length, windows: scan.windows, done: scan.done, partial }
}

/** Fallback for fetchAccountOps. `page` is 1-based. */
export async function fetchAccountOpsFromNode(accountId: string, page: number, pageSize: number, type: number | null): Promise<OpPage> {
  const size = Math.min(pageSize, WINDOW)
  if (type == null) {
    const { rows, stats, retained } = await relativePage(accountId, page, size)
    return {
      rows,
      total: retained,
      relation: "eq",
      source: "node",
      node: { total: stats.total, retained, scanned: retained, partial: retained < stats.total },
    }
  }
  const result = await filteredPage(accountId, type, page, size)
  return {
    rows: result.rows,
    total: result.matches,
    relation: result.done ? "eq" : "gte",
    source: "node",
    node: { total: result.stats.total, retained: result.retained, scanned: Math.min(result.retained, result.windows * (WINDOW - 1)), partial: result.partial || result.retained < result.stats.total },
  }
}
