import { asAmount, collateralBidRefund, coreAmount } from "./ops.ts"
import type { OpView } from "./ops.ts"
import type { Amount } from "./directory.ts"
import { asBig } from "./format.ts"

/**
 * Per-account fund movements inside one transaction, summed from the operations and their
 * results (including virtual fill operations). Funds moved into or back out of the account's
 * own open limit orders are not counted; the fills of those orders are. There are no
 * historical balances in the public API, so this is a sum of movements, not a before/after diff.
 */

export type AssetTotals = Map<string, bigint>

export type AccountFlow = {
  account: string
  paid: AssetTotals
  received: AssetTotals
  /** Network fees of signed operations plus market / margin-call fees of fills. */
  fees: AssetTotals
  net: AssetTotals
}

export type RouteHop = { kind: "pool" | "order"; paid: Amount; received: Amount; ref: string }

export type RouteSummary = {
  account: string
  borrowed: Amount[]
  repaid: Amount[]
  loanFees: Amount[]
  hops: RouteHop[]
  /** Asset symbols in hop order, e.g. BTS → USDT → BTS. */
  path: string[]
  net: AssetTotals
}

export type NetFlowResult = {
  accounts: AccountFlow[]
  routes: RouteSummary[]
  /** Operation types whose amounts are not modelled; only their fees are counted. */
  uncounted: number[]
}

const FEE_ONLY = new Set([
  1, 2, 5, 6, 7, 8, 9, 10, 11, 12, 13, 18, 19, 20, 21, 22, 23, 24, 25, 26, 28, 29, 30, 31, 34, 35, 36, 40, 41, 46, 48, 50, 52, 54, 55, 56, 58, 59, 60, 75, 76, 77,
])

function add(map: AssetTotals, amount: Amount | null | undefined, sign = 1n) {
  if (!amount) return
  const value = asBig(amount.amount) * sign
  if (value === 0n) return
  map.set(amount.asset_id, (map.get(amount.asset_id) ?? 0n) + value)
}

function amounts(value: unknown): Amount[] {
  if (!Array.isArray(value)) return []
  return value.map(asAmount).filter((row): row is Amount => row != null)
}

function str(value: unknown): string {
  return typeof value === "string" ? value : ""
}

function resultObject(op: OpView): Record<string, unknown> | null {
  const data = op.result?.data
  return data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : null
}

export function computeNetFlows(ops: OpView[]): NetFlowResult {
  const flows = new Map<string, AccountFlow>()
  const uncounted = new Set<number>()
  const flow = (account: string): AccountFlow | null => {
    if (!account) return null
    let row = flows.get(account)
    if (!row) {
      row = { account, paid: new Map(), received: new Map(), fees: new Map(), net: new Map() }
      flows.set(account, row)
    }
    return row
  }
  const pay = (account: string, amount: Amount | null | undefined) => {
    const row = flow(account)
    if (row) add(row.paid, amount)
  }
  const receive = (account: string, amount: Amount | null | undefined) => {
    const row = flow(account)
    if (row) add(row.received, amount)
  }
  const fee = (account: string, amount: Amount | null | undefined) => {
    const row = flow(account)
    if (row) add(row.fees, amount)
  }

  for (const op of ops) {
    const b = op.body
    // Network fee. Virtual operations executed by a proposal or created by on_fill still pay their network fee, so only
    // fill_order (op 4, whose fee is the market fee counted in case 4) is skipped. Confidential transfers (40/41) pay
    // their fee out of the blinded inputs, not from the temp-account (1.2.4) they are recorded under.
    if (op.type !== 4 && op.type !== 40 && op.type !== 41 && op.fee && asBig(op.fee.amount) > 0n) fee(op.feePayer, op.fee)
    const result = resultObject(op)
    switch (op.type) {
      case 0: // transfer
      case 38: // override_transfer
        pay(str(b.from), asAmount(b.amount))
        receive(str(b.to), asAmount(b.amount))
        break
      case 3: {
        // call_order_update: collateral goes into the position, borrowed debt comes out.
        const who = str(b.funding_account)
        const collateral = asAmount(b.delta_collateral)
        const debt = asAmount(b.delta_debt)
        if (collateral) {
          const v = asBig(collateral.amount)
          if (v > 0n) pay(who, collateral)
          else if (v < 0n) receive(who, { amount: -v, asset_id: collateral.asset_id })
        }
        if (debt) {
          const v = asBig(debt.amount)
          if (v > 0n) receive(who, debt)
          else if (v < 0n) pay(who, { amount: -v, asset_id: debt.asset_id })
        }
        break
      }
      case 4: {
        // fill_order. A limit or settle fill charges the market fee out of `receives`;
        // a margin-call fill (1.8.x) already includes its fee in `pays`.
        const who = str(b.account_id)
        const pays = asAmount(b.pays)
        const receives = asAmount(b.receives)
        const marketFee = asAmount(b.fee)
        if (str(b.order_id).startsWith("1.8.") && pays && marketFee && marketFee.asset_id === pays.asset_id) {
          pay(who, { amount: asBig(pays.amount) - asBig(marketFee.amount), asset_id: pays.asset_id })
        } else {
          pay(who, pays)
        }
        receive(who, receives)
        fee(who, marketFee)
        break
      }
      case 14: // asset_issue
        receive(str(b.issue_to_account), asAmount(b.asset_to_issue))
        break
      case 15: // asset_reserve
        pay(str(b.payer), asAmount(b.amount_to_reserve))
        break
      case 16: // asset_fund_fee_pool
        pay(str(b.from_account), coreAmount(b.amount))
        break
      case 17: {
        // asset_settle: instant settlement returns paid/received; otherwise the amount waits in a settle order.
        const paid = amounts(result?.paid)
        const received = amounts(result?.received)
        if (paid.length || received.length) {
          for (const row of paid) pay(str(b.account), row)
          for (const row of received) receive(str(b.account), row)
          for (const row of amounts(result?.fees)) fee(str(b.account), row)
        } else {
          pay(str(b.account), asAmount(b.amount))
        }
        break
      }
      case 42: // asset_settle_cancel
        receive(str(b.account), asAmount(b.amount))
        break
      case 27: // withdraw_permission_claim
        pay(str(b.withdraw_from_account), asAmount(b.amount_to_withdraw))
        receive(str(b.withdraw_to_account), asAmount(b.amount_to_withdraw))
        break
      case 32: // vesting_balance_create
        pay(str(b.creator), asAmount(b.amount))
        break
      case 33: // vesting_balance_withdraw
        receive(str(b.owner), asAmount(b.amount))
        break
      case 37: // balance_claim
        receive(str(b.deposit_to_account), asAmount(b.total_claimed))
        break
      case 39: // transfer_to_blind
        pay(str(b.from), asAmount(b.amount))
        break
      case 41: // transfer_from_blind
        receive(str(b.to), asAmount(b.amount))
        break
      case 43: // asset_claim_fees
        receive(str(b.issuer), asAmount(b.amount_to_claim))
        break
      case 44: // fba_distribute
        receive(str(b.account_id), coreAmount(b.amount))
        break
      case 45: // bid_collateral
        // debt_covered = 0 is the refund of a cancelled bid: the bidder gets the collateral back.
        {
          const refund = collateralBidRefund(b)
          if (refund) receive(str(b.bidder), refund)
          else pay(str(b.bidder), asAmount(b.additional_collateral))
        }
        break
      case 47: // asset_claim_pool
        receive(str(b.issuer), asAmount(b.amount_to_claim))
        break
      case 49: // htlc_create
        pay(str(b.from), asAmount(b.amount))
        break
      case 51: // htlc_redeemed
        receive(str(b.to), asAmount(b.amount))
        break
      case 53: // htlc_refund
        receive(str(b.to), asAmount(b.amount) ?? asAmount(b.htlc_amount))
        break
      case 57: // ticket_create
        pay(str(b.account), asAmount(b.amount))
        break
      case 61: // liquidity_pool_deposit
      case 62: // liquidity_pool_withdraw
      case 63: {
        // liquidity_pool_exchange; the pool fees are already taken out of `received`.
        const who = str(b.account)
        for (const row of amounts(result?.paid)) pay(who, row)
        for (const row of amounts(result?.received)) receive(who, row)
        // Deposits and withdrawals only report the moved amounts in the operation result; without it they are uncounted.
        if (op.type !== 63 && !result?.paid && !result?.received) uncounted.add(op.type)
        if (!result?.paid && op.type === 63) {
          pay(who, asAmount(b.amount_to_sell))
          uncounted.add(op.type)
        }
        break
      }
      case 66: // samet_fund_update
      case 71: {
        // credit_offer_update: a positive delta_amount moves funds from the owner into the fund / offer, a negative one returns them.
        const delta = asAmount(b.delta_amount)
        if (delta) {
          const v = asBig(delta.amount)
          if (v > 0n) pay(str(b.owner_account), delta)
          else if (v < 0n) receive(str(b.owner_account), { amount: -v, asset_id: delta.asset_id })
        }
        break
      }
      case 64: // samet_fund_create
        pay(str(b.owner_account), asAmount({ amount: b.balance, asset_id: b.asset_type }))
        break
      case 65: // samet_fund_delete: the remaining balance is returned to the owner (operation result)
      case 70: // credit_offer_delete
        receive(str(b.owner_account), asAmount(result))
        break
      case 67: // samet_fund_borrow
        receive(str(b.borrower), asAmount(b.borrow_amount))
        break
      case 68: // samet_fund_repay
        pay(str(b.account), asAmount(b.repay_amount))
        pay(str(b.account), asAmount(b.fund_fee))
        break
      case 69: // credit_offer_create
        pay(str(b.owner_account), asAmount({ amount: b.balance, asset_id: b.asset_type }))
        break
      case 72: // credit_offer_accept
        receive(str(b.borrower), asAmount(b.borrow_amount))
        pay(str(b.borrower), asAmount(b.collateral))
        break
      case 74: // credit_deal_expired: the deal's collateral is handed to the credit offer owner
        receive(str(b.offer_owner), asAmount(b.collateral))
        break
      case 73: // credit_deal_repay
        pay(str(b.account), asAmount(b.repay_amount))
        pay(str(b.account), asAmount(b.credit_fee))
        for (const row of amounts(result?.received)) receive(str(b.account), row)
        break
      default:
        if (!FEE_ONLY.has(op.type)) uncounted.add(op.type)
    }
  }

  for (const row of flows.values()) {
    for (const [asset, value] of row.received) row.net.set(asset, (row.net.get(asset) ?? 0n) + value)
    for (const [asset, value] of row.paid) row.net.set(asset, (row.net.get(asset) ?? 0n) - value)
    for (const [asset, value] of row.fees) row.net.set(asset, (row.net.get(asset) ?? 0n) - value)
  }
  const accounts = [...flows.values()].filter((row) => row.paid.size || row.received.size || row.fees.size)
  return { accounts, routes: computeRoutes(ops, flows), uncounted: [...uncounted].sort((a, b) => a - b) }
}

function computeRoutes(ops: OpView[], flows: Map<string, AccountFlow>): RouteSummary[] {
  const byAccount = new Map<string, RouteSummary>()
  const route = (account: string) => {
    let row = byAccount.get(account)
    if (!row) {
      row = { account, borrowed: [], repaid: [], loanFees: [], hops: [], path: [], net: flows.get(account)?.net ?? new Map() }
      byAccount.set(account, row)
    }
    return row
  }
  // Taker fills of the same order in one operation are merged into one hop.
  const orderHops = new Map<string, RouteHop>()
  for (const op of ops) {
    const b = op.body
    if (op.type === 67) {
      const amount = asAmount(b.borrow_amount)
      if (amount) route(str(b.borrower)).borrowed.push(amount)
    } else if (op.type === 68) {
      const repaid = asAmount(b.repay_amount)
      const fee = asAmount(b.fund_fee)
      const row = route(str(b.account))
      if (repaid) row.repaid.push(repaid)
      if (fee && asBig(fee.amount) > 0n) row.loanFees.push(fee)
    } else if (op.type === 72) {
      const amount = asAmount(b.borrow_amount)
      if (amount) route(str(b.borrower)).borrowed.push(amount)
    } else if (op.type === 73) {
      const repaid = asAmount(b.repay_amount)
      const fee = asAmount(b.credit_fee)
      const row = route(str(b.account))
      if (repaid) row.repaid.push(repaid)
      if (fee && asBig(fee.amount) > 0n) row.loanFees.push(fee)
    } else if (op.type === 63) {
      const data = resultObject(op)
      const paid = amounts(data?.paid)[0] ?? asAmount(b.amount_to_sell)
      const received = amounts(data?.received)[0] ?? asAmount(b.min_to_receive)
      if (paid && received) route(str(b.account)).hops.push({ kind: "pool", paid, received, ref: str(b.pool) })
    } else if (op.type === 4 && b.is_maker === false) {
      const pays = asAmount(b.pays)
      const receives = asAmount(b.receives)
      const fee = asAmount(b.fee)
      if (!pays || !receives) continue
      const net = { amount: asBig(receives.amount) - (fee && fee.asset_id === receives.asset_id ? asBig(fee.amount) : 0n), asset_id: receives.asset_id }
      const key = `${str(b.account_id)}|${str(b.order_id)}|${op.opInTrx}`
      const hop = orderHops.get(key)
      if (hop && hop.paid.asset_id === pays.asset_id && hop.received.asset_id === receives.asset_id) {
        hop.paid = { amount: asBig(hop.paid.amount) + asBig(pays.amount), asset_id: pays.asset_id }
        hop.received = { amount: asBig(hop.received.amount) + asBig(net.amount), asset_id: receives.asset_id }
      } else {
        const next: RouteHop = { kind: "order", paid: pays, received: net, ref: str(b.order_id) }
        orderHops.set(key, next)
        route(str(b.account_id)).hops.push(next)
      }
    }
  }
  const out: RouteSummary[] = []
  for (const row of byAccount.values()) {
    const loan = row.borrowed.length > 0
    if (!loan && row.hops.length < 2) continue
    const path: string[] = []
    for (const hop of row.hops) {
      if (!path.length) path.push(hop.paid.asset_id)
      if (path[path.length - 1] !== hop.paid.asset_id) path.push(hop.paid.asset_id)
      path.push(hop.received.asset_id)
    }
    row.path = path
    out.push(row)
  }
  return out
}

export function totalsToAmounts(map: AssetTotals): Amount[] {
  return [...map.entries()].filter(([, value]) => value !== 0n).map(([asset_id, amount]) => ({ asset_id, amount }))
}
