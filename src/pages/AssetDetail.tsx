import { CopyLinkButton } from "../components/PageTools.tsx"
import { marketPairPath } from "../lib/marketPath.ts"
import { useState, type ReactNode } from "react"
import { Link, useParams, useSearchParams } from "react-router-dom"
import { AccountLink, AssetLink, CopyButton, Crumbs, ErrorBox, KeyValue, LoadingBlock, Panel, TxLink } from "../components/widgets.tsx"
import { formatPrice } from "../components/PriceCharts.tsx"
import { FeedDexCompare } from "../components/FeedDexCompare.tsx"
import { NoteButton, PrivateNote, WatchStar } from "../components/WatchControls.tsx"
import { fetchAssetPage, formatCallPrice, formatCollateralRatio, globallySettled, individuallySettled, priceText, settled } from "../lib/assetPage.ts"
import type { AssetPageData, CallRow } from "../lib/assetPage.ts"
import { assetSymbol, flagNames, peekAsset, resolveAccounts, supplyShare } from "../lib/directory.ts"
import { FormatTime, TimeAgo, TimeHead, useNow } from "../components/Now.tsx"
import { asBig, compactNumber, compactUsd, formatDecimal, formatDuration, formatRaw, parseChainTime, percentFromScale, toFloat } from "../lib/format.ts"
import { fetchFeedOps, fetchHolders, type FeedWindow } from "../lib/history.ts"
import { coreSymbol } from "../lib/network.ts"
import { linkClass } from "../lib/utils.ts"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { useI18n } from "../lib/i18n.tsx"
import { AssetChangeHistory } from "../components/ChangeHistory.tsx"
import { AssetOps, SettlementTimeline } from "../components/AssetHistory.tsx"
import { AssetActivity } from "../components/AssetActivity.tsx"
import { HolderConcentration } from "../components/HolderConcentration.tsx"
import { TableScroll } from "../components/ui/table-scroll.tsx"
import { Tabs } from "../components/ui/tabs.tsx"
import { MobileCollapse, StickyTabBar } from "../components/ui/sticky-tabs.tsx"
import { RawJsonButton } from "../components/RawJsonButton.tsx"
import { db } from "../lib/node.ts"
import { esWindowMaxPage, Pagination, useLocalPaging, useUrlPaging } from "../components/Pagination.tsx"

const PAGE_SIZE = 25
const BSRM = ["Global settlement", "No settlement", "Individual settlement to fund", "Individual settlement to order"]

export default function AssetDetail() {
  const { id = "" } = useParams()
  const symbol = decodeURIComponent(id)
  const { t } = useI18n()
  useTitle(symbol)
  const [params, setParams] = useSearchParams()
  const { page, pageSize, setPage: setHolderPage, setPageSize: setHolderPageSize } = useUrlPaging(PAGE_SIZE, { windowed: true })
  const bundle = useQuery(() => fetchAssetPage(symbol), [symbol])
  const data = bundle.data
  const asset = data?.asset
  const holders = useQuery(
    async () => {
      if (!asset) return null
      const result = await fetchHolders(asset.id, page, pageSize)
      await resolveAccounts(result.rows.map((row) => row.owner))
      return result
    },
    [asset?.id, page, pageSize],
  )
  const smart = Boolean(data?.bitasset)
  const showPools = Boolean(data && (data.pools.length || data.offers.length || data.funds.length))
  const tabs = [
    "transfers",
    "activity",
    "holders",
    ...(smart ? ["feeds", "positions", "settlements"] : []),
    "markets",
    ...(showPools ? ["pools"] : []),
    "changes",
    "info",
  ]
  const requested = params.get("tab") || "holders"
  const tab = tabs.includes(requested) ? requested : "holders"

  function setTab(next: string) {
    const copy = new URLSearchParams(params)
    copy.set("tab", next)
    if (next !== "holders") copy.delete("page")
    setParams(copy, { replace: true })
  }

  const priceUsd = asset?.symbol === "USD" && !data?.settledPrice ? 1 : data?.usdPrice ?? Number.NaN
  const supplyFloat = asset && data ? toFloat(data.dynamic.current_supply ?? 0, asset.precision) : null
  const cap = supplyFloat != null && Number.isFinite(priceUsd) ? supplyFloat * priceUsd : null
  const kind = !asset ? "" : asset.id === "1.3.0" ? "Core" : data?.bitasset?.is_prediction_market ? "Prediction" : smart ? "SmartCoin" : "UIA"

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Assets", to: "/assets" }, { label: asset?.symbol ?? symbol }]} />
      {bundle.loading ? <LoadingBlock lines={6} /> : null}
      {bundle.error ? <ErrorBox message={bundle.error} onRetry={bundle.reload} /> : null}
      {asset && data ? (
        <Tabs value={tab} onValueChange={setTab}>
          <header className="mb-3">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold">{asset.symbol}</h1>
              <CopyButton value={asset.symbol} />
              <CopyLinkButton iconOnly />
              <WatchStar kind="asset" id={asset.symbol} label={asset.symbol} />
              <NoteButton kind="asset" id={asset.symbol} />
              <RawJsonButton
                filename={`asset-${asset.symbol || asset.id}.json`}
                title={asset.symbol}
                subtitle={asset.id}
                load={async () => {
                  const ids = [asset.id, asset.dynamic_asset_data_id, asset.bitasset_data_id].filter((value): value is string => Boolean(value))
                  const rows = await db<Array<Record<string, unknown> | null>>("get_objects", [ids])
                  const byId = (want?: string) => (want ? rows?.find((row) => row?.id === want) ?? null : null)
                  const object = byId(asset.id)
                  if (!object) throw new Error(t("The node did not return this object."))
                  const bitasset = byId(asset.bitasset_data_id)
                  return {
                    data: { asset: object, dynamic: byId(asset.dynamic_asset_data_id), ...(bitasset ? { bitasset } : {}) },
                    label: `get_objects ${JSON.stringify(ids)}`,
                  }
                }}
              />
              <span className="rounded-full bg-chip px-2 py-0.5 text-xs font-medium text-link">{t(kind)}</span>
              {globallySettled(data.bitasset) ? <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-danger">{t("Global settlement")}</span> : null}
              {individuallySettled(data.bitasset) ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">{t("Individual settlement")}</span> : null}
              {data.description.shortName ? <span className="text-sm text-muted">{data.description.shortName}</span> : null}
            </div>
            <AssetBlurb key={asset.id} text={data.description.main} />
            <p className="mt-1 inline-flex items-center gap-1 font-mono text-xs text-muted">{asset.id}<CopyButton value={asset.id} /></p>
          </header>
          <PrivateNote kind="asset" id={asset.symbol} />
          <StickyTabBar
            label={t("Asset sections")}
            value={tab}
            onValueChange={setTab}
            primary={tabs.filter((item) => ["transfers", "activity", "holders", "feeds", "markets", "pools"].includes(item))}
            items={tabs.map((item) => ({ value: item, label: t(tabLabel(item)) }))}
          />
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label={t("Price")} value={Number.isFinite(priceUsd) && priceUsd > 0 ? `$${formatDecimal(priceUsd)}` : "—"} hint={data.settledPrice ? t("Global settlement price") : data.usdSource || t("No market with volume")} title={data.usdSource} />
            <Stat label={t("Market cap")} value={cap == null ? "—" : compactUsd(cap)} hint={supplyFloat == null ? "" : t("{n} {sym} supply", { n: compactNumber(supplyFloat), sym: asset.symbol })} />
            <Stat label={t("Holders")} value={holders.data ? formatRaw(holders.data.total, 0) : "—"} hint={holders.data?.relation === "gte" ? t("At least this many") : t("Non-zero balances")} />
            <Stat label={t("Current supply")} value={formatRaw(data.dynamic.current_supply ?? 0, asset.precision)} hint={t("{n} decimal places", { n: asset.precision })} />
          </div>
          <MobileCollapse title={t("Overview")} summary={t("Markets")}>
            <div className="mb-4 grid gap-4 lg:grid-cols-2">
              <Panel title={t("Overview")}>
                <KeyValue rows={overviewRows(data)} />
              </Panel>
              <Panel title={t("Markets")}>
                <MarketList data={data} />
              </Panel>
            </div>
          </MobileCollapse>
          <Panel>
            {tab === "transfers" ? <AssetOps key={asset.id} assetId={asset.id} /> : null}
            {tab === "activity" ? <AssetActivity key={asset.id} assetId={asset.id} /> : null}
            {tab === "holders" ? <Holders assetId={asset.id} symbol={asset.symbol} assetPrecision={asset.precision} supply={data.dynamic.current_supply ?? 0} page={page} pageSize={pageSize} holders={holders} onPage={setHolderPage} onPageSize={setHolderPageSize} /> : null}
            {tab === "feeds" && data.bitasset ? <Feeds data={data} /> : null}
            {tab === "positions" ? <Positions data={data} /> : null}
            {tab === "settlements" && data.bitasset ? <Settlements data={data} /> : null}
            {tab === "markets" ? <div className="p-0"><MarketList data={data} detailed /></div> : null}
            {tab === "pools" ? <Pools data={data} /> : null}
            {tab === "changes" ? <AssetChangeHistory assetId={asset.id} smart={smart} /> : null}
            {tab === "info" ? <Info data={data} /> : null}
          </Panel>
        </Tabs>
      ) : null}
    </div>
  )
}

function tabLabel(tab: string) {
  if (tab === "transfers") return "Operations"
  if (tab === "activity") return "Activity"
  if (tab === "holders") return "Holders"
  if (tab === "feeds") return "Feeds"
  if (tab === "positions") return "Margin positions"
  if (tab === "settlements") return "Settlements"
  if (tab === "markets") return "Markets"
  if (tab === "pools") return "Pools"
  if (tab === "changes") return "Change history"
  return "Info"
}

function overviewRows(data: AssetPageData) {
  const asset = data.asset
  const dyn = data.dynamic
  const backing = data.bitasset?.options?.short_backing_asset
  const rows: { label: string; value: ReactNode }[] = [
    { label: "Issuer", value: <AccountLink id={asset.issuer} /> },
    { label: "Precision", value: String(asset.precision) },
    { label: "Max supply", value: formatRaw(asset.options.max_supply ?? 0, asset.precision) },
    { label: "Confidential supply", value: formatRaw(dyn.confidential_supply ?? 0, asset.precision) },
    { label: "Accumulated fees", value: formatRaw(dyn.accumulated_fees ?? 0, asset.precision) },
    { label: "Fee pool", value: `${formatRaw(dyn.fee_pool ?? 0, peekAsset("1.3.0")?.precision ?? 5)} ${coreSymbol()}` },
    { label: "Core exchange rate", value: priceText(asset.options.core_exchange_rate) },
    { label: "Market fee", value: percentFromScale(Number(asset.options.market_fee_percent ?? 0)) },
    { label: "Max market fee", value: formatRaw(asset.options.max_market_fee ?? 0, asset.precision) },
  ]
  const median = data.bitasset?.median_feed?.settlement_price ?? data.bitasset?.current_feed?.settlement_price
  if (median && !globallySettled(data.bitasset)) rows.splice(2, 0, { label: "Feed price", value: priceText(median) })
  if (globallySettled(data.bitasset)) {
    rows.splice(2, 0,
      { label: "Global settlement price", value: priceText(data.bitasset?.settlement_price) },
      { label: "Settlement fund", value: formatRaw(data.bitasset?.settlement_fund ?? 0, peekAsset(backing)?.precision ?? 5) },
    )
  } else if (individuallySettled(data.bitasset)) {
    rows.splice(2, 0,
      { label: "Individual settlement price", value: priceText(data.bitasset?.current_feed?.settlement_price) },
      { label: "Settlement fund", value: `${formatRaw(data.bitasset?.individual_settlement_fund ?? 0, peekAsset(backing)?.precision ?? 5)} ${assetSymbol(backing)}` },
      { label: "Settlement debt", value: `${formatRaw(data.bitasset?.individual_settlement_debt ?? 0, asset.precision)} ${asset.symbol}` },
    )
  }
  if (backing) rows.push({ label: "Short backing asset", value: <AssetLink id={backing} /> })
  const reward = Number((asset.options.extensions ?? {}).reward_percent)
  if (Number.isFinite(reward) && reward) rows.push({ label: "Reward percent", value: percentFromScale(reward) })
  rows.push({ label: "Created", value: asset.creation_time ? <Link className={linkClass} to={`/block/${asset.creation_block_num}`}><FormatTime time={asset.creation_time} /></Link> : "—" })
  return rows
}

function MarketList({ data, detailed }: { data: AssetPageData; detailed?: boolean }) {
  const { t } = useI18n()
  if (!data.markets.length) return <p className="px-4 py-6 text-sm text-muted">{t("No markets returned for this asset.")}</p>
  return (
    <ul className="divide-y divide-line">
      {data.markets.map((row) => (
        <li key={`${row.base}/${row.quote}`} className={`flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm ${row.volume <= 0 ? "text-muted opacity-60" : ""}`}>
          <Link className={linkClass} to={marketPairPath(row.base, row.quote)}>{row.quote}/{row.base}</Link>
          <span className="font-mono tabular-nums">{formatDecimal(row.latest)}</span>
          <span className="text-xs text-muted">{t("Volume")} {formatDecimal(row.baseVolume)} {row.base} · {formatDecimal(row.quoteVolume)} {row.quote}</span>
          {detailed ? <span className="text-xs text-muted">{row.change}%</span> : null}
        </li>
      ))}
    </ul>
  )
}

function Holders({ assetId, symbol, assetPrecision, supply, page, pageSize, holders, onPage, onPageSize }: {
  assetId: string
  symbol: string
  assetPrecision: number
  supply: string | number
  page: number
  pageSize: number
  holders: { data: { rows: Array<{ owner: string; balance: string | number }>; total: number } | null; loading: boolean; error: string | null; reload: () => void }
  onPage: (page: number) => void
  onPageSize: (size: number) => void
}) {
  const { t } = useI18n()
  return (
    <>
      <HolderConcentration assetId={assetId} symbol={symbol} precision={assetPrecision} supply={supply} />
      {holders.loading && !holders.data ? <LoadingBlock /> : null}
      {holders.error ? <div className="p-4"><ErrorBox message={holders.error} onRetry={holders.reload} /></div> : null}
      <TableScroll>
        <table className="w-full text-start text-sm">
          <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
            <tr>
              <th className="px-4 py-2.5 font-medium">#</th>
              <th className="px-4 py-2.5 font-medium">{t("Account")}</th>
              <th className="px-4 py-2.5 font-medium">{t("Balance")}</th>
              <th className="px-4 py-2.5 font-medium">{t("Share of supply")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {holders.data?.rows.map((row, index) => (
              <tr key={`${row.owner}-${index}`}>
                <td className="px-4 py-3 text-muted">{(page - 1) * pageSize + index + 1}</td>
                <td className="px-4 py-3"><AccountLink id={row.owner} /></td>
                <td className="px-4 py-3 font-mono tabular-nums">{formatRaw(row.balance, assetPrecision)}</td>
                <td className="px-4 py-3 text-muted">{supplyShare(row.balance, supply)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
      <Pagination
        page={page}
        pageSize={pageSize}
        onPageChange={onPage}
        onPageSizeChange={onPageSize}
        total={holders.data ? holders.data.total : null}
        maxPage={esWindowMaxPage(pageSize)}
        unit={t("holders")}
      />
    </>
  )
}

function Feeds({ data }: { data: AssetPageData }) {
  const { t } = useI18n()
  const now = useNow()
  const bit = data.bitasset!
  const feed = bit.current_feed
  const ext = bit.options?.extensions ?? {}
  const backing = bit.options?.short_backing_asset
  return (
    <div>
      <KeyValue rows={[
        { label: "Feed price", value: priceText(bit.median_feed?.settlement_price ?? feed?.settlement_price) },
        ...(globallySettled(bit) ? [{ label: "Global settlement price", value: priceText(bit.settlement_price) }, { label: "Settlement fund", value: formatRaw(bit.settlement_fund ?? 0, peekAsset(backing)?.precision ?? 5) }] : []),
        ...(individuallySettled(bit) ? [{ label: "Individual settlement price", value: priceText(feed?.settlement_price) }, { label: "Settlement fund", value: `${formatRaw(bit.individual_settlement_fund ?? 0, peekAsset(backing)?.precision ?? 5)} ${assetSymbol(backing)}` }, { label: "Settlement debt", value: `${formatRaw(bit.individual_settlement_debt ?? 0, data.asset.precision)} ${data.asset.symbol}` }] : []),
        { label: "Core exchange rate", value: priceText(feed?.core_exchange_rate) },
        { label: "MCR", value: ratio(feed?.maintenance_collateral_ratio) },
        { label: "MSSR", value: ratio(feed?.maximum_short_squeeze_ratio) },
        { label: "ICR", value: ratio(feed?.initial_collateral_ratio ?? ext.initial_collateral_ratio) },
        { label: "MCFR", value: ext.margin_call_fee_ratio == null ? "—" : `${(Number(ext.margin_call_fee_ratio) / 10).toFixed(1)}%` },
        { label: "Feed lifetime", value: formatDuration(Number(bit.options?.feed_lifetime_sec ?? 0)) },
        { label: "Minimum feeds", value: String(bit.options?.minimum_feeds ?? "—") },
        { label: "Force settlement delay", value: formatDuration(Number(bit.options?.force_settlement_delay_sec ?? 0)) },
        { label: "Force settlement offset", value: percentFromScale(Number(bit.options?.force_settlement_offset_percent ?? 0)) },
        { label: "Max settlement volume", value: percentFromScale(Number(bit.options?.maximum_force_settlement_volume ?? 0)) },
        { label: "Force settlement fee", hint: "Charged on the collateral a force settlement pays out (force_settle_fee_percent).", value: ext.force_settle_fee_percent == null ? "—" : percentFromScale(Number(ext.force_settle_fee_percent)) },
        { label: "Settled volume", value: formatRaw(bit.force_settled_volume ?? 0, data.asset.precision) },
        { label: "Short backing asset", value: backing ? <AssetLink id={backing} /> : "—" },
        { label: "Published", value: bit.current_feed_publication_time ? <FormatTime time={bit.current_feed_publication_time} /> : "—" },
      ]} />
      <TableScroll className="border-t border-line">
        <table className="w-full min-w-[720px] text-start text-sm">
          <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
            <tr>
              <th className="px-4 py-2 font-medium">{t("Publisher")}</th>
              <th className="px-4 py-2 font-medium">{t("Feed price")}</th>
              <th className="px-4 py-2 font-medium">{t("MCR")}</th>
              <th className="px-4 py-2 font-medium">{t("MSSR")}</th>
              <th className="px-4 py-2 font-medium">{t("Time")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {(bit.feeds ?? []).map((row) => {
              const [publisher, entry] = row
              const [time, body] = entry
              const lifetime = Number(bit.options?.feed_lifetime_sec ?? 0)
              const expired = lifetime > 0 && now - parseChainTime(time) > lifetime * 1000
              return (
                <tr key={publisher} className={expired ? "text-muted" : ""}>
                  <td className="px-4 py-2"><AccountLink id={publisher} className={expired ? "text-muted hover:text-muted" : undefined} />{expired ? <span className="ms-2 text-xs uppercase tracking-wide">{t("Expired")}</span> : null}</td>
                  <td className="px-4 py-2">{priceText(body.settlement_price)}</td>
                  <td className="px-4 py-2 font-mono">{ratio(body.maintenance_collateral_ratio)}</td>
                  <td className="px-4 py-2 font-mono">{ratio(body.maximum_short_squeeze_ratio)}</td>
                  <td className="px-4 py-2 text-muted"><FormatTime time={time} /></td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {!bit.feeds?.length ? <p className="px-4 py-6 text-sm text-muted">{t("No feeds published.")}</p> : null}
      </TableScroll>
      {backing ? <FeedHistory assetId={data.asset.id} backingId={backing} globallySettled={globallySettled(bit)} /> : null}
    </div>
  )
}

function feedRate(feed: unknown, assetId: string): number | null {
  const price = (feed as { settlement_price?: { base?: { amount?: unknown; asset_id?: string }; quote?: { amount?: unknown; asset_id?: string } } } | undefined)?.settlement_price
  if (!price?.base || !price.quote) return null
  const base = toFloat(price.base.amount as string, peekAsset(price.base.asset_id)?.precision ?? 0)
  const quote = toFloat(price.quote.amount as string, peekAsset(price.quote.asset_id)?.precision ?? 0)
  if (!(base > 0) || !(quote > 0)) return null
  return price.base.asset_id === assetId ? quote / base : base / quote
}

function cerRate(feed: unknown, assetId: string): number | null {
  const price = (feed as { core_exchange_rate?: { base?: { amount?: unknown; asset_id?: string }; quote?: { amount?: unknown; asset_id?: string } } } | undefined)?.core_exchange_rate
  if (!price?.base || !price.quote) return null
  const base = toFloat(price.base.amount as string, peekAsset(price.base.asset_id)?.precision ?? 0)
  const quote = toFloat(price.quote.amount as string, peekAsset(price.quote.asset_id)?.precision ?? 0)
  if (!(base > 0) || !(quote > 0)) return null
  return price.base.asset_id === assetId ? quote / base : base / quote
}

function FeedHistory({ assetId, backingId, globallySettled }: { assetId: string; backingId: string; globallySettled: boolean }) {
  const { t } = useI18n()
  const [range, setRange] = useState<FeedWindow>("7d")
  const { page, pageSize, setPage, setPageSize } = useLocalPaging(25)
  const ops = useQuery(() => fetchFeedOps(assetId, range, page, pageSize), [assetId, range, page, pageSize])
  const unit = `${assetSymbol(backingId)}/${assetSymbol(assetId)}`
  return (
    <div className="border-t border-line" data-feed-history="">
      <FeedDexCompare
        assetId={assetId}
        backingId={backingId}
        range={range}
        globallySettled={globallySettled}
        onRange={(value) => {
          setRange(value)
          setPage(1)
        }}
      />
      <TableScroll className="border-t border-line">
        <table className="w-full min-w-[720px] text-start text-sm">
          <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
            <tr>
              <th className="px-4 py-2 font-medium">{t("Publisher")}</th>
              <th className="px-4 py-2 text-end font-medium">{t("Feed price")} ({unit})</th>
              <th className="px-4 py-2 text-end font-medium">{t("CER")} ({unit})</th>
              <th className="px-4 py-2 font-medium">{t("MCR")}</th>
              <th className="px-4 py-2 font-medium">{t("MSSR")}</th>
              <th className="px-4 py-2 font-medium"><TimeHead /></th>
              <th className="px-4 py-2 font-medium">{t("Txn")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {(ops.data?.rows ?? []).map((op) => {
              const feed = op.body.feed as { maintenance_collateral_ratio?: number; maximum_short_squeeze_ratio?: number } | undefined
              const rate = feedRate(feed, assetId)
              const cer = cerRate(feed, assetId)
              return (
                <tr key={op.key}>
                  <td className="px-4 py-2"><AccountLink id={op.body.publisher as string} /></td>
                  <td className="px-4 py-2 text-end font-mono tabular-nums">{rate == null ? "—" : formatPrice(rate)}</td>
                  <td className="px-4 py-2 text-end font-mono tabular-nums">{cer == null ? "—" : formatPrice(cer)}</td>
                  <td className="px-4 py-2 font-mono">{ratio(feed?.maintenance_collateral_ratio)}</td>
                  <td className="px-4 py-2 font-mono">{ratio(feed?.maximum_short_squeeze_ratio)}</td>
                  <td className="px-4 py-2 text-muted"><TimeAgo time={op.time} /></td>
                  <td className="px-4 py-2"><TxLink id={op.trxId} /></td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {ops.loading && !ops.data ? <div className="p-4"><LoadingBlock lines={3} /></div> : null}
        {ops.error ? <div className="p-4"><ErrorBox message={ops.error} onRetry={ops.reload} /></div> : null}
        {ops.data && !ops.data.rows.length ? <p className="px-4 py-6 text-sm text-muted">{t("No feeds published in this window.")}</p> : null}
      </TableScroll>
      <Pagination
        page={page}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
        total={ops.data ? ops.data.total : null}
        totalIsLowerBound={ops.data?.relation === "gte"}
        maxPage={esWindowMaxPage(pageSize)}
        unit={t("feeds")}
      />
    </div>
  )
}

type PositionSort = { key: "debt" | "collateral" | "ratio" | "tcr" | "drop" | "call"; dir: "asc" | "desc" }

function Positions({ data }: { data: AssetPageData }) {
  const { t } = useI18n()
  const backing = data.bitasset?.options?.short_backing_asset
  const collPrec = peekAsset(backing)?.precision ?? 5
  const [sort, setSort] = useState<PositionSort>({ key: "ratio", dir: "asc" })
  if (!data.calls.length) return <p className="px-4 py-6 text-sm text-muted">{t("No margin positions.")}</p>
  const rows = [...data.calls].sort((a, b) => compareCalls(a, b, sort))
  function toggle(key: PositionSort["key"]) {
    setSort((current) => current.key === key ? { key, dir: current.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "debt" || key === "collateral" ? "desc" : "asc" })
  }
  return (
    <TableScroll>
      <table className="w-full min-w-[960px] text-start text-sm" data-positions-table="">
        <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
          <tr>
            <th className="px-4 py-2 font-medium">{t("Account")}</th>
            <SortHead label={t("Debt")} active={sort.key === "debt"} dir={sort.dir} align="right" onClick={() => toggle("debt")} />
            <SortHead label={t("Collateral")} active={sort.key === "collateral"} dir={sort.dir} align="right" onClick={() => toggle("collateral")} />
            <SortHead label={t("Collateral ratio")} active={sort.key === "ratio"} dir={sort.dir} align="right" onClick={() => toggle("ratio")} />
            <SortHead label={t("Target CR")} active={sort.key === "tcr"} dir={sort.dir} align="right" onClick={() => toggle("tcr")} />
            <SortHead label={t("Drop to margin call")} active={sort.key === "drop"} dir={sort.dir} align="right" onClick={() => toggle("drop")} />
            <SortHead label={t("Call price")} active={sort.key === "call"} dir={sort.dir} align="left" onClick={() => toggle("call")} />
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((row) => (
            <tr key={row.id}>
              <td className="px-4 py-2"><AccountLink id={row.borrower} /></td>
              <td className="px-4 py-2 text-end font-mono tabular-nums">{formatRaw(row.debt, data.asset.precision)} {data.asset.symbol}</td>
              <td className="px-4 py-2 text-end font-mono tabular-nums">{formatRaw(row.collateral, collPrec)} {assetSymbol(backing)}</td>
              <td className="px-4 py-2 text-end font-mono tabular-nums">{formatCollateralRatio(row.ratio)}</td>
              <td className="px-4 py-2 text-end font-mono tabular-nums">{row.tcr == null ? <span className="text-muted">—</span> : formatCollateralRatio(row.tcr)}</td>
              <td className="px-4 py-2 text-end font-mono tabular-nums" title={t("How far the collateral price can fall before this position reaches the margin-call line (MCR).")}>{dropText(row.dropToCall)}</td>
              <td className="px-4 py-2">{formatCallPrice(row.callPrice, assetSymbol(backing), data.asset.symbol)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  )
}

function dropText(drop: number | null): string {
  if (drop == null || !Number.isFinite(drop)) return "—"
  if (drop <= 0) return "0%"
  return "−" + (drop * 100).toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 }) + "%"
}

function compareCalls(a: CallRow, b: CallRow, sort: PositionSort): number {
  const dir = sort.dir === "asc" ? 1 : -1
  if (sort.key === "ratio" || sort.key === "call" || sort.key === "tcr" || sort.key === "drop") {
    const pick = (row: CallRow) => (sort.key === "ratio" ? row.ratio : sort.key === "tcr" ? row.tcr : sort.key === "drop" ? row.dropToCall : row.callPrice)
    const av = pick(a)
    const bv = pick(b)
    if (av == null && bv == null) return 0
    if (av == null) return 1
    if (bv == null) return 1
    return (av - bv) * dir
  }
  const av = asBig(sort.key === "debt" ? a.debt : a.collateral)
  const bv = asBig(sort.key === "debt" ? b.debt : b.collateral)
  return (av > bv ? 1 : av < bv ? -1 : 0) * dir
}

function SortHead({ label, active, dir, align, onClick }: { label: string; active: boolean; dir: "asc" | "desc"; align: "left" | "right"; onClick: () => void }) {
  return (
    <th className={`px-4 py-2 font-medium ${align === "right" ? "text-end" : ""}`}>
      <button type="button" onClick={onClick} className={`inline-flex w-full items-center gap-1 uppercase tracking-wide ${align === "right" ? "justify-end" : ""}`}>
        {label}
        <span className={active ? "text-link" : "text-transparent"} aria-hidden>{dir === "asc" ? "↑" : "↓"}</span>
      </button>
    </th>
  )
}

function Settlements({ data }: { data: AssetPageData }) {
  const { t } = useI18n()
  const bit = data.bitasset!
  const method = Number(bit.options?.extensions?.black_swan_response_method)
  const globally = settled(bit.settlement_price)
  return (
    <div>
      <KeyValue rows={[
        { label: "Global settlement", value: globally ? t("Globally settled") : individuallySettled(bit) ? t("Individual settlement") : t("Not globally settled") },
        { label: globally ? "Global settlement price" : "Individual settlement price", value: priceText(globally ? bit.settlement_price : bit.current_feed?.settlement_price) },
        { label: "Settlement fund", value: formatRaw(globally ? bit.settlement_fund ?? 0 : bit.individual_settlement_fund ?? 0, peekAsset(bit.options?.short_backing_asset)?.precision ?? 5) },
        ...(!globally && individuallySettled(bit) ? [{ label: "Settlement debt", hint: "Debt taken over from the individually settled positions (individual_settlement_debt).", value: `${formatRaw(bit.individual_settlement_debt ?? 0, data.asset.precision)} ${data.asset.symbol}` }] : []),
        { label: "Force settlement fee", hint: "Charged on the collateral a force settlement pays out (force_settle_fee_percent).", value: bit.options?.extensions?.force_settle_fee_percent == null ? "—" : percentFromScale(Number(bit.options.extensions.force_settle_fee_percent)) },
        { label: "Black swan response", value: Number.isFinite(method) ? t(BSRM[method] ?? `Method ${method}`) : "—" },
      ]} />
      <SettlementQuota data={data} />
      <h3 className="border-t border-line px-4 py-3 text-sm font-semibold">{t("Pending force settlements")}</h3>
      {data.settles.length ? (
        <ul className="divide-y divide-line">
          {data.settles.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
              <AccountLink id={row.owner} />
              <span className="font-mono">{formatRaw(row.amount, peekAsset(row.assetId)?.precision ?? data.asset.precision)} {assetSymbol(row.assetId)}</span>
              <span className="text-muted">{row.date ? <FormatTime time={row.date} /> : "—"}</span>
            </li>
          ))}
        </ul>
      ) : <p className="px-4 pb-4 text-sm text-muted">{t("No pending force settlements.")}</p>}
      <h3 className="border-t border-line px-4 py-3 text-sm font-semibold">{t("Collateral bids")}</h3>
      {data.bids.length ? (
        <ul className="divide-y divide-line">
          {data.bids.map((row, index) => (
            <li key={`${row.bidder}-${index}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
              <AccountLink id={row.bidder} />
              <span className="font-mono">{formatRaw(row.debt, data.asset.precision)} {data.asset.symbol}</span>
              <span className="font-mono">{formatRaw(row.collateral, peekAsset(bit.options?.short_backing_asset)?.precision ?? 5)} {assetSymbol(bit.options?.short_backing_asset)}</span>
            </li>
          ))}
        </ul>
      ) : <p className="px-4 pb-4 text-sm text-muted">{t("No collateral bids.")}</p>}
      <SettlementTimeline assetId={data.asset.id} />
    </div>
  )
}

/**
 * Daily force-settlement quota: at most maximum_force_settlement_volume (1/10000 of the current supply)
 * can be force settled per maintenance interval. force_settled_volume is what has been used in the current interval.
 */
function SettlementQuota({ data }: { data: AssetPageData }) {
  const { t } = useI18n()
  const bit = data.bitasset!
  const precision = data.asset.precision
  const supply = asBig(data.dynamic.current_supply ?? 0)
  const maxPercent = Number(bit.options?.maximum_force_settlement_volume ?? 0)
  const quota = (supply * BigInt(Math.max(0, Math.round(maxPercent)))) / 10000n
  const used = asBig(bit.force_settled_volume ?? 0)
  const remaining = quota > used ? quota - used : 0n
  const share = quota > 0n ? Math.min(1, Number((used * 1000000n) / quota) / 1000000) : used > 0n ? 1 : 0
  const pct = `${(share * 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`
  const tone = share >= 0.9 ? "bg-danger" : share >= 0.6 ? "bg-amber-500" : "bg-link"
  return (
    <div className="border-t border-line px-4 py-4" data-settlement-quota="">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold">{t("Daily force settlement quota")}</h3>
        <span className="font-mono text-xs tabular-nums text-muted">{t("{p} used", { p: pct })}</span>
      </div>
      <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-canvas" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)} aria-label={t("Daily force settlement quota")}>
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${Math.max(share > 0 ? 1 : 0, share * 100)}%` }} />
      </div>
      <dl className="mt-3 grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-xs text-muted">{t("Settled in the current interval")}</dt>
          <dd className="font-mono tabular-nums">{formatRaw(used, precision)} {data.asset.symbol}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{t("Daily quota")}</dt>
          <dd className="font-mono tabular-nums">{formatRaw(quota, precision)} {data.asset.symbol} <span className="text-xs text-muted">({percentFromScale(maxPercent)})</span></dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{t("Remaining today")}</dt>
          <dd className="font-mono tabular-nums">{formatRaw(remaining, precision)} {data.asset.symbol}</dd>
        </div>
      </dl>
      <p className="mt-2 text-xs text-muted">{t("The quota is the maximum force settlement volume as a share of the current supply. The used volume resets at each maintenance interval.")}</p>
    </div>
  )
}

function Pools({ data }: { data: AssetPageData }) {
  const { t } = useI18n()
  return (
    <div>
      {data.pools.length ? (
        <ul className="divide-y divide-line">
          {data.pools.map((pool) => (
            <li key={pool.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
              <Link className={linkClass} to={`/pool/${pool.id}`}>{assetSymbol(pool.asset_a)}/{assetSymbol(pool.asset_b)}</Link>
              <span className="font-mono text-xs">{formatRaw(pool.balance_a, peekAsset(pool.asset_a)?.precision ?? 5)} / {formatRaw(pool.balance_b, peekAsset(pool.asset_b)?.precision ?? 5)}</span>
            </li>
          ))}
        </ul>
      ) : <p className="px-4 py-4 text-sm text-muted">{t("No liquidity pools contain this asset.")}</p>}
      {data.offers.length ? (
        <>
          <h3 className="border-t border-line px-4 py-3 text-sm font-semibold">{t("Credit offers")}</h3>
          <ul className="divide-y divide-line">
            {data.offers.slice(0, 20).map((offer) => (
              <li key={offer.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
                <Link className={`${linkClass} font-mono text-xs`} to={`/credit-offer/${offer.id}`}>{offer.id}</Link>
                <AccountLink id={offer.owner_account} />
                <span className="font-mono">{formatRaw(offer.current_balance, data.asset.precision)} {data.asset.symbol}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {data.funds.length ? (
        <>
          <h3 className="border-t border-line px-4 py-3 text-sm font-semibold">{t("SameT funds")}</h3>
          <ul className="divide-y divide-line">
            {data.funds.slice(0, 20).map((fund) => (
              <li key={fund.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
                <Link className={`${linkClass} font-mono text-xs`} to={`/samet/${fund.id}`}>{fund.id}</Link>
                <AccountLink id={fund.owner_account} />
                <span className="font-mono">{formatRaw(fund.balance, data.asset.precision)} {data.asset.symbol}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  )
}

function Info({ data }: { data: AssetPageData }) {
  const { t } = useI18n()
  const asset = data.asset
  const ext = asset.options.extensions ?? {}
  const names = (ids: string[] | undefined) => ids?.length ? <span className="inline-flex flex-wrap gap-x-3 gap-y-1">{ids.map((id) => <AccountLink key={id} id={id} />)}</span> : t("None")
  const markets = (ids: string[] | undefined) => ids?.length ? <span className="inline-flex flex-wrap gap-x-3 gap-y-1">{ids.map((id) => <AssetLink key={id} id={id} />)}</span> : t("None")
  return (
    <div>
      <KeyValue rows={[
        { label: "Description", value: data.description.main || "—" },
        { label: "Short name", value: data.description.shortName || "—" },
        { label: "Market", value: data.description.market || "—" },
        { label: "NFT", value: data.description.nft || "—" },
        { label: "Flags", value: flagNames(Number(asset.options.flags ?? 0)).join(", ") || t("None") },
        { label: "Permissions", value: flagNames(Number(asset.options.issuer_permissions ?? 0)).join(", ") || t("None") },
        { label: "Whitelist authorities", value: names(asset.options.whitelist_authorities) },
        { label: "Blacklist authorities", value: names(asset.options.blacklist_authorities) },
        { label: "Whitelist markets", value: markets(asset.options.whitelist_markets) },
        { label: "Blacklist markets", value: markets(asset.options.blacklist_markets) },
        { label: "Reward percent", value: ext.reward_percent == null ? "—" : percentFromScale(Number(ext.reward_percent)) },
        { label: "Taker fee", value: ext.taker_fee_percent == null ? "—" : percentFromScale(Number(ext.taker_fee_percent)) },
        { label: "Dynamic data", value: <span className="font-mono text-xs">{asset.dynamic_asset_data_id}{asset.bitasset_data_id ? ` · ${asset.bitasset_data_id}` : ""}</span> },
      ]} />
    </div>
  )
}

function ratio(value: unknown): string {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return "—"
  return `${(n / 10).toFixed(1)}%`
}

function Stat({ label, value, hint, title }: { label: string; value: string; hint?: string; title?: string }) {
  return (
    <div className="rounded-xl border border-line bg-card p-4" title={title}>
      <div className="text-xs text-muted">{label}</div>
      <div className="truncate text-lg font-semibold">{value}</div>
      {hint ? <div className="truncate text-xs text-muted">{hint}</div> : null}
    </div>
  )
}

/** Issuers can publish pages of text; show three lines and let the reader expand it. */
function AssetBlurb({ text }: { text: string }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  if (!text) return <p className="mt-1 max-w-3xl text-sm text-muted">{t("No description published.")}</p>
  const long = text.length > 280 || text.split("\n").length > 3
  return (
    <div className="mt-1 max-w-3xl text-sm text-muted">
      <p className={`break-words ${long && !open ? "line-clamp-3" : ""}`}>{text}</p>
      {long ? (
        <button type="button" onClick={() => setOpen((value) => !value)} className="mt-1 text-xs font-medium text-link hover:underline">
          {open ? t("Show less") : t("Show more")}
        </button>
      ) : null}
    </div>
  )
}
