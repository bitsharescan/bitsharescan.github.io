/** BitShares asset market fees (BSIP81). Percentages use 10,000 = 100%. */
export type AssetFeeOptions = {
  flags?: unknown
  market_fee_percent?: unknown
  max_market_fee?: unknown
  extensions?: unknown
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null
}

export function assetFees(options: AssetFeeOptions | null | undefined) {
  const o = options ?? {}
  const ext = record(o.extensions) ?? {}
  const maker = Number(o.market_fee_percent ?? 0)
  const takerFallback = ext.taker_fee_percent == null
  const taker = takerFallback ? maker : Number(ext.taker_fee_percent)
  const max = o.max_market_fee
  const whitelist = Array.isArray(ext.whitelist_market_fee_sharing) ? ext.whitelist_market_fee_sharing.map(String) : []
  return {
    enabled: (Number(o.flags ?? 0) & 0x01) !== 0,
    maker,
    taker,
    takerFallback,
    max: typeof max === "string" || typeof max === "number" || typeof max === "bigint" ? max : 0,
    reward: Number(ext.reward_percent ?? 0),
    whitelist,
  }
}

/** Options set by asset_create (10) or asset_update (11). */
export function assetOperationOptions(type: number, body: Record<string, unknown>): AssetFeeOptions | null {
  if (type !== 10 && type !== 11) return null
  return record(type === 10 ? body.common_options : body.new_options)
}

export function assetOperationTakerFee(type: number, body: Record<string, unknown>): number | null {
  const options = assetOperationOptions(type, body)
  const ext = record(options?.extensions)
  return ext?.taker_fee_percent == null ? null : Number(ext.taker_fee_percent)
}
