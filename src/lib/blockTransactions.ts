import type { Amount } from "./directory.ts"
import { asAmount, asPositiveAmount, coreAmount, type OpView } from "./ops.ts"
import { sumGroupFees } from "./txGroups.ts"

const OBJECT_ID = /^\d+\.\d+\.\d+$/

/** Explicit targets of each signed operation; the fee is never treated as the transferred amount. */
const TARGET_FIELDS: Record<number, string[]> = {
  0: ["to"],
  2: ["order"],
  5: ["name"],
  7: ["account_to_list"],
  9: ["new_owner"],
  11: ["asset_to_update"],
  12: ["asset_to_update"],
  13: ["asset_to_update"],
  14: ["issue_to_account"],
  16: ["asset_id"],
  18: ["asset_to_settle"],
  19: ["asset_id"],
  23: ["proposal"],
  24: ["proposal"],
  25: ["authorized_account"],
  26: ["authorized_account", "permission_to_update"],
  27: ["withdraw_from_account"],
  32: ["owner"],
  33: ["vesting_balance"],
  38: ["to"],
  41: ["to"],
  47: ["asset_id"],
  48: ["new_issuer"],
  49: ["to"],
  50: ["htlc_id"],
  52: ["htlc_id"],
  59: ["asset_a", "asset_b"],
  60: ["pool"],
  61: ["pool"],
  62: ["pool"],
  63: ["pool"],
  65: ["fund_id"],
  66: ["fund_id"],
  67: ["fund_id"],
  68: ["fund_id"],
  70: ["offer_id"],
  71: ["offer_id"],
  72: ["offer_id"],
  73: ["deal_id"],
  75: ["pool"],
  76: ["deal_id"],
  77: ["order"],
}

const AMOUNT_FIELDS: Record<number, string[]> = {
  0: ["amount"],
  1: ["amount_to_sell"],
  3: ["delta_debt", "delta_collateral"],
  14: ["asset_to_issue"],
  15: ["amount_to_reserve"],
  17: ["amount"],
  25: ["withdrawal_limit"],
  26: ["withdrawal_limit"],
  27: ["amount_to_withdraw"],
  32: ["amount"],
  33: ["amount"],
  37: ["total_claimed"],
  38: ["amount"],
  39: ["amount"],
  41: ["amount"],
  43: ["amount_to_claim"],
  47: ["amount_to_claim"],
  49: ["amount_to_transfer", "amount"],
  57: ["amount"],
  58: ["amount_for_new_target"],
  62: ["share_amount"],
  63: ["amount_to_sell"],
  67: ["borrow_amount"],
  68: ["repay_amount"],
  72: ["borrow_amount"],
  73: ["repay_amount"],
  77: ["delta_amount_to_sell"],
}

export type BlockTxTarget = { kind: "object" | "asset" | "name"; id: string }

export function blockTxTargets(op: OpView | undefined): BlockTxTarget[] {
  if (!op) return []
  const b = op.body
  const fields = TARGET_FIELDS[op.type] ?? (op.type <= 77 ? [] : ["to", "target", "recipient"])
  const result: BlockTxTarget[] = []
  for (const field of fields) {
    const value = b[field]
    if (typeof value !== "string" || !value) continue
    if (op.type === 5) result.push({ kind: "name", id: value })
    else if (OBJECT_ID.test(value)) {
      // A vesting balance created for oneself has no separate counterparty.
      if (op.type === 32 && value === op.feePayer) continue
      result.push({ kind: value.startsWith("1.3.") ? "asset" : "object", id: value })
    }
  }
  return result
}

function pairedAmount(b: Record<string, unknown>): Amount | null {
  if (typeof b.asset_type !== "string") return null
  if (typeof b.balance === "number" || typeof b.balance === "string") return { amount: b.balance, asset_id: b.asset_type }
  return null
}

export function blockTxAmounts(op: OpView | undefined): Amount[] {
  if (!op) return []
  const b = op.body
  if (op.type === 16 || op.type === 34) {
    const value = coreAmount(op.type === 16 ? b.amount : b.daily_pay)
    return value ? [value] : []
  }
  if (op.type === 61) return [asAmount(b.amount_a), asAmount(b.amount_b)].filter((a): a is Amount => a !== null)
  if (op.type === 64 || op.type === 69) {
    const direct = asAmount(b.balance) ?? pairedAmount(b)
    return direct ? [direct] : []
  }
  if (op.type === 45) {
    const value = asPositiveAmount(b.additional_collateral) ?? asPositiveAmount(b.debt_covered)
    return value ? [value] : []
  }
  const fields = AMOUNT_FIELDS[op.type]
  if (fields) {
    for (const field of fields) {
      const value = asAmount(b[field])
      if (!value) continue
      // Prefer the changed side of a margin update, while keeping an explicit zero otherwise.
      if (fields.length > 1 && op.type === 3 && String(value.amount) === "0") continue
      return [value]
    }
    return []
  }
  for (const [key, value] of Object.entries(b)) {
    if (key === "fee" || key === "extensions") continue
    const amount = asAmount(value)
    if (amount) return [amount]
  }
  return []
}

/** Total transaction fee, kept separate for each asset when the operations paid in different assets. */
export function blockTxFees(ops: OpView[]): Amount[] {
  const total = sumGroupFees(ops)
  if (total) return [total]
  const sums = new Map<string, bigint>()
  for (const op of ops) {
    if (!op.fee) continue
    try {
      sums.set(op.fee.asset_id, (sums.get(op.fee.asset_id) ?? 0n) + BigInt(String(op.fee.amount)))
    } catch {
      // Leave malformed fee data out of the summary; the expanded operation still shows it.
    }
  }
  return [...sums].filter(([, amount]) => amount !== 0n).map(([asset_id, amount]) => ({ asset_id, amount: amount.toString() }))
}
