import { Link, useParams } from "react-router-dom"
import { AccountLink, Crumbs, ErrorBox, KeyValue, LoadingBlock, Panel } from "../components/widgets.tsx"
import { fetchFund } from "../lib/defi.ts"
import { assetSymbol, peekAsset } from "../lib/directory.ts"
import { feeRatePercent, formatRaw } from "../lib/format.ts"
import { linkClass } from "../lib/utils.ts"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { useI18n } from "../lib/i18n.tsx"
import { fetchRawObject, RawJsonButton } from "../components/RawJsonButton.tsx"

export default function SametDetail() {
  const { id = "" } = useParams()
  const fundId = decodeURIComponent(id)
  const { t } = useI18n()
  useTitle(fundId)
  const query = useQuery(async () => {
    const fund = await fetchFund(fundId)
    if (!fund) throw new Error(`SameT fund ${fundId} was not found.`)
    return fund
  }, [fundId])
  const fund = query.data
  const asset = peekAsset(fund?.asset_type)

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Flash loans", to: "/flash" }, { label: fundId }]} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h1 className="font-mono text-2xl font-semibold">{fundId}</h1>
        {fund ? (
          <RawJsonButton
            filename={`samet-${fundId}.json`}
            title={fundId}
            load={async () => {
              const object = await fetchRawObject(fundId)
              if (!object) throw new Error(t("The node did not return this object."))
              return { data: object, label: `get_objects ["${fundId}"]` }
            }}
          />
        ) : null}
      </div>
      {query.loading ? <LoadingBlock /> : null}
      {query.error ? <ErrorBox message={query.error} onRetry={query.reload} /> : null}
      {fund ? (
        <Panel title="SameT fund">
          <KeyValue rows={[
            { label: "Owner", value: <AccountLink id={fund.owner_account} /> },
            { label: "Asset", value: <Link className={linkClass} to={`/asset/${assetSymbol(fund.asset_type)}`}>{assetSymbol(fund.asset_type)}</Link> },
            { label: "Balance", value: formatRaw(fund.balance, asset?.precision ?? 5) },
            { label: "Fee rate", value: feeRatePercent(fund.fee_rate) },
            { label: "Unpaid amount", value: formatRaw(fund.unpaid_amount, asset?.precision ?? 5) },
          ]} />
        </Panel>
      ) : null}
    </div>
  )
}
