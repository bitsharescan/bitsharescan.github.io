/** Before -> after diff rows for parameter and asset update proposals. Pure helpers. */
import { diffMaps, flatten, flattenChainParameters, type FlatValue } from "./diff.ts"

export type DiffRow = {
  field: string
  before: FlatValue | undefined
  after: FlatValue | undefined
  kind: "changed" | "added" | "removed"
  /** Percent change when both sides are numeric and the current value is not zero. */
  pct: number | null
}

function numeric(value: FlatValue | undefined): number | null {
  if (value == null || typeof value === "boolean") return null
  if (typeof value === "string" && !/^-?\d+(\.\d+)?$/.test(value)) return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

export function percentChange(before: FlatValue | undefined, after: FlatValue | undefined): number | null {
  const a = numeric(before)
  const b = numeric(after)
  if (a == null || b == null || a === 0) return null
  return ((b - a) / Math.abs(a)) * 100
}

function rowsFrom(before: Map<string, FlatValue>, after: Map<string, FlatValue>, onlyProposed: boolean): DiffRow[] {
  // A proposal only carries the fields it sets; fields missing from the proposal are unchanged, not removed.
  const diffs = diffMaps(before, after).filter((row) => !(onlyProposed && row.kind === "removed"))
  return diffs.map((row) => ({
    field: row.path,
    before: row.kind === "added" ? before.get(row.path) : row.before,
    after: row.after,
    kind: row.kind,
    pct: percentChange(row.kind === "added" ? before.get(row.path) : row.before, row.after),
  }))
}

/** committee_member_update_global_parameters: new_parameters against the live chain parameters. */
export function diffChainParameters(current: unknown, proposed: unknown): DiffRow[] {
  return rowsFrom(flattenChainParameters(current), flattenChainParameters(proposed), true)
}

/** asset_update / asset_update_bitasset options against the live options. */
export function diffOptions(current: unknown, proposed: unknown): DiffRow[] {
  const before = flatten(current ?? {})
  const after = flatten(proposed ?? {})
  // extensions arrays and nested flags compare as JSON strings.
  return rowsFrom(before, after, true).filter((row) => row.field !== "extensions" || row.before !== row.after)
}

/** asset_update_feed_producers: producer lists. */
export function diffFeedProducers(current: readonly string[] | undefined, proposed: readonly string[] | undefined): DiffRow[] {
  const a = [...(current ?? [])].sort()
  const b = [...(proposed ?? [])].sort()
  if (JSON.stringify(a) === JSON.stringify(b)) return []
  return [{ field: "feed_producers", before: JSON.stringify(current ?? []), after: JSON.stringify(proposed ?? []), kind: "changed", pct: null }]
}

export const DIFF_OP_TYPES = new Set([11, 12, 13, 31])
