import { useMemo } from "react"
import { marketPairPath } from "../lib/marketPath.ts"
import { Link } from "react-router-dom"
import { TimeAgo } from "../components/Now.tsx"
import { AccountLink, AssetLink, Crumbs, ErrorBox, IdLink, LoadingBlock, Panel } from "../components/widgets.tsx"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { useUrlState } from "../hooks/useUrlState.ts"
import { PageTools } from "../components/PageTools.tsx"
import { assetSymbol, peekAsset } from "../lib/directory.ts"
import { compactNumber, formatCount, formatInt, formatRaw, formatSignificant, fullNumber } from "../lib/format.ts"
import { useI18n } from "../lib/i18n.tsx"
import { networkHasEs } from "../lib/network.ts"
import {
  EXPIRY_WINDOWS,
  fetchLargestOrders,
  fetchMarketOrders,
  fetchOrderBookOverview,
  resolveOverview,
  type ExpiryWindow,
  type MakerRow,
  type MarketRow,
  type OrderRow,
} from "../lib/openOrders.ts"
import { networkNotice } from "../lib/charts.ts"
import { linkClass } from "../lib/utils.ts"
import { TableScroll } from "../components/ui/table-scroll.tsx"

const SHOWN = 25
const CORE = "1.3.0"

type SortKey = "orders" | "value"
const SORT_KEYS = ["orders", "value"] as const
const SCOPES = ["bts", "all"] as const

function marketPath(row: MarketRow) {
  // The core asset is the base of its markets, like everywhere else on the site.
  const [base, quote] = row.b === CORE ? [row.b, row.a] : [row.a, row.b]
  // Label is QUOTE/BASE, so the URL is QUOTE_BASE.
  return marketPairPath(assetSymbol(base), assetSymbol(quote))
}

function marketLabel(row: MarketRow) {
  const [base, quote] = row.b === CORE ? [row.b, row.a] : [row.a, row.b]
  return `${assetSymbol(quote)}/${assetSymbol(base)}`
}

function precisionOf(assetId: string) {
  return peekAsset(assetId)?.precision ?? 0
}

function amount(raw: number, assetId: string) {
  return formatRaw(Math.round(raw), precisionOf(assetId))
}

function btsText(value: number | null, partial = false) {
  if (value == null) return "—"
  return `${partial ? "≥ " : ""}${compactNumber(value)}`
}

export default function OpenOrders() {
  const { t } = useI18n()
  useTitle("Open orders")
  const missingIndex = !networkHasEs()
  const overview = useQuery(async () => {
    const data = await fetchOrderBookOverview()
    const markets = [...data.marketRows].sort((x, y) => y.orders - x.orders).slice(0, SHOWN)
    const byValue = [...data.marketRows].sort((x, y) => (y.bts ?? -1) - (x.bts ?? -1)).slice(0, SHOWN)
    const makers = [...data.makers].sort((x, y) => y.orders - x.orders).slice(0, SHOWN)
    const makersValue = [...data.makers].sort((x, y) => y.bts - x.bts).slice(0, SHOWN)
    await resolveOverview([...markets, ...byValue], [...makers, ...makersValue])
    return data
  }, [])
  const data = overview.data

  // Every choice below is kept in the URL (#/orders?msort=value&market=1.3.0~1.3.113&scope=all&expiry=7d).
  const [marketSort, setMarketSort] = useUrlState<SortKey>("msort", "orders", SORT_KEYS)
  const [makerSort, setMakerSort] = useUrlState<SortKey>("makers", "orders", SORT_KEYS)
  const [selectedParam, setSelectedParam] = useUrlState<string>("market", "")
  const selected = selectedParam.replace("~", "|")
  const setSelected = (value: string) => setSelectedParam(value.replace("|", "~"))
  const [scope, setScope] = useUrlState<"all" | "bts">("scope", "bts", SCOPES)
  const [expiry, setExpiry] = useUrlState<ExpiryWindow>("expiry", "24h", EXPIRY_WINDOWS)

  const markets = useMemo(() => {
    if (!data) return []
    const rows = [...data.marketRows]
    rows.sort(marketSort === "orders" ? (x, y) => y.orders - x.orders : (x, y) => (y.bts ?? -1) - (x.bts ?? -1))
    return rows.slice(0, SHOWN)
  }, [data, marketSort])
  const makers = useMemo(() => {
    if (!data) return []
    const rows = [...data.makers]
    rows.sort(makerSort === "orders" ? (x, y) => y.orders - x.orders : (x, y) => y.bts - x.bts)
    return rows.slice(0, SHOWN)
  }, [data, makerSort])

  const selectedRow = useMemo(() => {
    if (!data) return null
    const chosen = data.marketRows.find((row) => `${row.a}|${row.b}` === selected)
    if (chosen) return chosen
    // Default to a busy market whose two assets can both be priced, so the first view is not a spam book.
    return markets.find((row) => row.bts != null && !row.partial) ?? markets[0] ?? null
  }, [data, selected, markets])

  const marketOrders = useQuery(
    () => (data && selectedRow ? fetchMarketOrders(data, selectedRow.a, selectedRow.b) : Promise.resolve(null)),
    [selectedRow?.a, selectedRow?.b, data?.newest],
  )
  const largest = useQuery(
    () => (data ? fetchLargestOrders(data, scope, null) : Promise.resolve([] as OrderRow[])),
    [scope, data?.newest],
  )
  const expiring = useQuery(
    () => (data ? fetchLargestOrders(data, "all", expiry) : Promise.resolve([] as OrderRow[])),
    [expiry, data?.newest],
  )

  const coveragePct = data && data.total ? Math.round((data.pricedOrders / data.total) * 100) : 0

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Open orders" }]} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("Open orders")}</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted">
            {t("Every resting limit order on the DEX, from the explorer's order-book index: the largest orders per market, who makes the markets, and what expires soon.")}
          </p>
        </div>
        <PageTools csv={data ? { name: "open-orders-markets", rows: () => [
          ["market", "orders", "selling_base_orders", "selling_quote_orders", "bts_eq"],
          ...markets.map((row) => [marketLabel(row), row.orders, row.b === CORE ? row.ordersB : row.ordersA, row.b === CORE ? row.ordersA : row.ordersB, row.bts ?? ""]),
        ] } : null} />
      </div>
      {missingIndex ? <div className="mt-4"><ErrorBox message={t(networkNotice)} /></div> : null}
      {overview.error && networkHasEs() ? <div className="mt-4"><ErrorBox message={overview.error} onRetry={overview.reload} /></div> : null}
      {overview.loading && !data ? <div className="mt-4"><LoadingBlock lines={10} onRetry={overview.reload} /></div> : null}
      {data ? (
        <>
          <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Stat label={t("Open orders")} value={formatCount(data.total)} title={fullNumber(data.total)} />
            <Stat label={t("Accounts with orders")} value={formatCount(data.sellers)} title={fullNumber(data.sellers)} />
            <Stat label={t("Markets with orders")} value={formatCount(data.markets)} title={fullNumber(data.markets)} />
            <Stat label={t("BTS locked in sell-BTS orders")} value={compactNumber(data.btsLocked)} hint={t("{n} orders; exact unfilled amounts", { n: formatCount(data.btsLockedOrders) })} />
            <div className="rounded-xl border border-line bg-card px-4 py-3">
              <div className="text-[11px] uppercase tracking-wide text-muted">{t("Index snapshot")}</div>
              <div className="mt-1 truncate text-lg font-semibold text-ink"><TimeAgo time={data.newest} /></div>
              <div className="mt-0.5 text-xs text-muted">{t("newest order update in the index")}</div>
            </div>
          </div>
          <p className="mt-3 max-w-4xl text-sm text-muted">
            {t("Amounts use each asset's on-chain precision and are the unfilled part of each order. BTS-eq is an estimate: an asset is priced from the book's best bid and ask against BTS, only when at least two accounts quote it and the two sides are within 3x of each other. {pct}% of orders could be priced; the rest show a dash.", { pct: coveragePct })}
            {data.stale > 0 ? ` ${t("{n} rows in the index belong to orders that already expired and are left out.", { n: formatInt(data.stale) })}` : ""}
          </p>

          <Panel
            className="mt-4"
            title={t("Markets by open orders")}
            extra={<Toggle value={marketSort} onChange={setMarketSort} options={[["orders", t("Orders")], ["value", t("BTS-eq")]]} />}
          >
            <TableScroll>
              <table className="w-full min-w-[760px] text-start text-sm">
                <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">#</th>
                    <th className="px-4 py-2.5 font-medium">{t("Market")}</th>
                    <th className="px-4 py-2.5 text-end font-medium">{t("Orders")}</th>
                    <th className="px-4 py-2.5 text-end font-medium">{t("Selling base")}</th>
                    <th className="px-4 py-2.5 text-end font-medium">{t("Selling quote")}</th>
                    <th className="px-4 py-2.5 text-end font-medium">{t("BTS-eq")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {markets.map((row, index) => {
                    const flip = row.b === CORE
                    const [baseId, quoteId] = flip ? [row.b, row.a] : [row.a, row.b]
                    const baseOrders = flip ? row.ordersB : row.ordersA
                    const quoteOrders = flip ? row.ordersA : row.ordersB
                    const baseSold = flip ? row.forSaleB : row.forSaleA
                    const quoteSold = flip ? row.forSaleA : row.forSaleB
                    const active = selectedRow && selectedRow.a === row.a && selectedRow.b === row.b
                    return (
                      <tr key={`${row.a}|${row.b}`} className={`hover:bg-row ${active ? "bg-tint/60" : ""}`}>
                        <td className="px-4 py-3 font-mono tabular-nums text-muted">{index + 1}</td>
                        <td className="px-4 py-3">
                          <button type="button" className={`${linkClass} font-medium`} onClick={() => setSelected(`${row.a}|${row.b}`)}>{marketLabel(row)}</button>
                          {" "}
                          <Link to={marketPath(row)} className="text-xs text-muted hover:text-link">{t("Open market")}</Link>
                        </td>
                        <td className="px-4 py-3 text-end font-mono tabular-nums">{formatCount(row.orders)}</td>
                        <td className="px-4 py-3 text-end font-mono tabular-nums">
                          {formatCount(baseOrders)} · {compactNumber(baseSold / 10 ** precisionOf(baseId))} <span className="text-muted">{assetSymbol(baseId)}</span>
                        </td>
                        <td className="px-4 py-3 text-end font-mono tabular-nums">
                          {formatCount(quoteOrders)} · {compactNumber(quoteSold / 10 ** precisionOf(quoteId))} <span className="text-muted">{assetSymbol(quoteId)}</span>
                        </td>
                        <td className="px-4 py-3 text-end font-mono tabular-nums">{btsText(row.bts, row.partial)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </TableScroll>
          </Panel>

          {selectedRow ? (
            <Panel
              className="mt-4"
              title={t("Largest resting orders in {market}", { market: marketLabel(selectedRow) })}
              extra={<Link to={marketPath(selectedRow)} className={`${linkClass} text-sm`}>{t("Open market")}</Link>}
            >
              {marketOrders.loading && !marketOrders.data ? <div className="p-4"><LoadingBlock lines={5} onRetry={marketOrders.reload} /></div> : null}
              {marketOrders.data ? (
                <div className="divide-y divide-line">
                  <div className="bg-card">
                    <SubHead text={t("Selling {asset}", { asset: assetSymbol(selectedRow.a) })} />
                    <OrdersTable rows={marketOrders.data.sellA} showValue={false} />
                  </div>
                  <div className="bg-card">
                    <SubHead text={t("Selling {asset}", { asset: assetSymbol(selectedRow.b) })} />
                    <OrdersTable rows={marketOrders.data.sellB} showValue={false} />
                  </div>
                </div>
              ) : null}
            </Panel>
          ) : null}

          <Panel
            className="mt-4"
            title={t("Largest orders on the book")}
            extra={<Toggle value={scope} onChange={setScope} options={[["bts", t("Selling BTS (exact)")], ["all", t("All priced (estimate)")]]} />}
          >
            {largest.loading && !largest.data ? <div className="p-4"><LoadingBlock lines={5} onRetry={largest.reload} /></div> : null}
            {largest.data ? <OrdersTable rows={largest.data} showValue valueLabel={scope === "bts" ? t("BTS") : t("BTS-eq")} /> : null}
          </Panel>

          <Panel
            className="mt-4"
            title={t("Market makers")}
            extra={<Toggle value={makerSort} onChange={setMakerSort} options={[["orders", t("Orders")], ["value", t("BTS-eq")]]} />}
          >
            <MakerTable rows={makers} />
          </Panel>

          <Panel
            className="mt-4"
            title={t("Orders expiring soon")}
            extra={(
              <div className="flex items-center gap-2 text-xs text-muted">
                {EXPIRY_WINDOWS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setExpiry(item)}
                    className={`h-8 rounded-md border px-2.5 font-medium ${expiry === item ? "border-link bg-tint text-link" : "border-line text-ink"}`}
                  >
                    {item}
                  </button>
                ))}
              </div>
            )}
          >
            <div className="flex flex-wrap gap-x-6 gap-y-1 border-b border-line px-4 py-3 text-sm text-muted">
              {EXPIRY_WINDOWS.map((item) => (
                <span key={item}>{t("Within {window}", { window: item })}: <span className="font-mono tabular-nums text-ink">{formatInt(data.expiring[item])}</span></span>
              ))}
            </div>
            {expiring.loading && !expiring.data ? <div className="p-4"><LoadingBlock lines={4} onRetry={expiring.reload} /></div> : null}
            {expiring.data ? (
              <>
                <p className="px-4 pt-3 text-xs text-muted">{t("The largest priced orders that expire within {window}, by BTS-eq. Many bots use short expirations, so the count is higher than the value.", { window: expiry })}</p>
                <OrdersTable rows={expiring.data} showValue valueLabel={t("BTS-eq")} />
              </>
            ) : null}
          </Panel>
          <p className="mt-4 text-sm text-muted">
            <Link to="/rankings" className={linkClass}>{t("Rankings")}</Link>
            {" · "}
            <Link to="/markets" className={linkClass}>{t("DEX markets")}</Link>
          </p>
        </>
      ) : null}
    </div>
  )
}

function Stat({ label, value, hint, title }: { label: string; value: string; hint?: string; title?: string }) {
  return (
    <div className="rounded-xl border border-line bg-card px-4 py-3" title={title}>
      <div className="text-[11px] uppercase tracking-wide text-muted">{label}</div>
      <div className="mt-1 truncate text-lg font-semibold text-ink">{value}</div>
      {hint ? <div className="mt-0.5 truncate text-xs text-muted" title={hint}>{hint}</div> : null}
    </div>
  )
}

function SubHead({ text }: { text: string }) {
  return <div className="border-b border-line bg-canvas px-4 py-2 text-xs font-medium uppercase tracking-wide text-muted">{text}</div>
}

function Toggle<T extends string>({ value, onChange, options }: { value: T; onChange: (next: T) => void; options: Array<[T, string]> }) {
  return (
    <div className="flex items-center gap-2">
      {options.map(([id, label]) => (
        <button
          key={id}
          type="button"
          onClick={() => onChange(id)}
          className={`h-8 rounded-md border px-2.5 text-xs font-medium ${value === id ? "border-link bg-tint text-link" : "border-line text-ink"}`}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

function OrdersTable({ rows, showValue, valueLabel }: { rows: OrderRow[]; showValue: boolean; valueLabel?: string }) {
  const { t } = useI18n()
  if (!rows.length) return <p className="px-4 py-8 text-center text-sm text-muted">{t("No orders.")}</p>
  return (
    <TableScroll>
      <table className="w-full min-w-[640px] text-start text-sm">
        <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
          <tr>
            <th className="px-4 py-2.5 font-medium">{t("Order")}</th>
            <th className="px-4 py-2.5 font-medium">{t("Seller")}</th>
            <th className="px-4 py-2.5 text-end font-medium">{t("Selling")}</th>
            <th className="px-4 py-2.5 text-end font-medium">{t("For")}</th>
            <th className="px-4 py-2.5 text-end font-medium">{t("Price")}</th>
            <th className="px-4 py-2.5 font-medium">{t("Expires")}</th>
            {showValue ? <th className="px-4 py-2.5 text-end font-medium">{valueLabel ?? t("BTS-eq")}</th> : null}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((row) => {
            const sellPrecision = precisionOf(row.sellAsset)
            const wantPrecision = precisionOf(row.receiveAsset)
            const sold = row.forSale / 10 ** sellPrecision
            const wanted = row.receive / 10 ** wantPrecision
            const price = sold > 0 ? wanted / sold : 0
            return (
              <tr key={row.id} className="hover:bg-row">
                <td className="px-4 py-3"><IdLink id={row.id} /></td>
                <td className="px-4 py-3"><AccountLink id={row.seller} className="max-w-full" /></td>
                <td className="px-4 py-3 text-end font-mono tabular-nums">{amount(row.forSale, row.sellAsset)} <AssetLink id={row.sellAsset} /></td>
                <td className="px-4 py-3 text-end font-mono tabular-nums">{amount(row.receive, row.receiveAsset)} <AssetLink id={row.receiveAsset} /></td>
                <td className="px-4 py-3 text-end font-mono tabular-nums">
                  {formatSignificant(price, 6)} <span className="text-muted">{assetSymbol(row.receiveAsset)}/{assetSymbol(row.sellAsset)}</span>
                </td>
                <td className="px-4 py-3 whitespace-nowrap"><TimeAgo time={row.expiration} /></td>
                {showValue ? <td className="px-4 py-3 text-end font-mono tabular-nums">{btsText(row.bts)}</td> : null}
              </tr>
            )
          })}
        </tbody>
      </table>
    </TableScroll>
  )
}

function MakerTable({ rows }: { rows: MakerRow[] }) {
  const { t } = useI18n()
  return (
    <TableScroll>
      <table className="w-full min-w-[640px] text-start text-sm">
        <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
          <tr>
            <th className="px-4 py-2.5 font-medium">#</th>
            <th className="px-4 py-2.5 font-medium">{t("Account")}</th>
            <th className="px-4 py-2.5 text-end font-medium">{t("Orders")}</th>
            <th className="px-4 py-2.5 text-end font-medium">{t("Assets sold")}</th>
            <th className="px-4 py-2.5 font-medium">{t("Main asset")}</th>
            <th className="px-4 py-2.5 text-end font-medium">{t("BTS-eq")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((row, index) => (
            <tr key={row.id} className="hover:bg-row">
              <td className="px-4 py-3 font-mono tabular-nums text-muted">{index + 1}</td>
              <td className="px-4 py-3"><AccountLink id={row.id} className="max-w-full" /></td>
              <td className="px-4 py-3 text-end font-mono tabular-nums">{formatCount(row.orders)}</td>
              <td className="px-4 py-3 text-end font-mono tabular-nums">{formatCount(row.assets)}</td>
              <td className="px-4 py-3"><AssetLink id={row.topAsset} /></td>
              <td className="px-4 py-3 text-end font-mono tabular-nums">
                {row.bts > 0 || row.unpriced === 0 ? btsText(row.bts, row.unpriced > 0) : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  )
}
