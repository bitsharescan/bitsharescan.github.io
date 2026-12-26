import { CopyLinkButton } from "../components/PageTools.tsx"
import { Link } from "react-router-dom"
import { AccountLink, Crumbs, ErrorBox, LoadingBlock, Panel } from "../components/widgets.tsx"
import { fetchWitnesses } from "../lib/chain.ts"
import { formatInt, formatRaw, formatStake, shortHash } from "../lib/format.ts"
import { fetchWitnessFeedCoverage } from "../lib/witnessFeeds.ts"
import { db } from "../lib/node.ts"
import { coreSymbol, networkHasEs } from "../lib/network.ts"
import { linkClass, safeHttpUrl } from "../lib/utils.ts"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { useI18n } from "../lib/i18n.tsx"
import { WitnessMissedTrend, baselineSnapshot, missedSince, useMissedSnapshots } from "../components/WitnessMissed.tsx"
import { RecentWitnessKeyChanges, WitnessSchedule, useLiveWitnessSchedule } from "../components/WitnessHistory.tsx"
import { WitnessProduction } from "../components/WitnessProduction.tsx"
import { TableScroll } from "../components/ui/table-scroll.tsx"
import { useUrlFlag } from "../hooks/useUrlState.ts"

export default function Witnesses() {
  const { t } = useI18n()
  useTitle("Witnesses")
  const query = useQuery(() => fetchWitnesses(), [])
  const schedule = useLiveWitnessSchedule()
  const feeds = useQuery(() => fetchWitnessFeedCoverage(), [])
  const payIds = (query.data?.rows ?? []).map((row) => row.payVb).filter(Boolean).sort().join(",")
  const unpaid = useQuery(async () => {
    const ids = payIds ? payIds.split(",") : []
    const out = new Map<string, { amount: string | number; asset: string }>()
    for (let i = 0; i < ids.length; i += 50) {
      const chunk = ids.slice(i, i + 50)
      const rows = await db<Array<{ id?: string; balance?: { amount?: string | number; asset_id?: string } } | null>>("get_objects", [chunk])
      for (const row of rows ?? []) {
        if (row?.id) out.set(row.id, { amount: row.balance?.amount ?? 0, asset: row.balance?.asset_id ?? "1.3.0" })
      }
    }
    return out
  }, [payIds])
  const [activeOnly, setActiveOnly] = useUrlFlag("active", true)
  const snapshots = useMissedSnapshots()
  const weekBase = baselineSnapshot(snapshots.data ?? [], 7)
  const rows = (query.data?.rows ?? [])
    .filter((row) => (activeOnly ? row.active : true))
    .map((row) => {
      const head = schedule.data?.headBlock ?? 0
      if (schedule.data && row.id === schedule.data.current && head > row.lastBlock) {
        return { ...row, lastBlock: head }
      }
      return row
    })
  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Witnesses" }]} />
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold">{t("Witnesses")}</h1>
            <CopyLinkButton iconOnly />
          </div>
          <p className="mt-1 text-sm text-muted">
            {query.data ? t("Block producers. {active} active of {total} registered.", { active: query.data.activeCount, total: formatInt(query.data.total) }) : t("Loading the witness set.")}
          </p>
        </div>
        <div className="flex rounded-lg border border-line p-0.5 text-sm">
          <button type="button" className={`rounded-md px-3 py-1.5 ${activeOnly ? "bg-link text-white" : "text-muted"}`} onClick={() => setActiveOnly(true)}>{t("Serving")}</button>
          <button type="button" className={`rounded-md px-3 py-1.5 ${!activeOnly ? "bg-link text-white" : "text-muted"}`} onClick={() => setActiveOnly(false)}>{t("All")}</button>
        </div>
      </div>
      <WitnessSchedule query={schedule} />
      <WitnessProduction />
      {query.data ? <WitnessMissedTrend rows={query.data.rows} /> : null}
      <Panel>
        {query.loading && !query.data ? <LoadingBlock /> : null}
        {query.error ? <div className="p-4"><ErrorBox message={query.error} onRetry={query.reload} /></div> : null}
        <TableScroll>
          <table className="w-full min-w-[960px] text-start text-sm" data-witness-table="">
            <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">#</th>
                <th className="px-4 py-2.5 font-medium">{t("Witness")}</th>
                <th className="px-4 py-2.5 font-medium">{t("Vote tally")}</th>
                <th className="px-4 py-2.5 font-medium">{t("Missed")}</th>
                {weekBase ? <th className="px-4 py-2.5 font-medium" title={t("Missed since {date}", { date: weekBase.date })}>{t("Missed since {date}", { date: weekBase.date.slice(5) })}</th> : null}
                <th className="px-4 py-2.5 font-medium">{t("Last block")}</th>
                {feeds.data ? <th className="px-4 py-2.5 text-end font-medium" title={t("BitAssets this witness publishes a price feed for: feeds still within the feed lifetime / feeds that have expired.")}>{t("Feeds (active / expired)")}</th> : null}
                <th className="px-4 py-2.5 text-end font-medium" title={t("Block pay collected in the witness pay vesting balance (pay_vb) and not yet claimed.")}>{t("Unpaid block pay")}</th>
                <th className="px-4 py-2.5 font-medium">{t("Signing key")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((row, index) => (
                <tr key={row.id} className="hover:bg-row">
                  <td className="px-4 py-3 text-muted">{index + 1}</td>
                  <td className="px-4 py-3">
                    <AccountLink id={row.account} />
                    <div className="text-xs text-muted">
                      <Link to={`/object/${row.id}`} className={linkClass}>{row.id}</Link>
                      {row.active ? <span className="ms-2 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-success">{t("Serving")}</span> : null}
                      {safeHttpUrl(row.url) ? <a className="ms-2 text-link" href={safeHttpUrl(row.url)!} target="_blank" rel="noopener noreferrer" title={row.url}>{safeHost(row.url)}</a> : null}
                    </div>
                  </td>
                  <td className="px-4 py-3">{formatStake(row.votes)} {coreSymbol()}</td>
                  <td className="px-4 py-3">{formatInt(row.missed)}</td>
                  {weekBase ? (
                    <td className="px-4 py-3 tabular-nums">
                      {(() => {
                        const since = missedSince(weekBase, row)
                        return since == null ? "—" : since > 0 ? <span className="text-danger">+{formatInt(since)}</span> : <span className="text-muted">0</span>
                      })()}
                    </td>
                  ) : null}
                  <td className="px-4 py-3">
                    {row.lastBlock ? <Link className={linkClass} to={`/block/${row.lastBlock}`}>{formatInt(row.lastBlock)}</Link> : "—"}
                  </td>
                  {feeds.data ? (
                    <td className="px-4 py-3 text-end font-mono tabular-nums">
                      {(() => {
                        const cover = feeds.data.get(row.account)
                        if (!cover) return <span className="text-muted">—</span>
                        return (
                          <span>
                            {formatInt(cover.active)}
                            <span className="text-muted"> / </span>
                            <span className={cover.expired ? "text-amber-700" : "text-muted"}>{formatInt(cover.expired)}</span>
                          </span>
                        )
                      })()}
                    </td>
                  ) : null}
                  <td className="px-4 py-3 text-end font-mono tabular-nums">
                    {(() => {
                      const pay = row.payVb ? unpaid.data?.get(row.payVb) : undefined
                      if (!pay) return <span className="text-muted">—</span>
                      return <Link className={linkClass} to={`/object/${row.payVb}`}>{formatRaw(pay.amount, 5)} {coreSymbol()}</Link>
                    })()}
                  </td>
                  <td className="px-4 py-3">
                    <span className="font-mono text-xs" title={row.signingKey}>{shortHash(row.signingKey, 8, 6)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </Panel>
      {networkHasEs() ? <RecentWitnessKeyChanges /> : null}
    </div>
  )
}

/** Host part of a witness-declared web address, or "" when it is not an http(s) link. */
function safeHost(url: string | undefined | null): string {
  if (!url) return ""
  try {
    const parsed = new URL(url)
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.host.replace(/^www\./, "") : ""
  } catch {
    return ""
  }
}
