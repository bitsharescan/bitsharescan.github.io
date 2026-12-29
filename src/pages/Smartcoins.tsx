import { CopyLinkButton } from "../components/PageTools.tsx"
import { useMemo } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { FormatTime } from "../components/Now.tsx"
import { Crumbs, Empty, ErrorBox, LoadingBlock, Panel } from "../components/widgets.tsx"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/tabs.tsx"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { fetchBitassetIndex, type BitassetRow } from "../lib/bitassetIndex.ts"
import { compactNumber, formatDuration, formatInt, formatSignificant, formatTrimmed, timeAgo } from "../lib/format.ts"
import { useI18n } from "../lib/i18n.tsx"
import { linkClass } from "../lib/utils.ts"
import { TableScroll } from "../components/ui/table-scroll.tsx"
import { Pagination, useUrlPaging } from "../components/Pagination.tsx"

const PAGE_SIZE = 100

type CoinFilter = "active" | "settled" | "individual" | "stale" | "all"
type PmFilter = "active" | "resolved" | "open" | "all"

function isActive(row: BitassetRow) {
  return row.feedPrice != null || row.settlement !== "none" || row.hasIndividual || (row.supply ?? 0) > 0 || row.settlementFund > 0
}

function coinMatches(row: BitassetRow, filter: CoinFilter) {
  if (filter === "all") return true
  if (filter === "settled") return row.settlement === "global"
  if (filter === "individual") return row.hasIndividual
  if (filter === "stale") return row.feedStale
  return isActive(row)
}

function pmMatches(row: BitassetRow, filter: PmFilter) {
  if (filter === "all") return true
  if (filter === "resolved") return row.settlement === "global"
  if (filter === "open") return row.settlement !== "global"
  return row.settlement === "global" || (row.supply ?? 0) > 0 || row.settlementFund > 0
}

/** Biggest backing locked or supply first, then alphabetical. */
function byActivity(a: BitassetRow, b: BitassetRow) {
  const rank = (row: BitassetRow) => (row.feedPrice != null || row.settlement !== "none" ? 2 : 0) + ((row.supply ?? 0) > 0 ? 1 : 0)
  return rank(b) - rank(a) || a.symbol.localeCompare(b.symbol)
}

export default function Smartcoins() {
  const { t } = useI18n()
  useTitle("Smartcoins & prediction markets")
  const [params, setParams] = useSearchParams()
  const view = params.get("view") === "prediction" ? "prediction" : "smartcoins"
  const { page, pageSize, setPage, setPageSize } = useUrlPaging(PAGE_SIZE)
  const search = (params.get("q") || "").trim()
  const coinFilter = (["settled", "individual", "stale", "all"].includes(params.get("show") || "") ? params.get("show") : "active") as CoinFilter
  const pmFilter = (["resolved", "open", "all"].includes(params.get("show") || "") ? params.get("show") : "active") as PmFilter
  const query = useQuery(() => fetchBitassetIndex(), [])
  const data = query.data

  const update = (changes: Record<string, string | null>) => {
    const copy = new URLSearchParams(params)
    for (const [key, value] of Object.entries(changes)) {
      if (value) copy.set(key, value)
      else copy.delete(key)
    }
    if (!("page" in changes)) copy.delete("page")
    setParams(copy)
  }

  const { coins, markets } = useMemo(() => {
    const needle = search.toLowerCase()
    const hit = (row: BitassetRow) => !needle || row.symbol.toLowerCase().includes(needle) || row.backingSymbol.toLowerCase().includes(needle)
    const rows = data?.rows ?? []
    return {
      coins: rows.filter((row) => !row.predictionMarket && hit(row) && coinMatches(row, coinFilter)).sort(byActivity),
      markets: rows.filter((row) => row.predictionMarket && hit(row) && pmMatches(row, pmFilter)).sort(byActivity),
    }
  }, [data, search, coinFilter, pmFilter])

  const shown = view === "prediction" ? markets : coins
  const pageRows = shown.slice((page - 1) * pageSize, page * pageSize)
  const coinTotal = data ? data.total - data.predictionMarkets : 0

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Assets", to: "/assets" }, { label: "Smartcoins & prediction markets" }]} />
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-semibold">{t("Smartcoins & prediction markets")}</h1>
        <CopyLinkButton iconOnly />
      </div>
      <p className="mb-4 mt-1 max-w-3xl text-sm text-muted">
        {t("Every market-pegged asset and prediction market in one view, read from a single index query: backing asset, current feed price, collateral ratios, settlement status and funds.")}
        {" "}
        <Link className={linkClass} to="/liquidation-sim">{t("Liquidation stress simulator")}</Link>
      </p>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Mini label={t("Smartcoins")} value={data ? formatInt(coinTotal) : "—"} />
        <Mini label={t("Prediction markets")} value={data ? formatInt(data.predictionMarkets) : "—"} />
        <Mini label={t("With settlement fund")} value={data ? formatInt(data.withFund) : "—"} />
        <Mini label={t("Individual settlement")} value={data ? formatInt(data.individualSettled) : "—"} />
        <Mini label={t("Globally settled smartcoins")} value={data ? formatInt(data.globalSettled) : "—"} />
      </div>
      <Panel
        extra={
          data?.snapshotTime ? (
            <span className="text-xs text-muted">{t("Index snapshot")} <FormatTime time={data.snapshotTime} /></span>
          ) : null
        }
      >
        <Tabs value={view} onValueChange={(next) => update({ view: next === "prediction" ? "prediction" : null, show: null, page: null })}>
          <div className="flex flex-wrap items-center justify-between gap-2 pe-3">
            <TabsList className="border-b-0 px-2">
              <TabsTrigger value="smartcoins">{t("Smartcoins")}</TabsTrigger>
              <TabsTrigger value="prediction">{t("Prediction markets")}</TabsTrigger>
            </TabsList>
            <div className="flex flex-wrap items-center gap-2 py-2">
              <input
                type="search"
                value={search}
                onChange={(event) => update({ q: event.target.value || null })}
                placeholder={t("Filter by symbol or backing asset")}
                aria-label={t("Filter by symbol or backing asset")}
                className="h-8 w-56 rounded-lg border border-line bg-card px-2 text-xs text-ink"
              />
              <select
                value={view === "prediction" ? pmFilter : coinFilter}
                onChange={(event) => update({ show: event.target.value === "active" ? null : event.target.value })}
                className="h-8 rounded-lg border border-line bg-card px-2 text-xs text-ink"
                aria-label={t("Show")}
              >
                <option value="active">{t("Active only")}</option>
                {view === "prediction" ? (
                  <>
                    <option value="resolved">{t("Resolved")}</option>
                    <option value="open">{t("Not resolved")}</option>
                  </>
                ) : (
                  <>
                    <option value="settled">{t("Global settlement")}</option>
                    <option value="individual">{t("Individual settlement")}</option>
                    <option value="stale">{t("Stale feed")}</option>
                  </>
                )}
                <option value="all">{t("All")}</option>
              </select>
            </div>
          </div>
          <TabsContent value={view} className="pt-0">
            {query.loading && !data ? <LoadingBlock /> : null}
            {query.error ? <div className="p-4"><ErrorBox message={query.error} onRetry={query.reload} /></div> : null}
            {data && !shown.length ? <Empty title={t("Nothing matches this filter.")} /> : null}
            {pageRows.length ? (
              <TableScroll>
                {view === "prediction" ? <PredictionTable rows={pageRows} /> : <CoinTable rows={pageRows} />}
              </TableScroll>
            ) : null}
            {data && shown.length ? (
              <Pagination
                page={page}
                pageSize={pageSize}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
                total={shown.length}
                unit={t("assets")}
              />
            ) : null}
          </TabsContent>
        </Tabs>
      </Panel>
    </div>
  )
}

function amountText(value: number, symbol: string, precision: number) {
  if (!(value > 0)) return "—"
  return `${compactOrFull(value, precision)} ${symbol}`
}

function compactOrFull(value: number, precision: number) {
  return value >= 1e7 ? compactNumber(value) : formatTrimmed(value, Math.min(precision, 4), 0)
}

function priceText(row: BitassetRow, value: number | null) {
  if (value == null) return "—"
  return `${formatSignificant(value, 6)} ${row.backingSymbol}`
}

function StatusBadges({ row }: { row: BitassetRow }) {
  const { t } = useI18n()
  const items: Array<[string, string]> = []
  if (row.settlement === "global") items.push([row.predictionMarket ? t("Resolved") : t("Global settlement"), "bg-red-100 text-danger"])
  if (row.hasIndividual) items.push([t("Individual settlement"), "bg-amber-50 text-amber-800"])
  if (row.feedStale) items.push([t("Stale feed"), "bg-amber-50 text-amber-800"])
  if (!items.length) return <span className="text-xs text-muted">{row.feedPrice != null || row.predictionMarket ? t("Normal") : "—"}</span>
  return (
    <span className="flex flex-wrap gap-1">
      {items.map(([label, cls]) => (
        <span key={label} className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${cls}`}>{label}</span>
      ))}
    </span>
  )
}

function AssetCell({ row }: { row: BitassetRow }) {
  return (
    <td className="px-4 py-2.5">
      <Link to={`/asset/${row.symbol}`} className={linkClass}>{row.symbol}</Link>
      <div className="font-mono text-[11px] text-muted">{row.assetId}</div>
    </td>
  )
}

function CoinTable({ rows }: { rows: BitassetRow[] }) {
  const { t } = useI18n()
  return (
    <table className="w-full min-w-[1080px] text-start text-sm">
      <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
        <tr>
          <th className="px-4 py-2.5 font-medium">{t("Asset")}</th>
          <th className="px-4 py-2.5 font-medium">{t("Backing asset")}</th>
          <th className="px-4 py-2.5 text-end font-medium">{t("Feed price")}</th>
          <th className="px-4 py-2.5 font-medium">{t("Feed updated")}</th>
          <th className="px-4 py-2.5 text-end font-medium">{t("MCR / MSSR")}</th>
          <th className="px-4 py-2.5 font-medium">{t("Settlement")}</th>
          <th className="px-4 py-2.5 text-end font-medium">{t("Settlement fund")}</th>
          <th className="px-4 py-2.5 text-end font-medium">{t("Supply")}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        {rows.map((row) => (
          <tr key={row.assetId} className="hover:bg-row">
            <AssetCell row={row} />
            <td className="px-4 py-2.5"><Link to={`/asset/${row.backingSymbol}`} className={linkClass}>{row.backingSymbol}</Link></td>
            <td className="px-4 py-2.5 text-end font-mono tabular-nums">
              {row.feedPrice == null && row.settlement === "global" && row.settlementPrice != null ? (
                <>
                  {priceText(row, row.settlementPrice)}
                  <div className="text-[11px] font-sans text-muted">{t("Settlement price")}</div>
                </>
              ) : priceText(row, row.feedPrice)}
            </td>
            <td className="whitespace-nowrap px-4 py-2.5 text-xs text-muted">
              {row.feedPrice != null && row.feedPublished ? (
                <>
                  {timeAgo(row.feedPublished)}
                  {row.feedLifetimeSec ? <div className="text-[11px]">{t("life {life}", { life: formatDuration(row.feedLifetimeSec) })}</div> : null}
                </>
              ) : "—"}
            </td>
            <td className="px-4 py-2.5 text-end font-mono tabular-nums">
              {row.mcr != null && row.feedPrice != null ? `${formatTrimmed(row.mcr * 100, 1, 0)}% / ${formatTrimmed((row.mssr ?? 0) * 100, 1, 0)}%` : "—"}
            </td>
            <td className="px-4 py-2.5"><StatusBadges row={row} /></td>
            <td className="px-4 py-2.5 text-end font-mono tabular-nums">
              {amountText(row.settlementFund, row.backingSymbol, row.backingPrecision)}
              {row.individualFund > 0 ? <div className="text-[11px] text-muted">{t("individual")}: {amountText(row.individualFund, row.backingSymbol, row.backingPrecision)}</div> : null}
            </td>
            <td className="px-4 py-2.5 text-end font-mono tabular-nums">{row.supply == null ? "—" : compactOrFull(row.supply, row.precision)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function PredictionTable({ rows }: { rows: BitassetRow[] }) {
  const { t } = useI18n()
  return (
    <table className="w-full min-w-[820px] text-start text-sm">
      <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
        <tr>
          <th className="px-4 py-2.5 font-medium">{t("Prediction market")}</th>
          <th className="px-4 py-2.5 font-medium">{t("Backing asset")}</th>
          <th className="px-4 py-2.5 font-medium">{t("Status")}</th>
          <th className="px-4 py-2.5 text-end font-medium">{t("Resolution price")}</th>
          <th className="px-4 py-2.5 text-end font-medium">{t("Settlement fund")}</th>
          <th className="px-4 py-2.5 text-end font-medium">{t("Supply")}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        {rows.map((row) => (
          <tr key={row.assetId} className="hover:bg-row">
            <AssetCell row={row} />
            <td className="px-4 py-2.5"><Link to={`/asset/${row.backingSymbol}`} className={linkClass}>{row.backingSymbol}</Link></td>
            <td className="px-4 py-2.5">
              {row.settlement === "global" ? <StatusBadges row={row} /> : <span className="text-xs text-muted">{t("Not resolved")}</span>}
            </td>
            <td className="px-4 py-2.5 text-end font-mono tabular-nums">{priceText(row, row.settlementPrice)}</td>
            <td className="px-4 py-2.5 text-end font-mono tabular-nums">{amountText(row.settlementFund, row.backingSymbol, row.backingPrecision)}</td>
            <td className="px-4 py-2.5 text-end font-mono tabular-nums">{row.supply == null ? "—" : compactOrFull(row.supply, row.precision)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line bg-card px-4 py-3">
      <div className="text-xs text-muted">{label}</div>
      <div className="mt-1 text-lg font-semibold tabular-nums">{value}</div>
    </div>
  )
}
