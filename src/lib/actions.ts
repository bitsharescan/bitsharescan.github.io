import { assetFeeSummaryBits } from "./ops.ts"
import { feeRatePercent } from "./format.ts"
import { translate } from "./i18n.tsx"
import {
  accountName,
  assetSymbolBit,
  asAmount,
  collateralBidRefund,
  coreAmount,
  creditRepayBits,
  creditDealExpiredBits,
  executeBidBits,
  htlcRedeemedBits,
  htlcRefundBits,
  isAutoRepayAtExpiry,
  flashRepayBits,
  limitOrderUpdateDetailBits,
  limitOrderCreateBits,
  limitOrderCancelBits,
  callOrderUpdateBits,
  fillOrderBits,
  accountUpdateBits,
  accountWhitelistBits,
  feedProducersBits,
  assetSettleBits,
  globalSettleBits,
  publishFeedBits,
  witnessUpdateBits,
  proposalUpdateBits,
  proposalDeleteBits,
  withdrawPermissionBits,
  vestingCreateBits,
  workerCreateBits,
  settleCancelBits,
  htlcExtendBits,
  ticketUpdateBits,
  poolUpdateBits,
  creditDealUpdateBits,
  limitOrderUpdateHeadBits,
  creditRepayReturnedBits,
  genericSummaryBits,
  accountTransferBits,
  isCollateralBidCancel,
  fbaDistributeBits,
  sametFundUpdateBits,
  creditOfferUpdateBits,
  witnessCreateBits,
  committeeCreateBits,
  committeeUpdateBits,
  globalParametersBits,
  customOpBits,
  assertBits,
  customAuthorityBits,
  blindTransferBits,
  deletedObjectBit,
  NULL_ACCOUNT,
  lockLabel,
  moneyBits,
  namedAmountBits,
  objectBit,
  opLabel,
  phrase,
  summarizeBits,
  summaryText,
  opSummaryBits,
  OPERATIONS,
  whoBit,
  type OpView,
  type SummaryBit,
} from "./ops.ts"

/**
 * Etherscan-style "Transaction Action": one human-readable sentence per operation,
 * built only from the operation body (and its result, when the index has one).
 * Account names and asset symbols are resolved at render time by SummaryBits.
 */

/** Append the balance returned by a delete operation (its result is a plain amount), like the summary does. */
function withReturned(bits: SummaryBit[], op: OpView): SummaryBit[] {
  const returned = asAmount(op.result?.data)
  if (!returned) return bits
  return [...bits, { kind: "arrow" }, ...moneyBits(returned)]
}

function receivedBits(op: OpView): SummaryBit[] {
  const data = op.result?.data
  if (!data || typeof data !== "object" || !("received" in data)) return []
  const received = (data as { received?: unknown }).received
  if (!Array.isArray(received)) return []
  const bits: SummaryBit[] = []
  for (const item of received) {
    if (!asAmount(item)) continue
    if (bits.length) bits.push(", ")
    bits.push(...moneyBits(item))
  }
  return bits
}

const lockText = lockLabel

/**
 * Generic fallback for the Transaction Action list. `compact` drops the leading "{op} by {who}"
 * (the row already shows the type badge) and the fee payer repeated inside the field summary.
 */
function genericActionBits(op: OpView, compact: boolean): SummaryBit[] {
  const who = whoBit(op.feePayer)
  const details = genericSummaryBits(op.body)
  if (!compact) {
    const head = phrase("{op} by {who}", { op: opLabel(op.type, op.body.order_id, undefined, op), who })
    return details.length ? [...head, " · ", ...details] : head
  }
  const groups: SummaryBit[][] = [[]]
  for (const bit of details) {
    if (bit === " · ") groups.push([])
    else groups[groups.length - 1]!.push(bit)
  }
  const kept = groups.filter((group) => {
    if (!group.length) return false
    const only = group.length === 1 ? group[0] : null
    return !(only && typeof only === "object" && only.kind === "account" && only.id === op.feePayer)
  })
  const out: SummaryBit[] = [who]
  for (const group of kept) out.push(" · ", ...group)
  return out
}

export function opActionBits(op: OpView, btsUsd?: number | null, opts: { compact?: boolean } = {}): SummaryBit[] {
  const b = op.body
  switch (op.type) {
    case 0: {
      const bits = phrase("Transfer {amount} from {from} to {to}", { amount: moneyBits(b.amount, btsUsd), from: whoBit(b.from), to: whoBit(b.to) })
      return b.to === NULL_ACCOUNT ? [...bits, ...phrase(" · burn", {})] : bits
    }
    case 1:
      return limitOrderCreateBits(b, op, true)
    case 2:
      return limitOrderCancelBits(b, op, true)
    case 3:
      return callOrderUpdateBits(b, true)
    case 4:
      return fillOrderBits(b, true)
    case 5:
      return phrase("{registrar} created account {name}, referrer {referrer}", {
        registrar: whoBit(b.registrar),
        name: accountName(b.name),
        referrer: whoBit(b.referrer),
      })
    case 6:
      return accountUpdateBits(b, true)
    case 7:
      return accountWhitelistBits(b)
    case 9:
      return accountTransferBits(b, true)
    case 8:
      return phrase("{account} upgraded membership to {level}", {
        account: whoBit(b.account_to_upgrade),
        level: translate(b.upgrade_to_lifetime_member ? "lifetime" : "annual"),
      })
    case 10:
      return assetFeeSummaryBits(op.type, b, phrase("{who} created asset {symbol}", { who: whoBit(b.issuer), symbol: assetSymbolBit(b.symbol) }))
    case 14:
      return phrase("{issuer} issued {amount} to {to}", { issuer: whoBit(b.issuer), amount: moneyBits(b.asset_to_issue), to: whoBit(b.issue_to_account) })
    case 15:
      return phrase("{who} reserved (burned) {amount}", { who: whoBit(b.payer), amount: moneyBits(b.amount_to_reserve) })
    case 16:
      return phrase("{who} funded the fee pool of {asset} with {amount}", {
        who: whoBit(b.from_account),
        asset: whoBit(b.asset_id),
        amount: moneyBits(coreAmount(b.amount)),
      })
    case 11:
      return assetFeeSummaryBits(op.type, b, phrase("{who} updated options of asset {asset}", { who: whoBit(b.issuer), asset: whoBit(b.asset_to_update) }))
    case 12:
      return phrase("{who} updated BitAsset parameters of {asset}", { who: whoBit(b.issuer), asset: whoBit(b.asset_to_update) })
    case 13:
      return feedProducersBits(b, true)
    case 17:
      return assetSettleBits(b, op, true)
    case 18:
      return globalSettleBits(b, true)
    case 19:
      return publishFeedBits(b, true)
    case 21:
      return witnessUpdateBits(b, true)
    case 22: {
      const n = Array.isArray(b.proposed_ops) ? b.proposed_ops.length : 0
      return phrase(n === 1 ? "{account} created a proposal with {n} operation" : "{account} created a proposal with {n} operations", {
        account: whoBit(b.fee_paying_account),
        n: String(n),
      })
    }
    case 23:
      return proposalUpdateBits(b, true)
    case 24:
      return proposalDeleteBits(b, op, true)
    case 25:
      return withdrawPermissionBits(b, "create", true)
    case 26:
      return withdrawPermissionBits(b, "update", true)
    case 27:
      return withdrawPermissionBits(b, "claim", true)
    case 28:
      return withdrawPermissionBits(b, "delete", true)
    case 32:
      return vestingCreateBits(b, true)
    case 33:
      return phrase("{owner} withdrew {amount} from a vesting balance", { owner: whoBit(b.owner), amount: moneyBits(b.amount) })
    case 34:
      return workerCreateBits(b, true)
    case 37:
      return phrase("{owner} claimed balance {amount}", { owner: whoBit(b.deposit_to_account), amount: moneyBits(b.total_claimed) })
    case 38:
      return phrase("{issuer} forcibly moved {amount} from {from} to {to}", {
        issuer: whoBit(b.issuer),
        amount: moneyBits(b.amount),
        from: whoBit(b.from),
        to: whoBit(b.to),
      })
    case 39:
      return phrase(Array.isArray(b.outputs) && b.outputs.length === 1 ? "{from} moved {amount} into {n} confidential output" : "{from} moved {amount} into {n} confidential outputs", {
        from: whoBit(b.from),
        amount: moneyBits(b.amount),
        n: String(Array.isArray(b.outputs) ? b.outputs.length : 0),
      })
    case 40:
      return blindTransferBits(b)
    case 41:
      return phrase(Array.isArray(b.inputs) && b.inputs.length === 1 ? "{to} received {amount} from {n} confidential input" : "{to} received {amount} from {n} confidential inputs", {
        to: whoBit(b.to),
        amount: moneyBits(b.amount),
        n: String(Array.isArray(b.inputs) ? b.inputs.length : 0),
      })
    case 42:
      return settleCancelBits(b, true)
    case 43:
      return phrase("{who} claimed {amount} in asset fees", { who: whoBit(b.issuer), amount: moneyBits(b.amount_to_claim) })
    case 44:
      return fbaDistributeBits(b)
    case 45: {
      const refund = collateralBidRefund(b)
      if (refund) return phrase("Collateral bid refund {amount} to {who}", { amount: moneyBits(refund), who: whoBit(b.bidder) })
      if (isCollateralBidCancel(b)) return phrase("{who} cancelled their collateral bid", { who: whoBit(b.bidder) })
      if (!asAmount(b.additional_collateral) && !asAmount(b.debt_covered)) return genericActionBits(op, Boolean(opts.compact))
      return phrase("{who} bid {collateral} collateral for {debt} debt", { who: whoBit(b.bidder), collateral: moneyBits(b.additional_collateral), debt: moneyBits(b.debt_covered) })
    }
    case 46:
      return executeBidBits(b)
    case 47:
      return phrase("{who} claimed {amount} from the fee pool of {asset}", { who: whoBit(b.issuer), amount: moneyBits(b.amount_to_claim), asset: whoBit(b.asset_id) })
    case 48:
      return phrase("{who} transferred issuer of {asset} to {new_issuer}", { who: whoBit(b.issuer), asset: whoBit(b.asset_to_update), new_issuer: whoBit(b.new_issuer) })
    case 49:
      return phrase("{from} locked {amount} in an HTLC for {to}", {
        from: whoBit(b.from),
        amount: moneyBits(b.amount_to_transfer ?? b.amount),
        to: whoBit(b.to),
      })
    case 50:
      return phrase("{who} redeemed HTLC {htlc}", { who: whoBit(b.redeemer), htlc: deletedObjectBit(b.htlc_id) })
    case 51:
      return htlcRedeemedBits(b)
    case 52:
      return htlcExtendBits(b, true)
    case 53:
      return htlcRefundBits(b, true)
    case 57:
      return phrase("{who} locked {amount} as {lock}", { who: whoBit(b.account), amount: moneyBits(b.amount), lock: lockText(b.target_type) })
    case 58:
      return ticketUpdateBits(b, true)
    case 59:
      return phrase("{who} created liquidity pool {a}/{b}", { who: whoBit(b.account), a: whoBit(b.asset_a), b: whoBit(b.asset_b) })
    case 60:
      return phrase("{who} deleted liquidity pool {pool}", { who: whoBit(b.account), pool: deletedObjectBit(b.pool) })
    case 61:
      return phrase("{who} deposited {a} and {b} into pool {pool}", {
        who: whoBit(b.account),
        a: moneyBits(b.amount_a),
        b: moneyBits(b.amount_b),
        pool: objectBit(b.pool, "pool"),
      })
    case 62: {
      const received = receivedBits(op)
      const vars = { who: whoBit(b.account), amount: moneyBits(b.share_amount), pool: objectBit(b.pool, "pool"), received }
      return received.length
        ? phrase("{who} redeemed {amount} from pool {pool} and received {received}", vars)
        : phrase("{who} redeemed {amount} from pool {pool}", vars)
    }
    case 63: {
      const received = receivedBits(op)
      const vars = {
        who: whoBit(b.account),
        sell: moneyBits(b.amount_to_sell),
        receive: moneyBits(b.min_to_receive),
        received,
        pool: objectBit(b.pool, "pool"),
      }
      return received.length
        ? phrase("{who} swapped {sell} for {received} in pool {pool}", vars)
        : phrase("{who} swapped {sell} for at least {receive} in pool {pool}", vars)
    }
    case 64:
      return phrase("{who} created flash fund with {amount}, fee {fee}", {
        who: whoBit(b.owner_account),
        amount: namedAmountBits(b, "balance", "asset_type"),
        fee: feeRatePercent(b.fee_rate as number),
      })
    case 65:
      return withReturned(phrase("{who} deleted flash fund {id}", { who: whoBit(b.owner_account), id: deletedObjectBit(b.fund_id) }), op)
    case 66:
      return sametFundUpdateBits(b, true)
    case 67:
      return phrase("{who} flash-borrowed {amount} from fund {fund}", { who: whoBit(b.borrower), amount: moneyBits(b.borrow_amount), fund: objectBit(b.fund_id, "fund") })
    case 68:
      return flashRepayBits(b, true)
    case 69:
      return phrase("{who} offered {amount} for lending, rate {fee}", {
        who: whoBit(b.owner_account),
        amount: namedAmountBits(b, "balance", "asset_type"),
        fee: feeRatePercent(b.fee_rate as number),
      })
    case 70:
      return withReturned(phrase("{who} deleted credit offer {id}", { who: whoBit(b.owner_account), id: deletedObjectBit(b.offer_id) }), op)
    case 71:
      return creditOfferUpdateBits(b, true)
    case 72:
      return phrase("{who} borrowed {amount} against {collateral} from offer {offer}", {
        who: whoBit(b.borrower),
        amount: moneyBits(b.borrow_amount),
        collateral: moneyBits(b.collateral),
        offer: objectBit(b.offer_id, "offer"),
      })
    case 73:
      return creditRepayReturnedBits(creditRepayBits(b, true, isAutoRepayAtExpiry(op)), op)
    case 74:
      return creditDealExpiredBits(b)
    case 75:
      return poolUpdateBits(b, true)
    case 76:
      return creditDealUpdateBits(b, true)
    case 77: {
      const bits = limitOrderUpdateHeadBits(b, op, true)
      const details = limitOrderUpdateDetailBits(b)
      if (!details.length) return bits
      return [...bits, { kind: "arrow" }, ...details]
    }
    case 20:
      return witnessCreateBits(b, true)
    case 29:
      return committeeCreateBits(b, true)
    case 30:
      return committeeUpdateBits(b, true)
    case 31:
      return globalParametersBits(b, true)
    case 35:
      return customOpBits(b, true)
    case 36:
      return assertBits(b, true)
    case 54:
      return customAuthorityBits(b, "create", true)
    case 55:
      return customAuthorityBits(b, "update", true)
    case 56:
      return customAuthorityBits(b, "delete", true)
    default:
      return genericActionBits(op, Boolean(opts.compact))
  }
}

export function opActionText(op: OpView): string {
  return summaryText(opActionBits(op))
}

/** The operations tab uses the same full sentences as the overview, including the account that acted. */
export function transactionOpSummaryBits(op: OpView): SummaryBit[] {
  const full = opSummaryBits(op)
  if (!OPERATIONS[op.type]) return full
  if (op.type === 0 && (typeof op.body.from !== "string" || !op.body.from)) return full
  if (op.type === 73) return creditRepayReturnedBits(creditRepayBits(op.body, true, isAutoRepayAtExpiry(op)), op)
  const action = opActionBits(op, null)
  const base = summarizeBits(op.type, op.body, op)
  const out = [...action]
  if (op.type === 59 && typeof op.body.share_asset === "string" && op.body.share_asset) {
    out.push(...phrase(" · share {symbol}", { symbol: whoBit(op.body.share_asset) }))
  }
  // Keep any result that the previous summary appended, unless the full sentence already includes it.
  const same = (a: SummaryBit, b: SummaryBit) => JSON.stringify(a) === JSON.stringify(b)
  if (full.length > base.length && base.every((bit, index) => same(bit, full[index]!))) {
    const suffix = full.slice(base.length)
    const first = suffix[0]
    const rest = first && typeof first !== "string" && first.kind === "arrow" ? suffix.slice(1) : suffix
    const restText = summaryText(rest)
    if (restText && !summaryText(action).includes(restText)) out.push(...suffix)
  }
  return out
}
