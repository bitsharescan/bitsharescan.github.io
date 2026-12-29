import { useMemo, useState } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { AccountLink, Crumbs, Empty, ErrorBox, LoadingBlock, Panel } from "../components/widgets.tsx"
import { TableScroll } from "../components/ui/table-scroll.tsx"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { fetchCollateralOverview } from "../lib/collateralRisk.ts"
import { formatInt } from "../lib/format.ts"
import { useI18n } from "../lib/i18n.tsx"
import { calcPosition, collateralForTarget, shockBuckets, simulateShock } from "../lib/liquidationSim.ts"
import { linkClass } from "../lib/utils.ts"

const QUICK = [0, -10, -20, -30, -50]

function fmtAmount(raw: bigint, precision: number, digits = 2): string {
  return (Number(raw) / 10 ** precision).toLocaleString("en-US", { maximumFractionDigits: digits })
}

function fmtNum(value: number | null | undefined, digits = 4): string {
  if (value == null || !Number.isFinite(value)) return "—"
  return value.toLocaleString("en-US", { maximumFractionDigits: digits })
}

function fmtPct(ratio: number | null | undefined): string {
  if (ratio == null || !Number.isFinite(ratio)) return "—"
  return `${(ratio * 100).toLocaleString("en-US", { maximumFractionDigits: 1 })}%`
}

export default function LiquidationSim() {
  const { t } = useI18n()
  useTitle(t("Liquidation stress simulator"))
  const [params, setParams] = useSearchParams()
  const tab = params.get("tab") === "position" ? "position" : "market"
  const query = useQuery(() => fetchCollateralOverview(), [])
  const data = query.data
  const assets = useMemo(() => (data ? [...data.assets].sort((a, b) => a.symbol.localeCompare(b.symbol)) : []), [data])
  const requested = (params.get("asset") ?? "").toUpperCase()
  const selected = assets.find((a) => a.symbol === requested) ?? assets.find((a) => a.symbol === data?.defaultSymbol) ?? assets[0] ?? null

  function update(patch: Record<string, string | null>) {
    const copy = new URLSearchParams(params)
    for (const [key, value] of Object.entries(patch)) {
      if (value == null) copy.delete(key)
      else copy.set(key, value)
    }
    setParams(copy, { replace: true })
  }

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Assets", to: "/assets" }, { label: "Liquidation stress simulator" }]} />
      <h1 className="text-2xl font-semibold">{t("Liquidation stress simulator")}</h1>
      <p className="mb-4 mt-1 max-w-3xl text-sm text-muted">
        {t("Simulate a collateral price shock against live debt positions: margin calls, collateral released and the distance to the black swan (least collateralized position below MSSR). Order-book bids that could postpone a black swan are not included.")}
        {" "}
        <Link className={linkClass} to="/collateral-risk">{t("Collateral risk distribution")}</Link>
        {" · "}
        <Link className={linkClass} to="/smartcoins">{t("Smartcoins & prediction markets")}</Link>
      </p>
      <div className="mb-4 flex flex-wrap gap-2" role="tablist">
        {([["market", t("Market-wide stress test")], ["position", t("Single-position calculator")]] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            data-sim-tab={id}
            onClick={() => update({ tab: id === "market" ? null : id })}
            className={`rounded-md border px-3 py-1.5 text-sm ${tab === id ? "border-link bg-link text-white" : "border-line hover:border-link"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {query.loading && !data ? <LoadingBlock lines={8} /> : null}
      {query.error && !data ? <ErrorBox message={query.error} onRetry={query.reload} /> : null}
      {data && !assets.length ? <Empty title={t("No smart assets with debt positions were found.")} /> : null}
      {selected ? (
        <>
          <label className="mb-4 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted">{t("Smartcoin")}</span>
            <select
              value={selected.symbol}
              onChange={(event) => update({ asset: event.target.value })}
              className="h-9 rounded-md border border-line bg-card px-2 text-sm"
              data-sim-asset=""
            >
              {assets.map((asset) => (
                <option key={asset.assetId} value={asset.symbol}>
                  {asset.symbol} ({asset.positions.length})
                </option>
              ))}
            </select>
          </label>
          {tab === "market" ? <MarketTab asset={selected} /> : <PositionTab asset={selected} />}
        </>
      ) : null}
    </div>
  )
}

type Asset = NonNullable<Awaited<ReturnType<typeof fetchCollateralOverview>>["assets"][number]>

function MarketTab({ asset }: { asset: Asset }) {
  const { t } = useI18n()
  const [shock, setShock] = useState(0)
  const result = useMemo(() => simulateShock(asset, shock), [asset, shock])
  const mcr = asset.mcrRaw ? asset.mcrRaw / 1000 : null
  const mssr = asset.mssrRaw ? asset.mssrRaw / 1000 : null
  const buckets = useMemo(() => shockBuckets(result.rows, mcr), [result, mcr])
  const maxBucket = Math.max(1, ...buckets.map((b) => b.count))
  const unit = `${asset.symbol}/${asset.backingSymbol}`
  const affected = result.rows.filter((row) => row.status !== "ok")

  return (
    <div className="space-y-4">
      <Panel title={t("Price shock")}>
        <div className="space-y-3 px-4 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="range"
              min={-80}
              max={50}
              step={1}
              value={shock}
              onChange={(event) => setShock(Number(event.target.value))}
              className="w-full max-w-xl"
              aria-label={t("Collateral price shock (%)")}
              data-sim-slider=""
            />
            <span className="w-20 font-mono text-lg font-semibold tabular-nums" data-sim-shock="">{shock > 0 ? "+" : ""}{shock}%</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {QUICK.map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setShock(value)}
                className={`rounded-md border px-2.5 py-1 text-xs ${shock === value ? "border-link text-link" : "border-line hover:border-link"}`}
              >
                {value > 0 ? "+" : ""}{value}%
              </button>
            ))}
          </div>
          <p className="text-xs text-muted">
            {t("Shock applies to the collateral price ({backing}) against {debt}.", { backing: asset.backingSymbol, debt: asset.symbol })}
            {" "}
            {t("Positions")}: {formatInt(asset.positions.length)}{asset.truncated ? ` (${t("first 300 by collateral ratio")})` : ""}
            {" · MCR "}{fmtPct(mcr)}{" · MSSR "}{fmtPct(mssr)}
            {asset.globallySettled ? ` · ${t("Globally settled")}` : ""}
          </p>
        </div>
      </Panel>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-sim-kpis="">
        <Kpi label={t("Positions in margin call")} value={formatInt(result.calledCount)} tone={result.calledCount ? "warn" : undefined} />
        <Kpi label={t("Debt forced to cover ({sym})", { sym: asset.symbol })} value={fmtAmount(result.calledDebt, asset.precision)} />
        <Kpi label={t("Collateral released ({sym})", { sym: asset.backingSymbol })} value={fmtAmount(result.calledCollateral, asset.backingPrecision)} />
        <Kpi label={t("Below MSSR (black swan line)")} value={formatInt(result.swanCount)} tone={result.swanCount ? "danger" : undefined} />
        <Kpi label={t("Shocked feed price ({unit})", { unit })} value={fmtNum(result.shockedPrice, 6)} />
        <Kpi label={t("Margin call order price ({unit})", { unit })} value={fmtNum(result.callOrderPrice, 6)} />
        <Kpi label={t("Black swan trigger price ({unit})", { unit })} value={asset.globallySettled ? t("Already settled") : fmtNum(result.blackSwanPrice, 6)} />
        <Kpi
          label={t("Drop remaining until black swan")}
          value={asset.globallySettled ? t("Already settled") : result.dropToBlackSwan == null ? "—" : `${fmtNum(result.dropToBlackSwan, 2)}%`}
          hint={result.dropFromShock != null && shock !== 0 ? t("From the shocked price: {pct}%", { pct: fmtNum(result.dropFromShock, 2) }) : undefined}
        />
      </div>

      <Panel title={t("Shocked collateral ratio distribution")}>
        <div className="space-y-1.5 px-4 py-3">
          {buckets.map((bucket) => (
            <div key={bucket.label} className="flex items-center gap-2 text-xs">
              <span className="w-24 shrink-0 font-mono text-muted">{bucket.label}</span>
              <div className="h-3 flex-1 overflow-hidden rounded bg-canvas">
                <div
                  className={`h-full ${bucket.kind === "swan" ? "bg-red-500" : bucket.kind === "call" ? "bg-amber-500" : "bg-emerald-500"}`}
                  style={{ width: `${(bucket.count / maxBucket) * 100}%` }}
                />
              </div>
              <span className="w-10 text-end font-mono tabular-nums">{bucket.count}</span>
            </div>
          ))}
        </div>
      </Panel>

      <Panel title={t("Debt positions after the shock")} extra={<span className="text-xs text-muted">{t("{n} affected", { n: affected.length })}</span>}>
        <TableScroll>
          <table className="w-full min-w-[760px] text-start text-sm" data-sim-table="">
            <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-2 font-medium">{t("Account")}</th>
                <th className="px-4 py-2 text-end font-medium">{t("Debt")} ({asset.symbol})</th>
                <th className="px-4 py-2 text-end font-medium">{t("Collateral")} ({asset.backingSymbol})</th>
                <th className="px-4 py-2 text-end font-medium">{t("Current CR")}</th>
                <th className="px-4 py-2 text-end font-medium">{t("Shocked CR")}</th>
                <th className="px-4 py-2 font-medium">{t("Status")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {result.rows.slice(0, 200).map((row) => (
                <tr key={row.id} className="hover:bg-row">
                  <td className="px-4 py-2"><AccountLink id={row.borrower} /></td>
                  <td className="px-4 py-2 text-end font-mono tabular-nums">{fmtAmount(row.debt, asset.precision, 4)}</td>
                  <td className="px-4 py-2 text-end font-mono tabular-nums">{fmtAmount(row.collateral, asset.backingPrecision, 4)}</td>
                  <td className="px-4 py-2 text-end font-mono tabular-nums">{fmtPct(row.ratio)}</td>
                  <td className="px-4 py-2 text-end font-mono tabular-nums">{fmtPct(row.shockedRatio)}</td>
                  <td className="px-4 py-2"><StatusBadge status={row.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </Panel>
    </div>
  )
}

function StatusBadge({ status }: { status: "ok" | "call" | "swan" }) {
  const { t } = useI18n()
  if (status === "swan") return <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-xs text-red-700 dark:text-red-300">{t("Below MSSR")}</span>
  if (status === "call") return <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-xs text-amber-800 dark:text-amber-300">{t("Margin call")}</span>
  return <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs text-emerald-700 dark:text-emerald-300">{t("Safe")}</span>
}

function Kpi({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "warn" | "danger" }) {
  return (
    <div className="rounded-lg border border-line bg-card px-3 py-2">
      <div className="text-[11px] uppercase tracking-wide text-muted">{label}</div>
      <div className={`mt-0.5 text-lg font-semibold tabular-nums ${tone === "danger" ? "text-red-600" : tone === "warn" ? "text-amber-600" : "text-ink"}`}>{value}</div>
      {hint ? <div className="text-[11px] text-muted">{hint}</div> : null}
    </div>
  )
}

function PositionTab({ asset }: { asset: Asset }) {
  const { t } = useI18n()
  const [collateral, setCollateral] = useState("100000")
  const [debt, setDebt] = useState("1000")
  const [target, setTarget] = useState("200")
  const feed = asset.feedDebtPerColl ?? 0
  const mcr = asset.mcrRaw ? asset.mcrRaw / 1000 : 1.75
  const mssr = asset.mssrRaw ? asset.mssrRaw / 1000 : 1.1
  const input = { collateral: Number(collateral), debt: Number(debt), feedPrice: feed, mcr, mssr }
  const calc = calcPosition(input)
  const extra = collateralForTarget(input, Number(target) / 100)
  const unit = `${asset.symbol}/${asset.backingSymbol}`
  const field = "h-9 w-44 rounded-md border border-line bg-card px-2 font-mono text-sm"
  return (
    <div className="space-y-4">
      <Panel title={t("Position inputs")}>
        <div className="grid gap-3 px-4 py-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-sm">
            <div className="mb-1 text-xs text-muted">{t("Collateral")} ({asset.backingSymbol})</div>
            <input className={field} inputMode="decimal" value={collateral} onChange={(e) => setCollateral(e.target.value)} data-calc-collateral="" />
          </label>
          <label className="text-sm">
            <div className="mb-1 text-xs text-muted">{t("Debt")} ({asset.symbol})</div>
            <input className={field} inputMode="decimal" value={debt} onChange={(e) => setDebt(e.target.value)} data-calc-debt="" />
          </label>
          <label className="text-sm">
            <div className="mb-1 text-xs text-muted">{t("Target safe CR (%)")}</div>
            <input className={field} inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} list="safe-cr" />
            <datalist id="safe-cr"><option value="200" /><option value="250" /><option value="300" /></datalist>
          </label>
          <div className="text-sm">
            <div className="mb-1 text-xs text-muted">{t("Live feed price ({unit})", { unit })}</div>
            <div className="font-mono">{fmtNum(feed, 6)}</div>
            <div className="text-xs text-muted">MCR {fmtPct(mcr)} · MSSR {fmtPct(mssr)}</div>
          </div>
        </div>
      </Panel>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3" data-calc-results="">
        <Kpi label={t("Current CR")} value={fmtPct(calc.ratio)} />
        <Kpi label={t("Margin call price ({unit})", { unit })} value={fmtNum(calc.marginCallPrice, 6)} />
        <Kpi label={t("Drop to margin call")} value={calc.dropToMarginCall == null ? "—" : `${fmtNum(calc.dropToMarginCall, 2)}%`} />
        <Kpi label={t("Black swan price ({unit})", { unit })} value={fmtNum(calc.blackSwanPrice, 6)} />
        <Kpi label={t("Drop to black swan line")} value={calc.dropToBlackSwan == null ? "—" : `${fmtNum(calc.dropToBlackSwan, 2)}%`} />
        <Kpi label={t("Collateral to add for {pct}% CR ({sym})", { pct: target, sym: asset.backingSymbol })} value={extra == null ? "—" : fmtNum(extra, 5)} />
      </div>
      <div className="text-sm"><StatusBadge status={calc.status} /></div>
    </div>
  )
}
