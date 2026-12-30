import type { OpView } from "./ops.ts"
import { asPositiveAmount } from "./ops.ts"
import { parseChainJson } from "./json.ts"

/** Distinct accounts charged a network fee, in order of first appearance. */
export function transactionFeePayers(ops: OpView[]): { account: string; count: number; first: OpView }[] {
  const payers = new Map<string, { account: string; count: number; first: OpView }>()
  for (const op of ops) {
    // fill_order's fee is a market fee, and unpaid virtual operations do not make their related account a fee payer.
    if (!op.feePayer || op.type === 4) continue
    if (op.virtual && !asPositiveAmount(op.fee)) continue
    const existing = payers.get(op.feePayer)
    if (existing) existing.count += 1
    else payers.set(op.feePayer, { account: op.feePayer, count: 1, first: op })
  }
  return [...payers.values()]
}

/**
 * Some nodes omit operation_results when reading an old transaction. Restore them from the operation index,
 * aligned with the signed operations. Leave any results returned by the node untouched.
 */
export function rawTransactionWithResults<T extends { operations?: unknown[]; operation_results?: unknown[] }>(signed: T, ops: OpView[]): T {
  if (Array.isArray(signed.operation_results) && signed.operation_results.length) return signed
  if (!Array.isArray(signed.operations) || !signed.operations.length) return signed
  const results: unknown[] = []
  for (let i = 0; i < signed.operations.length; i++) {
    const operation = signed.operations[i]
    const type = Array.isArray(operation) ? operation[0] : undefined
    const op = ops.find((row) => !row.virtual && row.opInTrx === i && row.type === type)
    if (!op) return signed
    let result: unknown
    if (op.rawResult) {
      try {
        result = parseChainJson(op.rawResult)
      } catch {
        result = undefined
      }
    }
    if (!(Array.isArray(result) && result.length === 2)) {
      if (!op.result || typeof op.result.which !== "number") return signed
      result = [op.result.which, op.result.data ?? {}]
    }
    results.push(result)
  }
  return { ...signed, operation_results: results }
}
