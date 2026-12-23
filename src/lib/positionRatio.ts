import type { BitAsset, Price } from "./assetPage.ts"
import { peekAsset, resolveAssets } from "./directory.ts"
import { db } from "./node.ts"

/*
 * Collateral ratio of an account's debt (call) positions, for the account "positions" tab.
 * Same definition as the collateral-risk and smart-asset pages:
 *   CR = collateral / (debt x median feed price) = (collateral x feed.debt) / (debt x feed.coll) in raw units.
 * The median feed is used because margin calls are measured against it.
 */

export type PositionAmounts = {
  id?: string
  collateral?: { amount?: string | number | bigint; asset_id?: string } | string | number | bigint
  debt?: { amount?: string | number | bigint; asset_id?: string } | string | number | bigint
  call_price?: { base?: { asset_id?: string }; quote?: { asset_id?: string } }
}

export type PositionRatio = {
  /** Collateral ratio as a multiple (4.3457 = 434.57%); null without a usable feed or with zero debt. */
  ratio: number | null
  /** Maintenance collateral ratio as a multiple (1.75 = 175%). */
  mcr: number | null
  /** Maximum short squeeze ratio as a multiple. */
  mssr: number | null
}

function big(value: unknown): bigint {
  try {
    if (typeof value === "bigint") return value
    if (typeof value === "number" && Number.isFinite(value)) return BigInt(Math.trunc(value))
    if (typeof value === "string" && /^-?\d+$/.test(value.trim())) return BigInt(value.trim())
  } catch {
    /* fall through */
  }
  return 0n
}

function amountOf(value: PositionAmounts["collateral"]): bigint {
  if (value == null) return 0n
  return big(typeof value === "object" ? value.amount : value)
}

function positive(value: unknown): number | null {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? n : null
}

/** Debt asset of the position (call_price.quote), falling back to the debt amount's asset. */
export function positionDebtAsset(row: PositionAmounts): string | undefined {
  if (row.call_price?.quote?.asset_id) return row.call_price.quote.asset_id
  return typeof row.debt === "object" ? row.debt?.asset_id : undefined
}

function positionCollateralAsset(row: PositionAmounts): string | undefined {
  if (row.call_price?.base?.asset_id) return row.call_price.base.asset_id
  return typeof row.collateral === "object" ? row.collateral?.asset_id : undefined
}

/** Feed oriented as raw debt-asset units per raw collateral units. */
function orientFeed(price: Price | undefined, debtId: string, collId: string): { debt: bigint; coll: bigint } | null {
  if (!price?.base || !price.quote) return null
  const base = big(price.base.amount)
  const quote = big(price.quote.amount)
  if (base <= 0n || quote <= 0n) return null
  if (price.base.asset_id === debtId && price.quote.asset_id === collId) return { debt: base, coll: quote }
  if (price.base.asset_id === collId && price.quote.asset_id === debtId) return { debt: quote, coll: base }
  return null
}

export function collateralRatioOf(
  collateral: bigint,
  debt: bigint,
  feed: { debt: bigint; coll: bigint } | null,
): number | null {
  if (!feed || debt <= 0n) return null
  const den = debt * feed.coll
  if (den === 0n) return null
  const ratio = Number((collateral * feed.debt * 1_000_000_000n) / den) / 1_000_000_000
  return Number.isFinite(ratio) ? ratio : null
}

export function positionRatioKey(row: PositionAmounts, index: number): string {
  return row.id ?? "#" + index
}

/** Ratios keyed by call-order id (or by index when the id is missing). Never throws: failures give null ratios. */
export async function fetchPositionRatios(rows: PositionAmounts[]): Promise<Map<string, PositionRatio>> {
  const out = new Map<string, PositionRatio>()
  rows.forEach((row, index) => out.set(positionRatioKey(row, index), { ratio: null, mcr: null, mssr: null }))
  if (!rows.length) return out
  try {
    const debtIds = [...new Set(rows.map(positionDebtAsset).filter((id): id is string => !!id))]
    await resolveAssets(debtIds)
    const bitIds = debtIds
      .map((id) => peekAsset(id)?.bitasset_data_id)
      .filter((id): id is string => !!id)
    if (!bitIds.length) return out
    const bits = (await db<Array<BitAsset | null>>("get_objects", [bitIds])) ?? []
    const byAsset = new Map<string, BitAsset>()
    for (const bit of bits) if (bit?.asset_id) byAsset.set(bit.asset_id, bit)
    rows.forEach((row, index) => {
      const debtId = positionDebtAsset(row)
      const bit = debtId ? byAsset.get(debtId) : undefined
      if (!debtId || !bit) return
      const collId = positionCollateralAsset(row) ?? bit.options?.short_backing_asset ?? "1.3.0"
      const median = bit.median_feed ?? bit.current_feed
      const current = bit.current_feed
      const feed = orientFeed(median?.settlement_price, debtId, collId) ?? orientFeed(current?.settlement_price, debtId, collId)
      const mcrRaw = positive(median?.maintenance_collateral_ratio ?? current?.maintenance_collateral_ratio)
      const mssrRaw = positive(median?.maximum_short_squeeze_ratio ?? current?.maximum_short_squeeze_ratio)
      out.set(positionRatioKey(row, index), {
        ratio: collateralRatioOf(amountOf(row.collateral), amountOf(row.debt), feed),
        mcr: mcrRaw ? mcrRaw / 1000 : null,
        mssr: mssrRaw ? mssrRaw / 1000 : null,
      })
    })
  } catch {
    /* keep null ratios; the table shows a dash */
  }
  return out
}
