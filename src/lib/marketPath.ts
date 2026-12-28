/**
 * Trading-pair URLs use the exchange-style form `#/market/QUOTE_BASE` (traded asset first, pricing asset second),
 * matching the `QUOTE/BASE` title shown on the pair page, e.g. `#/market/BTS_USD` renders "BTS/USD".
 *
 * Naming follows the rest of the market code:
 * - `base`  = pricing asset (the asset the price is quoted in, e.g. USD in BTS/USD)
 * - `quote` = traded asset (the asset being priced, e.g. BTS in BTS/USD)
 * BitShares asset symbols only contain A-Z, 0-9 and ".", never "_", so "_" is an unambiguous separator.
 */

function clean(symbol: string): string {
  let value = symbol.trim()
  try {
    value = decodeURIComponent(value)
  } catch {
    // Keep the raw text when it is not valid percent-encoding.
  }
  return value.trim().toUpperCase()
}

/** Canonical pair path: marketPairPath("USD", "BTS") -> "/market/BTS_USD". */
export function marketPairPath(base: string, quote: string): string {
  return `/market/${encodeURIComponent(clean(quote))}_${encodeURIComponent(clean(base))}`
}

/** Single-asset market overview path, e.g. "/market/BTS". */
export function marketAssetPath(asset: string): string {
  return `/market/${encodeURIComponent(clean(asset))}`
}

/** True when a single `/market/:asset` segment names a pair (`BTS_USD`) rather than one asset (`BTS`). */
export function isMarketPairSegment(segment: string): boolean {
  // Any "_" marks a pair segment; malformed ones (e.g. "BTS_") stay on the pair page, which reports the bad symbols.
  return clean(segment).includes("_")
}

/**
 * Parse a `QUOTE_BASE` segment. Returns null when the segment is not a well-formed pair
 * (no "_", empty side, or more than one "_").
 */
export function parseMarketPairSegment(segment: string): { base: string; quote: string } | null {
  const parts = clean(segment).split("_")
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null
  return { quote: parts[0], base: parts[1] }
}

/**
 * Legacy two-segment links were `#/market/:base/:quote` (pricing asset first), e.g. `#/market/USD/BTS`.
 * Returns the canonical replacement `/market/BTS_USD`.
 */
export function legacyMarketPairTarget(base: string, quote: string): string {
  return marketPairPath(base, quote)
}
