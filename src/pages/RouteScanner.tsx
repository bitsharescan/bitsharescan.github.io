import { useState, type FormEvent } from "react"
import { marketPairPath } from "../lib/marketPath.ts"
import { Link, useSearchParams } from "react-router-dom"
import { Crumbs, ErrorBox, LoadingBlock, Panel } from "../components/widgets.tsx"
import { TableScroll } from "../components/ui/table-scroll.tsx"
import { useTitle } from "../hooks/useQuery.ts"
import { useI18n } from "../lib/i18n.tsx"
import { coreSymbol } from "../lib/network.ts"
import { findRoutes, formatRawExact, scanPoolSpreads, type RouteQuote, type SpreadRow } from "../lib/routeScan.ts"
import type { AssetInfo } from "../lib/directory.ts"
import { cleanError, linkClass } from "../lib/utils.ts"

const INPUT = "h-10 w-full rounded-md border border-line bg-card px-3 font-mono text-sm"
const BTN = "h-10 rounded-md bg-link px-4 text-sm font-medium text-white disabled:opacity-60"

function pct(value: number | null, digits = 2): string {
  if (value == null || !Number.isFinite(value)) return "—"
  return value.toFixed(digits) + "%"
}

function price(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return "—"
  return value.toPrecision(6).replace(/\.?0+$/, "")
}

export default function RouteScanner() {
  const { t } = useI18n()
  useTitle("Route & spread scanner")
  const [params, setParams] = useSearchParams()
  const tab = params.get("tab") === "spread" ? "spread" : "routes"
  function setTab(next: "routes" | "spread") {
    const copy = new URLSearchParams(params)
    if (next === "routes") copy.delete("tab")
    else copy.set("tab", next)
    setParams(copy, { replace: true })
  }
  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Markets" }, { label: "Route & spread scanner" }]} />
      <h1 className="text-2xl font-semibold">{t("Route & spread scanner")}</h1>
      <p className="mb-4 mt-1 max-w-3xl text-sm text-muted">
        {t("Compare live order book fills, liquidity pool swaps and 2-hop routes, and scan pools against their order books for price gaps. Quotes are estimates from current chain state and do not place orders.")}
      </p>
      <div className="mb-4 flex w-fit max-w-full flex-wrap rounded-lg border border-line p-0.5 text-sm" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "routes"} className={`rounded-md px-3 py-1.5 ${tab === "routes" ? "bg-link text-white" : "text-muted"}`} onClick={() => setTab("routes")}>{t("Swap route simulator")}</button>
        <button type="button" role="tab" aria-selected={tab === "spread"} className={`rounded-md px-3 py-1.5 ${tab === "spread" ? "bg-link text-white" : "text-muted"}`} onClick={() => setTab("spread")}>{t("DEX vs pool spread")}</button>
      </div>
      {tab === "routes" ? <RoutesTab /> : <SpreadTab />}
    </div>
  )
}

function RoutesTab() {
  const { t } = useI18n()
  const [sell, setSell] = useState(coreSymbol())
  const [buy, setBuy] = useState("CNY")
  const [amount, setAmount] = useState("1000")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<{ sell: AssetInfo; buy: AssetInfo; amountIn: bigint; routes: RouteQuote[] } | null>(null)

  async function run(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      setResult(await findRoutes(sell, buy, amount))
    } catch (err) {
      setResult(null)
      setError(t(cleanError(err)))
    } finally {
      setBusy(false)
    }
  }

  const best = result?.routes[0]
  return (
    <div>
      <Panel title={t("Swap route simulator")} className="mb-4">
        <form onSubmit={run} className="grid gap-3 p-4 sm:grid-cols-4">
          <label className="text-sm"><span className="mb-1 block text-muted">{t("Sell asset")}</span><input className={INPUT} value={sell} onChange={(e) => setSell(e.target.value)} spellCheck={false} autoCapitalize="off" /></label>
          <label className="text-sm"><span className="mb-1 block text-muted">{t("Buy asset")}</span><input className={INPUT} value={buy} onChange={(e) => setBuy(e.target.value)} spellCheck={false} autoCapitalize="off" /></label>
          <label className="text-sm"><span className="mb-1 block text-muted">{t("Sell amount")}</span><input className={INPUT} value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" /></label>
          <div className="flex items-end"><button className={BTN} disabled={busy} type="submit">{busy ? t("Working…") : t("Compare routes")}</button></div>
        </form>
      </Panel>
      {error ? <div className="mb-4"><ErrorBox message={error} /></div> : null}
      {busy && !result ? <LoadingBlock lines={5} /> : null}
      {result ? (
        <Panel title={t("Routes ranked by net output")}>
          {!result.routes.length ? <p className="px-4 py-6 text-sm text-muted">{t("No route with liquidity was found for this pair and amount.")}</p> : (
            <>
              {best ? (
                <p className="border-b border-line px-4 py-3 text-sm">
                  <span className="me-2 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-success">{t("Best route")}</span>
                  <span className="font-medium">{t(best.label)}</span>
                  {" · "}
                  <span className="font-mono">{formatRawExact(best.amountOut, result.buy.precision)} {result.buy.symbol}</span>
                </p>
              ) : null}
              <TableScroll>
                <table className="w-full min-w-[820px] text-start text-sm">
                  <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
                    <tr>
                      <th className="px-4 py-2 font-medium">#</th>
                      <th className="px-4 py-2 font-medium">{t("Route")}</th>
                      <th className="px-4 py-2 font-medium">{t("Legs")}</th>
                      <th className="px-4 py-2 text-end font-medium">{t("Net output")}</th>
                      <th className="px-4 py-2 text-end font-medium">{t("Effective rate")}</th>
                      <th className="px-4 py-2 text-end font-medium">{t("Slippage & fees")}</th>
                      <th className="px-4 py-2 text-end font-medium">{t("vs best")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {result.routes.map((route, index) => {
                      const diff = best && best.amountOut > 0n ? Number(((best.amountOut - route.amountOut) * 10000n) / best.amountOut) / 100 : null
                      return (
                        <tr key={route.id} className={index === 0 ? "bg-tint" : "hover:bg-row"}>
                          <td className="px-4 py-2 text-muted">{index + 1}</td>
                          <td className="px-4 py-2 font-medium">{t(route.label)}{route.partial ? <span className="ms-2 rounded bg-amber-100 px-1.5 text-[10px] text-amber-800">{t("Partial fill")}</span> : null}</td>
                          <td className="px-4 py-2 text-xs">
                            {route.legs.map((leg, i) => (
                              <div key={i}>
                                {leg.kind === "amm" && leg.poolId ? <Link className={linkClass} to={`/pool/${leg.poolId}`}>{leg.poolId}</Link> : <Link className={linkClass} to={marketPairPath(leg.from.symbol, leg.to.symbol)}>{t("Order book")}</Link>}
                                {" "}{leg.from.symbol} → {leg.to.symbol}: <span className="font-mono">{formatRawExact(leg.amountIn, leg.from.precision)}</span> → <span className="font-mono">{formatRawExact(leg.amountOut, leg.to.precision)}</span>
                              </div>
                            ))}
                          </td>
                          <td className="px-4 py-2 text-end font-mono tabular-nums">{formatRawExact(route.amountOut, result.buy.precision)} {result.buy.symbol}</td>
                          <td className="px-4 py-2 text-end font-mono tabular-nums">{route.rate == null ? "—" : price(route.rate)}</td>
                          <td className="px-4 py-2 text-end font-mono tabular-nums">{pct(route.slippagePct)}</td>
                          <td className="px-4 py-2 text-end font-mono tabular-nums">{index === 0 ? "—" : diff == null ? "—" : "-" + diff.toFixed(2) + "%"}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </TableScroll>
              <p className="border-t border-line px-4 py-3 text-xs text-muted">
                {t("Net output includes order book market fees and pool taker fees. Slippage & fees compares the output with the price at the top of each leg. Pool withdrawal fees apply only when removing liquidity, not to swaps.")}
                {" "}{t("Sell amount")}: <span className="font-mono">{formatRawExact(result.amountIn, result.sell.precision)} {result.sell.symbol}</span>
                
              </p>
            </>
          )}
        </Panel>
      ) : null}
    </div>
  )
}

function SpreadTab() {
  const { t } = useI18n()
  const [limit, setLimit] = useState(40)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [rows, setRows] = useState<SpreadRow[] | null>(null)

  async function run() {
    setBusy(true)
    setError(null)
    setProgress("")
    try {
      setRows(await scanPoolSpreads(limit, (done, total) => setProgress(t("{done} of {total} checked", { done, total }))))
    } catch (err) {
      setError(t(cleanError(err)))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Panel title={t("DEX vs pool spread")}>
      <div className="flex flex-wrap items-end gap-3 p-4">
        <label className="text-sm"><span className="mb-1 block text-muted">{t("Pools to scan")}</span>
          <select className={INPUT} value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
            {[20, 40, 80].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <button type="button" className={BTN} disabled={busy} onClick={() => void run()}>{busy ? t("Working…") : t("Scan spreads")}</button>
        {busy && progress ? <span className="text-xs text-muted">{progress}</span> : null}
      </div>
      {error ? <div className="px-4 pb-4"><ErrorBox message={error} /></div> : null}
      {rows ? (
        <TableScroll>
          <table className="w-full min-w-[860px] text-start text-sm">
            <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-2 font-medium">{t("Pool")}</th>
                <th className="px-4 py-2 font-medium">{t("Pair")}</th>
                <th className="px-4 py-2 text-end font-medium">{t("Pool price")}</th>
                <th className="px-4 py-2 text-end font-medium">{t("Pool taker fee")}</th>
                <th className="px-4 py-2 text-end font-medium">{t("Best bid")}</th>
                <th className="px-4 py-2 text-end font-medium">{t("Best ask")}</th>
                <th className="px-4 py-2 text-end font-medium">{t("Best edge after fee")}</th>
                <th className="px-4 py-2 font-medium">{t("Direction")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((row) => (
                <tr key={row.poolId} className="hover:bg-row">
                  <td className="px-4 py-2"><Link className={linkClass} to={`/pool/${row.poolId}`}>{row.poolId}</Link></td>
                  <td className="px-4 py-2"><Link className={linkClass} to={marketPairPath(row.assetB.symbol, row.assetA.symbol)}>{row.assetA.symbol} / {row.assetB.symbol}</Link></td>
                  <td className="px-4 py-2 text-end font-mono tabular-nums">{price(row.poolPrice)}</td>
                  <td className="px-4 py-2 text-end font-mono tabular-nums">{pct(row.poolTakerPct)}</td>
                  <td className="px-4 py-2 text-end font-mono tabular-nums">{price(row.bestBid)}</td>
                  <td className="px-4 py-2 text-end font-mono tabular-nums">{price(row.bestAsk)}</td>
                  <td className={`px-4 py-2 text-end font-mono tabular-nums ${row.spreadPct != null && row.spreadPct > 0 ? "font-semibold text-success" : ""}`}>{pct(row.spreadPct)}</td>
                  <td className="px-4 py-2 text-xs">{row.direction ? t(row.direction) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      ) : !busy ? <p className="px-4 pb-4 text-sm text-muted">{t("Scan live pools and compare each pool price with the best bid and ask of the same pair.")}</p> : <LoadingBlock lines={4} />}
      <p className="border-t border-line px-4 py-3 text-xs text-muted">{t("Prices are quote asset per base asset. A positive edge means the gap is larger than the pool taker fee at the top of the book; depth, market fees and price impact can remove it.")}</p>
    </Panel>
  )
}
