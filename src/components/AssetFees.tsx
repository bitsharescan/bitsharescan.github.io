import type { ReactNode } from "react"
import { assetFees, assetOperationOptions, assetOperationTakerFee, type AssetFeeOptions } from "../lib/assetFees.ts"
import { peekAsset } from "../lib/directory.ts"
import { formatRaw, protocolPercent } from "../lib/format.ts"
import { translate, useI18n } from "../lib/i18n.tsx"

const DISABLED = "Not charged (market fees disabled)"
const FALLBACK = "same as maker (not set)"

export function AssetFeeValue({ options, role }: { options: AssetFeeOptions | null | undefined; role: "maker" | "taker" }) {
  const { t } = useI18n()
  const fees = assetFees(options)
  if (!fees.enabled) return <span className="text-muted">{t(DISABLED)}</span>
  const value = role === "maker" ? fees.maker : fees.taker
  return (
    <span>
      <span dir="ltr" className="tabular-nums">{protocolPercent(value)}</span>
      {role === "taker" && fees.takerFallback ? <span className="ms-1.5 font-sans text-xs text-muted">{" · "}{t(FALLBACK)}</span> : null}
    </span>
  )
}

export function assetFeeRows(options: AssetFeeOptions | null | undefined, precision: number | undefined, symbol?: string): { label: string; value: ReactNode }[] {
  const fees = assetFees(options)
  return [
    { label: "Maker fee", value: <AssetFeeValue options={options} role="maker" /> },
    { label: "Taker fee", value: <AssetFeeValue options={options} role="taker" /> },
    ...(precision != null && (options?.max_market_fee != null)
      ? [{ label: "Max market fee", value: `${formatRaw(fees.max, precision)}${symbol ? ` ${symbol}` : ""}` }]
      : []),
    { label: "Referral reward", value: protocolPercent(fees.reward) },
  ]
}

/** Decoded fee settings for asset creation and asset update operations. */
export function assetOperationFeeRows(type: number, body: Record<string, unknown>): { label: string; value: ReactNode }[] {
  const options = assetOperationOptions(type, body)
  if (!options) return []
  if (options.market_fee_percent == null && assetOperationTakerFee(type, body) == null && options.max_market_fee == null) return []
  if (type === 10) {
    const precision = typeof body.precision === "number" ? body.precision : undefined
    return assetFeeRows(options, precision, typeof body.symbol === "string" ? body.symbol : undefined)
  }
  const asset = peekAsset(typeof body.asset_to_update === "string" ? body.asset_to_update : undefined)
  const ext = body.extensions && typeof body.extensions === "object" && !Array.isArray(body.extensions) ? body.extensions as Record<string, unknown> : {}
  // A later precision change alters the cached asset precision; only trust the current precision when it is known.
  const precision = typeof ext.new_precision === "number" ? ext.new_precision : asset?.precision
  return assetFeeRows(options, precision, asset?.symbol)
}

export function assetFeeText(options: AssetFeeOptions | null | undefined, role: "maker" | "taker"): string {
  const fees = assetFees(options)
  if (!fees.enabled) return translate(DISABLED)
  return protocolPercent(role === "maker" ? fees.maker : fees.taker)
}
