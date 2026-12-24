import { CopyLinkButton } from "../components/PageTools.tsx"
import { Link, useSearchParams } from "react-router-dom"
import { AccountLink, Crumbs, ErrorBox, LoadingBlock, OpTable, Panel } from "../components/widgets.tsx"
import { TimeAgo } from "../components/Now.tsx"
import { fetchAllDeals, fetchAllOffers, fetchLendingOpsPage, LENDING_OP_TYPES } from "../lib/defi.ts"
import type { CreditDeal, CreditOffer } from "../lib/defi.ts"
import { peekAsset, resolveAccounts, resolveAssets } from "../lib/directory.ts"
import { asBig, feeRatePercent, formatDecimal, formatDuration, formatInt, formatRaw, toFloat } from "../lib/format.ts"
import { linkClass } from "../lib/utils.ts"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { useI18n } from "../lib/i18n.tsx"
import { fetchLendingExposure } from "../lib/lendingExposure.ts"
import { TableScroll } from "../components/ui/table-scroll.tsx"
import { Pagination, useUrlPaging } from "../components/Pagination.tsx"

const PAGE_SIZE = 25
const SOON_MS = 7 * 86400_000
const ACTIVITY_PAGE_SIZE = 25

// Operation types behind the activity type filter: 69-71 manage credit offers, 72-74 are deals.
const ACTIVITY_TYPE_FILTERS: Array<{ id: string; label: string; types: number[] }> = [
  { id: "", label: "All operations", types: LENDING_OP_TYPES },
  { id: "create", label: "Credit Offer Create", types: [69] },
  { id: "update", label: "Credit Offer Update", types: [71] },
  { id: "delete", label: "Credit Offer Delete", types: [70] },
  { id: "accept", label: "Credit Offer Accept", types: [72] },
  { id: "repay", label: "Credit Deal Repay", types: [73] },
  { id: "expired", label: "Credit Deal Expired", types: [74] },
]

export default function Lending() {
  const { t } = useI18n()
  useTitle("Lending")
  const [params, setParams] = useSearchParams()
  const tabParam = params.get("tab")
  const tab = tabParam === "deals" ? "deals" : tabParam === "activity" ? "activity" : tabParam === "assets" ? "assets" : "offers"
  const { page, pageSize, setPage, setPageSize } = useUrlPaging(tab === "activity" ? ACTIVITY_PAGE_SIZE : PAGE_SIZE)
  const query = useQuery(async () => {
    const [offers, deals] = await Promise.all([
      fetchAllOffers(),
      fetchAllDeals(),
    ])
    const debtByOffer = new Map<string, bigint>()
    for (const deal of deals) {
      debtByOffer.set(deal.offer_id, (debtByOffer.get(deal.offer_id) ?? 0n) + asBig(deal.debt_amount))
    }
    const now = Date.now()
    const soon = deals.filter((deal) => {
      const ts = Date.parse(`${deal.latest_repay_time}Z`)
      return Number.isFinite(ts) && ts >= now && ts - now <= SOON_MS
    }).length
    const overdue = deals.filter((deal) => {
      const ts = Date.parse(`${deal.latest_repay_time}Z`)
      return Number.isFinite(ts) && ts < now
    }).length
    const autoRepay = deals.filter((deal) => Number(deal.auto_repay) > 0).length
    const offerSorted = [...offers].sort((a, b) => Number(b.enabled) - Number(a.enabled) || Number(b.current_balance) - Number(a.current_balance))
    const dealSorted = [...deals].sort((a, b) => (a.latest_repay_time < b.latest_repay_time ? -1 : 1))
    const offerSlice = offerSorted.slice((page - 1) * pageSize, page * pageSize)
    const dealSlice = dealSorted.slice((page - 1) * pageSize, page * pageSize)
    await Promise.all([
      resolveAccounts([...offerSlice.map((row) => row.owner_account), ...dealSlice.flatMap((row) => [row.borrower, row.offer_owner])]),
      resolveAssets([...offerSlice.map((row) => row.asset_type), ...dealSlice.flatMap((row) => [row.debt_asset, row.collateral_asset])]),
    ])
    return {
      offers: offerSlice,
      offerTotal: offers.length,
      enabled: offers.filter((row) => row.enabled).length,
      deals: dealSlice,
      dealTotal: deals.length,
      debtByOffer,
      soon,
      overdue,
      autoRepay,
    }
  }, [page, pageSize])

  const typeFilter = ACTIVITY_TYPE_FILTERS.find((item) => item.id === (params.get("type") ?? "")) ?? ACTIVITY_TYPE_FILTERS[0]!
  const activityQuery = useQuery(
    () => (tab === "activity" ? fetchLendingOpsPage(page, pageSize, { types: typeFilter.types }) : Promise.resolve(null)),
    [tab, page, pageSize, typeFilter.id],
  )

  function setTab(next: string) {
    const copy = new URLSearchParams(params)
    copy.set("tab", next)
    copy.set("page", "1")
    setParams(copy)
  }

  function setActivityParam(key: string, value: string) {
    const copy = new URLSearchParams(params)
    copy.set("tab", "activity")
    if (value) copy.set(key, value)
    else copy.delete(key)
    // A new filter starts again from the newest operations.
    if (key !== "page") copy.delete("page")
    setParams(copy)
  }

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Lending" }]} />
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-semibold">{t("Lending")}</h1>
        <CopyLinkButton iconOnly />
      </div>
      <p className="mb-4 mt-1 max-w-3xl text-sm text-muted">
        {t("Credit offers (1.21.x) and outstanding credit deals (1.22.x). Utilization is borrowed ÷ (available + borrowed). Deals due within 7 days are highlighted.")}
      </p>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Mini label={t("Offers")} value={query.data ? String(query.data.offerTotal) : "—"} hint={query.data ? t("{n} enabled", { n: query.data.enabled }) : ""} />
        <Mini label={t("Open deals")} value={query.data ? String(query.data.dealTotal) : "—"} hint={t("Borrower still owes debt")} />
        <Mini label={t("Due in 7 days")} value={query.data ? formatInt(query.data.soon) : "—"} hint={t("Based on repay-by time")} />
        <Mini label={t("Overdue")} value={query.data ? formatInt(query.data.overdue) : "—"} hint={t("Repay-by already passed")} />
        <Mini label={t("Auto-repay on")} value={query.data ? formatInt(query.data.autoRepay) : "—"} hint={t("Deals with auto_repay > 0")} />
      </div>
      {query.error ? <ErrorBox message={query.error} onRetry={query.reload} /> : null}
      <Panel>
        <div className="flex gap-1 border-b border-line px-2">
          {[
            ["offers", t("Offers")],
            ["deals", t("Deals")],
            ["assets", t("By asset")],
            ["activity", t("All activity")],
          ].map(([value, label]) => (
            <button key={value} type="button" onClick={() => setTab(value)} className={`border-b-2 px-3 py-2.5 text-sm font-medium ${tab === value ? "border-link text-link" : "border-transparent text-muted"}`}>
              {label}
            </button>
          ))}
        </div>
        {query.loading && !query.data && tab !== "assets" ? <LoadingBlock /> : null}
        {tab === "assets" ? <AssetExposureTable /> : null}
        {tab === "offers" && query.data ? <OfferTable rows={query.data.offers} debtByOffer={query.data.debtByOffer} /> : null}
        {tab === "deals" && query.data ? <DealTable rows={query.data.deals} /> : null}
        {tab === "activity" ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5 text-sm">
              <label className="flex items-center gap-2">
                <span className="text-muted">{t("Operation type")}</span>
                <select
                  value={typeFilter.id}
                  aria-label={t("Operation type")}
                  onChange={(event) => setActivityParam("type", event.target.value)}
                  className="h-9 max-w-full rounded-lg border border-line bg-card px-2 text-sm text-ink"
                >
                  {ACTIVITY_TYPE_FILTERS.map((item) => <option key={item.id} value={item.id}>{t(item.label)}</option>)}
                </select>
              </label>
              {activityQuery.data ? <span className="text-muted">{t("{n} operations", { n: activityQuery.data.total })}</span> : null}
            </div>
            {activityQuery.error ? <div className="p-4"><ErrorBox message={activityQuery.error} onRetry={activityQuery.reload} /></div> : null}
            {activityQuery.loading && !activityQuery.data ? <LoadingBlock /> : null}
            {activityQuery.data ? <OpTable rows={activityQuery.data.rows} groupByTx /> : null}
          </>
        ) : null}
        {tab === "activity" && activityQuery.data && (activityQuery.data.total > ACTIVITY_PAGE_SIZE || pageSize !== ACTIVITY_PAGE_SIZE || page > 1) ? (
          <Pagination
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            total={activityQuery.data.hasNext === false ? (page - 1) * pageSize + (activityQuery.data.groupCount ?? 0) : activityQuery.data.total}
            hasNext={activityQuery.data.hasNext}
            unit={t("operations")}
          />
        ) : null}
        {tab === "offers" || tab === "deals" ? (
          <Pagination
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            total={query.data ? (tab === "deals" ? query.data.dealTotal : query.data.offerTotal) : null}
            unit={t("rows")}
          />
        ) : null}
      </Panel>
    </div>
  )
}

function OfferTable({ rows, debtByOffer }: { rows: CreditOffer[]; debtByOffer: Map<string, bigint> }) {
  const { t } = useI18n()
  return (
    <TableScroll>
      <table className="w-full min-w-[960px] text-start text-sm">
        <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
          <tr>
            <th className="px-4 py-2.5 font-medium">{t("Offer")}</th>
            <th className="px-4 py-2.5 font-medium">{t("Lender")}</th>
            <th className="px-4 py-2.5 text-end font-medium">{t("Available")}</th>
            <th className="px-4 py-2.5 text-end font-medium">{t("Utilization")}</th>
            <th className="px-4 py-2.5 font-medium">{t("Fee rate")}</th>
            <th className="px-4 py-2.5 font-medium">{t("Max term")}</th>
            <th className="px-4 py-2.5 font-medium">{t("Status")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((offer) => {
            const asset = peekAsset(offer.asset_type)
            const available = asBig(offer.current_balance)
            const borrowed = debtByOffer.get(offer.id) ?? 0n
            const denom = available + borrowed
            const util = denom > 0n ? Number(borrowed) / Number(denom) : 0
            return (
              <tr key={offer.id} className="hover:bg-row">
                <td className="px-4 py-3"><Link to={`/credit-offer/${offer.id}`} className={`${linkClass} font-mono text-xs`}>{offer.id}</Link></td>
                <td className="px-4 py-3"><AccountLink id={offer.owner_account} /></td>
                <td className="px-4 py-3 text-end">{formatRaw(offer.current_balance, asset?.precision ?? 5)} {asset?.symbol ?? ""}</td>
                <td className="px-4 py-3 text-end font-mono tabular-nums">
                  {(util * 100).toFixed(1)}%
                  <div className="text-[11px] text-muted">{t("Borrowed")} {formatRaw(borrowed, asset?.precision ?? 5)}</div>
                </td>
                <td className="px-4 py-3">{feeRatePercent(offer.fee_rate)}</td>
                <td className="px-4 py-3">{formatDuration(offer.max_duration_seconds)}</td>
                <td className="px-4 py-3">{offer.enabled ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-success">{t("Enabled")}</span> : <span className="rounded-full bg-canvas px-2 py-0.5 text-xs text-muted">{t("Disabled")}</span>}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </TableScroll>
  )
}

function DealTable({ rows }: { rows: CreditDeal[] }) {
  const { t } = useI18n()
  const now = Date.now()
  return (
    <TableScroll>
      <table className="w-full min-w-[960px] text-start text-sm">
        <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
          <tr>
            <th className="px-4 py-2.5 font-medium">{t("Deal")}</th>
            <th className="px-4 py-2.5 font-medium">{t("Borrower")}</th>
            <th className="px-4 py-2.5 font-medium">{t("Debt")}</th>
            <th className="px-4 py-2.5 font-medium">{t("Collateral")}</th>
            <th className="px-4 py-2.5 font-medium">{t("Repay by")}</th>
            <th className="px-4 py-2.5 font-medium">{t("Auto-repay")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((deal) => {
            const ts = Date.parse(`${deal.latest_repay_time}Z`)
            const overdue = Number.isFinite(ts) && ts < now
            const soon = Number.isFinite(ts) && ts >= now && ts - now <= SOON_MS
            return (
              <tr key={deal.id} className={`hover:bg-row ${overdue ? "bg-red-50/60" : soon ? "bg-amber-50/50" : ""}`}>
                <td className="px-4 py-3"><Link to={`/credit-deal/${deal.id}`} className={`${linkClass} font-mono text-xs`}>{deal.id}</Link></td>
                <td className="px-4 py-3"><AccountLink id={deal.borrower} /></td>
                <td className="px-4 py-3">{formatRaw(deal.debt_amount, peekAsset(deal.debt_asset)?.precision ?? 5)} {peekAsset(deal.debt_asset)?.symbol}</td>
                <td className="px-4 py-3">{formatRaw(deal.collateral_amount, peekAsset(deal.collateral_asset)?.precision ?? 5)} {peekAsset(deal.collateral_asset)?.symbol}</td>
                <td className="px-4 py-3 text-muted">
                  <TimeAgo time={deal.latest_repay_time} />
                  {overdue ? <div className="text-[11px] font-medium text-danger">{t("Overdue")}</div> : null}
                  {soon && !overdue ? <div className="text-[11px] font-medium text-amber-800">{t("Due soon")}</div> : null}
                </td>
                <td className="px-4 py-3">{Number(deal.auto_repay) > 0 ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-success">{t("On")} ({String(deal.auto_repay)})</span> : <span className="text-muted">{t("Off")}</span>}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </TableScroll>
  )
}

function AssetExposureTable() {
  const { t } = useI18n()
  const query = useQuery(fetchLendingExposure, [])
  const rows = query.data ?? []
  if (query.error) return <div className="p-4"><ErrorBox message={query.error} onRetry={query.reload} /></div>
  if (!query.data) return <LoadingBlock />
  const amount = (raw: bigint, precision: number) => formatDecimal(toFloat(raw, precision), 2)
  return (
    <>
      <p className="border-b border-line px-3 py-3 text-xs text-muted">
        {t("Per-asset exposure from the node's by-asset queries. Available is the unborrowed balance in credit offers; borrowed is debt outstanding in this asset; collateral is this asset locked in deals; pool balance is this asset's side of every liquidity pool it is in. Amounts are in each asset's own units.")}
      </p>
      <TableScroll>
        <table className="w-full min-w-[900px] text-start text-sm">
          <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
            <tr>
              <th className="px-3 py-2.5 font-medium">{t("Asset")}</th>
              <th className="px-3 py-2.5 text-end font-medium">{t("Offers")}</th>
              <th className="px-3 py-2.5 text-end font-medium">{t("Available")}</th>
              <th className="px-3 py-2.5 text-end font-medium">{t("Borrowed")}</th>
              <th className="px-3 py-2.5 text-end font-medium">{t("Utilization")}</th>
              <th className="px-3 py-2.5 text-end font-medium">{t("Locked as collateral")}</th>
              <th className="px-3 py-2.5 text-end font-medium">{t("SameT funds")}</th>
              <th className="px-3 py-2.5 text-end font-medium">{t("Liquidity pools")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((row) => {
              const total = row.available + row.borrowed
              const util = total > 0n ? Number((row.borrowed * 10000n) / total) / 100 : null
              return (
                <tr key={row.id} className="hover:bg-row">
                  <td className="px-3 py-3">
                    <Link to={`/asset/${row.symbol}`} className={linkClass}>{row.symbol}</Link>{" "}
                    <span className="text-xs text-muted">{row.id}</span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-end font-mono tabular-nums">
                    {formatInt(row.offers)}
                    <div className="text-[11px] text-muted">{t("{n} enabled", { n: row.offersEnabled })}</div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-end font-mono tabular-nums">{row.offers ? amount(row.available, row.precision) : "—"}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-end font-mono tabular-nums">
                    {row.deals ? amount(row.borrowed, row.precision) : "—"}
                    {row.deals ? <div className="text-[11px] text-muted">{t("{n} deals", { n: row.deals })}</div> : null}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-end font-mono tabular-nums">{util == null ? "—" : `${util.toFixed(2)}%`}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-end font-mono tabular-nums">
                    {row.collateralDeals ? amount(row.collateral, row.precision) : "—"}
                    {row.collateralDeals ? <div className="text-[11px] text-muted">{t("{n} deals", { n: row.collateralDeals })}</div> : null}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-end font-mono tabular-nums">
                    {row.funds ? amount(row.fundBalance, row.precision) : "—"}
                    {row.funds ? <div className="text-[11px] text-muted">{t("{n} funds", { n: row.funds })}</div> : null}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-end font-mono tabular-nums">
                    {row.pools ? amount(row.poolBalance, row.precision) : "—"}
                    {row.pools ? <div className="text-[11px] text-muted">{t("{n} pools", { n: row.pools })}</div> : null}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableScroll>
    </>
  )
}

function Mini({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-line bg-card p-4">
      <div className="text-xs text-muted">{label}</div>
      <div className="truncate text-lg font-semibold">{value}</div>
      {hint ? <div className="truncate text-xs text-muted">{hint}</div> : null}
    </div>
  )
}
