import { useMemo, useState } from "react"
import { ChevronDown } from "lucide-react"
import { Link } from "react-router-dom"
import { FormatTime } from "../components/Now.tsx"
import { AccountLink, Crumbs, ErrorBox, LoadingBlock, Panel, TxLink } from "../components/widgets.tsx"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { useUrlState } from "../hooks/useUrlState.ts"
import { PageTools } from "../components/PageTools.tsx"
import { networkNotice } from "../lib/charts.ts"
import { dailyFlows, fetchFlowSource, FLOW_WINDOWS, largestTransfers, summarizeFlows, type DailyFlow, type FlowRow, type FlowWindow } from "../lib/flows.ts"
import { compactNumber, formatCount, formatInt, formatTime } from "../lib/format.ts"
import { useI18n } from "../lib/i18n.tsx"
import { coreSymbol, networkHasEs } from "../lib/network.ts"
import { linkClass } from "../lib/utils.ts"
import { TableScroll } from "../components/ui/table-scroll.tsx"

const signed = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${compactNumber(Math.abs(value))}`
const netClass = (value: number) => (value > 0 ? "text-success" : value < 0 ? "text-danger" : "text-muted")

const VIEWS = ["venue", "account"] as const

export default function Flows() {
  const { t } = useI18n()
  useTitle("Exchange flows")
  // Window, table view and chart scope live in the URL: #/flows?range=7d&view=account&scope=Gate
  const [win, setWin] = useUrlState<FlowWindow>("range", "24h", FLOW_WINDOWS)
  const [view, setView] = useUrlState<"venue" | "account">("view", "venue", VIEWS)
  const [scope, setScope] = useUrlState<string>("scope", "")
  const missingIndex = !networkHasEs()
  const query = useQuery(() => fetchFlowSource(), [])
  const source = query.data
  const summary = useMemo(() => (source ? summarizeFlows(source, win) : null), [source, win])
  const daily = useMemo(() => (source ? dailyFlows(source, scope) : []), [source, scope])
  const big = useMemo(() => (source ? largestTransfers(source, win) : []), [source, win])
  const venues = useMemo(() => [...new Set((source?.entities ?? []).filter((row) => row.kind === "exchange").map((row) => row.venue))].sort(), [source])
  const rows = summary ? (view === "venue" ? summary.venues : summary.accounts) : []
  const core = coreSymbol()

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Charts", to: "/charts" }, { label: "Exchange flows" }]} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("Exchange flows")}</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted">
            {t("BTS sent to and from labelled exchange wallets and the largest unlabelled holders: inflow, outflow and net over 24 hours, 7 days and 30 days, plus a daily net chart.")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PageTools csv={summary ? { name: `exchange-flows-${win}-${view}`, rows: () => [
            [view === "venue" ? "exchange" : "account", "inflow", "outflow", "net", "transfers_in", "transfers_out"],
            ...rows.map((row) => [row.label || row.key, row.inflow, row.outflow, row.net, row.inCount, row.outCount]),
          ] } : null} />
          {FLOW_WINDOWS.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setWin(item)}
              className={`h-8 rounded-md border px-2.5 text-xs font-medium ${win === item ? "border-link bg-tint text-link" : "border-line text-ink"}`}
            >
              {t(item.toUpperCase())}
            </button>
          ))}
        </div>
      </div>
      {missingIndex ? <div className="mt-4"><ErrorBox message={t(networkNotice)} /></div> : null}
      {query.error && !missingIndex ? <div className="mt-4"><ErrorBox message={query.error} onRetry={query.reload} /></div> : null}
      {query.loading && !source ? <div className="mt-4"><LoadingBlock lines={8} onRetry={query.reload} /></div> : null}
      {source && summary ? (
        <>
          <p className="mt-3 text-sm text-muted">
            {t("From {start} to {end}.", { start: formatTime(new Date(source.end - windowMs(win)).toISOString()), end: formatTime(new Date(source.end).toISOString()) })}{" "}
            {t("Newest transfer: {time}.", { time: formatTime(new Date(source.newest).toISOString()) })}
          </p>
          <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label={t("Exchange inflow")} value={`${compactNumber(summary.exchanges.inflow)} ${core}`} hint={t("{n} transfers", { n: formatCount(summary.exchanges.inCount) })} />
            <Stat label={t("Exchange outflow")} value={`${compactNumber(summary.exchanges.outflow)} ${core}`} hint={t("{n} transfers", { n: formatCount(summary.exchanges.outCount) })} />
            <Stat label={t("Exchange net flow")} value={`${signed(summary.exchanges.net)} ${core}`} valueClass={netClass(summary.exchanges.net)} hint={summary.exchanges.net >= 0 ? t("More BTS moved onto exchanges") : t("More BTS moved off exchanges")} />
            <Stat
              label={t("Exchange share of BTS moved")}
              value={summary.all.amount > 0 ? `${((summary.all.exchangeAmount / summary.all.amount) * 100).toFixed(1)}%` : "—"}
              hint={t("{a} of {b} BTS in {n} transfers", { a: compactNumber(summary.all.exchangeAmount), b: compactNumber(summary.all.amount), n: formatCount(summary.all.count) })}
            />
          </div>

          <Panel
            className="mt-4"
            title={t("Exchange inflow, outflow and net")}
            extra={
              <div className="flex items-center gap-2">
                {(["venue", "account"] as const).map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setView(item)}
                    className={`h-8 rounded-md border px-2.5 text-xs font-medium ${view === item ? "border-link bg-tint text-link" : "border-line text-ink"}`}
                  >
                    {item === "venue" ? t("By exchange") : t("By account")}
                  </button>
                ))}
              </div>
            }
          >
            <FlowTable rows={rows} view={view} collapseIdle />
            <p className="border-t border-line px-4 py-2.5 text-xs text-muted">
              {view === "venue"
                ? t("Transfers between two wallets of the same exchange are internal and left out of that exchange's inflow and outflow.")
                : t("Per wallet: includes transfers between wallets of the same exchange.")}
            </p>
          </Panel>

          <Panel
            className="mt-4"
            title={t("Daily net flow (UTC days)")}
            extra={
              <select
                value={scope}
                aria-label={t("Scope")}
                onChange={(event) => setScope(event.target.value)}
                className="h-8 rounded-md border border-line bg-card px-2 text-xs text-ink"
              >
                <option value="">{t("All exchanges")}</option>
                {venues.map((venue) => <option key={venue} value={venue}>{venue}</option>)}
                <option value="whales">{t("Top holders")}</option>
              </select>
            }
          >
            <NetBars days={daily} />
          </Panel>

          <div className="mt-4 grid gap-4">
            <Panel title={t("Most active accounts (not labelled as exchanges)")}>
              <FlowTable rows={summary.movers} view="account" />
            </Panel>
            <Panel title={t("Largest exchange transfers")}>
              {big.length ? (
                <TableScroll>
                  <table className="w-full min-w-[520px] text-start text-sm">
                    <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">{t("Txn")}</th>
                        <th className="px-4 py-2.5 font-medium">{t("Time")}</th>
                        <th className="px-4 py-2.5 font-medium">{t("From")}</th>
                        <th className="px-4 py-2.5 font-medium">{t("To")}</th>
                        <th className="px-4 py-2.5 text-end font-medium">{t("Amount")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {big.map((row, index) => (
                        <tr key={`${row.trx}-${index}`} className="hover:bg-row">
                          <td className="px-4 py-2.5">{row.trx ? <TxLink id={row.trx} /> : "—"}</td>
                          <td className="px-4 py-2.5 text-xs text-muted whitespace-nowrap"><FormatTime time={new Date(row.time).toISOString()} /></td>
                          <td className="px-4 py-2.5"><AccountLink id={row.from} /></td>
                          <td className="px-4 py-2.5"><AccountLink id={row.to} /></td>
                          <td className="px-4 py-2.5 text-end font-mono tabular-nums whitespace-nowrap">{compactNumber(row.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableScroll>
              ) : (
                <p className="px-4 py-8 text-center text-sm text-muted">{t("No transfers in this window.")}</p>
              )}
            </Panel>
          </div>

          <Panel className="mt-4" title={t("Largest holders (not labelled as exchanges)")}>
            <FlowTable rows={summary.whaleRows} view="account" balances={new Map(source.entities.filter((row) => row.balance != null).map((row) => [row.id, row.balance!]))} />
          </Panel>

          <div className="mt-4 space-y-1 text-xs text-muted">
            <p>
              {t("Counted once per transfer under its fee payer (the sender). Only BTS transfers between accounts are counted; this is on-chain movement, not an exchange's internal ledger, and unlabelled deposit addresses are not visible.")}
            </p>
            <p>
              {t("Labels are a curated list of {n} exchange wallets. Largest holders are the top {m} BTS balances that carry no exchange or system label.", {
                n: String(source.entities.filter((row) => row.kind === "exchange").length),
                m: String(source.entities.filter((row) => row.kind === "whale").length),
              })}
              {source.truncated ? ` ${t("Showing the newest {n} of {total} transfers.", { n: formatInt(source.transfers.length), total: formatInt(source.total) })}` : ""}
            </p>
            <p>{t("Data comes from the Elasticsearch operation index, which can lag the chain; the newest transfer time is shown above.")}</p>
          </div>
        </>
      ) : null}
      <p className="mt-4 text-sm text-muted">
        <Link to="/large-transfers" className={linkClass}>{t("24h Large Transfers")}</Link>
        {" · "}
        <Link to="/supply" className={linkClass}>{t("BTS supply composition")}</Link>
        {" · "}
        <Link to="/rankings" className={linkClass}>{t("Rankings")}</Link>
        {" · "}
        <Link to="/trace" className={linkClass}>{t("Fund flow tracer")}</Link>
      </p>
    </div>
  )
}

function windowMs(win: FlowWindow) {
  return win === "24h" ? 86_400_000 : win === "7d" ? 7 * 86_400_000 : 30 * 86_400_000
}

function Stat({ label, value, hint, valueClass }: { label: string; value: string; hint?: string; valueClass?: string }) {
  return (
    <div className="rounded-xl border border-line bg-card px-4 py-3">
      <div className="text-[11px] uppercase tracking-wide text-muted">{label}</div>
      <div className={`mt-1 truncate text-lg font-semibold ${valueClass ?? "text-ink"}`}>{value}</div>
      {hint ? <div className="truncate text-xs text-muted">{hint}</div> : null}
    </div>
  )
}

/** No inflow, no outflow and no net in the selected window: the row shows only dashes. */
const isIdle = (row: FlowRow) => !row.inflow && !row.outflow && !row.net

function FlowTable({ rows, view, balances, collapseIdle = false }: { rows: FlowRow[]; view: "venue" | "account"; balances?: Map<string, number>; /** Fold rows without inflow, outflow and net into a collapsed group (exchange tables). */ collapseIdle?: boolean }) {
  const { t } = useI18n()
  // Kept per view, so "By exchange" and "By account" each remember whether their idle group is open.
  const [idleOpen, setIdleOpen] = useState<Record<"venue" | "account", boolean>>({ venue: false, account: false })
  if (!rows.length) return <p className="px-4 py-8 text-center text-sm text-muted">{t("No transfers in this window.")}</p>
  const active = collapseIdle ? rows.filter((row) => !isIdle(row)) : rows
  const idle = collapseIdle ? rows.filter(isIdle) : []
  const open = idleOpen[view]
  const columns = balances ? 6 : 5
  const idleLabel = view === "venue"
    ? (open ? t("Hide {n} exchanges with no inflow, outflow or net", { n: String(idle.length) }) : t("Show {n} exchanges with no inflow, outflow or net", { n: String(idle.length) }))
    : (open ? t("Hide {n} exchange wallets with no inflow, outflow or net", { n: String(idle.length) }) : t("Show {n} exchange wallets with no inflow, outflow or net", { n: String(idle.length) }))
  return (
    <TableScroll>
      <table className="w-full min-w-[560px] text-start text-sm">
        <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
          <tr>
            <th className="px-4 py-2.5 font-medium">{view === "venue" ? t("Exchange") : t("Account")}</th>
            {balances ? <th className="px-4 py-2.5 text-end font-medium">{t("Balance")}</th> : null}
            <th className="px-4 py-2.5 text-end font-medium">{t("Inflow")}</th>
            <th className="px-4 py-2.5 text-end font-medium">{t("Outflow")}</th>
            <th className="px-4 py-2.5 text-end font-medium">{t("Net")}</th>
            <th className="px-4 py-2.5 text-end font-medium">{t("Transfers in / out")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {active.map((row) => <FlowTableRow key={row.key} row={row} view={view} balances={balances} />)}
          {idle.length ? (
            <tr className="bg-canvas">
              <td colSpan={columns} className="px-4 py-2">
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setIdleOpen((state) => ({ ...state, [view]: !state[view] }))}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-muted hover:text-link"
                  data-flows-idle-toggle={view}
                >
                  <ChevronDown className={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${open ? "rotate-180" : ""}`} aria-hidden />
                  {idleLabel}
                </button>
              </td>
            </tr>
          ) : null}
          {open ? idle.map((row) => <FlowTableRow key={row.key} row={row} view={view} balances={balances} idle />) : null}
        </tbody>
      </table>
    </TableScroll>
  )
}

function FlowTableRow({ row, view, balances, idle = false }: { row: FlowRow; view: "venue" | "account"; balances?: Map<string, number>; idle?: boolean }) {
  const { t } = useI18n()
  return (
    <tr className={`hover:bg-row ${idle ? "text-muted" : ""}`}>
      <td className="px-4 py-2.5">
        {view === "venue" ? (
          <span title={row.accounts.join(", ")} className="font-medium">
            {row.label}
            <span className="ms-1.5 text-xs font-normal text-muted">{t("{n} wallets", { n: String(row.accounts.length) })}</span>
          </span>
        ) : (
          <AccountLink id={row.key} className="max-w-full" />
        )}
      </td>
      {balances ? <td className="px-4 py-2.5 text-end font-mono tabular-nums whitespace-nowrap">{compactNumber(balances.get(row.key) ?? 0)}</td> : null}
      <td className="px-4 py-2.5 text-end font-mono tabular-nums whitespace-nowrap">{row.inflow > 0 ? compactNumber(row.inflow) : "—"}</td>
      <td className="px-4 py-2.5 text-end font-mono tabular-nums whitespace-nowrap">{row.outflow > 0 ? compactNumber(row.outflow) : "—"}</td>
      <td className={`px-4 py-2.5 text-end font-mono tabular-nums whitespace-nowrap font-medium ${netClass(row.net)}`}>{row.inflow || row.outflow ? signed(row.net) : "—"}</td>
      <td className="px-4 py-2.5 text-end font-mono tabular-nums whitespace-nowrap text-muted">{formatCount(row.inCount)} / {formatCount(row.outCount)}</td>
    </tr>
  )
}

/** Diverging daily bars: green above the axis for net inflow, red below for net outflow. */
function NetBars({ days }: { days: DailyFlow[] }) {
  const { t } = useI18n()
  const [hover, setHover] = useState<number | null>(null)
  if (!days.length) return <p className="px-4 py-8 text-center text-sm text-muted">{t("No chart data")}</p>
  const width = 1000
  const height = 240
  const pad = { l: 12, r: 12, t: 30, b: 26 }
  const innerW = width - pad.l - pad.r
  const innerH = height - pad.t - pad.b
  const peak = Math.max(1, ...days.map((day) => Math.abs(day.net)))
  const zero = pad.t + innerH / 2
  const slot = innerW / days.length
  const bar = Math.max(2, slot * 0.7)
  const labelEvery = Math.ceil(days.length / 7)
  const active = hover == null ? null : days[hover]
  return (
    <div className="px-2 py-3">
      <svg viewBox={`0 0 ${width} ${height}`} className="max-h-72 w-full" role="img" aria-label={t("Daily net flow (UTC days)")} onMouseLeave={() => setHover(null)}>
        <text x={pad.l} y={16} fontSize="12" fill={active ? "var(--color-ink)" : "var(--color-muted)"}>
          {active
            ? `${active.date}: ${t("Inflow")} ${compactNumber(active.inflow)} · ${t("Outflow")} ${compactNumber(active.outflow)} · ${t("Net")} ${signed(active.net)}`
            : t("Net BTS per UTC day (inflow minus outflow)")}
        </text>
        <line x1={pad.l} x2={width - pad.r} y1={zero} y2={zero} stroke="var(--color-line)" />
        {days.map((day, index) => {
          const h = (Math.abs(day.net) / peak) * (innerH / 2)
          const x = pad.l + index * slot + (slot - bar) / 2
          return (
            <g key={day.date} onMouseEnter={() => setHover(index)}>
              <rect x={pad.l + index * slot} y={pad.t} width={slot} height={innerH} fill="transparent" />
              <rect x={x} y={day.net >= 0 ? zero - h : zero} width={bar} height={Math.max(h, day.net === 0 ? 0 : 1)} rx="1.5" fill={day.net >= 0 ? "var(--color-success)" : "var(--color-danger)"} opacity={hover == null || hover === index ? 1 : 0.55} />
              {index % labelEvery === 0 ? (
                <text x={x + bar / 2} y={height - 6} textAnchor="middle" fontSize="11" fill="var(--color-muted)">{day.date.slice(5)}</text>
              ) : null}
            </g>
          )
        })}
      </svg>
    </div>
  )
}
