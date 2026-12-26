import { CopyLinkButton } from "../components/PageTools.tsx"
import { coreSymbol, withCoreSymbol } from "../lib/network.ts"
import { Link, useParams, useSearchParams } from "react-router-dom"
import { AccountLink, Crumbs, ErrorBox, KeyValue, LoadingBlock, Panel, SummaryBits, TxLink, TypeBadge } from "../components/widgets.tsx"
import { TimeAgo, TimeHead } from "../components/Now.tsx"
import { MultiSeriesChart } from "../components/MultiSeriesChart.tsx"
import { countPoolSwaps, estimatePoolTvls, fetchAllPools, fetchPool, fetchPoolActivity, fetchPoolHistoryPage, poolFeeYield, type PoolHistoryKind, poolPrice, poolTvlBts, poolVolumeBts, type Pool, type PoolActivity } from "../lib/defi.ts"
import { assetSymbol, peekAsset } from "../lib/directory.ts"
import { fetchLpHolders } from "../lib/lpHoldings.ts"
import { networkHasEs } from "../lib/network.ts"
import { compactNumber, compactUsd, formatDecimal, formatInt, formatRaw, protocolPercent } from "../lib/format.ts"
import { fetchBtsUsd } from "../lib/usd.ts"
import { opSummaryBits } from "../lib/ops.ts"
import type { OpView } from "../lib/ops.ts"
import type { PoolEvent } from "../lib/defi.ts"
import { linkClass } from "../lib/utils.ts"
import { txPath } from "../lib/txid.ts"
import { db } from "../lib/node.ts"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { useI18n } from "../lib/i18n.tsx"
import { PoolSwap } from "../components/PoolSwap.tsx"
import { TableScroll } from "../components/ui/table-scroll.tsx"
import { RawJsonButton } from "../components/RawJsonButton.tsx"
import { Pagination, useUrlPaging } from "../components/Pagination.tsx"

export default function PoolDetail() {
  const { id = "" } = useParams()
  const poolId = decodeURIComponent(id)
  const { t, lang } = useI18n()
  useTitle(poolId)
  const [params, setParams] = useSearchParams()
  const { page, pageSize, setPage, setPageSize } = useUrlPaging(POOL_HISTORY_PAGE_SIZE)
  const typeRaw = params.get("type") || "all"
  const kind: PoolHistoryKind = typeRaw === "swap" || typeRaw === "deposit" || typeRaw === "withdraw" ? typeRaw : "all"
  const query = useQuery(async () => {
    const pool = await fetchPool(poolId)
    if (!pool) throw new Error(t("Pool {id} was not found.", { id: poolId }))
    const [swaps, quote] = await Promise.all([
      countPoolSwaps(poolId),
      fetchBtsUsd().catch(() => ({ price: null, source: "", anchor: null })),
    ])
    const tvls = await fetchAllPools().then(estimatePoolTvls).catch(() => null)
    return { pool, swaps, tvl: tvls?.get(pool.id) ?? poolTvlBts(pool), btsUsd: quote.price ?? Number.NaN }
  }, [poolId])
  const activity = useQuery(() => fetchPoolActivity(poolId), [poolId])
  const history = useQuery(() => fetchPoolHistoryPage(poolId, page, pageSize, kind), [poolId, page, pageSize, kind])
  const shareAsset = query.data?.pool.share_asset ?? ""
  const holders = useQuery(async () => {
    const current = query.data?.pool
    if (!current || !networkHasEs()) return null
    return fetchLpHolders(current, 20).catch(() => null)
  }, [poolId, shareAsset])
  function setKind(next: PoolHistoryKind) {
    const copy = new URLSearchParams(params)
    if (next === "all") copy.delete("type")
    else copy.set("type", next)
    copy.delete("page")
    setParams(copy)
  }
  const data = query.data
  const pool = data?.pool
  const precA = peekAsset(pool?.asset_a)?.precision ?? 5
  const precB = peekAsset(pool?.asset_b)?.precision ?? 5
  const price = pool ? poolPrice(pool, precA, precB) : null
  const tvl = data?.tvl ?? null
  const tvlUsd = tvl != null && data && Number.isFinite(data.btsUsd) ? tvl * data.btsUsd : null

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Liquidity pools", to: "/pools" }, { label: pool ? `${assetSymbol(pool.asset_a)}/${assetSymbol(pool.asset_b)}` : poolId }]} />
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-semibold">{pool ? `${assetSymbol(pool.asset_a)} / ${assetSymbol(pool.asset_b)}` : "Pool"}</h1>
        <CopyLinkButton iconOnly />
        {pool ? (
          <RawJsonButton
            filename={`pool-${pool.id}.json`}
            title={pool.id}
            subtitle={`${assetSymbol(pool.asset_a)} / ${assetSymbol(pool.asset_b)}`}
            load={async () => {
              const ids = [pool.id, pool.share_asset].filter((value): value is string => Boolean(value))
              const rows = await db<Array<Record<string, unknown> | null>>("get_objects", [ids])
              const object = rows?.find((row) => row?.id === pool.id) ?? null
              if (!object) throw new Error(t("The node did not return this object."))
              const share = pool.share_asset ? rows?.find((row) => row?.id === pool.share_asset) ?? null : null
              return {
                data: share ? { pool: object, share_asset: share } : object,
                label: `get_objects ${JSON.stringify(ids)}`,
              }
            }}
          />
        ) : null}
      </div>
      <p className="mb-4 mt-1 font-mono text-sm text-muted">{poolId}</p>
      {query.loading ? <LoadingBlock /> : null}
      {query.error ? <ErrorBox message={query.error} onRetry={query.reload} /> : null}
      {pool && data ? (
        <>
          <div className="mb-4 grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,480px)]">
            <div className="order-1 min-w-0 xl:order-2">
              <PoolSwap pool={pool} btsUsd={Number.isFinite(data.btsUsd) ? data.btsUsd : null} />
            </div>
            <div className="order-2 grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-4 xl:order-1 xl:grid-cols-2">
              <Mini label={t("Est. TVL")} value={tvlUsd == null ? "—" : compactUsd(tvlUsd)} hint={tvl == null ? withCoreSymbol(t("No BTS route to price it")) : `${compactNumber(tvl)} ${coreSymbol()}`} />
              <Mini label={t("Price")} value={price == null ? "—" : formatDecimal(price)} hint={price == null ? "" : t("{a} in {b}", { a: assetSymbol(pool.asset_a), b: assetSymbol(pool.asset_b) })} />
              <Mini label={t("Taker fee")} value={protocolPercent(pool.taker_fee_percent)} hint={t("Withdraw {fee}", { fee: protocolPercent(pool.withdrawal_fee_percent) })} />
              <Mini label={t("Swaps, 7 days")} value={data.swaps == null ? "—" : String(data.swaps)} hint={t("Indexed exchange ops")} />
            </div>
          </div>
          <PoolActivityPanel pool={pool} tvl={tvl} btsUsd={Number.isFinite(data.btsUsd) ? data.btsUsd : null} activity={activity.data ?? null} loading={activity.loading} error={activity.error} onRetry={activity.reload} />
          <Panel title={t("Pool")} className="mb-4">
            <KeyValue rows={[
              { label: t("Asset A"), value: <><Link className={linkClass} to={`/asset/${assetSymbol(pool.asset_a)}`}>{assetSymbol(pool.asset_a)}</Link> · {formatRaw(pool.balance_a, precA)}</> },
              { label: t("Asset B"), value: <><Link className={linkClass} to={`/asset/${assetSymbol(pool.asset_b)}`}>{assetSymbol(pool.asset_b)}</Link> · {formatRaw(pool.balance_b, precB)}</> },
              { label: t("Share assets"), value: <Link className={linkClass} to={`/asset/${assetSymbol(pool.share_asset)}`}>{assetSymbol(pool.share_asset)}</Link> },
              { label: t("Virtual value"), value: <span className="font-mono text-xs">{String(pool.virtual_value)}</span> },
            ]} />
          </Panel>
          {networkHasEs() ? (
            <Panel title={t("Top LP holders")} className="mb-4">
              {holders.loading && !holders.data ? <LoadingBlock lines={3} /> : null}
              {!holders.loading && !holders.data ? (
                <p className="px-4 py-4 text-sm text-muted">{t("LP holders are not available right now because the balance index did not respond.")}</p>
              ) : null}
              {holders.data ? (
                <div data-lp-holders="">
                  <p className="border-b border-line px-4 py-2 text-xs text-muted">
                    {t("{n} accounts hold this pool's share asset. Amounts are each holder's share of the current reserves, before the withdrawal fee.", { n: formatInt(holders.data.holders) })}
                  </p>
                  {holders.data.rows.length ? (
                    <TableScroll>
                      <table className="w-full min-w-[720px] text-start text-sm">
                        <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
                          <tr>
                            <th className="px-4 py-2 font-medium">#</th>
                            <th className="px-4 py-2 font-medium">{t("Account")}</th>
                            <th className="px-4 py-2 text-end font-medium">{t("Share balance")}</th>
                            <th className="px-4 py-2 text-end font-medium">{t("Pool share")}</th>
                            <th className="px-4 py-2 text-end font-medium">{assetSymbol(pool.asset_a)}</th>
                            <th className="px-4 py-2 text-end font-medium">{assetSymbol(pool.asset_b)}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {holders.data.rows.map((row, index) => (
                            <tr key={`${row.owner}-${index}`}>
                              <td className="px-4 py-2 text-muted">{index + 1}</td>
                              <td className="px-4 py-2"><AccountLink id={row.owner} /></td>
                              <td className="px-4 py-2 text-end font-mono tabular-nums">{formatRaw(row.shares, peekAsset(pool.share_asset)?.precision ?? 5)}</td>
                              <td className="px-4 py-2 text-end font-mono tabular-nums">{row.share == null ? "—" : `${(row.share * 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`}</td>
                              <td className="px-4 py-2 text-end font-mono tabular-nums">{formatRaw(row.amountA, precA)}</td>
                              <td className="px-4 py-2 text-end font-mono tabular-nums">{formatRaw(row.amountB, precB)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </TableScroll>
                  ) : <p className="px-4 py-4 text-sm text-muted">{t("No account holds this pool's share asset.")}</p>}
                </div>
              ) : null}
            </Panel>
          ) : null}
          <Panel
            title={t("Recent deposits, withdrawals, and swaps")}
            extra={
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t("Type")} data-pool-history-filter="">
                {POOL_HISTORY_FILTERS.map((item) => (
                  <button
                    key={item.kind}
                    type="button"
                    aria-pressed={kind === item.kind}
                    onClick={() => setKind(item.kind)}
                    className={`h-8 rounded-md border px-2.5 text-xs font-medium ${kind === item.kind ? "border-link bg-tint text-link" : "border-line text-ink"}`}
                  >
                    {t((lang === "zh" || lang === "zh-TW") && item.zh ? item.zh : item.label)}
                  </button>
                ))}
              </div>
            }
          >
            {history.loading && !history.data ? <LoadingBlock lines={3} /> : null}
            {history.error ? <div className="p-4"><ErrorBox message={history.error} onRetry={history.reload} /></div> : null}
            {history.data?.events.length ? (
              <TableScroll>
                <table className="w-full min-w-[860px] text-start text-sm" data-pool-history="">
                  <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">{t("Txn")}</th>
                      <th className="px-4 py-2.5 font-medium"><TimeHead /></th>
                      <th className="px-4 py-2.5 font-medium">{t("Type")}</th>
                      <th className="px-4 py-2.5 font-medium">{t("Account")}</th>
                      <th className="px-4 py-2.5 font-medium">{t("Summary")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {history.data.events.map((event: PoolEvent) => (
                      <tr key={event.id} data-op-type={event.opType}>
                        <td className="px-4 py-3" data-pool-txid="">
                          {event.trxId ? (
                            <TxLink id={event.trxId} to={txPath(event.trxId, { blockNum: event.blockNum ?? 0, trxInBlock: event.trxInBlock ?? 0 }, event.nodeTx)} />
                          ) : event.id.startsWith("1.11.") ? (
                            <Link className={`${linkClass} font-mono text-[13px]`} to={`/op/${event.id}`}>{event.id}</Link>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-muted"><TimeAgo time={event.time} /></td>
                        <td className="px-4 py-3"><TypeBadge type={event.opType} orderId={event.body.order_id} /></td>
                        <td className="px-4 py-3"><AccountLink id={typeof event.body.account === "string" ? event.body.account : ""} /></td>
                        <td className="px-4 py-3"><SummaryBits bits={opSummaryBits({ type: event.opType, body: event.body, result: event.result == null ? undefined : { which: event.resultWhich, data: event.result } } as OpView)} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            ) : history.data ? <p className="px-4 py-8 text-center text-sm text-muted">{t("No pool history returned for this market.")}</p> : null}
            {history.data ? (
              <Pagination
                page={page}
                pageSize={pageSize}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
                total={history.data.total}
                hasNext={history.data.hasNext}
                unit={t("operations")}
              />
            ) : null}
          </Panel>
        </>
      ) : null}
    </div>
  )
}

const POOL_HISTORY_PAGE_SIZE = 25

const POOL_HISTORY_FILTERS: { kind: PoolHistoryKind; label: string; zh?: string }[] = [
  { kind: "all", label: "All" },
  { kind: "swap", label: "Swap" },
  { kind: "deposit", label: "Deposit", zh: "Pool filter: deposit" },
  { kind: "withdraw", label: "Withdraw", zh: "Pool filter: withdraw" },
]

function Mini({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-line bg-card p-4">
      <div className="text-xs text-muted">{label}</div>
      <div className="truncate text-lg font-semibold">{value}</div>
      {hint ? <div className="truncate text-xs text-muted">{hint}</div> : null}
    </div>
  )
}

function PoolActivityPanel({ pool, tvl, btsUsd, activity, loading, error, onRetry }: {
  pool: Pool
  tvl: number | null
  btsUsd: number | null
  activity: PoolActivity | null
  loading: boolean
  error: string | null
  onRetry: () => void
}) {
  const { t } = useI18n()
  const precision = (assetId: string) => peekAsset(assetId)?.precision ?? 5
  const amount = (map: Map<string, bigint>, assetId: string) => `${formatRaw(map.get(assetId) ?? 0n, precision(assetId))} ${assetSymbol(assetId)}`
  const label = (days: number) => (days === 1 ? t("24 hours") : t("{n} days", { n: days }))
  return (
    <Panel title={t("Volume and fee income")} className="mb-4" bodyClassName="">
      <p className="border-b border-line px-4 py-3 text-xs text-muted">
        {t("Pool exchanges (operation 63) from the operation index, one row per operation. Volume adds both directions: what traders sold into the pool plus what the pool paid out. Fee income is the pool taker fee ({fee}), which stays in the pool for liquidity providers. Annualized fee yield = fee income in the window ÷ current TVL × 365 ÷ window days (simple rate, not compounded; it assumes today's TVL and the two sides at equal value).", { fee: protocolPercent(pool.taker_fee_percent) })}
      </p>
      {loading && !activity ? <LoadingBlock lines={3} /> : null}
      {error ? <div className="p-4"><ErrorBox message={error} onRetry={onRetry} /></div> : null}
      {activity ? (
        <TableScroll>
          <table className="w-full min-w-[760px] text-start text-sm" data-pool-activity="">
            <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">{t("Window")}</th>
                <th className="px-4 py-2.5 text-end font-medium">{t("Swaps")}</th>
                <th className="px-4 py-2.5 text-end font-medium">{t("Volume")}</th>
                <th className="px-4 py-2.5 text-end font-medium">{t("Fee income")}</th>
                <th className="px-4 py-2.5 text-end font-medium">{withCoreSymbol(t("Fee income (BTS)"))}</th>
                <th className="px-4 py-2.5 text-end font-medium">{t("Annualized fee yield")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {activity.windows.map((window) => {
                const yieldRow = poolFeeYield(pool, window, tvl, precision)
                return (
                  <tr key={window.days} className="align-top">
                    <td className="px-4 py-3 font-medium">{label(window.days)}</td>
                    <td className="px-4 py-3 text-end font-mono">{formatInt(window.swaps)}</td>
                    <td className="px-4 py-3 text-end font-mono text-xs">
                      <div>{amount(window.volume, pool.asset_a)}</div>
                      <div className="text-muted">{amount(window.volume, pool.asset_b)}</div>
                    </td>
                    <td className="px-4 py-3 text-end font-mono text-xs">
                      <div>{amount(window.fees, pool.asset_a)}</div>
                      <div className="text-muted">{amount(window.fees, pool.asset_b)}</div>
                    </td>
                    <td className="px-4 py-3 text-end font-mono text-xs">
                      {yieldRow ? (
                        <>
                          <div>≈ {compactNumber(yieldRow.feeBts)} {coreSymbol()}</div>
                          {btsUsd != null ? <div className="text-muted">{compactUsd(yieldRow.feeBts * btsUsd)}</div> : null}
                        </>
                      ) : "—"}
                    </td>
                    <td className="px-4 py-3 text-end font-mono">
                      {yieldRow ? `${(yieldRow.apr * 100).toFixed(2)}%` : <span className="text-xs text-muted" title={withCoreSymbol(t("No BTS route to price it"))}>—</span>}
                      <div className="text-[11px] text-muted">{t("{window}, annualized", { window: label(window.days) })}</div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <p className="border-t border-line px-4 py-3 text-xs text-muted">
            {tvl == null ? `${withCoreSymbol(t("No yield without a TVL: this pool has no BTS route to price it."))} ` : ""}
            {activity.capped ? t("Stopped after {n} operations; the longest window is incomplete.", { n: formatInt(activity.scanned) }) : t("{n} operations read since {time} UTC.", { n: formatInt(activity.scanned), time: activity.since.replace("T", " ") })}
          </p>
        </TableScroll>
      ) : null}
      {activity?.daily?.length ? <PoolDailyChart pool={pool} tvl={tvl} activity={activity} /> : null}
    </Panel>
  )
}

function PoolDailyChart({ pool, tvl, activity }: { pool: Pool; tvl: number | null; activity: PoolActivity }) {
  const { t } = useI18n()
  const precision = (assetId: string) => peekAsset(assetId)?.precision ?? 5
  if (tvl == null) {
    return (
      <div className="border-t border-line px-4 py-4">
        <h3 className="text-sm font-semibold">{t("Daily volume and fee income")}</h3>
        <p className="mt-2 text-sm text-muted">{withCoreSymbol(t("No BTS route to price this pool, so daily volume and fees cannot be shown in BTS."))}</p>
      </div>
    )
  }
  const volume: { date: string; value: number }[] = []
  const fees: { date: string; value: number }[] = []
  for (const day of activity.daily) {
    volume.push({ date: day.date, value: poolVolumeBts(pool, tvl, day.volume, precision) ?? 0 })
    const yieldRow = poolFeeYield(pool, { days: 1, swaps: day.swaps, volume: day.volume, fees: day.fees }, tvl, precision)
    fees.push({ date: day.date, value: yieldRow?.feeBts ?? 0 })
  }
  const hasData = volume.some((point) => point.value > 0) || fees.some((point) => point.value > 0)
  return (
    <div className="border-t border-line px-4 py-4">
      <h3 className="text-sm font-semibold">{t("Daily volume and fee income")}</h3>
      <p className="mt-1 mb-3 text-xs text-muted">
        {withCoreSymbol(t("Daily estimated BTS volume and pool taker fee income, priced at the current TVL. Volume adds both swap directions and is then halved so one trade is not counted twice. The latest day is still in progress. This is not LP profit after impermanent loss."))}
      </p>
      {hasData ? (
        <div className="grid gap-4 xl:grid-cols-2">
          <MultiSeriesChart series={[{ id: "volume", label: withCoreSymbol(t("Volume (BTS)")), points: volume, unit: coreSymbol(), digits: 0 }]} />
          <MultiSeriesChart series={[{ id: "fees", label: withCoreSymbol(t("Fee income (BTS)")), points: fees, unit: coreSymbol(), digits: 2 }]} />
        </div>
      ) : (
        <p className="py-6 text-center text-sm text-muted">{t("No chart data")}</p>
      )}
    </div>
  )
}

