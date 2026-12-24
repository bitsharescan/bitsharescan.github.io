import { useMemo, useState } from "react"
import { Empty, ErrorBox, LineChart, LoadingBlock, OpTable, Panel } from "./widgets.tsx"
import { Segmented } from "./PriceCharts.tsx"
import { ACTIVITY_RANGES, fetchActivityOps, fetchAssetActivity } from "../lib/assetActivity.ts"
import type { ActivityPoint, ActivityRange, AssetActivity as AssetActivityData } from "../lib/assetActivity.ts"
import { compactNumber, formatInt } from "../lib/format.ts"
import { coreSymbol } from "../lib/network.ts"
import { useQuery } from "../hooks/useQuery.ts"
import { useI18n } from "../lib/i18n.tsx"

type ChartSpec = {
  title: string
  pick: (point: ActivityPoint) => number
  unit: string
  /** Count series use the operations caption; amounts show their unit. */
  counts?: boolean
  empty: string
}

function Mini({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-line bg-card px-4 py-3">
      <div className="text-xs text-muted">{label}</div>
      <div className="mt-1 truncate text-lg font-semibold tabular-nums">{value}</div>
      {hint ? <div className="truncate text-xs text-muted">{hint}</div> : null}
    </div>
  )
}

function ChartCard({ spec, points }: { spec: ChartSpec; points: ActivityPoint[] }) {
  const { t } = useI18n()
  const series = useMemo(() => points.map((point) => ({ date: point.date, value: spec.pick(point) })), [points, spec])
  const total = series.reduce((sum, row) => sum + row.value, 0)
  return (
    <div className="min-w-0 rounded-lg border border-line p-3" data-activity-chart={spec.title}>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <div className="text-xs font-medium text-muted">{t(spec.title)}</div>
        <div className="text-xs tabular-nums text-muted">{spec.counts ? formatInt(total) : compactNumber(total)} {spec.counts ? "" : spec.unit}</div>
      </div>
      {total > 0 ? (
        <LineChart points={series} unit={spec.counts ? "operations" : spec.unit} idleCaption={t("Daily total, UTC")} />
      ) : (
        <p className="py-10 text-center text-xs text-muted">{t(spec.empty)}</p>
      )}
    </div>
  )
}

function amountText(value: number, unit: string) {
  return `${compactNumber(value)} ${unit}`.trim()
}

function Sections({ data }: { data: AssetActivityData }) {
  const { t } = useI18n()
  const core = coreSymbol()
  const sym = data.symbol
  const sections: Array<{ title: string; note?: string; charts: ChartSpec[] }> = [
    {
      title: "Transfers",
      charts: [
        { title: "Transfers per day", pick: (p) => p.transferCount, unit: "", counts: true, empty: "No transfers in this window." },
        { title: "Transferred amount", pick: (p) => p.transferAmount, unit: sym, empty: "No transfers in this window." },
        { title: "Distinct senders", pick: (p) => p.transferSenders, unit: "", counts: true, empty: "No transfers in this window." },
      ],
    },
    {
      title: "DEX trading",
      note: "Fills count each order side that paid this asset once, so a trade is one fill and the traded amount is the asset paid. Pool swaps are counted when the asset is sold into or bought out of a pool.",
      charts: [
        { title: "Fills per day", pick: (p) => p.fillCount, unit: "", counts: true, empty: "No order-book fills in this window." },
        { title: "Order-book volume", pick: (p) => p.fillVolume, unit: sym, empty: "No order-book fills in this window." },
        { title: "Pool swaps per day", pick: (p) => p.swapCount, unit: "", counts: true, empty: "No pool swaps in this window." },
        { title: "Sold into pools", pick: (p) => p.swapSold, unit: sym, empty: "No pool swaps in this window." },
      ],
    },
    {
      title: "Supply changes",
      charts: [
        { title: "Issued", pick: (p) => p.issued, unit: sym, empty: "Nothing issued in this window." },
        { title: "Reserved (burned)", pick: (p) => p.reserved, unit: sym, empty: "Nothing reserved in this window." },
      ],
    },
    {
      title: "Fee pool and fees",
      charts: [
        { title: "Fee pool funded", pick: (p) => p.poolFunded, unit: core, empty: "No fee-pool funding in this window." },
        { title: "Fee pool claimed back", pick: (p) => p.poolClaimed, unit: core, empty: "No fee-pool claims in this window." },
        { title: "Market fees claimed", pick: (p) => p.feesClaimed, unit: sym, empty: "No market-fee claims in this window." },
      ],
    },
  ]
  return (
    <div className="space-y-4">
      {sections.map((section) => (
        <Panel key={section.title} title={section.title}>
          {section.note ? <p className="border-b border-line px-4 py-2 text-xs text-muted">{t(section.note)}</p> : null}
          <div className="grid gap-3 p-4 md:grid-cols-2 xl:grid-cols-3">
            {section.charts.map((spec) => <ChartCard key={spec.title} spec={spec} points={data.points} />)}
          </div>
        </Panel>
      ))}
    </div>
  )
}

function OpList({ assetId, kind, title, intro, empty }: { assetId: string; kind: "supply" | "pool"; title: string; intro: string; empty: string }) {
  const { t } = useI18n()
  const query = useQuery(() => fetchActivityOps(assetId, kind, 12), [assetId, kind])
  return (
    <Panel title={title}>
      <p className="border-b border-line px-4 py-2 text-xs text-muted">{t(intro)}</p>
      {query.loading && !query.data ? <LoadingBlock lines={3} /> : null}
      {query.error ? <div className="p-4"><ErrorBox message={query.error} onRetry={query.reload} /></div> : null}
      {query.data && !query.data.length ? <Empty title={t(empty)} /> : null}
      {query.data?.length ? <OpTable rows={query.data} groupByTx /> : null}
    </Panel>
  )
}

/** Per-asset activity from the operation index: daily transfers, fills, issue/burn and fee-pool changes. */
export function AssetActivity({ assetId }: { assetId: string }) {
  const { t } = useI18n()
  const [days, setDays] = useState<ActivityRange>(90)
  const query = useQuery(() => fetchAssetActivity(assetId, days), [assetId, days])
  const data = query.data
  return (
    <div className="space-y-4 p-4" data-asset-activity="">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-3xl text-xs text-muted">
          {t("Daily totals for this asset from the Elasticsearch operation index, in UTC days. Each operation is counted once.")}
        </p>
        <Segmented
          label={t("Time window")}
          value={days}
          onChange={setDays}
          options={ACTIVITY_RANGES.map((value) => ({ value, label: value === 365 ? t("1 year") : t("{n} days", { n: value }) }))}
        />
      </div>
      {query.loading && !data ? <LoadingBlock lines={8} /> : null}
      {query.error ? <ErrorBox message={query.error} onRetry={query.reload} /> : null}
      {data && !data.hasEs ? (
        <p className="rounded-lg border border-line px-4 py-6 text-sm text-muted">{t("This network has no public operation index. Blocks and accounts still load from the node.")}</p>
      ) : null}
      {data?.hasEs ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Mini label={t("Transfers")} value={formatInt(data.totals.transferCount)} hint={amountText(data.totals.transferAmount, data.symbol)} />
            <Mini label={t("Order-book fills")} value={formatInt(data.totals.fillCount)} hint={amountText(data.totals.fillVolume, data.symbol)} />
            <Mini label={t("Issued / reserved")} value={`${compactNumber(data.totals.issued)} / ${compactNumber(data.totals.reserved)}`} hint={t("{a} issue ops · {b} reserve ops", { a: formatInt(data.totals.issueCount), b: formatInt(data.totals.reserveCount) })} />
            <Mini label={t("Fee pool funded / claimed")} value={`${compactNumber(data.totals.poolFunded)} / ${compactNumber(data.totals.poolClaimed)}`} hint={`${coreSymbol()} · ${t("{n} fee claims", { n: formatInt(data.totals.feeClaimCount) })}`} />
          </div>
          <Sections data={data} />
          <OpList
            assetId={data.assetId}
            kind="supply"
            title="Recent issues and reserves"
            intro="Newest asset_issue and asset_reserve operations for this asset, with their transactions."
            empty="No issue or reserve operations found for this asset."
          />
          <OpList
            assetId={data.assetId}
            kind="pool"
            title="Recent fee-pool and fee-claim operations"
            intro="Newest asset_fund_fee_pool, asset_claim_pool and asset_claim_fees operations for this asset, with their transactions."
            empty="No fee-pool or fee-claim operations found for this asset."
          />
        </>
      ) : null}
    </div>
  )
}
