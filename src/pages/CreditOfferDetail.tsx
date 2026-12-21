import { Link, useParams } from "react-router-dom"
import { AccountLink, Crumbs, ErrorBox, KeyValue, LoadingBlock, Panel } from "../components/widgets.tsx"
import { TimeDetail } from "../components/Now.tsx"
import { borrowerIds, fetchDealsForOffer, fetchOffer } from "../lib/defi.ts"
import { assetSymbol, peekAsset } from "../lib/directory.ts"
import { feeRatePercent, formatDecimal, formatDuration, formatRaw, toFloat } from "../lib/format.ts"
import { linkClass } from "../lib/utils.ts"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { useI18n } from "../lib/i18n.tsx"
import { TableScroll } from "../components/ui/table-scroll.tsx"
import { fetchRawObject, RawJsonButton } from "../components/RawJsonButton.tsx"

export default function CreditOfferDetail() {
  const { id = "" } = useParams()
  const offerId = decodeURIComponent(id)
  const { t } = useI18n()
  useTitle(offerId)
  const query = useQuery(async () => {
    const offer = await fetchOffer(offerId)
    if (!offer) throw new Error(`Credit offer ${offerId} was not found.`)
    const deals = await fetchDealsForOffer(offerId).catch(() => [])
    return { offer, deals }
  }, [offerId])
  const offer = query.data?.offer
  const asset = peekAsset(offer?.asset_type)

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Lending", to: "/lending" }, { label: offerId }]} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="font-mono text-2xl font-semibold">{offerId}</h1>
        {offer ? (offer.enabled ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-success">{t("Enabled")}</span> : <span className="rounded-full bg-canvas px-2 py-0.5 text-xs text-muted">{t("Disabled")}</span>) : null}
        {offer ? (
          <RawJsonButton
            filename={`credit-offer-${offerId}.json`}
            title={offerId}
            load={async () => {
              const object = await fetchRawObject(offerId)
              if (!object) throw new Error(t("The node did not return this object."))
              return { data: object, label: `get_objects ["${offerId}"]` }
            }}
          />
        ) : null}
      </div>
      {query.loading ? <LoadingBlock /> : null}
      {query.error ? <ErrorBox message={query.error} onRetry={query.reload} /> : null}
      {offer && query.data ? (
        <>
          <Panel title="Credit offer" className="mb-4">
            <KeyValue rows={[
              { label: "Lender", value: <AccountLink id={offer.owner_account} /> },
              { label: "Asset", value: <Link className={linkClass} to={`/asset/${assetSymbol(offer.asset_type)}`}>{assetSymbol(offer.asset_type)}</Link> },
              { label: "Available", value: t("{current} of {total}", { current: formatRaw(offer.current_balance, asset?.precision ?? 5), total: formatRaw(offer.total_balance, asset?.precision ?? 5) }) },
              { label: "Fee rate", value: feeRatePercent(offer.fee_rate) },
              { label: "Minimum deal", value: formatRaw(offer.min_deal_amount, asset?.precision ?? 5) },
              { label: "Maximum term", value: formatDuration(offer.max_duration_seconds) },
              { label: "Auto disable", value: <TimeDetail time={offer.auto_disable_time} /> },
              { label: "Allowed borrowers", value: borrowerIds(offer).length ? borrowerIds(offer).map((account) => <span key={account} className="me-3"><AccountLink id={account} /></span>) : t("Anyone") },
              { label: "Collateral", value: offer.acceptable_collateral?.length ? (
                <ul className="space-y-0.5">
                  {offer.acceptable_collateral.map(([assetId, rate]) => {
                    const debt = peekAsset(rate.base.asset_id)
                    const coll = peekAsset(rate.quote.asset_id)
                    const perDebt = toFloat(rate.quote.amount, coll?.precision ?? 5) / toFloat(rate.base.amount, debt?.precision ?? 5)
                    return (
                      <li key={assetId}>
                        {assetSymbol(assetId)}
                        {Number.isFinite(perDebt) ? <span className="text-muted"> · {t("1 {debt} = {amount} {coll}", { debt: assetSymbol(rate.base.asset_id), amount: formatDecimal(perDebt, 8), coll: assetSymbol(rate.quote.asset_id) })}</span> : null}
                      </li>
                    )
                  })}
                </ul>
              ) : t("None listed") },
            ]} />
          </Panel>
          <Panel title={t("Deals from this offer ({n})", { n: query.data.deals.length })}>
            {query.data.deals.length ? (
              <TableScroll>
                <table className="w-full text-start text-sm">
                  <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">{t("Deal")}</th>
                      <th className="px-4 py-2.5 font-medium">{t("Borrower")}</th>
                      <th className="px-4 py-2.5 font-medium">{t("Debt")}</th>
                      <th className="px-4 py-2.5 font-medium">{t("Collateral")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {query.data.deals.slice(0, 50).map((deal) => (
                      <tr key={deal.id}>
                        <td className="px-4 py-3"><Link className={`${linkClass} font-mono text-xs`} to={`/credit-deal/${deal.id}`}>{deal.id}</Link></td>
                        <td className="px-4 py-3"><AccountLink id={deal.borrower} /></td>
                        <td className="px-4 py-3">{formatRaw(deal.debt_amount, peekAsset(deal.debt_asset)?.precision ?? 5)} {peekAsset(deal.debt_asset)?.symbol}</td>
                        <td className="px-4 py-3">{formatRaw(deal.collateral_amount, peekAsset(deal.collateral_asset)?.precision ?? 5)} {peekAsset(deal.collateral_asset)?.symbol}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            ) : <p className="px-4 py-8 text-center text-sm text-muted">{t("No open deals on this offer.")}</p>}
          </Panel>
        </>
      ) : null}
    </div>
  )
}
