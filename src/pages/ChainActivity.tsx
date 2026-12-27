import { CopyLinkButton } from "../components/PageTools.tsx"
import { MultiSeriesChart, type ChartSeries } from "../components/MultiSeriesChart.tsx"
import { EventMarkerToggle } from "../components/ChartEventMarkers.tsx"
import { Crumbs, ErrorBox, LoadingBlock, Panel } from "../components/widgets.tsx"
import { TableScroll } from "../components/ui/table-scroll.tsx"
import { useState } from "react"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { useUrlState } from "../hooks/useUrlState.ts"
import { ACTIVITY_RANGES, AGGREGATIONS, aggregate, loadChainActivity, sliceRange, type ActivityBucket, type ActivityRange, type Aggregation } from "../lib/chainActivity.ts"
import { downloadCsv } from "../lib/csv.ts"
import { formatInt, formatTime } from "../lib/format.ts"
import { useI18n } from "../lib/i18n.tsx"
import { currentNetwork } from "../lib/network.ts"

const AGG_LABEL: Record<Aggregation, string> = { day: "Daily", week: "Weekly", month: "Monthly" }

const series = (rows: ActivityBucket[], id: string, label: string, pick: (row: ActivityBucket) => number, color?: string): ChartSeries => ({
  id,
  label,
  color,
  digits: 0,
  points: rows.map((row) => ({ date: row.date, value: pick(row) })),
})

export default function ChainActivity() {
  const { t } = useI18n()
  useTitle("Chain activity history")
  const [range, setRange] = useUrlState<ActivityRange>("range", "1y", ACTIVITY_RANGES)
  const [by, setBy] = useUrlState<Aggregation>("by", "day", AGGREGATIONS)
  const [showEvents, setShowEvents] = useState(true)
  const query = useQuery(() => loadChainActivity(), [])
  const snapshot = query.data
  const days = snapshot ? sliceRange(snapshot.days, range) : []
  const rows = aggregate(days, by)
  const sum = (pick: (row: ActivityBucket) => number) => rows.reduce((total, row) => total + pick(row), 0)
  const avgActive = days.length ? Math.round(days.reduce((total, day) => total + day.active, 0) / days.length) : 0
  const peak = days.reduce<(typeof days)[number] | null>((best, day) => (!best || day.ops > best.ops ? day : best), null)
  const activeLabel = by === "day" ? "Active accounts" : "Avg. daily active accounts"
  const recent = rows.slice(-30).reverse()

  function download() {
    downloadCsv(`bitshares-chain-activity-${by}-${range}`, [
      ["date", "operations", "transactions", by === "day" ? "active_accounts" : "avg_daily_active_accounts", "new_accounts", "days"],
      ...rows.map((row) => [row.date, row.ops, row.txs, row.active, row.newAccounts, row.days]),
    ])
  }

  const button = (active: boolean) => `h-8 rounded-md border px-2.5 text-xs font-medium ${active ? "border-link bg-tint text-link" : "border-line text-ink"}`

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Charts", to: "/charts" }, { label: "Chain activity history" }]} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{t("Chain activity history")}</h1>
            <CopyLinkButton iconOnly />
          </div>
          <p className="mt-1 max-w-3xl text-sm text-muted">
            {t("Daily operations, transactions, active accounts and new accounts on BitShares mainnet since genesis (2015-10-13), counted per UTC day.")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {ACTIVITY_RANGES.map((item) => (
            <button key={item} type="button" onClick={() => setRange(item)} className={button(range === item)}>
              {item === "all" ? t("All") : t(item.toUpperCase())}
            </button>
          ))}
          <span className="mx-1 h-5 w-px bg-line" aria-hidden />
          {AGGREGATIONS.map((item) => (
            <button key={item} type="button" onClick={() => setBy(item)} className={button(by === item)}>
              {t(AGG_LABEL[item])}
            </button>
          ))}
          <EventMarkerToggle checked={showEvents} onChange={setShowEvents} />
          <button type="button" onClick={download} disabled={!rows.length} className="h-8 rounded-md border border-line px-2.5 text-xs font-medium text-ink disabled:opacity-50">
            {t("Download CSV")}
          </button>
        </div>
      </div>
      {currentNetwork() !== "mainnet" ? <p className="mt-3 text-sm text-muted">{t("Chain activity history covers BitShares mainnet only.")}</p> : null}
      {query.error ? <div className="mt-4"><ErrorBox message={query.error} onRetry={query.reload} /></div> : null}
      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={t("Operations")} value={snapshot ? formatInt(sum((row) => row.ops)) : "—"} />
        <Stat label={t("Transactions")} value={snapshot ? formatInt(sum((row) => row.txs)) : "—"} />
        <Stat label={t("Avg. daily active accounts")} value={snapshot ? formatInt(avgActive) : "—"} />
        <Stat label={t("New accounts")} value={snapshot ? formatInt(sum((row) => row.newAccounts)) : "—"} />
      </div>
      {peak ? (
        <p className="mt-3 text-sm text-muted">{t("Busiest day in this range: {date}, {ops} operations.", { date: peak.date, ops: formatInt(peak.ops) })}</p>
      ) : null}
      {query.loading && !snapshot ? <div className="mt-4"><LoadingBlock lines={8} /></div> : null}
      {snapshot ? (
        <>
          <div className="mt-4 grid gap-3 lg:grid-cols-2">
            <Panel title={t("Operations and transactions")} className="lg:col-span-2">
              <MultiSeriesChart markers={showEvents} markerBucket={by} integer empty="No data yet." series={[series(rows, "ops", "Operations", (row) => row.ops), series(rows, "txs", "Transactions", (row) => row.txs)]} />
            </Panel>
            <Panel title={t(activeLabel)}>
              <MultiSeriesChart markers={showEvents} markerBucket={by} integer empty="No data yet." series={[series(rows, "active", activeLabel, (row) => row.active, "#7c3aed")]} />
            </Panel>
            <Panel title={t("New accounts")}>
              <MultiSeriesChart markers={showEvents} markerBucket={by} integer empty="No data yet." series={[series(rows, "new", "New accounts", (row) => row.newAccounts, "#d97706")]} />
            </Panel>
          </div>
          <Panel className="mt-4" title={t("Recent periods")} extra={<span className="text-xs text-muted">{t(AGG_LABEL[by])} · UTC</span>}>
            <TableScroll>
              <table className="w-full min-w-[640px] text-start text-sm">
                <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">{t("Date")}</th>
                    <th className="px-4 py-2.5 text-end font-medium">{t("Operations")}</th>
                    <th className="px-4 py-2.5 text-end font-medium">{t("Transactions")}</th>
                    <th className="px-4 py-2.5 text-end font-medium">{t(activeLabel)}</th>
                    <th className="px-4 py-2.5 text-end font-medium">{t("New accounts")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {recent.map((row) => (
                    <tr key={row.date} className="hover:bg-row">
                      <td className="px-4 py-3 font-mono tabular-nums">{by === "month" ? row.date.slice(0, 7) : row.date}</td>
                      <td className="px-4 py-3 text-end font-mono tabular-nums">{formatInt(row.ops)}</td>
                      <td className="px-4 py-3 text-end font-mono tabular-nums">{formatInt(row.txs)}</td>
                      <td className="px-4 py-3 text-end font-mono tabular-nums">{formatInt(row.active)}</td>
                      <td className="px-4 py-3 text-end font-mono tabular-nums">{formatInt(row.newAccounts)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          </Panel>
          <div className="mt-4 space-y-2 text-sm text-muted">
            <p>{t("Operation counts are exact: operation ids are sequential and include virtual operations such as order fills. Transactions, active accounts (distinct fee payers of non-virtual operations) and new accounts are Elasticsearch cardinality estimates (HyperLogLog, precision threshold 40,000): near exact below 40,000 per day, typically within about 1% above.")}</p>
            <p>{t("Weekly and monthly views sum operations, transactions and new accounts, and show the average daily active accounts. Weeks start on Monday.")}</p>
            {snapshot.generatedAt ? <p>{t("Snapshot from the public operation index, {first} to {last}, updated {time}.", { first: snapshot.first ?? "—", last: snapshot.last ?? "—", time: formatTime(snapshot.generatedAt) })}</p> : null}
          </div>
        </>
      ) : null}
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line bg-card px-4 py-3">
      <div className="text-[11px] uppercase tracking-wide text-muted">{label}</div>
      <div className="mt-1 truncate text-lg font-semibold text-ink">{value}</div>
    </div>
  )
}
