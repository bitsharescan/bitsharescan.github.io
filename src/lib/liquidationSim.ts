/**
 * Smartcoin liquidation stress math for #/liquidation-sim. Pure functions, no network.
 *
 * Collateral ratios follow bitshares-core (see collateralRisk.ts): a position is margin called when
 * CR <= MCR, and the least collateralized position triggers the black-swan check when CR < MSSR.
 * A price shock s (percent, negative = collateral loses value) scales every CR by (1 + s / 100).
 */
import type { CollateralAsset, CollateralPosition } from "./collateralRisk.ts"

export type ShockStatus = "ok" | "call" | "swan"

export type ShockRow = {
  id: string
  borrower: string
  debt: bigint
  collateral: bigint
  ratio: number | null
  shockedRatio: number | null
  status: ShockStatus
  callPrice: number | null
}

export type ShockResult = {
  shock: number
  rows: ShockRow[]
  calledCount: number
  calledDebt: bigint
  calledCollateral: bigint
  swanCount: number
  /** Shocked feed price, debt units per 1 collateral unit. */
  shockedPrice: number | null
  /** Margin-call order price at the shocked feed: shocked feed * MSSR. */
  callOrderPrice: number | null
  /** Collateral price at which the least collateralized position falls below MSSR. */
  blackSwanPrice: number | null
  /** Percent the collateral price can still fall (from the current feed) before the black swan; 0 if already there. */
  dropToBlackSwan: number | null
  /** Same, measured from the shocked price (negative when the shock already crosses it). */
  dropFromShock: number | null
  minRatio: number | null
}

export function shockFactor(shock: number): number {
  return Math.max(0, 1 + shock / 100)
}

export function shockedRatio(ratio: number | null, shock: number): number | null {
  return ratio == null ? null : ratio * shockFactor(shock)
}

export function statusOf(shocked: number | null, mcr: number | null, mssr: number | null): ShockStatus {
  if (shocked == null) return "ok"
  if (mssr != null && shocked < mssr) return "swan"
  if (mcr != null && shocked <= mcr) return "call"
  return "ok"
}

export function simulateShock(asset: CollateralAsset, shock: number): ShockResult {
  const mcr = asset.mcrRaw ? asset.mcrRaw / 1000 : null
  const mssr = asset.mssrRaw ? asset.mssrRaw / 1000 : null
  const factor = shockFactor(shock)
  const rows: ShockRow[] = asset.positions.map((pos: CollateralPosition) => {
    const sr = shockedRatio(pos.ratio, shock)
    return {
      id: pos.id,
      borrower: pos.borrower,
      debt: pos.debt,
      collateral: pos.collateral,
      ratio: pos.ratio,
      shockedRatio: sr,
      status: statusOf(sr, mcr, mssr),
      callPrice: pos.callPrice,
    }
  })
  const called = rows.filter((row) => row.status === "call" || row.status === "swan")
  const price = asset.feedDebtPerColl
  const shockedPrice = price != null ? price * factor : null
  const minRatio = asset.minRatio
  const blackSwanPrice = price != null && minRatio != null && minRatio > 0 && mssr != null ? price * (mssr / minRatio) : null
  const dropToBlackSwan = minRatio != null && mssr != null ? Math.max(0, (1 - mssr / minRatio) * 100) : null
  const dropFromShock =
    blackSwanPrice != null && shockedPrice != null && shockedPrice > 0 ? (1 - blackSwanPrice / shockedPrice) * 100 : null
  return {
    shock,
    rows,
    calledCount: called.length,
    calledDebt: called.reduce((sum, row) => sum + row.debt, 0n),
    calledCollateral: called.reduce((sum, row) => sum + row.collateral, 0n),
    swanCount: rows.filter((row) => row.status === "swan").length,
    shockedPrice,
    callOrderPrice: shockedPrice != null && mssr != null ? shockedPrice * mssr : null,
    blackSwanPrice,
    dropToBlackSwan,
    dropFromShock,
    minRatio,
  }
}

export type PositionCalcInput = {
  collateral: number
  debt: number
  /** Feed price: debt units per 1 collateral unit. */
  feedPrice: number
  mcr: number
  mssr: number
}

export type PositionCalc = {
  ratio: number | null
  marginCallPrice: number | null
  dropToMarginCall: number | null
  blackSwanPrice: number | null
  dropToBlackSwan: number | null
  status: ShockStatus
}

/** Single position: CR = collateral * feedPrice / debt. Margin call when CR <= MCR, i.e. price <= debt * MCR / collateral. */
export function calcPosition(input: PositionCalcInput): PositionCalc {
  const { collateral, debt, feedPrice, mcr, mssr } = input
  if (!(collateral > 0) || !(debt > 0) || !(feedPrice > 0)) {
    return { ratio: null, marginCallPrice: null, dropToMarginCall: null, blackSwanPrice: null, dropToBlackSwan: null, status: "ok" }
  }
  const ratio = (collateral * feedPrice) / debt
  const marginCallPrice = (debt * mcr) / collateral
  const blackSwanPrice = (debt * mssr) / collateral
  return {
    ratio,
    marginCallPrice,
    dropToMarginCall: Math.max(0, (1 - marginCallPrice / feedPrice) * 100),
    blackSwanPrice,
    dropToBlackSwan: Math.max(0, (1 - blackSwanPrice / feedPrice) * 100),
    status: statusOf(ratio, mcr, mssr),
  }
}

/** Extra collateral needed so that CR reaches targetRatio at the current feed. 0 when already there. */
export function collateralForTarget(input: PositionCalcInput, targetRatio: number): number | null {
  const { collateral, debt, feedPrice } = input
  if (!(debt > 0) || !(feedPrice > 0) || !(targetRatio > 0) || !(collateral >= 0)) return null
  const needed = (debt * targetRatio) / feedPrice
  return Math.max(0, needed - collateral)
}

/** Distribution of shocked ratios for the bar summary. */
export function shockBuckets(rows: ShockRow[], mcr: number | null): Array<{ label: string; count: number; kind: ShockStatus }> {
  const edges = [1, 1.5, 2, 3, 5]
  const buckets: Array<{ label: string; lo: number; hi: number; count: number; kind: ShockStatus }> = []
  let lo = 0
  for (const hi of edges) {
    buckets.push({ label: lo === 0 ? `< ${hi * 100}%` : `${lo * 100}–${hi * 100}%`, lo, hi, count: 0, kind: "ok" })
    lo = hi
  }
  buckets.push({ label: `≥ ${lo * 100}%`, lo, hi: Infinity, count: 0, kind: "ok" })
  for (const row of rows) {
    if (row.shockedRatio == null) continue
    const bucket = buckets.find((b) => row.shockedRatio! < b.hi) ?? buckets[buckets.length - 1]!
    bucket.count += 1
  }
  for (const bucket of buckets) {
    if (bucket.hi <= 1) bucket.kind = "swan"
    else if (mcr != null && bucket.lo < mcr) bucket.kind = "call"
  }
  return buckets.map(({ label, count, kind }) => ({ label, count, kind }))
}
