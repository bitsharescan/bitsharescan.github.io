import type { Amount } from "./directory.ts"
import type { OpView } from "./ops.ts"

export type OpGroup = { key: string; ops: OpView[] }

const TXID = /^[0-9a-f]{40}$/i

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
