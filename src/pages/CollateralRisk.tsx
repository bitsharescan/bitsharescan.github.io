import { useMemo, useState, type ReactNode } from "react"
import { Link } from "react-router-dom"
import { AccountLink, Crumbs, Empty, ErrorBox, HelpTip, KeyValue, LoadingBlock, Panel } from "../components/widgets.tsx"
import { TableScroll } from "../components/ui/table-scroll.tsx"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { useUrlState } from "../hooks/useUrlState.ts"
import {
  fetchCollateralOverview,
  buildAsset,
  ratioBuckets,
  stressTable,
  type Bucket,
  type Bsrm,
  type CollateralAsset,
  type CollateralOverview,
  type StressRow,
} from "../lib/collateralRisk.ts"
import { formatInt, formatRaw, formatSignificant, formatTime } from "../lib/format.ts"
import { useI18n } from "../lib/i18n.tsx"
import { linkClass } from "../lib/utils.ts"

type T = (text: string, vars?: Record<string, string | number>) => string

const PRIORITY = ["CNY", "RUBLE", "EUR", "HONEST.USD", "HONEST.CNY", "HONEST.BTC", "HONEST.XAU", "HONEST.XAG"]
const TOP_POSITIONS = 20
const OVERVIEW_PREVIEW = 12

export default function CollateralRisk() {
  const { t } = useI18n()
  useTitle("Collateral risk distribution")
  const query = useQuery(() => fetchCollateralOverview(), [])
  const [requested, setRequested] = useUrlState<string>("asset", "")
  const data = query.data
  const defaultSymbol = data ? pickDefault(data) : ""
  const symbol = requested || defaultSymbol
  const selected = useMemo(() => (data ? findAsset(data, symbol) : null), [data, symbol])

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Assets", to: "/assets" }, { label: "Collateral risk distribution" }]} />
      <h1 className="text-2xl font-semibold">{t("Collateral risk distribution")}</h1>
      <p className="mb-4 mt-1 max-w-3xl text-sm text-muted">
        {t("Debt positions of each smart asset grouped by collateral ratio, with a feed-drop stress test. Read live from the public node: call orders, bitasset feeds and parameters.")}
        {" "}
        <Link className={linkClass} to="/assets?view=risk">{t("Smart asset risk")}</Link>
        {" · "}
        <Link className={linkClass} to="/open-interest">{t("Open interest")}</Link>
        {" · "}
        <Link className={linkClass} to="/liquidation-sim">{t("Liquidation stress simulator")}</Link>
      </p>

      {query.loading && !data ? <LoadingBlock lines={8} /> : null}
      {query.error && !data ? <ErrorBox message={query.error} onRetry={query.reload} /> : null}
      {data ? (
        <div className="space-y-4">
          <Summary data={data} t={t} />
          <OverviewTable data={data} selected={selected?.symbol ?? ""} onSelect={setRequested} t={t} />
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm">
              <span className="text-muted">{t("Smart asset")}</span>
              <select
                value={selected?.symbol ?? symbol}
                aria-label={t("Smart asset")}
                onChange={(event) => setRequested(event.target.value === defaultSymbol ? "" : event.target.value)}
                className="h-9 rounded-lg border border-line bg-card px-2 text-sm text-ink"
              >
                {sortedSymbols(data).map((item) => <option key={item} value={item}>{item}</option>)}
                {selected && !data.assets.some((asset) => asset.symbol === selected.symbol) ? <option value={selected.symbol}>{selected.symbol}</option> : null}
              </select>
            </label>
            {selected ? <Link className={linkClass + " text-sm"} to={"/asset/" + selected.symbol}>{t("Asset page")}</Link> : null}
          </div>
          {selected ? <AssetDetail asset={selected} t={t} /> : <Empty title={t("Asset not found or not a smart asset.")} />}
          <RulesNote t={t} />
        </div>
      ) : null}
    </div>
  )
}

function pickDefault(data: CollateralOverview): string {
  const withFeed = new Map(data.assets.filter((asset) => asset.feed).map((asset) => [asset.symbol, asset]))
  for (const symbol of PRIORITY) if (withFeed.has(symbol)) return symbol
  return data.defaultSymbol ?? ""
}

function findAsset(data: CollateralOverview, symbol: string): CollateralAsset | null {
  if (!symbol) return null
  const needle = symbol.trim().toUpperCase()
  const hit = data.assets.find((asset) => asset.symbol.toUpperCase() === needle || asset.assetId === symbol)
  if (hit) return hit
  const item = data.all.find((entry) => entry.asset.symbol.toUpperCase() === needle || entry.asset.id === symbol)
  return item ? buildAsset(item, []) : null
}

function sortedSymbols(data: CollateralOverview): string[] {
  return data.assets.map((asset) => asset.symbol).sort((a, b) => a.localeCompare(b))
}

function Summary({ data, t }: { data: CollateralOverview; t: T }) {
  const positions = data.assets.reduce((sum, asset) => sum + asset.positions.length, 0)
  const called = data.assets.filter((asset) => asset.calledNow > 0).length
  const under = data.assets.filter((asset) => asset.underNow > 0).length
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <Mini label={t("Smart assets with positions")} value={formatInt(data.assets.length)} />
      <Mini label={t("Open debt positions")} value={formatInt(positions)} />
      <Mini label={t("Assets with margin calls now")} value={formatInt(called)} tone={called ? "warn" : undefined} />
      <Mini label={t("Assets below MSSR now")} value={formatInt(under)} tone={under ? "danger" : undefined} />
    </div>
  )
}

function OverviewTable({ data, selected, onSelect, t }: { data: CollateralOverview; selected: string; onSelect: (symbol: string) => void; t: T }) {
  const [all, setAll] = useState(false)
  const rows = useMemo(() => [...data.assets].sort((a, b) =>
    (a.swanDrop ?? Infinity) - (b.swanDrop ?? Infinity) || a.symbol.localeCompare(b.symbol)), [data.assets])
  const visible = all ? rows : rows.slice(0, OVERVIEW_PREVIEW)
  return (
    <Panel
      title={t("All smart assets with open positions")}
      extra={<span className="hidden max-w-md text-end text-xs text-muted sm:block">{t("Sorted by the feed drop that would push the weakest position below MSSR.")}</span>}
      footer={rows.length > OVERVIEW_PREVIEW ? (
        <button type="button" className="font-medium text-link hover:underline" onClick={() => setAll(!all)}>
          {all ? t("Show less") : t("Show all {n}", { n: rows.length })}
        </button>
      ) : undefined}
    >
      {data.failedSymbols.length ? (
        <p className="border-b border-line px-4 py-2 text-xs text-muted">
          {t("Could not load positions for {n} smart assets.", { n: data.failedSymbols.length })} {data.failedSymbols.slice(0, 8).join(", ")}
        </p>
      ) : null}
      {!rows.length ? <Empty title={t("No open call positions.")} /> : (
        <TableScroll>
          <table className="w-full min-w-[1000px] text-start text-sm">
            <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-2 font-medium">{t("Smart asset")}</th>
                <th className="px-4 py-2 font-medium">{t("Black swan response")}</th>
                <th className="px-4 py-2 text-end font-medium">{t("Positions")}</th>
                <th className="px-4 py-2 text-end font-medium">{t("Debt")}</th>
                <th className="px-4 py-2 text-end font-medium">{t("Collateral")}</th>
                <th className="px-4 py-2 text-end font-medium">{t("Lowest CR")}</th>
                <th className="px-4 py-2 text-end font-medium">{t("MCR")} / {t("MSSR")}</th>
                <th className="px-4 py-2 text-end font-medium">{t("Drop to first margin call")}</th>
                <th className="px-4 py-2 text-end font-medium">{t("Drop to black swan trigger")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {visible.map((asset) => (
                <tr key={asset.assetId} className={asset.symbol === selected ? "bg-row" : "hover:bg-row"}>
                  <td className="px-4 py-2">
                    <button type="button" className={linkClass} onClick={() => onSelect(asset.symbol)}>{asset.symbol}</button>
                    {asset.truncated ? <div className="text-[11px] text-amber-800">{t("Call list truncated")}</div> : null}
                  </td>
                  <td className="px-4 py-2 text-xs">{bsrmLabel(asset.bsrm, t)}</td>
                  <td className="px-4 py-2 text-end font-mono tabular-nums">{formatInt(asset.positions.length)}</td>
                  <td className="px-4 py-2 text-end font-mono tabular-nums whitespace-nowrap">{formatRaw(asset.totalDebt, asset.precision)} {asset.symbol}</td>
                  <td className="px-4 py-2 text-end font-mono tabular-nums whitespace-nowrap">{formatRaw(asset.totalCollateral, asset.backingPrecision)} {asset.backingSymbol}</td>
                  <td className={"px-4 py-2 text-end font-mono tabular-nums " + ratioTone(asset, asset.minRatio)}>{asset.feed ? pct(asset.minRatio) : t("No feed")}</td>
                  <td className="px-4 py-2 text-end font-mono tabular-nums whitespace-nowrap">{ratioRaw(asset.mcrRaw)} / {ratioRaw(asset.mssrRaw)}</td>
                  <td className="px-4 py-2 text-end font-mono tabular-nums">{dropText(asset.firstCallDrop, asset.feed != null)}</td>
                  <td className={"px-4 py-2 text-end font-mono tabular-nums " + (asset.swanDrop === 0 ? "text-danger" : "")}>{dropText(asset.swanDrop, asset.feed != null)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
    </Panel>
  )
}

function AssetDetail({ asset, t }: { asset: CollateralAsset; t: T }) {
  const stress = useMemo(() => stressTable(asset), [asset])
  const buckets = useMemo(() => ratioBuckets(asset), [asset])
  const hasPositions = asset.positions.length > 0
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <Mini label={t("Total debt")} value={formatRaw(asset.totalDebt, asset.precision) + " " + asset.symbol} small />
        <Mini label={t("Total collateral")} value={formatRaw(asset.totalCollateral, asset.backingPrecision) + " " + asset.backingSymbol} small />
        <Mini label={t("Positions")} value={formatInt(asset.positions.length)} />
        <Mini label={t("Aggregate CR")} value={pct(asset.aggregateRatio)} />
        <Mini label={t("Lowest CR")} value={pct(asset.minRatio)} tone={asset.underNow ? "danger" : asset.calledNow ? "warn" : undefined} />
        <Mini label={t("Drop to black swan trigger")} value={dropText(asset.swanDrop, asset.feed != null)} tone={asset.swanDrop === 0 ? "danger" : undefined} />
      </div>
      <Panel title={t("Feed and parameters")}>
        <ParamList asset={asset} t={t} />
      </Panel>
      {hasPositions ? (
        <>
          <Panel title={t("Distribution by collateral ratio")}>
            <Histogram asset={asset} buckets={buckets} t={t} />
          </Panel>
          <Panel title={t("Feed-drop stress test")}>
            <StressView asset={asset} rows={stress} t={t} />
          </Panel>
          <Panel title={t("Riskiest positions")}>
            <Positions asset={asset} t={t} />
          </Panel>
        </>
      ) : (
        <Panel><Empty title={t("No open call positions.")} /></Panel>
      )}
    </div>
  )
}

function ParamList({ asset, t }: { asset: CollateralAsset; t: T }) {
  const rows: { label: string; value: ReactNode; hint?: string }[] = []
  const status: ReactNode[] = []
  if (asset.globallySettled) status.push(<Badge key="gs" tone="danger">{t("Global settlement")}</Badge>)
  if (asset.individualDebt > 0n || asset.individualFund > 0n) status.push(<Badge key="is" tone="warn">{t("Individual settlement")}</Badge>)
  if (asset.underNow > 0) status.push(<Badge key="under" tone="danger">{t("{n} positions below MSSR", { n: asset.underNow })}</Badge>)
  if (asset.calledNow > 0) status.push(<Badge key="call" tone="warn">{t("{n} positions in margin call", { n: asset.calledNow })}</Badge>)
  if (!asset.feed) status.push(<Badge key="nofeed" tone="warn">{t("No feed")}</Badge>)
  if (!status.length) status.push(<Badge key="ok" tone="ok">{t("Normal")}</Badge>)
  rows.push({ label: "Status", value: <div className="flex flex-wrap gap-2">{status}</div> })
  rows.push({
    label: "Median feed price",
    hint: "Margin calls and collateral ratios are measured against the median of the published feeds.",
    value: asset.feed && asset.feedCollPerDebt != null && asset.feedDebtPerColl != null ? (
      <div className="font-mono tabular-nums">
        <div>1 {asset.symbol} = {formatSignificant(asset.feedCollPerDebt)} {asset.backingSymbol}</div>
        <div className="text-muted">1 {asset.backingSymbol} = {formatSignificant(asset.feedDebtPerColl)} {asset.symbol}</div>
      </div>
    ) : t("No feed"),
  })
  if (asset.currentFeed && asset.feed && (asset.currentFeed.debt * asset.feed.coll !== asset.feed.debt * asset.currentFeed.coll) && asset.currentDebtPerColl != null) {
    rows.push({
      label: "Current feed (capped)",
      hint: "With black swan response 'no settlement' or 'individual settlement to fund', the chain caps the current feed; matching uses it, margin-call checks use the median feed.",
      value: <span className="font-mono tabular-nums">1 {asset.backingSymbol} = {formatSignificant(asset.currentDebtPerColl)} {asset.symbol}</span>,
    })
  }
  rows.push({ label: "Feed published", value: asset.feedPublished ? formatTime(asset.feedPublished) : "—" })
  rows.push({ label: "MCR", hint: "Maintenance collateral ratio: a position with CR at or below it is margin called.", value: ratioRaw(asset.mcrRaw) })
  rows.push({ label: "MSSR", hint: "Maximum short squeeze ratio: when the weakest position's CR falls below it, the black swan response is triggered.", value: ratioRaw(asset.mssrRaw) })
  rows.push({ label: "Initial collateral ratio (ICR)", hint: "BSIP77: the minimum CR for new or increased debt.", value: asset.icrRaw ? ratioRaw(asset.icrRaw) : "—" })
  rows.push({ label: "Margin call fee ratio (MCFR)", hint: "BSIP74: part of the squeeze premium kept by the asset owner.", value: asset.mcfrRaw ? ratioRaw(asset.mcfrRaw) : "—" })
  rows.push({ label: "Black swan response", value: <div><div>{bsrmLabel(asset.bsrm, t)}</div><div className="text-xs text-muted">{bsrmHelp(asset.bsrm, t)}</div></div> })
  rows.push({ label: "Backing asset", value: <Link className={linkClass} to={"/asset/" + asset.backingSymbol}>{asset.backingSymbol}</Link> })
  if (asset.settlementFund > 0n) rows.push({ label: "Settlement fund", value: <span className="font-mono tabular-nums">{formatRaw(asset.settlementFund, asset.backingPrecision)} {asset.backingSymbol}</span> })
  if (asset.individualDebt > 0n || asset.individualFund > 0n) {
    rows.push({
      label: "Individual settlement fund",
      value: (
        <span className="font-mono tabular-nums">
          {formatRaw(asset.individualFund, asset.backingPrecision)} {asset.backingSymbol} · {t("Debt")} {formatRaw(asset.individualDebt, asset.precision)} {asset.symbol}
        </span>
      ),
    })
  }
  return <KeyValue rows={rows} />
}

function Histogram({ asset, buckets, t }: { asset: CollateralAsset; buckets: Bucket[]; t: T }) {
  const maxDebt = buckets.reduce((max, bucket) => (bucket.debt > max ? bucket.debt : max), 0n)
  const total = asset.totalDebt
  return (
    <TableScroll>
      <table className="w-full min-w-[720px] text-start text-sm">
        <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
          <tr>
            <th className="px-4 py-2 font-medium">{t("Collateral ratio")}</th>
            <th className="px-4 py-2 text-end font-medium">{t("Positions")}</th>
            <th className="px-4 py-2 text-end font-medium">{t("Debt")}</th>
            <th className="px-4 py-2 text-end font-medium">{t("Collateral")}</th>
            <th className="w-[34%] px-4 py-2 font-medium">{t("Share of debt")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {buckets.map((bucket) => {
            const share = total > 0n ? Number((bucket.debt * 10000n) / total) / 100 : 0
            const width = maxDebt > 0n ? Number((bucket.debt * 1000n) / maxDebt) / 10 : 0
            return (
              <tr key={bucket.key} className={bucket.count ? "" : "text-muted"}>
                <td className="px-4 py-2 whitespace-nowrap">
                  <span className="font-mono tabular-nums">{bucketRange(bucket)}</span>
                  {bucket.key === "swan" ? <span className="ms-2 text-xs text-danger">{t("below MSSR")}</span> : null}
                  {bucket.key === "under100" ? <span className="ms-2 text-xs text-danger">{t("debt exceeds collateral")}</span> : null}
                  {bucket.key === "call" ? <span className="ms-2 text-xs text-amber-700">{t("margin call")}</span> : null}
                </td>
                <td className="px-4 py-2 text-end font-mono tabular-nums">{formatInt(bucket.count)}</td>
                <td className="px-4 py-2 text-end font-mono tabular-nums whitespace-nowrap">{formatRaw(bucket.debt, asset.precision)}</td>
                <td className="px-4 py-2 text-end font-mono tabular-nums whitespace-nowrap">{formatRaw(bucket.collateral, asset.backingPrecision)}</td>
                <td className="px-4 py-2">
                  <div className="flex items-center gap-2">
                    <div className="h-3 flex-1 overflow-hidden rounded bg-canvas">
                      <div className={"h-full rounded " + barTone(bucket.kind)} style={{ width: width + "%" }} />
                    </div>
                    <span className="w-14 text-end font-mono text-xs tabular-nums">{share.toFixed(2)}%</span>
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </TableScroll>
  )
}

function StressView({ asset, rows, t }: { asset: CollateralAsset; rows: StressRow[]; t: T }) {
  if (!asset.feed) return <Empty title={t("No feed")} body={t("Without a valid feed there are no margin calls and no stress test.")} />
  const total = asset.totalDebt
  return (
    <div>
      <ul className="space-y-1 border-b border-line px-4 py-3 text-sm">
        <li>{t("First margin call after a feed drop of {p}.", { p: dropText(asset.firstCallDrop, true) })}</li>
        <li className={asset.swanDrop === 0 ? "text-danger" : ""}>
          {t("Black swan trigger (weakest position below MSSR) after a drop of {p}: {outcome}.", { p: dropText(asset.swanDrop, true), outcome: bsrmOutcome(asset.bsrm, t) })}
        </li>
        <li className="text-muted">{t("Aggregate collateral stops covering aggregate debt (CR 100%) after a drop of {p}.", { p: dropText(asset.insolventDrop, true) })}</li>
      </ul>
      <TableScroll>
        <table className="w-full min-w-[960px] text-start text-sm">
          <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
            <tr>
              <th className="px-4 py-2 font-medium">{t("Feed drop")}</th>
              <th className="px-4 py-2 text-end font-medium">{t("Margin called")}</th>
              <th className="px-4 py-2 text-end font-medium">{t("Debt")}</th>
              <th className="px-4 py-2 text-end font-medium">{t("Collateral")}</th>
              <th className="w-[18%] px-4 py-2 font-medium">{t("Share of debt")}</th>
              <th className="px-4 py-2 text-end font-medium">{t("Below MSSR")}</th>
              <th className="px-4 py-2 text-end font-medium">{t("Debt")}</th>
              <th className="px-4 py-2 text-end font-medium">{t("Aggregate CR")}</th>
              <th className="px-4 py-2 font-medium">{t("Outcome")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((row) => {
              const share = total > 0n ? Number((row.calledDebt * 10000n) / total) / 100 : 0
              return (
                <tr key={row.drop} className="hover:bg-row">
                  <td className="px-4 py-2 font-mono tabular-nums">{row.drop ? "−" + row.drop + "%" : t("Now")}</td>
                  <td className="px-4 py-2 text-end font-mono tabular-nums">{formatInt(row.calledCount)}</td>
                  <td className="px-4 py-2 text-end font-mono tabular-nums whitespace-nowrap">{formatRaw(row.calledDebt, asset.precision)}</td>
                  <td className="px-4 py-2 text-end font-mono tabular-nums whitespace-nowrap">{formatRaw(row.calledCollateral, asset.backingPrecision)}</td>
                  <td className="px-4 py-2">
                    <div className="flex items-center gap-2">
                      <div className="h-3 flex-1 overflow-hidden rounded bg-canvas">
                        <div className={"h-full rounded " + (row.underCount ? "bg-red-500" : "bg-amber-400")} style={{ width: share + "%" }} />
                      </div>
                      <span className="w-14 text-end font-mono text-xs tabular-nums">{share.toFixed(2)}%</span>
                    </div>
                  </td>
                  <td className={"px-4 py-2 text-end font-mono tabular-nums " + (row.underCount ? "text-danger" : "")}>{formatInt(row.underCount)}</td>
                  <td className="px-4 py-2 text-end font-mono tabular-nums whitespace-nowrap">{formatRaw(row.underDebt, asset.precision)}</td>
                  <td className="px-4 py-2 text-end font-mono tabular-nums">{pct(row.aggregateRatio)}</td>
                  <td className="px-4 py-2 text-xs">{rowOutcome(asset, row, t)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableScroll>
    </div>
  )
}

function Positions({ asset, t }: { asset: CollateralAsset; t: T }) {
  const rows = asset.positions.slice(0, TOP_POSITIONS)
  return (
    <div>
      <p className="border-b border-line px-4 py-2 text-xs text-muted">
        {t("Lowest collateral ratio first. Call price: the collateral price at which the position reaches MCR.")}
        {asset.positions.length > TOP_POSITIONS ? " " + t("Showing {n} of {total}.", { n: TOP_POSITIONS, total: asset.positions.length }) : ""}
      </p>
      <TableScroll>
        <table className="w-full min-w-[1100px] text-start text-sm">
          <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
            <tr>
              <th className="px-4 py-2 font-medium">{t("Account")}</th>
              <th className="px-4 py-2 text-end font-medium">{t("Debt")}</th>
              <th className="px-4 py-2 text-end font-medium">{t("Collateral")}</th>
              <th className="px-4 py-2 text-end font-medium">{t("Collateral ratio")}</th>
              <th className="px-4 py-2 text-end font-medium">{t("Target CR")}</th>
              <th className="px-4 py-2 font-medium">{t("Call price")}</th>
              <th className="px-4 py-2 text-end font-medium">{t("Drop to margin call")}</th>
              <th className="px-4 py-2 text-end font-medium">{t("Drop to MSSR")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((row) => (
              <tr key={row.id} className="hover:bg-row">
                <td className="px-4 py-2">
                  <AccountLink id={row.borrower} />
                  <div className="font-mono text-[11px] text-muted"><Link to={"/object/" + row.id} className="hover:text-link">{row.id}</Link></div>
                </td>
                <td className="px-4 py-2 text-end font-mono tabular-nums whitespace-nowrap">{formatRaw(row.debt, asset.precision)} {asset.symbol}</td>
                <td className="px-4 py-2 text-end font-mono tabular-nums whitespace-nowrap">{formatRaw(row.collateral, asset.backingPrecision)} {asset.backingSymbol}</td>
                <td className={"px-4 py-2 text-end font-mono tabular-nums " + ratioTone(asset, row.ratio)}>{pct(row.ratio)}</td>
                <td className="px-4 py-2 text-end font-mono tabular-nums">{row.tcr != null ? pct(row.tcr) : "—"}</td>
                <td className="px-4 py-2 font-mono text-xs tabular-nums whitespace-nowrap">{row.callPrice != null ? "1 " + asset.backingSymbol + " = " + formatSignificant(row.callPrice) + " " + asset.symbol : "—"}</td>
                <td className="px-4 py-2 text-end font-mono tabular-nums">{dropText(row.dropToCall, asset.feed != null)}</td>
                <td className={"px-4 py-2 text-end font-mono tabular-nums " + (row.dropToSwan === 0 ? "text-danger" : "")}>{dropText(row.dropToSwan, asset.feed != null)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
    </div>
  )
}

function RulesNote({ t }: { t: T }) {
  return (
    <div className="rounded-xl border border-line bg-card px-4 py-3 text-xs text-muted">
      <div className="mb-1 flex items-center gap-1.5 font-medium text-ink">
        {t("How this is computed")}
        <HelpTip text="Rules follow bitshares-core after the BSIP74, BSIP77 and core-2481 / core-2582 upgrades." />
      </div>
      <ul className="list-disc space-y-1 ps-5">
        <li>{t("CR = collateral ÷ (debt × median feed price). A position is margin called when CR ≤ MCR. The target CR only limits how much collateral is sold.")}</li>
        <li>{t("The black swan check looks at the weakest position: when its CR falls below MSSR, the asset's black swan response applies. Bids on the order book above the squeeze price can delay it; this page ignores order-book liquidity.")}</li>
        <li>{t("A feed drop of X% means the collateral loses X% of its value against the smart asset, so every CR is multiplied by (1 − X%).")}</li>
      </ul>
    </div>
  )
}

function Mini({ label, value, tone, small }: { label: string; value: string; tone?: "warn" | "danger"; small?: boolean }) {
  const color = tone === "danger" ? "text-danger" : tone === "warn" ? "text-amber-700" : ""
  return (
    <div className="min-w-0 rounded-xl border border-line bg-card px-4 py-3">
      <div className="text-xs text-muted">{label}</div>
      <div className={"mt-1 break-words font-semibold tabular-nums " + (small ? "text-sm" : "text-lg") + " " + color}>{value}</div>
    </div>
  )
}

function Badge({ tone, children }: { tone: "ok" | "warn" | "danger"; children: ReactNode }) {
  const cls = tone === "danger" ? "bg-red-100 text-danger" : tone === "warn" ? "bg-amber-100 text-amber-800" : "bg-emerald-50 text-success"
  return <span className={"whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium " + cls}>{children}</span>
}

function pct(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—"
  return (value * 100).toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 }) + "%"
}

function ratioRaw(raw: number | null): string {
  return raw ? (raw / 10).toLocaleString("en-US", { maximumFractionDigits: 1 }) + "%" : "—"
}

function dropText(drop: number | null, hasFeed: boolean): string {
  if (!hasFeed || drop == null || !Number.isFinite(drop)) return "—"
  if (drop <= 0) return "0%"
  return "−" + (drop * 100).toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 }) + "%"
}

function bucketRange(bucket: Bucket): string {
  const fmt = (value: number) => (value * 100).toLocaleString("en-US", { maximumFractionDigits: 1 }) + "%"
  if (bucket.lo == null && bucket.hi != null) return "< " + fmt(bucket.hi)
  if (bucket.hi == null && bucket.lo != null) return "≥ " + fmt(bucket.lo)
  if (bucket.key === "call") return fmt(bucket.lo ?? 0) + " – " + fmt(bucket.hi ?? 0) + " (≤)"
  return fmt(bucket.lo ?? 0) + " – " + fmt(bucket.hi ?? 0)
}

function barTone(kind: Bucket["kind"]): string {
  if (kind === "under") return "bg-red-500"
  if (kind === "call") return "bg-amber-400"
  return "bg-link"
}

function ratioTone(asset: CollateralAsset, ratio: number | null): string {
  if (ratio == null) return ""
  if (asset.mssrRaw && ratio < asset.mssrRaw / 1000) return "text-danger"
  if (asset.mcrRaw && ratio <= asset.mcrRaw / 1000) return "text-amber-700"
  return ""
}

function bsrmLabel(bsrm: Bsrm, t: T): string {
  if (bsrm === 1) return t("No settlement")
  if (bsrm === 2) return t("Individual settlement to fund")
  if (bsrm === 3) return t("Individual settlement to order")
  return t("Global settlement")
}

function bsrmHelp(bsrm: Bsrm, t: T): string {
  if (bsrm === 1) return t("No position is closed; the current feed is capped at the weakest position so every position can still pay its debt.")
  if (bsrm === 2) return t("Only positions below MSSR (checked against the median feed) are closed; their collateral goes to a fund that holders can force-settle against.")
  if (bsrm === 3) return t("Only positions below MSSR are closed; their collateral is sold through an order on the order book.")
  return t("When the weakest position falls below MSSR, every position is closed and the asset is globally settled.")
}

function bsrmOutcome(bsrm: Bsrm, t: T): string {
  if (bsrm === 1) return t("feed capped, no settlement")
  if (bsrm === 2 || bsrm === 3) return t("those positions are settled individually")
  return t("global settlement of the asset")
}

function rowOutcome(asset: CollateralAsset, row: StressRow, t: T): ReactNode {
  if (row.underCount) {
    if (asset.bsrm === 0) return <span className="font-medium text-danger">{t("Global settlement")}</span>
    if (asset.bsrm === 1) return <span className="text-amber-800">{t("Feed capped (no settlement)")}</span>
    return <span className="text-danger">{t("{n} settled individually", { n: row.underCount })}</span>
  }
  if (row.calledCount) return <span className="text-amber-800">{t("Margin calls")}</span>
  return <span className="text-success">{t("Safe")}</span>
}
