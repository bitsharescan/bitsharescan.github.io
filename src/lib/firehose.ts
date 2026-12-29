/** Pure helpers for the live chain monitor (#/live). No network access here. */

export type FirehoseCategory = "all" | "transfers" | "dex" | "amm" | "margin" | "gov" | "assets" | "accounts"

export const FIREHOSE_CATEGORIES: Array<{ id: FirehoseCategory; label: string; types: number[] | null }> = [
  { id: "all", label: "All", types: null },
  { id: "transfers", label: "Transfers", types: [0] },
  { id: "dex", label: "DEX / fills", types: [1, 2, 4] },
  { id: "amm", label: "AMM pools", types: [63, 61, 62] },
  { id: "margin", label: "Margin / smartcoin", types: [3, 17, 45] },
  { id: "gov", label: "Governance / proposals", types: [22, 23, 24, 20, 29, 31] },
  { id: "assets", label: "Assets", types: [10, 11, 12, 13, 14, 15] },
  { id: "accounts", label: "New accounts", types: [5] },
]

export function inCategory(type: number, category: FirehoseCategory): boolean {
  const found = FIREHOSE_CATEGORIES.find((item) => item.id === category)
  if (!found || !found.types) return true
  return found.types.includes(type)
}

export type AmountLike = { amount?: string | number; asset_id?: string }

/** The main moved amount of an operation, when it has one. */
export function opAmount(type: number, body: Record<string, unknown>): AmountLike | null {
  const pick = (value: unknown): AmountLike | null =>
    value && typeof value === "object" && "amount" in (value as object) ? (value as AmountLike) : null
  switch (type) {
    case 0:
      return pick(body.amount)
    case 14:
    case 15:
      return pick(body.asset_to_issue) ?? pick(body.amount_to_reserve)
    case 1:
      return pick(body.amount_to_sell)
    case 63: {
      const a = pick(body.amount_to_sell)
      return a
    }
    case 3:
      return pick(body.delta_debt) ?? pick(body.delta_collateral)
    case 4:
      return pick(body.pays)
    default:
      return pick(body.amount)
  }
}

export type FeedBlock = { num: number; time: string; ops: number; txs: number }

/** Live TPS over the received blocks: operations divided by the time span covered (block interval fallback 3s per block). */
export function rollingTps(blocks: FeedBlock[], window = 20): { tps: number; opsPerBlock: number; txPerBlock: number } {
  const slice = blocks.slice(-window)
  if (!slice.length) return { tps: 0, opsPerBlock: 0, txPerBlock: 0 }
  const ops = slice.reduce((sum, b) => sum + b.ops, 0)
  const txs = slice.reduce((sum, b) => sum + b.txs, 0)
  const first = Date.parse(slice[0]!.time + (slice[0]!.time.endsWith("Z") ? "" : "Z"))
  const last = Date.parse(slice[slice.length - 1]!.time + (slice[slice.length - 1]!.time.endsWith("Z") ? "" : "Z"))
  let seconds = (last - first) / 1000
  if (!Number.isFinite(seconds) || seconds <= 0) seconds = 0
  // The span between the first and last block covers slice.length - 1 intervals.
  seconds += 3
  return { tps: ops / seconds, opsPerBlock: ops / slice.length, txPerBlock: txs / slice.length }
}

/** Case-insensitive search over operation type label, ids and resolved names contained in the body. */
export function matchesSearch(haystack: string[], query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return haystack.some((item) => item.toLowerCase().includes(q))
}

export function collectIds(value: unknown, out: Set<string>, depth = 0) {
  if (depth > 6 || value == null) return
  if (typeof value === "string") {
    if (/^1\.[23]\.\d+$/.test(value)) out.add(value)
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) collectIds(item, out, depth + 1)
    return
  }
  if (typeof value === "object") {
    for (const item of Object.values(value as Record<string, unknown>)) collectIds(item, out, depth + 1)
  }
}
