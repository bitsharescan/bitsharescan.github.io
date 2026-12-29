import { useEffect, useState } from "react"
import { AccountLink, AssetLink, ErrorBox, LoadingBlock, Panel } from "./widgets.tsx"
import { TableScroll } from "./ui/table-scroll.tsx"
import { useQuery } from "../hooks/useQuery.ts"
import type { ApprovalSummary, AuthMember } from "../lib/approvals.ts"
import { fetchGlobal } from "../lib/chain.ts"
import { db } from "../lib/node.ts"
import { peekAsset, resolveAssets } from "../lib/directory.ts"
import { parseChainTime } from "../lib/format.ts"
import { useI18n } from "../lib/i18n.tsx"
import type { OpView } from "../lib/ops.ts"
import { DIFF_OP_TYPES, diffChainParameters, diffFeedProducers, diffOptions, type DiffRow } from "../lib/proposalDiff.ts"
import { shortKey } from "../lib/approvals.ts"

function show(value: unknown): string {
  if (value === undefined) return "—"
  if (value === null) return "null"
  if (typeof value === "string" && value.length > 120) return `${value.slice(0, 120)}…`
  return String(value)
}

type Section = { title: string; opIndex: number; rows: DiffRow[]; note?: string }

async function buildSections(ops: OpView[]): Promise<Section[]> {
  const sections: Section[] = []
  for (let index = 0; index < ops.length; index += 1) {
    const op = ops[index]!
    if (!DIFF_OP_TYPES.has(op.type)) continue
    const body = op.body
    if (op.type === 31) {
      const global = await fetchGlobal()
      sections.push({ title: "Committee parameters", opIndex: index, rows: diffChainParameters(global.parameters, body.new_parameters) })
      continue
    }
    const assetId = typeof body.asset_to_update === "string" ? body.asset_to_update : null
    if (!assetId) continue
    await resolveAssets([assetId]).catch(() => undefined)
    const asset = (await db<Array<Record<string, unknown> | null>>("get_objects", [[assetId]]))?.[0]
    const symbol = peekAsset(assetId)?.symbol ?? assetId
    if (!asset) {
      sections.push({ title: symbol, opIndex: index, rows: [], note: "The asset no longer exists on chain." })
      continue
    }
    if (op.type === 11) {
      const rows = diffOptions(asset.options, body.new_options)
      if (typeof body.new_issuer === "string" && body.new_issuer !== asset.issuer) {
        rows.unshift({ field: "issuer", before: String(asset.issuer ?? ""), after: body.new_issuer, kind: "changed", pct: null })
      }
      sections.push({ title: symbol, opIndex: index, rows })
    } else if (op.type === 12) {
      const bitId = typeof asset.bitasset_data_id === "string" ? asset.bitasset_data_id : null
      const bit = bitId ? (await db<Array<Record<string, unknown> | null>>("get_objects", [[bitId]]))?.[0] : null
      sections.push({ title: symbol, opIndex: index, rows: diffOptions(bit?.options, body.new_options) })
    } else if (op.type === 13) {
      const bitId = typeof asset.bitasset_data_id === "string" ? asset.bitasset_data_id : null
      const bit = bitId ? (await db<Array<{ feeds?: Array<[string, unknown]> } | null>>("get_objects", [[bitId]]))?.[0] : null
      const current = (bit?.feeds ?? []).map((feed) => feed[0])
      const proposed = Array.isArray(body.new_feed_producers) ? (body.new_feed_producers as string[]) : []
      sections.push({ title: symbol, opIndex: index, rows: diffFeedProducers(current, proposed) })
    }
  }
  return sections
}

export function ProposalDiffPanel({ ops }: { ops: OpView[] }) {
  const { t } = useI18n()
  const relevant = ops.some((op) => DIFF_OP_TYPES.has(op.type))
  const key = ops.map((op) => `${op.type}`).join(",")
  const query = useQuery(() => (relevant ? buildSections(ops) : Promise.resolve([])), [key, relevant])
  if (!relevant) return null
  return (
    <Panel title={t("Before → after changes")}>
      {query.loading ? <LoadingBlock lines={3} /> : null}
      {query.error ? <ErrorBox message={query.error} onRetry={query.reload} /> : null}
      {query.data && !query.data.length ? <p className="px-4 py-3 text-sm text-muted">{t("No comparable changes.")}</p> : null}
      {query.data?.map((section) => (
        <div key={section.opIndex} className="border-t border-line first:border-t-0" data-proposal-diff="">
          <div className="px-4 pt-3 text-sm font-medium">
            {t("Operation {n}", { n: section.opIndex })} · {section.title === "Committee parameters" ? t(section.title) : <AssetLink id={section.title} />}
          </div>
          {section.note ? <p className="px-4 py-2 text-sm text-muted">{t(section.note)}</p> : null}
          {!section.rows.length && !section.note ? <p className="px-4 py-2 text-sm text-muted">{t("The proposed values match the current on-chain values.")}</p> : null}
          {section.rows.length ? (
            <TableScroll>
              <table className="w-full min-w-[600px] text-start text-sm">
                <thead className="text-[11px] uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-4 py-2 font-medium">{t("Field")}</th>
                    <th className="px-4 py-2 font-medium">{t("Current value")}</th>
                    <th className="px-4 py-2 font-medium">{t("Proposed value")}</th>
                    <th className="px-4 py-2 font-medium">{t("Change")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {section.rows.map((row) => (
                    <tr key={row.field}>
                      <td className="px-4 py-1.5 font-mono text-xs">{row.field}</td>
                      <td className="px-4 py-1.5 font-mono text-xs break-all">{show(row.before)}</td>
                      <td className="px-4 py-1.5 font-mono text-xs break-all text-ink">{show(row.after)}</td>
                      <td className="px-4 py-1.5 text-xs">
                        {row.pct != null ? (
                          <span className={`rounded-full px-1.5 py-0.5 ${row.pct > 0 ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-red-500/15 text-red-700 dark:text-red-300"}`}>
                            {row.pct > 0 ? "+" : ""}{row.pct.toLocaleString("en-US", { maximumFractionDigits: 2 })}%
                          </span>
                        ) : (
                          <span className="text-muted">{t(row.kind === "added" ? "Added" : row.kind === "removed" ? "Removed" : "Changed")}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          ) : null}
        </div>
      ))}
    </Panel>
  )
}

function flattenMembers(members: AuthMember[], depth = 0): Array<AuthMember & { depth: number }> {
  const out: Array<AuthMember & { depth: number }> = []
  for (const member of members) {
    out.push({ ...member, depth })
    if (member.child && depth < 3) out.push(...flattenMembers(member.child.members, depth + 1))
  }
  return out
}

function countdown(expiration: string | undefined, now: number): string | null {
  const at = parseChainTime(expiration)
  if (!Number.isFinite(at)) return null
  let ms = at - now
  if (ms <= 0) return null
  const d = Math.floor(ms / 86_400_000)
  ms -= d * 86_400_000
  const h = Math.floor(ms / 3_600_000)
  ms -= h * 3_600_000
  const m = Math.floor(ms / 60_000)
  const s = Math.floor((ms - m * 60_000) / 1000)
  return `${d}d ${h}h ${m}m ${s}s`
}

export function ApprovalProgressPanel({ summary, expiration, live }: { summary?: ApprovalSummary; expiration?: string; live: boolean }) {
  const { t } = useI18n()
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  if (!summary?.roots.length) return null
  const left = countdown(expiration, now)
  return (
    <Panel title={t("Approval progress")} extra={<span className="text-xs text-muted" data-proposal-countdown="">{!live ? t("No longer on chain") : left ? t("Expires in {time}", { time: left }) : t("Expired")}</span>}>
      <div className="space-y-4 px-4 py-3" data-approval-progress="">
        {summary.roots.map((root) => {
          const ratio = root.threshold > 0 ? Math.min(100, (root.approvedWeight / root.threshold) * 100) : root.authorized ? 100 : 0
          const members = flattenMembers(root.members)
          const approved = members.filter((m) => m.approved)
          const pending = members.filter((m) => !m.approved)
          const name = (m: AuthMember) => (m.kind === "account" ? <AccountLink id={m.id} /> : <span className="font-mono text-xs">{m.kind === "key" ? t("Key") : t("Address")} {shortKey(m.id, 6)}</span>)
          return (
            <div key={`${root.role}:${root.id}`}>
              <div className="mb-1 flex flex-wrap items-center gap-2 text-sm">
                <AccountLink id={root.id} />
                <span className="text-xs text-muted">{t(root.role === "owner" ? "Owner authority" : "Active authority")}</span>
                <span className="font-mono text-xs tabular-nums">{root.approvedWeight} / {root.threshold}</span>
                <span className={`text-xs ${root.authorized ? "text-emerald-700" : "text-amber-700"}`}>{t(root.authorized ? "Authorized" : "Not yet authorized")}</span>
              </div>
              <div className="h-2.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={Math.round(ratio)} aria-valuemin={0} aria-valuemax={100}>
                <div className={`h-full rounded-full ${root.authorized ? "bg-emerald-600" : "bg-amber-500"}`} style={{ width: `${ratio}%` }} />
              </div>
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                <div>
                  <div className="text-xs font-medium text-muted">{t("Approved")} ({approved.length})</div>
                  <ul className="mt-1 space-y-0.5 text-sm">
                    {approved.length ? approved.map((m, i) => <li key={`${m.id}-${i}`} style={{ paddingInlineStart: m.depth * 12 }} className="flex items-center gap-2">{name(m)}<span className="font-mono text-xs text-muted">w {m.weight}</span></li>) : <li className="text-xs text-muted">—</li>}
                  </ul>
                </div>
                <div>
                  <div className="text-xs font-medium text-muted">{t("Not signed yet")} ({pending.length})</div>
                  <ul className="mt-1 space-y-0.5 text-sm">
                    {pending.length ? pending.map((m, i) => <li key={`${m.id}-${i}`} style={{ paddingInlineStart: m.depth * 12 }} className="flex items-center gap-2">{name(m)}<span className="font-mono text-xs text-muted">w {m.weight}</span></li>) : <li className="text-xs text-muted">—</li>}
                  </ul>
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </Panel>
  )
}
