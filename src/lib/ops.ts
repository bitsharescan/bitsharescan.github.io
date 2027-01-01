import { accountLabel, assetSymbol, peekAsset, resolveAccounts, resolveAssets } from "./directory.ts"
import type { Amount } from "./directory.ts"
import { feePayerOf } from "./feePayer.ts"
import { assetFees, assetOperationOptions, assetOperationTakerFee } from "./assetFees.ts"
import { feeRatePercent, formatRaw, protocolPercent, formatTime, formatUsdParen, toFloat } from "./format.ts"
import { translate } from "./i18n.tsx"
import { isRtl } from "./locale.ts"
import { parseChainJson } from "./json.ts"

/** bitshares-core ticket.hpp enum: the chain JSON carries target_type as an integer, other sources as the name. */
const TICKET_TYPE_NAMES = ["liquid", "lock_180_days", "lock_360_days", "lock_720_days", "lock_forever"]

export function lockLabel(type: unknown): string {
  const names: Record<string, string> = {
    liquid: "liquid",
    lock_180_days: "180-day lock",
    lock_360_days: "360-day lock",
    lock_720_days: "720-day lock",
    lock_forever: "permanent lock",
  }
  const numeric = typeof type === "number" ? type : typeof type === "string" && /^\d+$/.test(type) ? Number(type) : null
  const key = numeric != null ? (TICKET_TYPE_NAMES[numeric] ?? "") : typeof type === "string" ? type : ""
  return translate(names[key] ?? (key ? key.replaceAll("_", " ") : "lock"))
}

export type OpResult = { which?: number; data?: unknown }

export type OpView = {
  key: string
  opId: string
  opNum: number
  type: number
  virtual: boolean
  blockNum: number
  time: string
  trxId: string
  trxInBlock: number
  opInTrx: number
  /** The transaction id was computed from the node because the operation index was unavailable; links carry the block location. */
  nodeTx?: boolean
  feePayer: string
  fee?: Amount
  /** Transaction list rows only: how many operations the whole transaction holds and their summed core-asset fee. */
  trxOpCount?: number
  trxFee?: Amount
  body: Record<string, unknown>
  result?: OpResult
  /** Original serialized result from the operation index, when available. */
  rawResult?: string
}

export const OPERATIONS: { slug: string; label: string; virtual?: boolean }[] = [
  { slug: "transfer", label: "Transfer" },
  { slug: "limit_order_create", label: "Limit Order Create" },
  { slug: "limit_order_cancel", label: "Limit Order Cancel" },
  { slug: "call_order_update", label: "Call Order Update" },
  { slug: "fill_order", label: "Fill Order", virtual: true },
  { slug: "account_create", label: "Account Create" },
  { slug: "account_update", label: "Account Update" },
  { slug: "account_whitelist", label: "Account Whitelist" },
  { slug: "account_upgrade", label: "Account Upgrade" },
  { slug: "account_transfer", label: "Account Transfer" },
  { slug: "asset_create", label: "Asset Create" },
  { slug: "asset_update", label: "Asset Update" },
  { slug: "asset_update_bitasset", label: "Asset Update BitAsset" },
  { slug: "asset_update_feed_producers", label: "Update Feed Producers" },
  { slug: "asset_issue", label: "Asset Issue" },
  { slug: "asset_reserve", label: "Asset Reserve" },
  { slug: "asset_fund_fee_pool", label: "Fund Fee Pool" },
  { slug: "asset_settle", label: "Asset Settle" },
  { slug: "asset_global_settle", label: "Global Settlement" },
  { slug: "asset_publish_feed", label: "Publish Feed" },
  { slug: "witness_create", label: "Witness Create" },
  { slug: "witness_update", label: "Witness Update" },
  { slug: "proposal_create", label: "Proposal Create" },
  { slug: "proposal_update", label: "Proposal Update" },
  { slug: "proposal_delete", label: "Proposal Delete" },
  { slug: "withdraw_permission_create", label: "Withdraw Permission Create" },
  { slug: "withdraw_permission_update", label: "Withdraw Permission Update" },
  { slug: "withdraw_permission_claim", label: "Withdraw Permission Claim" },
  { slug: "withdraw_permission_delete", label: "Withdraw Permission Delete" },
  { slug: "committee_member_create", label: "Committee Create" },
  { slug: "committee_member_update", label: "Committee Update" },
  { slug: "committee_member_update_global_parameters", label: "Committee Parameters" },
  { slug: "vesting_balance_create", label: "Vesting Balance Create" },
  { slug: "vesting_balance_withdraw", label: "Vesting Balance Withdraw" },
  { slug: "worker_create", label: "Worker Create" },
  { slug: "custom", label: "Custom" },
  { slug: "assert", label: "Assert" },
  { slug: "balance_claim", label: "Balance Claim" },
  { slug: "override_transfer", label: "Override Transfer" },
  { slug: "transfer_to_blind", label: "Transfer to Blind" },
  { slug: "blind_transfer", label: "Blind Transfer" },
  { slug: "transfer_from_blind", label: "Transfer from Blind" },
  { slug: "asset_settle_cancel", label: "Settlement Cancelled", virtual: true },
  { slug: "asset_claim_fees", label: "Claim Asset Fees" },
  { slug: "fba_distribute", label: "Fee-Backed Distribute", virtual: true },
  { slug: "bid_collateral", label: "Bid Collateral" },
  { slug: "execute_bid", label: "Execute Bid", virtual: true },
  { slug: "asset_claim_pool", label: "Claim Asset Pool" },
  { slug: "asset_update_issuer", label: "Update Issuer" },
  { slug: "htlc_create", label: "HTLC Create" },
  { slug: "htlc_redeem", label: "HTLC Redeem" },
  { slug: "htlc_redeemed", label: "HTLC Redeemed", virtual: true },
  { slug: "htlc_extend", label: "HTLC Extend" },
  { slug: "htlc_refund", label: "HTLC Refund", virtual: true },
  { slug: "custom_authority_create", label: "Custom Authority Create" },
  { slug: "custom_authority_update", label: "Custom Authority Update" },
  { slug: "custom_authority_delete", label: "Custom Authority Delete" },
  { slug: "ticket_create", label: "Ticket Create" },
  { slug: "ticket_update", label: "Ticket Update" },
  { slug: "liquidity_pool_create", label: "Pool Create" },
  { slug: "liquidity_pool_delete", label: "Pool Delete" },
  { slug: "liquidity_pool_deposit", label: "Pool Deposit" },
  { slug: "liquidity_pool_withdraw", label: "Pool Withdraw" },
  { slug: "liquidity_pool_exchange", label: "Pool Exchange" },
  { slug: "samet_fund_create", label: "Same-T Fund Create" },
  { slug: "samet_fund_delete", label: "Same-T Fund Delete" },
  { slug: "samet_fund_update", label: "Same-T Fund Update" },
  { slug: "samet_fund_borrow", label: "Same-T Borrow" },
  { slug: "samet_fund_repay", label: "Same-T Repay" },
  { slug: "credit_offer_create", label: "Credit Offer Create" },
  { slug: "credit_offer_delete", label: "Credit Offer Delete" },
  { slug: "credit_offer_update", label: "Credit Offer Update" },
  { slug: "credit_offer_accept", label: "Credit Offer Accept" },
  { slug: "credit_deal_repay", label: "Credit Deal Repay" },
  { slug: "credit_deal_expired", label: "Credit Deal Default", virtual: true },
  { slug: "liquidity_pool_update", label: "Pool Update" },
  { slug: "credit_deal_update", label: "Credit Deal Update" },
  { slug: "limit_order_update", label: "Limit Order Update" },
]

/** Call orders (margin positions) are object type 1.8.x. Limit orders are 1.7.x; force settlements are 1.4.x. */
export function isMarginCallOrderId(orderId: unknown): boolean {
  return typeof orderId === "string" && orderId.startsWith("1.8.")
}

/** Force-settlement orders are object type 1.4.x. */
export function isForceSettlementOrderId(orderId: unknown): boolean {
  return typeof orderId === "string" && orderId.startsWith("1.4.")
}

/** STEALTH is the only asset with a buyback program; its buyback account is 1.2.107093 (stealth-buyback). */
const BUYBACK_ACCOUNTS = new Set(["1.2.107093"])
/** Furthest expiration bitshares-core allows (time_point_sec::maximum()), used by maintenance buyback orders. */
const MAX_EXPIRATION = "2106-02-07T06:28:15"

function feeIsZero(body: Record<string, unknown>): boolean {
  const fee = asAmount(body.fee)
  if (!fee) return true
  try {
    return BigInt(String(fee.amount)) === 0n
  } catch {
    return false
  }
}

/**
 * Maintenance buyback orders: at each maintenance interval the chain places a limit order for the buyback
 * account (fee 0, expiration at the maximum) and cancels it right away if it did not fill. Both operations are
 * virtual and stored outside any transaction. Other virtual creates outside a transaction are orders placed by
 * proposals that executed at their expiration; they carry a normal fee, so they are not buyback orders.
 */
export function isBuybackOrderCreate(op: OpView | undefined): boolean {
  if (!op || op.type !== 1 || !opIsVirtual(op) || !outsideTransaction(op)) return false
  return feeIsZero(op.body) && String(op.body.expiration ?? "").startsWith(MAX_EXPIRATION)
}

/** The cancel of a maintenance buyback order (see isBuybackOrderCreate). */
export function isBuybackOrderCancel(op: OpView | undefined): boolean {
  if (!op || op.type !== 2 || !opIsVirtual(op) || !outsideTransaction(op)) return false
  return typeof op.body.fee_paying_account === "string" && BUYBACK_ACCOUNTS.has(op.body.fee_paying_account) && feeIsZero(op.body)
}

/** A virtual credit_deal_repay stored outside any transaction is the chain's automatic repayment at expiry. */
export function isAutoRepayAtExpiry(op: OpView | undefined): boolean {
  if (!op || op.type !== 73 || !opIsVirtual(op)) return false
  return outsideTransaction(op)
}

/** Virtual operations never charge a network fee unless the chain generated a fee-paying operation (on_fill orders). */
export function isZeroFeeVirtualOp(op: OpView | undefined): boolean {
  if (!op) return false
  if (!(op.virtual || isVirtualType(op.type) || op.trxId === "")) return false
  return !op.fee || feeIsZero({ fee: op.fee })
}

/**
 * Label of an operation. For fill_order, `fillKind` (from lib/fillKind.ts) tells a call order (1.8.x)
 * filled by a force settlement apart from one filled by a margin call; without it a 1.8.x fill is a margin call.
 */

export function opLabel(type: number, orderId?: unknown, fillKind?: "force-settlement" | "settled-margin" | "margin-call", view?: OpView): string {
  if (type === 2 && view) {
    const kind = cancelKindOf(view)
    if (kind === "buyback") return translate("Buyback Order Cancelled")
    if (kind === "expired") return translate("Order Expired")
    if (kind === "remainder") return translate("Remainder Auto-Cancelled")
  }
  if (type === 1 && isBuybackOrderCreate(view)) return translate("Buyback Order (Maintenance)")
  if (type === 73 && isAutoRepayAtExpiry(view)) return translate("Auto-repaid at expiry")
  if (type === 42) return translate("Settlement Cancelled")
  if (type === 74) return translate("Credit Deal Default")
  if ((type === 1 || type === 77) && isAutoOnFillOrder(view)) {
    return translate(type === 1 ? "Auto Order (on_fill)" : "Auto Order Update (on_fill)")
  }
  if (OPERATIONS[type]?.slug === "fill_order") {
    if (fillKind === "force-settlement" || isForceSettlementOrderId(orderId)) return translate("Force Settlement Fill")
    if (isMarginCallOrderId(orderId)) {
      return fillKind === "settled-margin" ? translate("Settled Margin Fill") : translate("Margin Call Fill")
    }
  }
  const op = OPERATIONS[type]
  if (!op) return translate("Operation {n}", { n: type })
  return translate(op.label)
}

export function isVirtualType(type: number): boolean {
  return Boolean(OPERATIONS[type]?.virtual)
}

/** History filter: every operation, only signed (real) operations, or only virtual operations. */
export type OpKind = "all" | "real" | "virtual"

export function parseOpKind(value: string | null | undefined): OpKind {
  return value === "real" || value === "virtual" ? value : "all"
}

/** Operation types that only ever appear as virtual operations. */
export const VIRTUAL_OP_TYPES: number[] = OPERATIONS.flatMap((op, index) => (op.virtual ? [index] : []))

/**
 * Whether an operation is virtual, matching the "virtual" badge in history tables.
 *
 * The operation index does not carry one reliable flag for the whole chain: `is_virtual` is only indexed from
 * about September 2023, `virtual_op` counts virtual operations inside their transaction or block sequence (so the
 * first virtual operation of a block-level sequence has virtual_op 0), and a few always-virtual types are stored
 * without either flag. Operations the chain applied outside any signed transaction (expired orders, proposal
 * executions, committee actions) are stored with an empty transaction id. An operation is virtual when any of
 * these marks it.
 */
export function isVirtualEsOp(hist: { is_virtual?: boolean; virtual_op?: number }, type: number, trxId: string | undefined): boolean {
  return Boolean(hist.is_virtual) || Number(hist.virtual_op ?? 0) > 0 || isVirtualType(type) || trxId === ""
}

/** Same rule for rows read from a node's history API, which returns `is_virtual`. */
export function isVirtualNodeOp(row: { is_virtual?: boolean; virtual_op?: number }, type: number): boolean {
  return Boolean(row.is_virtual) || Number(row.virtual_op ?? 0) > 0 || isVirtualType(type)
}

/** Elasticsearch clauses that select virtual operations (see isVirtualEsOp). */
export function esVirtualClauses(): Record<string, unknown>[] {
  return [
    { term: { "operation_history.is_virtual": true } },
    { range: { "operation_history.virtual_op": { gt: 0 } } },
    { terms: { operation_type: VIRTUAL_OP_TYPES } },
    { term: { "block_data.trx_id.keyword": "" } },
  ]
}

export function asAmount(value: unknown): Amount | null {
  if (!value || typeof value !== "object") return null
  if (!("amount" in value) || !("asset_id" in value)) return null
  const amount = (value as Amount).amount
  const assetId = (value as Amount).asset_id
  if (typeof assetId !== "string") return null
  if (typeof amount !== "string" && typeof amount !== "number" && typeof amount !== "bigint") return null
  return { amount, asset_id: assetId }
}

/** Like asAmount, but null when the amount is missing or not greater than zero. */
export function asPositiveAmount(value: unknown): Amount | null {
  const amount = asAmount(value)
  if (!amount) return null
  try {
    if (BigInt(String(amount.amount)) <= 0n) return null
  } catch {
    return null
  }
  return amount
}

/**
 * Some operations (asset_fund_fee_pool, fba_distribute) carry a bare share_type that is always
 * the core asset (BTS, 1.3.0). Accepts that or an ordinary amount object.
 */
export function coreAmount(value: unknown): Amount | null {
  const amount = asAmount(value)
  if (amount) return amount
  if (typeof value === "number" || typeof value === "string" || typeof value === "bigint") {
    return { amount: value, asset_id: "1.3.0" }
  }
  return null
}

export type SummaryBit =
  | string
  | { kind: "account"; id: string }
  | { kind: "asset"; id: string }
  | { kind: "account-name"; name: string }
  | { kind: "asset-symbol"; symbol: string }
  | { kind: "object"; id: string }
  /** An object id shown as plain monospace text, for objects the chain has already deleted (expired credit deals). */
  | { kind: "mono"; text: string }
  | { kind: "arrow" }
  | { kind: "usd-estimate"; usd: number }

const LRI = "\u2066"
const PDI = "\u2069"

function ltrText(value: string): string {
  if (!value || !isRtl()) return value
  return `${LRI}${value}${PDI}`
}

export function summaryText(bits: SummaryBit[]): string {
  return bits.map((bit) => {
    if (typeof bit === "string") return bit
    if (bit.kind === "arrow") return isRtl() ? " ← " : " → "
    if (bit.kind === "account") return ltrText(accountLabel(bit.id))
    if (bit.kind === "asset") return ltrText(assetSymbol(bit.id))
    if (bit.kind === "account-name") return ltrText(bit.name)
    if (bit.kind === "asset-symbol") return ltrText(bit.symbol)
    if (bit.kind === "mono") return ltrText(bit.text)
    if (bit.kind === "usd-estimate") return ltrText(` ${formatUsdParen(bit.usd)}`)
    return ltrText(bit.id)
  }).join("")
}

function textBits(value: string): SummaryBit[] {
  if (!value) return []
  const parts = value.split(/(\s*→\s*)/)
  const bits: SummaryBit[] = []
  for (const part of parts) {
    if (!part) continue
    if (/→/.test(part)) bits.push({ kind: "arrow" })
    else bits.push(isRtl() && isLtrToken(part) ? `${LRI}${part}${PDI}` : part)
  }
  return bits
}

function isLtrToken(value: string): boolean {
  return /^[\s0-9.,+\-−$%#A-Za-z][\s0-9.,+\-−$%#A-Za-z:/]*$/.test(value) && /[0-9A-Za-z]/.test(value)
}

export function phrase(template: string, vars: Record<string, SummaryBit | SummaryBit[]>): SummaryBit[] {
  const text = translate(template)
  const bits: SummaryBit[] = []
  const pattern = /\{(\w+)\}/g
  let last = 0
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0
    if (index > last) bits.push(...textBits(text.slice(last, index)))
    const value = vars[match[1] ?? ""]
    if (Array.isArray(value)) bits.push(...value)
    else if (value) bits.push(value)
    last = index + match[0].length
  }
  if (last < text.length) bits.push(...textBits(text.slice(last)))
  return bits
}

export function whoBit(value: unknown): SummaryBit {
  if (typeof value !== "string" || !value) return ""
  if (/^1\.2\.\d+$/.test(value)) return { kind: "account", id: value }
  if (/^1\.3\.\d+$/.test(value)) return { kind: "asset", id: value }
  if (/^\d+\.\d+\.\d+$/.test(value)) return { kind: "object", id: value }
  return value
}

export function moneyBits(value: unknown, btsUsd?: number | null): SummaryBit[] {
  const amount = asAmount(value)
  if (!amount) return ["—"]
  const asset = peekAsset(amount.asset_id)
  const qty = asset ? formatRaw(amount.amount, asset.precision) : String(amount.amount)
  const qtyText = `${qty} `
  const bits: SummaryBit[] = [isRtl() ? `${LRI}${qtyText}${PDI}` : qtyText, { kind: "asset", id: amount.asset_id }]
  if (btsUsd != null && btsUsd > 0 && asset?.symbol === "BTS") {
    const usd = toFloat(amount.amount, asset.precision) * btsUsd
    if (Number.isFinite(usd) && usd !== 0) bits.push({ kind: "usd-estimate", usd })
  }
  return bits
}

export function namedAmountBits(body: Record<string, unknown>, amountKey: string, assetKey: string): SummaryBit[] {
  const direct = asAmount(body[amountKey])
  if (direct) return moneyBits(direct)
  const asset = body[assetKey]
  const raw = body[amountKey]
  if ((typeof raw === "number" || typeof raw === "string") && typeof asset === "string") {
    return moneyBits({ amount: raw, asset_id: asset })
  }
  return ["—"]
}

export function accountName(value: unknown): SummaryBit {
  return typeof value === "string" && value ? { kind: "account-name", name: value } : ""
}

export function assetSymbolBit(value: unknown): SummaryBit {
  return typeof value === "string" && value ? { kind: "asset-symbol", symbol: value } : ""
}

export function collectRefs(value: unknown, accounts: Set<string>, assets: Set<string>, depth = 0) {
  if (depth > 8 || value == null) return
  if (typeof value === "string") {
    if (/^1\.2\.\d+$/.test(value)) accounts.add(value)
    else if (/^1\.3\.\d+$/.test(value)) assets.add(value)
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) collectRefs(item, accounts, assets, depth + 1)
    return
  }
  if (typeof value === "object") {
    for (const item of Object.values(value)) collectRefs(item, accounts, assets, depth + 1)
  }
}

export function genericSummaryBits(body: Record<string, unknown>): SummaryBit[] {
  const parts: SummaryBit[] = []
  for (const [key, value] of Object.entries(body)) {
    if (key === "fee" || key === "extensions") continue
    const amount = asAmount(value)
    if (amount) {
      if (parts.length) parts.push(" · ")
      parts.push(...moneyBits(amount))
    } else if (typeof value === "string" && /^\d+\.\d+\.\d+$/.test(value)) {
      if (parts.length) parts.push(" · ")
      parts.push(whoBit(value))
    } else if (typeof value === "string" && key === "name" && value.length < 64) {
      if (parts.length) parts.push(" · ")
      parts.push(accountName(value))
    }
    if (parts.filter((bit) => bit !== " · ").length >= 4) break
  }
  return parts
}

function listCount(value: unknown): string {
  return String(Array.isArray(value) ? value.length : 0)
}

export function objectBit(value: unknown, fallback: string): SummaryBit {
  if (typeof value === "string" && /^\d+\.\d+\.\d+$/.test(value)) return { kind: "object", id: value }
  return typeof value === "string" && value ? value : fallback
}

/**
 * Object id of an object the operation itself removed (cancelled limit order 1.7.x, deleted withdraw permission 1.12.x,
 * cancelled force settlement 1.4.x, redeemed/refunded HTLC 1.16.x, deleted pool 1.19.x, flash fund 1.20.x, credit offer
 * 1.21.x, expired credit deal 1.22.x): shown as plain monospace text instead of a link to a page that no longer exists.
 */
export function deletedObjectBit(value: unknown, fallback = ""): SummaryBit {
  return typeof value === "string" && value ? { kind: "mono", text: value } : fallback
}

/** The burn account (null-account): funds sent here can never be spent. */
export const NULL_ACCOUNT = "1.2.3"


export function flashRepayBits(body: Record<string, unknown>, withWho: boolean): SummaryBit[] {
  const fee = asPositiveAmount(body.fund_fee)
  const vars = {
    who: whoBit(body.account),
    amount: moneyBits(body.repay_amount),
    fund: objectBit(body.fund_id, "fund"),
    fee: moneyBits(fee),
  }
  if (withWho) {
    return fee
      ? phrase("{who} repaid {amount} to flash fund {fund} · fund fee {fee}", vars)
      : phrase("{who} repaid {amount} to flash fund {fund}", vars)
  }
  return fee
    ? phrase("Flash repay {amount} to {fund} · fund fee {fee}", vars)
    : phrase("Flash repay {amount} to {fund}", vars)
}

export function creditRepayBits(body: Record<string, unknown>, withWho: boolean, autoAtExpiry = false): SummaryBit[] {
  const fee = asPositiveAmount(body.credit_fee)
  const vars = {
    who: whoBit(body.account),
    amount: moneyBits(body.repay_amount),
    deal: objectBit(body.deal_id, "deal"),
    fee: moneyBits(fee),
  }
  if (autoAtExpiry) {
    const bits = fee
      ? phrase("Auto-repaid at expiry: {amount} on credit deal {deal} by {who} · credit fee {fee}", vars)
      : phrase("Auto-repaid at expiry: {amount} on credit deal {deal} by {who}", vars)
    return bits
  }
  if (withWho) {
    return fee
      ? phrase("{who} repaid {amount} on credit deal {deal} · credit fee {fee}", vars)
      : phrase("{who} repaid {amount} on credit deal {deal}", vars)
  }
  return fee
    ? phrase("Repay {amount} on {deal} · credit fee {fee}", vars)
    : phrase("Repay {amount} on {deal}", vars)
}


/** Signed integer value of a raw amount, or null when it is not an integer. */
function rawBigInt(value: unknown): bigint | null {
  const amount = asAmount(value)
  if (!amount) return null
  try {
    return BigInt(String(amount.amount).trim())
  } catch {
    return null
  }
}

function signOf(value: unknown): number {
  const raw = rawBigInt(value)
  if (raw == null) return 0
  return raw > 0n ? 1 : raw < 0n ? -1 : 0
}

/** The same amount with a non-negative raw value. */
function absAmountOf(value: unknown): Amount | null {
  const amount = asAmount(value)
  if (!amount) return null
  const raw = rawBigInt(value)
  if (raw == null) return amount
  return { amount: (raw < 0n ? -raw : raw).toString(), asset_id: amount.asset_id }
}

function isZeroAmount(value: unknown): boolean {
  return rawBigInt(value) === 0n
}

function countOf(value: unknown): number {
  return Array.isArray(value) ? value.length : 0
}

function listBits(value: unknown): SummaryBit[] {
  if (!Array.isArray(value)) return []
  const bits: SummaryBit[] = []
  for (const item of value) {
    if (typeof item !== "string" || !item) continue
    if (bits.length) bits.push(", ")
    bits.push(whoBit(item))
  }
  return bits
}

function extensionField(body: Record<string, unknown>, key: string): unknown {
  const ext = body.extensions
  if (!ext || typeof ext !== "object" || Array.isArray(ext)) return undefined
  return (ext as Record<string, unknown>)[key]
}

/** A ratio stored in thousandths (1400 = 1.4), trimmed, e.g. "1.4x". */
function ratioText(value: unknown): string {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN
  if (!Number.isFinite(n) || n <= 0) return ""
  const text = (n / 1000).toFixed(3).replace(/\.?0+$/, "")
  return text ? `${text}x` : ""
}

/** Seconds as a compact duration: "2d", "4h", "90m", "45s", or combinations like "1d 2h". */
export function durationText(value: unknown): string {
  const n = typeof value === "number" ? value : typeof value === "string" && /^\d+$/.test(value) ? Number(value) : NaN
  if (!Number.isFinite(n) || n < 0) return ""
  let rest = Math.floor(n)
  if (rest === 0) return "0s"
  const parts: string[] = []
  for (const [unit, size] of [["d", 86400], ["h", 3600], ["m", 60], ["s", 1]] as const) {
    const count = Math.floor(rest / size)
    if (count > 0) parts.push(`${count}${unit}`)
    rest -= count * size
    if (parts.length >= 2) break
  }
  return parts.join(" ")
}

function dayText(value: unknown): string {
  return typeof value === "string" && value ? value.slice(0, 10) : ""
}

function priceNumberText(price: number): string {
  if (price > 0 && price < 0.00000001) return price.toExponential(4)
  return price.toLocaleString("en-US", { maximumFractionDigits: 8 })
}

/** "quote/base" price bits without a leading label, or [] when the price cannot be computed. */
export function priceValueBits(baseValue: unknown, quoteValue: unknown): SummaryBit[] {
  const base = asAmount(baseValue)
  const quote = asAmount(quoteValue)
  if (!base || !quote) return []
  const baseAsset = peekAsset(base.asset_id)
  const quoteAsset = peekAsset(quote.asset_id)
  const b = toFloat(base.amount, baseAsset?.precision ?? 0)
  const q = toFloat(quote.amount, quoteAsset?.precision ?? 0)
  if (!(b > 0) || !(q >= 0) || !Number.isFinite(q)) return []
  const price = q / b
  if (!Number.isFinite(price)) return []
  return [priceNumberText(price), " ", { kind: "asset", id: quote.asset_id }, "/", { kind: "asset", id: base.asset_id }]
}

function pairPriceBits(value: unknown): SummaryBit[] {
  const pair = pricePair(value)
  return pair ? priceValueBits(pair.base, pair.quote) : []
}

/** Amounts listed in an operation result's "received" (generic operation result), if any. */
export function resultReceivedAmounts(result: OpResult | undefined): Amount[] {
  const data = result?.data
  if (!data || typeof data !== "object") return []
  const received = (data as { received?: unknown }).received
  if (!Array.isArray(received)) return []
  return received.map(asAmount).filter((item): item is Amount => item != null)
}

function amountListBits(amounts: Amount[]): SummaryBit[] {
  const bits: SummaryBit[] = []
  for (const amount of amounts) {
    if (bits.length) bits.push(", ")
    bits.push(...moneyBits(amount))
  }
  return bits
}

/** Ids of objects created by the operation, from a generic operation result. */
function resultNewObjects(result: OpResult | undefined): string[] {
  const data = result?.data
  if (!data || typeof data !== "object") return []
  const list = (data as { new_objects?: unknown }).new_objects
  return Array.isArray(list) ? list.filter((id): id is string => typeof id === "string") : []
}

/** Whether the operation was applied by the chain rather than signed by the account. */
export function opIsVirtual(op: OpView | undefined): boolean {
  if (!op) return false
  return op.virtual || isVirtualType(op.type) || op.trxId === ""
}

/** Virtual operations the chain applied outside any signed transaction are stored with an empty transaction id. */
function outsideTransaction(op: OpView): boolean {
  return !op.trxId
}

export type CancelKind = "user" | "expired" | "remainder" | "buyback"

/**
 * limit_order_cancel: a signed cancel is the user's; a virtual cancel outside any transaction is an
 * expired order (or a maintenance buyback order); a virtual cancel inside a transaction is the
 * unfilled remainder removed by the chain (fully filled orders, fill-or-kill).
 */
export function cancelKindOf(op: OpView | undefined): CancelKind {
  if (!op || op.type !== 2 || !opIsVirtual(op)) return "user"
  if (isBuybackOrderCancel(op)) return "buyback"
  return outsideTransaction(op) ? "expired" : "remainder"
}

/**
 * A virtual limit_order_create / limit_order_update placed inside a transaction is the chain's
 * take-profit order from an on_fill action. Virtual creates outside any transaction are maintenance
 * buyback orders, which are not on_fill orders.
 */
export function isAutoOnFillOrder(op: OpView | undefined): boolean {
  if (!op || (op.type !== 1 && op.type !== 77)) return false
  return opIsVirtual(op) && !outsideTransaction(op)
}

export type SettleKind = "zero" | "instant" | "delayed" | "plain"

/** asset_settle: zero amount, immediate settlement (result lists what was received), or delayed (result creates a 1.4.x order). */
export function settleKindOf(op: OpView): SettleKind {
  if (op.type !== 17) return "plain"
  if (isZeroAmount(op.body.amount)) return "zero"
  if (resultNewObjects(op.result).some((id) => id.startsWith("1.4."))) return "delayed"
  if (resultReceivedAmounts(op.result).length) return "instant"
  if (asAmount(op.result?.data)) return "instant"
  return "plain"
}

export function settleOrderId(op: OpView): string {
  return resultNewObjects(op.result).find((id) => id.startsWith("1.4.")) ?? ""
}

function settleReceivedBits(op: OpView): SummaryBit[] {
  const received = resultReceivedAmounts(op.result)
  if (received.length) return amountListBits(received)
  const amount = asAmount(op.result?.data)
  return amount ? moneyBits(amount) : []
}


type MaybeOp = OpView | undefined

function joinDetails(head: SummaryBit[], details: SummaryBit[][]): SummaryBit[] {
  const bits = [...head]
  for (const part of details) {
    if (!part.length) continue
    bits.push(" · ", ...part)
  }
  return bits
}

function withArrow(head: SummaryBit[], tail: SummaryBit[]): SummaryBit[] {
  return tail.length ? [...head, { kind: "arrow" }, ...tail] : head
}

function returnedAmount(op: MaybeOp): Amount | null {
  return asAmount(op?.result?.data)
}

/** op 1 limit_order_create: sell/receive, implied price, fill-or-kill, and chain auto-placement (on_fill). */
export function limitOrderCreateBits(body: Record<string, unknown>, op: MaybeOp, action: boolean): SummaryBit[] {
  const auto = isAutoOnFillOrder(op)
  const buyback = isBuybackOrderCreate(op)
  const vars = { who: whoBit(body.seller), sell: moneyBits(body.amount_to_sell), receive: moneyBits(body.min_to_receive) }
  const head = buyback
    ? phrase("Maintenance buyback: chain placed an order for {who} to sell {sell} for at least {receive}", vars)
    : action
    ? auto
      ? phrase("Chain auto-placed an on_fill order for {who}: sell {sell} for at least {receive}", vars)
      : phrase("{who} placed a limit order: sell {sell} for at least {receive}", vars)
    : auto
      ? phrase("Auto-placed on fill: sell {sell} for at least {receive}", { sell: vars.sell, receive: vars.receive })
      : phrase("Sell {sell} for at least {receive}", { sell: vars.sell, receive: vars.receive })
  const details: SummaryBit[][] = []
  const price = priceValueBits(body.amount_to_sell, body.min_to_receive)
  if (price.length) details.push([translate("Price"), " ", ...price])
  if (body.fill_or_kill === true) details.push([translate("Fill-or-Kill")])
  return joinDetails(head, details)
}

/** op 2 limit_order_cancel: user cancel, expired order, or remainder auto-cancelled inside a transaction. */
export function limitOrderCancelBits(body: Record<string, unknown>, op: MaybeOp, action: boolean): SummaryBit[] {
  const kind = cancelKindOf(op)
  const vars = { who: whoBit(body.fee_paying_account), order: deletedObjectBit(body.order) }
  let head: SummaryBit[]
  if (kind === "buyback") {
    head = phrase("Maintenance buyback order {order} cancelled by chain", vars)
  } else if (kind === "expired") {
    head = action
      ? phrase("Order {order} expired and was cancelled by chain", vars)
      : phrase("Order {order} expired, cancelled by chain", vars)
  } else if (kind === "remainder") {
    head = action
      ? phrase("Remainder of order {order} was auto-cancelled", vars)
      : phrase("Remainder of {order} auto-cancelled", vars)
  } else {
    head = action
      ? phrase("{who} cancelled limit order {order}", vars)
      : phrase("Cancel order {order}", vars)
  }
  if (kind === "user" && !action) return head
  const returned = returnedAmount(op)
  return returned ? withArrow(head, moneyBits(returned)) : head
}

/** op 3 call_order_update: describe the change from the signs of the collateral and debt deltas. */
export function callOrderUpdateBits(body: Record<string, unknown>, action: boolean): SummaryBit[] {
  const coll = signOf(body.delta_collateral)
  const debt = signOf(body.delta_debt)
  const vars = {
    who: whoBit(body.funding_account),
    collateral: moneyBits(coll < 0 ? absAmountOf(body.delta_collateral) : body.delta_collateral),
    debt: moneyBits(debt < 0 ? absAmountOf(body.delta_debt) : body.delta_debt),
  }
  let summary: string
  let sentence: string
  if (coll > 0 && debt > 0) {
    summary = "Add {collateral} collateral · borrow {debt}"
    sentence = "{who} added {collateral} collateral and borrowed {debt}"
  } else if (coll < 0 && debt < 0) {
    summary = "Repay {debt} · withdraw {collateral} collateral"
    sentence = "{who} repaid {debt} and withdrew {collateral} collateral"
  } else if (coll > 0 && debt === 0) {
    summary = "Add {collateral} collateral"
    sentence = "{who} added {collateral} collateral to a debt position"
  } else if (coll < 0 && debt === 0) {
    summary = "Withdraw {collateral} collateral"
    sentence = "{who} withdrew {collateral} collateral from a debt position"
  } else if (coll === 0 && debt > 0) {
    summary = "Borrow {debt}"
    sentence = "{who} borrowed {debt} against a debt position"
  } else if (coll === 0 && debt < 0) {
    summary = "Repay {debt}"
    sentence = "{who} repaid {debt} on a debt position"
  } else if (coll > 0 && debt < 0) {
    summary = "Add {collateral} collateral · repay {debt}"
    sentence = "{who} added {collateral} collateral and repaid {debt}"
  } else if (coll < 0 && debt > 0) {
    summary = "Withdraw {collateral} collateral · borrow {debt}"
    sentence = "{who} withdrew {collateral} collateral and borrowed {debt}"
  } else {
    summary = "Adjust collateral position"
    sentence = "{who} adjusted a debt position"
  }
  const bits = phrase(action ? sentence : summary, vars)
  const target = ratioText(extensionField(body, "target_collateral_ratio"))
  return target ? joinDetails(bits, [phrase("target CR {ratio}", { ratio: target })]) : bits
}

/** Fill price of an order fill: fill_price when present, otherwise receives per pays. */
export function fillPriceBits(body: Record<string, unknown>): SummaryBit[] {
  const fromField = pairPriceBits(body.fill_price)
  if (fromField.length) return fromField
  return priceValueBits(body.pays, body.receives)
}

/** op 4 fill_order: paid/received plus the order id and the fill price. */
export function fillOrderBits(body: Record<string, unknown>, action: boolean): SummaryBit[] {
  const vars = {
    who: whoBit(body.account_id),
    order: whoBit(body.order_id),
    pays: moneyBits(body.pays),
    receives: moneyBits(body.receives),
  }
  const head = action
    ? phrase("{who} had order {order} filled: paid {pays}, received {receives}", vars)
    : phrase("Pays {pays} · receives {receives} · order {order}", vars)
  const price = fillPriceBits(body)
  return price.length ? joinDetails(head, [[translate("Price"), " ", ...price]]) : head
}

/** op 6 account_update: which parts of the account changed. */
export function accountUpdateBits(body: Record<string, unknown>, action: boolean): SummaryBit[] {
  const parts: string[] = []
  if (body.owner && typeof body.owner === "object") parts.push("owner authority")
  if (body.active && typeof body.active === "object") parts.push("active authority")
  const options = body.new_options && typeof body.new_options === "object" ? (body.new_options as Record<string, unknown>) : null
  if (options) {
    parts.push("Memo key")
    if (Array.isArray(options.votes)) parts.push("Votes")
    parts.push("account options")
  }
  const vars = { account: whoBit(body.account), parts: parts.map((part) => translate(part)).join(", ") }
  if (!parts.length) {
    return action
      ? phrase("{account} updated their account settings", vars)
      : phrase("Update {account}", vars)
  }
  return action
    ? phrase("{account} updated account settings: {parts}", vars)
    : phrase("Update {account}: {parts}", vars)
}

/** op 7 account_whitelist. */
export function accountWhitelistBits(body: Record<string, unknown>): SummaryBit[] {
  const listing = Number(body.new_listing)
  const vars = { authorizer: whoBit(body.authorizing_account), account: whoBit(body.account_to_list) }
  if (listing !== 1 && listing !== 2 && listing !== 3) {
    return phrase("{authorizer} removed {account} from white/black lists", vars)
  }
  const state = listing === 1 ? "whitelisted" : listing === 2 ? "blacklisted" : "white and black listed"
  return phrase("{authorizer} set {account} to {listing}", { ...vars, listing: translate(state) })
}

/** op 13 asset_update_feed_producers. */
export function feedProducersBits(body: Record<string, unknown>, action: boolean): SummaryBit[] {
  const n = countOf(body.new_feed_producers)
  const vars = { who: whoBit(body.issuer), asset: whoBit(body.asset_to_update), n: String(n) }
  if (action) {
    if (n === 0) return phrase("{who} removed all feed producers of {asset}", vars)
    return phrase(n === 1 ? "{who} set {n} feed producer for {asset}" : "{who} set {n} feed producers for {asset}", vars)
  }
  if (n === 0) return phrase("Remove all feed producers of {asset}", vars)
  return phrase(n === 1 ? "Set {n} feed producer for {asset}" : "Set {n} feed producers for {asset}", vars)
}

/** op 17 asset_settle: zero amount, immediate settlement, or delayed force settlement with its 1.4.x order. */
export function assetSettleBits(body: Record<string, unknown>, op: MaybeOp, action: boolean): SummaryBit[] {
  const kind = op ? settleKindOf(op) : isZeroAmount(body.amount) ? "zero" : "plain"
  const vars = {
    who: whoBit(body.account),
    amount: moneyBits(body.amount),
    received: op ? settleReceivedBits(op) : [],
    order: op ? objectBit(settleOrderId(op), "") : "",
  }
  if (kind === "zero") {
    return action
      ? phrase("{who} requested settlement of {amount} (no quantity)", vars)
      : phrase("Settle {amount} (no quantity)", vars)
  }
  if (kind === "instant" && (vars.received as SummaryBit[]).length) {
    return action
      ? phrase("{who} instantly settled {amount} and received {received}", vars)
      : phrase("Instant settle {amount} → {received}", vars)
  }
  if (kind === "delayed" && vars.order) {
    return action
      ? phrase("{who} submitted force settlement of {amount}, creating settlement order {order} (delayed)", vars)
      : phrase("Force settle {amount} · order {order} (delayed)", vars)
  }
  return action
    ? phrase("{who} requested settlement of {amount}", vars)
    : phrase("Settle {amount}", vars)
}

/** op 18 asset_global_settle with its settle price. */
export function globalSettleBits(body: Record<string, unknown>, action: boolean): SummaryBit[] {
  const bits = action
    ? phrase("{who} globally settled {asset}", { who: whoBit(body.issuer), asset: whoBit(body.asset_to_settle) })
    : phrase("Globally settle {asset}", { asset: whoBit(body.asset_to_settle) })
  const price = pairPriceBits(body.settle_price)
  return price.length ? joinDetails(bits, [[translate("Settlement price"), " ", ...price]]) : bits
}

/** op 19 asset_publish_feed with the published settlement price and MCR. */
export function publishFeedBits(body: Record<string, unknown>, action: boolean): SummaryBit[] {
  const feed = body.feed && typeof body.feed === "object" ? (body.feed as Record<string, unknown>) : {}
  const vars = { asset: whoBit(body.asset_id), publisher: whoBit(body.publisher) }
  const bits = action
    ? phrase("{publisher} published a price feed for {asset}", vars)
    : phrase("Feed for {asset} by {publisher}", vars)
  const details: SummaryBit[][] = []
  const price = pairPriceBits(feed.settlement_price)
  if (price.length) details.push(price)
  const mcr = ratioText(feed.maintenance_collateral_ratio)
  if (mcr) details.push(phrase("MCR {ratio}", { ratio: mcr }))
  return joinDetails(bits, details)
}

/** op 21 witness_update: new URL and/or signing key. */
export function witnessUpdateBits(body: Record<string, unknown>, action: boolean): SummaryBit[] {
  const bits = action
    ? phrase("{who} updated witness {witness}", { who: whoBit(body.witness_account), witness: objectBit(body.witness, "") })
    : phrase("Update witness {witness} ({account})", { witness: objectBit(body.witness, ""), account: whoBit(body.witness_account) })
  const details: SummaryBit[][] = []
  if (typeof body.new_url === "string" && body.new_url) details.push(phrase("new URL {url}", { url: body.new_url }))
  if (typeof body.new_signing_key === "string" && body.new_signing_key) details.push([translate("new signing key")])
  return joinDetails(bits, details)
}

/** Account approvals followed by the key approvals of the same proposal_update, when both are present. */
function withKeys(accounts: SummaryBit[], keys: number): SummaryBit[] {
  if (!keys) return accounts
  return [...accounts, ", ", translate(keys === 1 ? "{n} key" : "{n} keys", { n: keys })]
}

/** op 23 proposal_update: approvals added and/or removed. */
export function proposalUpdateBits(body: Record<string, unknown>, action: boolean): SummaryBit[] {
  const added = [...(Array.isArray(body.active_approvals_to_add) ? body.active_approvals_to_add : []), ...(Array.isArray(body.owner_approvals_to_add) ? body.owner_approvals_to_add : [])]
  const removed = [...(Array.isArray(body.active_approvals_to_remove) ? body.active_approvals_to_remove : []), ...(Array.isArray(body.owner_approvals_to_remove) ? body.owner_approvals_to_remove : [])]
  const keysAdded = countOf(body.key_approvals_to_add)
  const keysRemoved = countOf(body.key_approvals_to_remove)
  const proposal = whoBit(body.proposal)
  const who = whoBit(body.fee_paying_account)
  const parts: SummaryBit[] = []
  const push = (bits: SummaryBit[]) => {
    if (parts.length) parts.push(" · ")
    parts.push(...bits)
  }
  if (added.length || keysAdded) {
    const accounts = added.length ? withKeys(listBits(added), keysAdded) : [translate(keysAdded === 1 ? "{n} key" : "{n} keys", { n: keysAdded })]
    push(action
      ? phrase("{who} approved proposal {proposal} ({accounts})", { who, proposal, accounts })
      : phrase("Approve proposal {proposal} ({accounts})", { proposal, accounts }))
  }
  if (removed.length || keysRemoved) {
    const accounts = removed.length ? withKeys(listBits(removed), keysRemoved) : [translate(keysRemoved === 1 ? "{n} key" : "{n} keys", { n: keysRemoved })]
    const lead = parts.length ? "" : null
    void lead
    push(action
      ? parts.length
        ? phrase("revoked approval on {proposal} ({accounts})", { proposal, accounts })
        : phrase("{who} revoked approval on proposal {proposal} ({accounts})", { who, proposal, accounts })
      : phrase("Revoke approval on {proposal} ({accounts})", { proposal, accounts }))
  }
  if (!parts.length) {
    return action
      ? phrase("{who} updated proposal {id}", { who, id: proposal })
      : phrase("Update proposal {id}", { id: proposal })
  }
  return parts
}

export type ProposalDeleteKind = "user" | "expired" | "executed"

/** proposal_delete: virtual outside any transaction = expired; virtual inside a transaction = deleted after execution. */
export function proposalDeleteKindOf(op: MaybeOp): ProposalDeleteKind {
  if (!op || op.type !== 24 || !opIsVirtual(op)) return "user"
  return outsideTransaction(op) ? "expired" : "executed"
}

/** op 24 proposal_delete. */
export function proposalDeleteBits(body: Record<string, unknown>, op: MaybeOp, action: boolean): SummaryBit[] {
  const kind = proposalDeleteKindOf(op)
  const vars = { who: whoBit(body.fee_paying_account), proposal: whoBit(body.proposal) }
  // A virtual proposal_delete is a proposal_delete that another proposal contained; it runs when that proposal executes.
  if (kind === "expired" || kind === "executed") return phrase("Proposal {proposal} deleted by another executed proposal", vars)
  return action
    ? phrase("{who} deleted proposal {id}", { who: vars.who, id: vars.proposal })
    : phrase("Delete proposal {id}", { id: vars.proposal })
}

/** op 25–28 withdraw permissions. */
export function withdrawPermissionBits(body: Record<string, unknown>, kind: "create" | "update" | "claim" | "delete", action: boolean): SummaryBit[] {
  const period = durationText(body.withdrawal_period_sec)
  const vars = {
    from: whoBit(body.withdraw_from_account),
    authorized: whoBit(body.authorized_account),
    to: whoBit(body.withdraw_to_account),
    limit: moneyBits(body.withdrawal_limit),
    amount: moneyBits(body.amount_to_withdraw),
    period,
    id: kind === "delete"
      ? deletedObjectBit(body.permission_to_update ?? body.withdraw_permission ?? body.withdrawal_permission)
      : objectBit(body.permission_to_update ?? body.withdraw_permission ?? body.withdrawal_permission, ""),
  }
  if (kind === "claim") {
    return action
      ? phrase("{to} claimed {amount} from {from} with withdraw permission {id}", vars)
      : phrase("{to} claimed {amount} from {from} (permission {id})", vars)
  }
  if (kind === "delete") {
    return action
      ? phrase("Withdraw permission {id} allowing {authorized} to withdraw from {from} was deleted", vars)
      : phrase("Delete withdraw permission {id}: {authorized} from {from}", vars)
  }
  const verb = kind === "create" ? "authorized" : "updated authorization of"
  if (action) {
    return period
      ? phrase("{from} {verb} {authorized} to withdraw up to {limit} per {period}", { ...vars, verb: translate(verb) })
      : phrase("{from} {verb} {authorized} to withdraw up to {limit}", { ...vars, verb: translate(verb) })
  }
  const head = kind === "create"
    ? phrase("{from} authorized {authorized} to withdraw up to {limit}", vars)
    : phrase("Update withdraw permission {id}: {authorized} may withdraw up to {limit} from {from}", vars)
  if (!period) return head
  return kind === "create"
    ? phrase("{from} authorized {authorized} to withdraw up to {limit} per {period}", vars)
    : phrase("Update withdraw permission {id}: {authorized} may withdraw up to {limit} from {from} per {period}", vars)
}

/** op 32 vesting_balance_create. */
export function vestingCreateBits(body: Record<string, unknown>, action: boolean): SummaryBit[] {
  const same = typeof body.creator === "string" && body.creator === body.owner
  const vars = { creator: whoBit(body.creator), owner: whoBit(body.owner), amount: moneyBits(body.amount) }
  if (action) {
    return same
      ? phrase("{owner} created a vesting balance of {amount} for themselves", vars)
      : phrase("{creator} created a vesting balance of {amount} for {owner}", vars)
  }
  return same
    ? phrase("Create vesting balance {amount} for {owner}", vars)
    : phrase("Create vesting balance {amount} for {owner} by {creator}", vars)
}

/** op 34 worker_create: name, daily pay and work period. */
export function workerCreateBits(body: Record<string, unknown>, action: boolean): SummaryBit[] {
  const vars = {
    owner: whoBit(body.owner),
    name: typeof body.name === "string" ? body.name : "",
    pay: moneyBits(coreAmount(body.daily_pay)),
    begin: dayText(body.work_begin_date),
    end: dayText(body.work_end_date),
  }
  const bits = action
    ? phrase("{owner} created worker {name}", vars)
    : phrase("Worker {name}", vars)
  const details: SummaryBit[][] = []
  if (coreAmount(body.daily_pay)) details.push(phrase("{pay}/day", { pay: vars.pay }))
  if (vars.begin && vars.end) details.push([`${vars.begin} – ${vars.end}`])
  return joinDetails(bits, details)
}

/**
 * op 42 asset_settle_cancel: always a chain action. The chain cancels a delayed force settlement not only when it
 * expires unfilled, but also on global settlement, a missing feed, disabled force settlement, dust amounts, no
 * debt position to settle against, or when filling it would cause a black swan.
 */
export function settleCancelBits(body: Record<string, unknown>, _action: boolean): SummaryBit[] {
  const vars = { settlement: deletedObjectBit(body.settlement), amount: moneyBits(body.amount), account: whoBit(body.account) }
  return phrase("Force settlement {settlement} cancelled by chain, returned {amount} to {account}", vars)
}

/** op 52 htlc_extend. */
export function htlcExtendBits(body: Record<string, unknown>, action: boolean): SummaryBit[] {
  const duration = durationText(body.seconds_to_add)
  const vars = { who: whoBit(body.update_issuer), htlc: objectBit(body.htlc_id, ""), duration }
  if (!duration) {
    return action
      ? phrase("{who} extended HTLC {htlc}", vars)
      : phrase("Extend HTLC {htlc}", vars)
  }
  return action
    ? phrase("{who} extended HTLC {htlc} by {duration}", vars)
    : phrase("Extend HTLC {htlc} by {duration}", vars)
}

/** op 58 ticket_update. */
export function ticketUpdateBits(body: Record<string, unknown>, action: boolean): SummaryBit[] {
  const vars = { who: whoBit(body.account), ticket: whoBit(body.ticket), lock: lockLabel(body.target_type), amount: moneyBits(body.amount_for_new_target) }
  const bits = action
    ? phrase("{who} updated ticket {ticket} to {lock}", vars)
    : phrase("Update ticket {ticket} → {lock}", vars)
  return asPositiveAmount(body.amount_for_new_target) ? joinDetails(bits, [vars.amount as SummaryBit[]]) : bits
}

/** op 75 liquidity_pool_update. */
export function poolUpdateBits(body: Record<string, unknown>, action: boolean): SummaryBit[] {
  const bits = action
    ? phrase("{who} updated liquidity pool {pool}", { who: whoBit(body.account), pool: objectBit(body.pool, "") })
    : phrase("Update pool {pool}", { pool: objectBit(body.pool, "") })
  const details: SummaryBit[][] = []
  if (body.taker_fee_percent != null) details.push(phrase("taker fee {fee}", { fee: protocolPercent(body.taker_fee_percent as number) }))
  if (body.withdrawal_fee_percent != null) details.push(phrase("withdrawal fee {fee}", { fee: protocolPercent(body.withdrawal_fee_percent as number) }))
  return joinDetails(bits, details)
}

/** op 76 credit_deal_update: auto-repay mode. */
export function creditDealUpdateBits(body: Record<string, unknown>, action: boolean): SummaryBit[] {
  const mode = Number(body.auto_repay)
  const label = mode === 0 ? "auto-repay off" : mode === 1 ? "full auto-repay" : mode === 2 ? "partial auto-repay" : ""
  const vars = { who: whoBit(body.account), deal: objectBit(body.deal_id, ""), mode: label ? translate(label) : String(body.auto_repay ?? "") }
  if (!label && body.auto_repay == null) {
    return action
      ? phrase("{who} updated credit deal {deal}", vars)
      : phrase("Update credit deal {deal}", vars)
  }
  return action
    ? phrase("{who} updated credit deal {deal} · {mode}", vars)
    : phrase("Update credit deal {deal} · {mode}", vars)
}

/** op 77 limit_order_update heading, noting chain auto-updates from on_fill. */
export function limitOrderUpdateHeadBits(body: Record<string, unknown>, op: MaybeOp, action: boolean): SummaryBit[] {
  const auto = isAutoOnFillOrder(op)
  const vars = { who: whoBit(body.seller), order: whoBit(body.order) }
  if (auto) {
    return action
      ? phrase("Chain auto-updated on_fill order {order} of {who}", vars)
      : phrase("Auto-update on_fill order {order}", vars)
  }
  return action
    ? phrase("{who} updated order {order}", vars)
    : phrase("Update order {order}", vars)
}

/** op 73 credit_deal_repay: name the returned collateral instead of a bare arrow. */
export function creditRepayReturnedBits(bits: SummaryBit[], op: MaybeOp): SummaryBit[] {
  const received = op ? resultReceivedAmounts(op.result) : []
  if (!received.length) return bits
  return [...bits, { kind: "arrow" }, ...phrase("collateral returned {amount}", { amount: amountListBits(received) })]
}

/** Show the fee pair in asset creation and update summaries when a separate taker fee is set. */
export function assetFeeSummaryBits(type: number, body: Record<string, unknown>, head: SummaryBit[]): SummaryBit[] {
  const taker = assetOperationTakerFee(type, body)
  if (taker == null) return head
  const fees = assetFees(assetOperationOptions(type, body))
  if (!fees.enabled) return joinDetails(head, [[translate("Not charged (market fees disabled)")]])
  return joinDetails(head, [
    [translate("Maker fee"), " ", protocolPercent(fees.maker)],
    [translate("Taker fee"), " ", protocolPercent(taker)],
  ])
}

export function summarizeBits(type: number, body: Record<string, unknown>, op?: OpView): SummaryBit[] {
  switch (type) {
    case 0: {
      const bits = phrase("{amount} to {to}", { amount: moneyBits(body.amount), to: whoBit(body.to) })
      return body.to === NULL_ACCOUNT ? [...bits, ...phrase(" · burn", {})] : bits
    }
    case 1:
      return limitOrderCreateBits(body, op, false)
    case 2:
      return limitOrderCancelBits(body, op, false)
    case 3:
      return callOrderUpdateBits(body, false)
    case 4:
      return fillOrderBits(body, false)
    case 5:
      return phrase("{registrar} created account {name}, referrer {referrer}", {
        registrar: whoBit(body.registrar),
        name: accountName(body.name),
        referrer: whoBit(body.referrer),
      })
    case 6:
      return accountUpdateBits(body, false)
    case 7:
      return accountWhitelistBits(body)
    case 8:
      return phrase("{account} → {level}", { account: whoBit(body.account_to_upgrade), level: translate(body.upgrade_to_lifetime_member ? "lifetime" : "annual") })
    case 9:
      return accountTransferBits(body, false)
    case 10:
      return assetFeeSummaryBits(type, body, phrase("Create asset {symbol}", { symbol: assetSymbolBit(body.symbol) }))
    case 14:
      return phrase("Issue {amount} to {to}", { amount: moneyBits(body.asset_to_issue), to: whoBit(body.issue_to_account) })
    case 15:
      return phrase("Reserve {amount}", { amount: moneyBits(body.amount_to_reserve) })
    case 16:
      return phrase("Fund fee pool {amount}", { amount: moneyBits(coreAmount(body.amount)) })
    case 11:
      return assetFeeSummaryBits(type, body, phrase("Update options of {asset}", { asset: whoBit(body.asset_to_update) }))
    case 12:
      return phrase("Update BitAsset parameters of {asset}", { asset: whoBit(body.asset_to_update) })
    case 13:
      return feedProducersBits(body, false)
    case 17:
      return assetSettleBits(body, op, false)
    case 18:
      return globalSettleBits(body, false)
    case 19:
      return publishFeedBits(body, false)
    case 21:
      return witnessUpdateBits(body, false)
    case 22: {
      const n = countOf(body.proposed_ops)
      return phrase(n === 1 ? "Proposal by {account} · {n} op" : "Proposal by {account} · {n} ops", { account: whoBit(body.fee_paying_account), n: String(n) })
    }
    case 23:
      return proposalUpdateBits(body, false)
    case 24:
      return proposalDeleteBits(body, op, false)
    case 25:
      return withdrawPermissionBits(body, "create", false)
    case 26:
      return withdrawPermissionBits(body, "update", false)
    case 27:
      return withdrawPermissionBits(body, "claim", false)
    case 28:
      return withdrawPermissionBits(body, "delete", false)
    case 32:
      return vestingCreateBits(body, false)
    case 33:
      return phrase("Withdraw vesting {amount}", { amount: moneyBits(body.amount) })
    case 34:
      return workerCreateBits(body, false)
    case 37:
      return phrase("Claim balance {amount}", { amount: moneyBits(body.total_claimed) })
    case 38:
      return phrase("{amount} from {from} to {to}", { amount: moneyBits(body.amount), from: whoBit(body.from), to: whoBit(body.to) })
    case 39:
      return phrase(countOf(body.outputs) === 1 ? "{from} blinded {amount} · {n} output" : "{from} blinded {amount} · {n} outputs", {
        from: whoBit(body.from),
        amount: moneyBits(body.amount),
        n: listCount(body.outputs),
      })
    case 40: {
      const inputs = countOf(body.inputs)
      const outputs = countOf(body.outputs)
      const template = inputs === 1
        ? outputs === 1 ? "Blind transfer · {inputs} input · {outputs} output" : "Blind transfer · {inputs} input · {outputs} outputs"
        : outputs === 1 ? "Blind transfer · {inputs} inputs · {outputs} output" : "Blind transfer · {inputs} inputs · {outputs} outputs"
      return phrase(template, { inputs: String(inputs), outputs: String(outputs) })
    }
    case 41:
      return phrase(countOf(body.inputs) === 1 ? "{amount} from blind to {to} · {n} input" : "{amount} from blind to {to} · {n} inputs", {
        amount: moneyBits(body.amount),
        to: whoBit(body.to),
        n: listCount(body.inputs),
      })
    case 42:
      return settleCancelBits(body, false)
    case 43:
      return phrase("Claim {amount} fees", { amount: moneyBits(body.amount_to_claim) })
    case 44:
      return fbaDistributeBits(body)
    case 45: {
      const refund = collateralBidRefund(body)
      if (refund) return phrase("Collateral bid refund {amount} to {who}", { amount: moneyBits(refund), who: whoBit(body.bidder) })
      if (isCollateralBidCancel(body)) return phrase("Cancel collateral bid by {who}", { who: whoBit(body.bidder) })
      if (!asAmount(body.additional_collateral) && !asAmount(body.debt_covered)) return genericOrLabel(type, body)
      return phrase("Bid {collateral} collateral for {debt} debt", { collateral: moneyBits(body.additional_collateral), debt: moneyBits(body.debt_covered) })
    }
    case 46:
      return executeBidBits(body)
    case 47:
      return phrase("Claim {amount} from fee pool of {asset}", { amount: moneyBits(body.amount_to_claim), asset: whoBit(body.asset_id) })
    case 48:
      return phrase("Transfer issuer of {asset} to {new_issuer}", { asset: whoBit(body.asset_to_update), new_issuer: whoBit(body.new_issuer) })
    case 49:
      return phrase("HTLC {amount} to {to}", { amount: moneyBits(body.amount_to_transfer ?? body.amount), to: whoBit(body.to) })
    case 50:
      return phrase("{who} redeemed HTLC {htlc}", { who: whoBit(body.redeemer), htlc: deletedObjectBit(body.htlc_id) })
    case 51:
      return htlcRedeemedBits(body)
    case 52:
      return htlcExtendBits(body, false)
    case 53:
      return htlcRefundBits(body)
    case 57:
      return phrase("Lock {amount} as {lock}", { amount: moneyBits(body.amount), lock: lockLabel(body.target_type) })
    case 58:
      return ticketUpdateBits(body, false)
    case 59:
      return phrase("Create pool {a}/{b}{share}", {
        a: whoBit(body.asset_a),
        b: whoBit(body.asset_b),
        share: typeof body.share_asset === "string" && body.share_asset
          ? phrase(" · share {symbol}", { symbol: whoBit(body.share_asset) })
          : typeof body.share_asset_symbol === "string" ? phrase(" · share {symbol}", { symbol: assetSymbolBit(body.share_asset_symbol) }) : "",
      })
    case 60:
      return phrase("Delete pool {pool}", { pool: deletedObjectBit(body.pool) })
    case 61:
      return phrase("Deposit {a} and {b} into {pool}", { a: moneyBits(body.amount_a), b: moneyBits(body.amount_b), pool: objectBit(body.pool, "pool") })
    case 62:
      return phrase("Withdraw {amount} from {pool}", { amount: moneyBits(body.share_amount), pool: objectBit(body.pool, "pool") })
    case 63: {
      const received = op ? resultReceivedAmounts(op.result) : []
      if (received.length) {
        return phrase("Swap {sell} → {received} in pool {pool}", { sell: moneyBits(body.amount_to_sell), received: amountListBits(received), pool: objectBit(body.pool, "pool") })
      }
      return phrase("Swap {sell} for at least {receive} in {pool}", { sell: moneyBits(body.amount_to_sell), receive: moneyBits(body.min_to_receive), pool: objectBit(body.pool, "pool") })
    }
    case 64:
      return phrase("Create flash fund {amount} · fee {fee}", { amount: namedAmountBits(body, "balance", "asset_type"), fee: feeRatePercent(body.fee_rate as number) })
    case 65:
      return phrase("Delete flash fund {id}", { id: deletedObjectBit(body.fund_id) })
    case 66:
      return sametFundUpdateBits(body, false)
    case 67:
      return phrase("Flash borrow {amount} from {fund}", { amount: moneyBits(body.borrow_amount), fund: objectBit(body.fund_id, "fund") })
    case 68:
      return flashRepayBits(body, false)
    case 69:
      return phrase("Lend {amount} · rate {fee}", { amount: namedAmountBits(body, "balance", "asset_type"), fee: feeRatePercent(body.fee_rate as number) })
    case 70:
      return phrase("Delete credit offer {id}", { id: deletedObjectBit(body.offer_id) })
    case 71:
      return creditOfferUpdateBits(body, false)
    case 72:
      return phrase("Borrow {amount} against {collateral} from {offer}", { amount: moneyBits(body.borrow_amount), collateral: moneyBits(body.collateral), offer: objectBit(body.offer_id, "offer") })
    case 73:
      return creditRepayBits(body, false, isAutoRepayAtExpiry(op))
    case 74:
      return creditDealExpiredBits(body)
    case 75:
      return poolUpdateBits(body, false)
    case 76:
      return creditDealUpdateBits(body, false)
    case 77: {
      const bits = limitOrderUpdateHeadBits(body, op, false)
      const details = limitOrderUpdateDetailBits(body)
      if (!details.length) return bits
      return [...bits, { kind: "arrow" }, ...details]
    }
    case 20:
      return witnessCreateBits(body, false)
    case 29:
      return committeeCreateBits(body, false)
    case 30:
      return committeeUpdateBits(body, false)
    case 31:
      return globalParametersBits(body, false)
    case 35:
      return customOpBits(body, false)
    case 36:
      return assertBits(body, false)
    case 54:
      return customAuthorityBits(body, "create", false)
    case 55:
      return customAuthorityBits(body, "update", false)
    case 56:
      return customAuthorityBits(body, "delete", false)
    default:
      return genericOrLabel(type, body)
  }
}

function genericOrLabel(type: number, body: Record<string, unknown>): SummaryBit[] {
  const bits = genericSummaryBits(body)
  return bits.length ? bits : [opLabel(type)]
}



/**
 * op 74 credit_deal_expired: the deal reached its latest repayment time without being fully repaid, so the chain
 * deleted it and handed its collateral to the credit offer owner.
 */
export function creditDealExpiredBits(body: Record<string, unknown>): SummaryBit[] {
  const vars = {
    deal: deletedObjectBit(body.deal_id),
    borrower: whoBit(body.borrower),
    unpaid: moneyBits(body.unpaid_amount),
    collateral: moneyBits(body.collateral),
    owner: whoBit(body.offer_owner),
    offer: objectBit(body.offer_id, ""),
  }
  const head = phrase(
    "Credit deal {deal} expired without full repayment: {borrower} still owed {unpaid}; collateral {collateral} transferred to lender {owner}",
    vars,
  )
  return vars.offer ? [...head, ...phrase(" · offer {offer}", { offer: vars.offer })] : head
}

/** op 46 execute_bid: a collateral bid won at the revival of a globally settled asset and became a debt position. */
export function executeBidBits(body: Record<string, unknown>): SummaryBit[] {
  return phrase("Bid executed for {who}: took over {debt} debt with {collateral} collateral, forming a debt position", {
    who: whoBit(body.bidder),
    debt: moneyBits(body.debt),
    collateral: moneyBits(body.collateral),
  })
}

/** op 51 htlc_redeemed: the HTLC paid `to`; mention the redeemer when someone else revealed the preimage. */
export function htlcRedeemedBits(body: Record<string, unknown>): SummaryBit[] {
  const vars = {
    htlc: deletedObjectBit(body.htlc_id),
    amount: moneyBits(body.amount),
    from: whoBit(body.from),
    to: whoBit(body.to),
    redeemer: whoBit(body.redeemer),
  }
  const head = phrase("HTLC {htlc} redeemed: {amount} from {from} to {to}", vars)
  if (typeof body.redeemer === "string" && body.redeemer && body.redeemer !== body.to) {
    return [...head, ...phrase(" · redeemed by {redeemer}", { redeemer: vars.redeemer })]
  }
  return head
}

/** op 53 htlc_refund: the expired HTLC returned its funds to `to`, the original sender. */
export function htlcRefundBits(body: Record<string, unknown>, action = false): SummaryBit[] {
  const vars = {
    htlc: deletedObjectBit(body.htlc_id),
    amount: moneyBits(body.htlc_amount ?? body.amount),
    to: whoBit(body.to),
    recipient: whoBit(body.original_htlc_recipient),
  }
  const head = action
    ? phrase("HTLC {htlc} refunded ({amount}) to {to}", vars)
    : phrase("Refund HTLC {htlc} ({amount}) to {to}", vars)
  const recipient = body.original_htlc_recipient
  if (typeof recipient === "string" && recipient && recipient !== body.to) {
    return [...head, ...phrase(" · original recipient {recipient}", { recipient: vars.recipient })]
  }
  return head
}

/**
 * bid_collateral with debt_covered = 0 is the refund of a cancelled collateral bid
 * (the chain pushes it with additional_collateral = the returned collateral).
 */
export function collateralBidRefund(body: Record<string, unknown>): Amount | null {
  const collateral = asPositiveAmount(body.additional_collateral)
  if (!collateral) return null
  const debt = asAmount(body.debt_covered)
  try {
    if (debt && BigInt(String(debt.amount)) > 0n) return null
  } catch {
    return null
  }
  return collateral
}

export function summarize(type: number, body: Record<string, unknown>): string {
  return summaryText(summarizeBits(type, body))
}

export function formatResultBits(result: OpResult | undefined): SummaryBit[] {
  if (!result || result.which === 0 || result.data == null) return []
  if (typeof result.data === "string") return [whoBit(result.data)]
  const amount = asAmount(result.data)
  if (amount) return moneyBits(amount)
  if (typeof result.data === "object" && result.data && "id" in result.data) {
    const id = (result.data as { id?: unknown }).id
    if (typeof id === "string") return [whoBit(id)]
  }
  if (typeof result.data === "object" && result.data && ("received" in result.data || "paid" in result.data)) {
    const received = (result.data as { received?: unknown }).received
    if (!Array.isArray(received)) return []
    const parts: SummaryBit[] = []
    for (const item of received) {
      const bits = moneyBits(item)
      if (summaryText(bits) === "—") continue
      if (parts.length) parts.push(", ")
      parts.push(...bits)
    }
    return parts
  }
  return []
}

export function formatResult(result: OpResult | undefined): string {
  return summaryText(formatResultBits(result))
}

function resultIsObjectId(result: OpResult | undefined): boolean {
  if (!result || result.which === 0 || result.data == null) return false
  if (typeof result.data === "string") return true
  if (asAmount(result.data)) return false
  if (typeof result.data === "object" && result.data && "id" in result.data && typeof (result.data as { id?: unknown }).id === "string") return true
  return false
}


function pricePair(value: unknown): { base: Amount; quote: Amount } | null {
  if (!value || typeof value !== "object") return null
  const row = value as { base?: unknown; quote?: unknown }
  const base = asAmount(row.base)
  const quote = asAmount(row.quote)
  if (!base || !quote) return null
  return { base, quote }
}

/** Quote per base, same orientation as the account open-order Price column. */
function limitOrderPriceBits(value: unknown): SummaryBit[] {
  const pair = pricePair(value)
  if (!pair) return []
  const baseAsset = peekAsset(pair.base.asset_id)
  const quoteAsset = peekAsset(pair.quote.asset_id)
  const base = toFloat(pair.base.amount, baseAsset?.precision ?? 0)
  const quote = toFloat(pair.quote.amount, quoteAsset?.precision ?? 0)
  if (!(base > 0) || !Number.isFinite(quote)) return []
  const price = quote / base
  if (!Number.isFinite(price)) return []
  const text = price.toLocaleString("en-US", { maximumFractionDigits: 8 })
  return [translate("Price"), " ", text, " ", { kind: "asset", id: pair.quote.asset_id }, "/", { kind: "asset", id: pair.base.asset_id }]
}

export function limitOrderUpdateDetailBits(body: Record<string, unknown>): SummaryBit[] {
  const parts: SummaryBit[][] = []
  const price = limitOrderPriceBits(body.new_price)
  if (price.length) parts.push(price)
  const delta = asAmount(body.delta_amount_to_sell)
  if (delta) {
    let negative = false
    let magnitude = String(delta.amount)
    try {
      const raw = BigInt(String(delta.amount))
      negative = raw < 0n
      magnitude = (negative ? -raw : raw).toString()
    } catch {
      negative = String(delta.amount).startsWith("-")
      magnitude = negative ? String(delta.amount).slice(1) : String(delta.amount)
    }
    parts.push([translate(negative ? "Decreased amount for sale" : "Increased amount for sale"), " ", ...moneyBits({ amount: magnitude, asset_id: delta.asset_id })])
  }
  if (typeof body.new_expiration === "string" && body.new_expiration) {
    parts.push([translate("Expiration"), " ", formatTime(body.new_expiration)])
  }
  const bits: SummaryBit[] = []
  for (const part of parts) {
    if (bits.length) bits.push(" · ")
    bits.push(...part)
  }
  return bits
}

export function opSummaryBits(op: OpView): SummaryBit[] {
  const text = summarizeBits(op.type, op.body, op)
  // These summaries already fold the result in (returned amount, settlement outcome, swap output, returned collateral).
  if (op.type === 2 && cancelKindOf(op) !== "user") return text
  if (op.type === 17 && settleKindOf(op) !== "plain") return text
  if (op.type === 63 && resultReceivedAmounts(op.result).length) return text
  if (op.type === 73) return creditRepayReturnedBits(text, op)
  const result = formatResultBits(op.result)
  if (!result.length) return text
  // Only proposal_create (22) surfaces its newly created object id here.
  // Other create ops (account/asset/limit-order create) must not leak theirs.
  if (op.type !== 22 && resultIsObjectId(op.result)) return text
  return [...text, { kind: "arrow" }, ...result]
}

export function opSummary(op: OpView): string {
  return summaryText(opSummaryBits(op))
}

type EsSource = {
  account_history?: { operation_id?: string; account?: string }
  operation_history?: {
    trx_in_block?: number
    op_in_trx?: number
    is_virtual?: boolean
    virtual_op?: number
    fee_payer?: string
    op?: string
    op_object?: Record<string, unknown>
    operation_result?: string
    operation_result_object?: { which?: number; data_object?: unknown; data_string?: unknown }
  }
  operation_type?: number
  operation_id_num?: number | string
  block_data?: { block_num?: number; block_time?: string; trx_id?: string }
}

function parseOpString(op?: string): Record<string, unknown> {
  if (!op) return {}
  try {
    const parsed = parseChainJson(op) as [number, Record<string, unknown>]
    return parsed?.[1] ?? {}
  } catch {
    return {}
  }
}

/** Elasticsearch renames some operation fields (amount -> amount_) to avoid mapping clashes. */
function normalizeBody(body: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...body }
  for (const [key, value] of Object.entries(body)) {
    if (!key.endsWith("_")) continue
    const plain = key.slice(0, -1)
    if (!(plain in out)) out[plain] = value
  }
  return out
}

export function toOpView(src: EsSource, index = 0): OpView {
  const hist = src.operation_history ?? {}
  const parsed = parseOpString(hist.op)
  const body = normalizeBody(Object.keys(parsed).length ? parsed : (hist.op_object ?? {}))
  const fee = asAmount(body.fee) ?? undefined
  const opNum = Number(src.operation_id_num ?? 0)
  const opId = src.account_history?.operation_id || (opNum ? `1.11.${opNum}` : "")
  const trxId = src.block_data?.trx_id ?? ""
  return {
    key: opId || `${trxId}-${hist.op_in_trx ?? index}`,
    opId,
    opNum,
    type: src.operation_type ?? -1,
    virtual: isVirtualEsOp(hist, src.operation_type ?? -1, trxId),
    blockNum: src.block_data?.block_num ?? 0,
    time: src.block_data?.block_time ?? "",
    trxId,
    trxInBlock: hist.trx_in_block ?? 0,
    opInTrx: hist.op_in_trx ?? 0,
    feePayer: hist.fee_payer ?? "",
    fee,
    body,
    result: hist.operation_result_object
      ? {
          which: hist.operation_result_object.which,
          // ES stores a newly created object id in data_string (e.g. a
          // proposal_create result "1.10.x"); other results use data_object.
          data: hist.operation_result_object.data_object ?? hist.operation_result_object.data_string,
        }
      : undefined,
    ...(typeof hist.operation_result === "string" && hist.operation_result ? { rawResult: hist.operation_result } : {}),
  }
}

export async function hydrateOps(ops: OpView[]) {
  const accounts = new Set<string>()
  const assets = new Set<string>()
  for (const op of ops) {
    if (op.feePayer) accounts.add(op.feePayer)
    if (op.fee) assets.add(op.fee.asset_id)
    collectRefs(op.body, accounts, assets)
    if (op.result?.data) collectRefs(op.result.data, accounts, assets)
  }
  await Promise.all([resolveAccounts([...accounts]), resolveAssets([...assets])])
}

export function dedupeOps(ops: OpView[]): OpView[] {
  const seen = new Set<string>()
  const out: OpView[] = []
  for (const op of ops) {
    const key = op.opId || op.key
    if (seen.has(key)) continue
    seen.add(key)
    out.push(op)
  }
  return out
}

export type SignedOp = [number, Record<string, unknown>]

export function fromSignedOp(
  blockNum: number,
  time: string,
  trxId: string,
  trxIndex: number,
  opIndex: number,
  op: SignedOp,
): OpView {
  const type = op[0] ?? -1
  const body = op[1] ?? {}
  return {
    key: `${blockNum}-${trxIndex}-${opIndex}`,
    opId: "",
    opNum: 0,
    type,
    virtual: isVirtualType(type),
    blockNum,
    time,
    trxId,
    trxInBlock: trxIndex,
    opInTrx: opIndex,
    feePayer: feePayerOf(type, body),
    fee: asAmount(body.fee) ?? undefined,
    body,
  }
}

/** op 9 account_transfer: the account itself changes owner. */
export function accountTransferBits(body: Record<string, unknown>, action: boolean): SummaryBit[] {
  const vars = { account: whoBit(body.account_id ?? body.account), owner: whoBit(body.new_owner) }
  if (!vars.owner) return phrase("Transfer account {account}", vars)
  return action
    ? phrase("Account {account} transferred to new owner {owner}", vars)
    : phrase("Transfer account {account} to new owner {owner}", vars)
}

/**
 * op 45 bid_collateral with additional_collateral = 0 and debt_covered = 0: the bidder cancels their own collateral bid
 * (the chain later refunds the collateral with a virtual bid_collateral that has debt_covered = 0).
 */
export function isCollateralBidCancel(body: Record<string, unknown>): boolean {
  return isZeroAmount(body.additional_collateral) && isZeroAmount(body.debt_covered)
}

/** op 44 fba_distribute, naming the fee-backed asset accumulator (2.16.x) that paid it. */
export function fbaDistributeBits(body: Record<string, unknown>): SummaryBit[] {
  const vars = { amount: moneyBits(coreAmount(body.amount)), who: whoBit(body.account_id), fba: deletedObjectBit(body.fba_id) }
  const head = phrase("Fee-backed distribution {amount} to {who}", vars)
  return vars.fba ? [...head, ...phrase(" · from {fba}", { fba: vars.fba })] : head
}

function deltaDetail(delta: unknown): SummaryBit[] {
  const sign = signOf(delta)
  if (!sign) return []
  const amount = moneyBits(absAmountOf(delta))
  return sign > 0 ? phrase("added {amount}", { amount }) : phrase("withdrew {amount}", { amount })
}

/** op 66 samet_fund_update: balance added to / withdrawn from the fund, and the new fee rate. */
export function sametFundUpdateBits(body: Record<string, unknown>, action: boolean): SummaryBit[] {
  const vars = { who: whoBit(body.owner_account), id: objectBit(body.fund_id, "") }
  const bits = action
    ? phrase("{who} updated flash fund {id}", vars)
    : phrase("Update flash fund {id}", vars)
  const details: SummaryBit[][] = [deltaDetail(body.delta_amount)]
  if (body.new_fee_rate != null) details.push(phrase("rate {fee}", { fee: feeRatePercent(body.new_fee_rate as number) }))
  return joinDetails(bits, details)
}

/** op 71 credit_offer_update: balance added / withdrawn, new rate, and enabled / disabled state. */
export function creditOfferUpdateBits(body: Record<string, unknown>, action: boolean): SummaryBit[] {
  const vars = { who: whoBit(body.owner_account), id: objectBit(body.offer_id, "") }
  const bits = action
    ? phrase("{who} updated credit offer {id}", vars)
    : phrase("Update credit offer {id}", vars)
  const details: SummaryBit[][] = [deltaDetail(body.delta_amount)]
  if (body.fee_rate != null) details.push(phrase("rate {fee}", { fee: feeRatePercent(body.fee_rate as number) }))
  if (typeof body.enabled === "boolean") details.push([translate(body.enabled ? "Enabled" : "Disabled")])
  return joinDetails(bits, details)
}

/** op 20 witness_create. */
export function witnessCreateBits(body: Record<string, unknown>, action: boolean): SummaryBit[] {
  const vars = { who: whoBit(body.witness_account) }
  const bits = action
    ? phrase("{who} registered as a witness", vars)
    : phrase("Create witness {who}", vars)
  return typeof body.url === "string" && body.url ? joinDetails(bits, [[body.url]]) : bits
}

/** op 29 committee_member_create. */
export function committeeCreateBits(body: Record<string, unknown>, action: boolean): SummaryBit[] {
  const vars = { who: whoBit(body.committee_member_account) }
  const bits = action
    ? phrase("{who} registered as a committee member", vars)
    : phrase("Create committee member {who}", vars)
  return typeof body.url === "string" && body.url ? joinDetails(bits, [[body.url]]) : bits
}

/** op 30 committee_member_update. */
export function committeeUpdateBits(body: Record<string, unknown>, action: boolean): SummaryBit[] {
  const vars = { who: whoBit(body.committee_member_account) }
  const bits = action
    ? phrase("{who} updated their committee member account", vars)
    : phrase("Update committee member {who}", vars)
  return typeof body.new_url === "string" && body.new_url ? joinDetails(bits, [phrase("new URL {url}", { url: body.new_url })]) : bits
}

/** op 31 committee_member_update_global_parameters: list the chain parameters the committee changed. */
export function globalParametersBits(body: Record<string, unknown>, action: boolean): SummaryBit[] {
  const bits = action
    ? phrase("Committee updated global chain parameters", {})
    : phrase("Update global chain parameters", {})
  const params = body.new_parameters && typeof body.new_parameters === "object" ? (body.new_parameters as Record<string, unknown>) : {}
  const keys: string[] = []
  for (const [key, value] of Object.entries(params)) {
    if (key === "extensions") {
      if (value && typeof value === "object" && !Array.isArray(value)) keys.push(...Object.keys(value))
      else if (Array.isArray(value)) {
        for (const item of value) {
          if (Array.isArray(item) && item[1] && typeof item[1] === "object") keys.push(...Object.keys(item[1]))
          else if (item && typeof item === "object" && !Array.isArray(item)) keys.push(...Object.keys(item))
        }
      }
      continue
    }
    keys.push(key)
  }
  if (!keys.length) return bits
  const shown = keys.slice(0, 8).map((key) => key.replaceAll("_", " "))
  const more = keys.length - shown.length
  const list = shown.join(", ") + (more > 0 ? ` +${more}` : "")
  return joinDetails(bits, [phrase("{n} parameters: {list}", { n: String(keys.length), list })])
}

function hexBytes(value: unknown): Uint8Array | null {
  if (typeof value !== "string" || value.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(value)) return null
  const out = new Uint8Array(value.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(value.slice(i * 2, i * 2 + 2), 16)
  return out
}

/** Longest printable ASCII run in custom operation data, e.g. "cubwallet.grid.v1". */
function readablePrefix(bytes: Uint8Array): string {
  let best = ""
  let bestTagged = ""
  let run = ""
  const consider = (value: string) => {
    const text = value.trim()
    if (text.length > best.length) best = text
    // Prefer identifier-like labels (letters plus a dot, dash or underscore), e.g. "cubwallet.grid.v1".
    if (/[A-Za-z]/.test(text) && /[._-]/.test(text) && !/^[0-9a-fA-F]+$/.test(text) && text.length > bestTagged.length) bestTagged = text
  }
  for (const byte of bytes) {
    if (byte >= 0x20 && byte < 0x7f) {
      run += String.fromCharCode(byte)
    } else {
      consider(run)
      run = ""
    }
  }
  consider(run)
  if (bestTagged.length >= 4) return bestTagged.slice(0, 48)
  // A bare hex digest is not a readable label.
  if (/^[0-9a-fA-F]+$/.test(best)) return ""
  return best.length >= 4 ? best.slice(0, 48) : ""
}

/** op 35 custom: custom id, payload size and a readable prefix of the payload. */
export function customOpBits(body: Record<string, unknown>, action: boolean): SummaryBit[] {
  const vars = { who: whoBit(body.payer), id: String(body.id ?? 0) }
  const bits = action
    ? phrase("{who} sent custom operation {id}", vars)
    : phrase("Custom operation {id} by {who}", vars)
  const details: SummaryBit[][] = []
  const bytes = hexBytes(body.data)
  if (bytes) {
    details.push(phrase(bytes.length === 1 ? "{n} byte" : "{n} bytes", { n: String(bytes.length) }))
    const prefix = readablePrefix(bytes)
    if (prefix) details.push([{ kind: "mono", text: prefix }])
  }
  return joinDetails(bits, details)
}

function predicateCount(body: Record<string, unknown>): number {
  if (Array.isArray(body.predicates_object)) return body.predicates_object.length
  if (Array.isArray(body.predicates)) return body.predicates.length
  if (typeof body.predicates === "string") {
    try {
      const parsed = JSON.parse(body.predicates)
      return Array.isArray(parsed) ? parsed.length : 0
    } catch {
      return 0
    }
  }
  return 0
}

/** op 36 assert: number of predicates that must hold. */
export function assertBits(body: Record<string, unknown>, action: boolean): SummaryBit[] {
  const n = predicateCount(body)
  const vars = { who: whoBit(body.fee_paying_account), n: String(n) }
  if (action) {
    return phrase(n === 1 ? "{who} asserted {n} condition" : "{who} asserted {n} conditions", vars)
  }
  return phrase(n === 1 ? "Assert {n} condition by {who}" : "Assert {n} conditions by {who}", vars)
}

function opTypeName(value: unknown): string {
  const type = typeof value === "number" ? value : typeof value === "string" && /^\d+$/.test(value) ? Number(value) : null
  return type == null ? "" : opLabel(type)
}

/** op 54–56 custom authorities: the restricted operation type and whether the authority is enabled. */
export function customAuthorityBits(body: Record<string, unknown>, kind: "create" | "update" | "delete", action: boolean): SummaryBit[] {
  const who = whoBit(body.account)
  const details: SummaryBit[][] = []
  if (kind === "create") {
    const target = opTypeName(body.operation_type)
    const bits = action
      ? phrase("{who} created a custom authority", { who })
      : phrase("Create custom authority by {who}", { who })
    if (target) details.push(phrase("for {op}", { op: target }))
    if (typeof body.enabled === "boolean") details.push([translate(body.enabled ? "Enabled" : "Disabled")])
    return joinDetails(bits, details)
  }
  if (kind === "update") {
    const id = objectBit(body.authority_to_update, "")
    const bits = action
      ? phrase("{who} updated custom authority {id}", { who, id })
      : phrase("Update custom authority {id}", { id })
    if (typeof body.new_enabled === "boolean") details.push([translate(body.new_enabled ? "Enabled" : "Disabled")])
    return joinDetails(bits, details)
  }
  const id = deletedObjectBit(body.authority_to_delete)
  return action
    ? phrase("{who} deleted custom authority {id}", { who, id })
    : phrase("Delete custom authority {id}", { id })
}

/** op 40 blind_transfer: confidential inputs spent into confidential outputs (no public account moves funds). */
export function blindTransferBits(body: Record<string, unknown>): SummaryBit[] {
  const inputs = countOf(body.inputs)
  const outputs = countOf(body.outputs)
  const template = inputs === 1
    ? outputs === 1 ? "Blind transfer · {inputs} input · {outputs} output" : "Blind transfer · {inputs} input · {outputs} outputs"
    : outputs === 1 ? "Blind transfer · {inputs} inputs · {outputs} output" : "Blind transfer · {inputs} inputs · {outputs} outputs"
  return phrase(template, { inputs: String(inputs), outputs: String(outputs) })
}

/** Body fields that name an object this operation removed; shown as plain text instead of a dead link. */
export function deletedObjectKeys(type: number): ReadonlySet<string> | undefined {
  switch (type) {
    case 2:
      return new Set(["order"])
    case 28:
      return new Set(["withdraw_permission", "permission_to_update", "withdrawal_permission"])
    case 42:
      return new Set(["settlement"])
    case 50:
    case 51:
    case 53:
      return new Set(["htlc_id"])
    case 56:
      return new Set(["authority_to_delete"])
    case 60:
      return new Set(["pool"])
    case 65:
      return new Set(["fund_id"])
    case 70:
      return new Set(["offer_id"])
    case 74:
      return new Set(["deal_id"])
    default:
      return undefined
  }
}
