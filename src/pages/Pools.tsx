import { useMemo, type ReactNode } from "react"
import { coreSymbol, withCoreSymbol } from "../lib/network.ts"
import { Link, useSearchParams } from "react-router-dom"
import { PageTools } from "../components/PageTools.tsx"
import { CardValue, Crumbs, ErrorBox, LoadingBlock, OpTable, Panel } from "../components/widgets.tsx"
import { estimatePoolTvls, fetchAllPools, fetchPoolFeeWindows, fetchPoolVolumes, fetchRecentOpsPage, poolFeeYield, POOL_LIST_YIELD_DAYS, type Pool, type PoolVolumes } from "../lib/defi.ts"
import { assetSymbol, peekAsset, resolveAssets } from "../lib/directory.ts"
import { compactNumber, compactUsd, formatCount, formatRaw, protocolPercent } from "../lib/format.ts"
import { localeTag } from "../lib/locale.ts"
import { fetchBtsUsd } from "../lib/usd.ts"
import { linkClass } from "../lib/utils.ts"
import { useDeadline, useQuery, useTitle } from "../hooks/useQuery.ts"
import { useI18n } from "../lib/i18n.tsx"
import { TableScroll } from "../components/ui/table-scroll.tsx"
import { Pagination, useUrlPaging } from "../components/Pagination.tsx"

const PAGE_SIZE = 25
const RECENT_OPS_PAGE_SIZE = 25
const POOL_OP_TYPES = [59, 60, 61, 62, 63, 75]
/** The 7-day fee scan pages a week of pool swaps; a slow custom Elasticsearch can take well over the default 45 s query wait. */
const POOL_FEE_APY_TIMEOUT_MS = 180_000

type Yield = { feeBts: number; apr: number }

export default function Pools() {
  const { t } = useI18n()
  useTitle("Liquidity pools")
  const [params, setParams] = useSearchParams()
  const { page, pageSize, setPage, setPageSize } = useUrlPaging(PAGE_SIZE)
  const sortParam = params.get("sort")
  const sort = sortParam === "tvl" || sortParam === "apy" ? sortParam : "swaps"
  // One query per source, so the table renders as soon as the pool list arrives and the volume, TVL and APY columns fill in
  // as theirs do. Before, one combined query waited for the slowest source (the 7-day fee scan, about 20 s) before showing anything.
  const poolsQ = useQuery(() => fetchAllPools(), [])
  const tvlQ = useQuery(async () => estimatePoolTvls(await fetchAllPools()), [])
  const volumesQ = useQuery(() => fetchPoolVolumes().catch(() => null), [])
  const feeQ = useQuery(() => fetchPoolFeeWindows().catch(() => null), [], { timeoutMs: POOL_FEE_APY_TIMEOUT_MS })
  const quoteQ = useQuery(() => fetchBtsUsd().catch(() => ({ price: null as number | null, source: "", anchor: null })), [])
  // Recent pool operations page separately from the pool list: their own URL keys (rp, rps) so neither list moves the other.
  const { page: recentPage, pageSize: recentPageSize, setPage: setRecentPage, setPageSize: setRecentPageSize } = useUrlPaging(RECENT_OPS_PAGE_SIZE, {
    pageKey: "rp",
    sizeKey: "rps",
  })
  const recentQ = useQuery(() => fetchRecentOpsPage(POOL_OP_TYPES, recentPage, recentPageSize), [recentPage, recentPageSize])
  const all = poolsQ.data
  const tvls = tvlQ.data
  const volumes = volumesQ.data ?? null
  const btsUsd = quoteQ.data?.price ?? Number.NaN
  const yields = useMemo(() => {
    const out = new Map<string, Yield>()
    if (!all || !tvls || !feeQ.data) return out
    const precision = (assetId: string) => peekAsset(assetId)?.precision ?? 5
    for (const pool of all) {
      const window = feeQ.data.get(pool.id)
      const row = window ? poolFeeYield(pool, window, tvls.get(pool.id) ?? null, precision) : null
      if (row) out.set(pool.id, row)
    }
    return out
  }, [all, tvls, feeQ.data])
  // The sort key decides what the table must wait for: swaps need the volume query, TVL and APY need the TVL map (and fees).
  const keyReady = Boolean(all) && (sort === "swaps" ? !volumesQ.loading : sort === "tvl" ? !tvlQ.loading : !tvlQ.loading && !feeQ.loading)
  // Never hold the table back for more than a few seconds: show it in pool-list order, and the columns re-sort as they arrive.
  const sortLate = useDeadline(Boolean(all) && !keyReady, 6000)
  const sortReady = keyReady || (Boolean(all) && sortLate)
  const effectiveSort: "swaps" | "tvl" | "apy" = sort === "swaps" && !volumes ? "tvl" : sort
  const sorted = useMemo(() => {
    if (!all) return []
    const swapsOf = (pool: Pool) => volumes?.byPool.get(pool.id)?.swaps ?? 0
    const tvlOf = (pool: Pool) => tvls?.get(pool.id) ?? -1
    const byTvl = (a: Pool, b: Pool) => tvlOf(b) - tvlOf(a)
    const apyOf = (pool: Pool) => yields.get(pool.id)?.apr
    const byApy = (a: Pool, b: Pool) => {
      const left = apyOf(a)
      const right = apyOf(b)
      if (left == null && right == null) return byTvl(a, b)
      if (left == null) return 1
      if (right == null) return -1
      return right - left || byTvl(a, b)
    }
    return [...all].sort(effectiveSort === "apy" ? byApy : effectiveSort === "swaps" ? (a, b) => swapsOf(b) - swapsOf(a) || byTvl(a, b) : byTvl)
  }, [all, tvls, volumes, yields, effectiveSort])
  const slice = useMemo(() => sorted.slice((page - 1) * pageSize, page * pageSize), [sorted, page, pageSize])
  // Symbols for the visible rows: resolved after the slice is known, so the table paints once and only then.
  const symbolsQ = useQuery(
    async () => {
      await resolveAssets(slice.flatMap((pool) => [pool.asset_a, pool.asset_b, pool.share_asset]))
      return slice.map((pool) => pool.id).join(",")
    },
    [slice.map((pool) => pool.id).join(",")],
  )
  const tableReady = sortReady && Boolean(symbolsQ.data) && symbolsQ.data === slice.map((pool) => pool.id).join(",")
  const tvlBts = tvls ? [...tvls.values()].reduce<number>((sum, value) => sum + (value ?? 0), 0) : null
  const priced = tvls ? [...tvls.values()].filter((value) => value != null).length : null
  const tvlUsd = tvlBts != null && Number.isFinite(btsUsd) ? tvlBts * btsUsd : null
  const poolsError = poolsQ.error
  const retryAll = () => {
    poolsQ.reload()
    tvlQ.reload()
    volumesQ.reload()
    feeQ.reload()
  }

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Liquidity pools" }]} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold">{t("Liquidity pools")}</h1>
        <PageTools csv={all ? { name: "liquidity-pools", rows: () => [
          ["pool", "asset_a", "asset_b", "swaps_24h", "fee_apy_7d", "taker_fee_percent", "est_tvl_bts"],
          ...slice.map((pool) => [pool.id, assetSymbol(pool.asset_a), assetSymbol(pool.asset_b), volumes?.byPool.get(pool.id)?.swaps ?? "", yields.get(pool.id)?.apr ?? "", pool.taker_fee_percent / 100, tvls?.get(pool.id) ?? ""]),
        ] } : null} />
      </div>
      <p className="mb-4 mt-1 max-w-3xl text-sm text-muted">
        {withCoreSymbol(t("On-chain constant-product pools. Swaps, deposits, and withdrawals are liquidity_pool operations. Estimated TVL doubles the BTS side of pools that pair with BTS; other pools are priced through the deepest BTS pool of their assets."))}
      </p>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Mini label={t("Pools")} value={<CardValue loading={poolsQ.loading} onRetry={poolsQ.reload} value={all ? String(all.length) : null} />} hint={t("1.19.x objects")} />
        <Mini label={t("Est. TVL")} value={<CardValue loading={tvlQ.loading || (quoteQ.loading && tvlUsd == null)} onRetry={retryAll} value={tvlUsd == null ? null : compactUsd(tvlUsd)} />} hint={tvlBts != null && priced != null ? withCoreSymbol(t("{tvl} BTS · {n} priced pools", { tvl: compactNumber(tvlBts), n: priced })) : t("Estimate")} />
        <Mini label={t("24h Pool Exchanges")} value={<CardValue loading={volumesQ.loading} onRetry={volumesQ.reload} value={volumes ? formatCount(volumes.swaps) : null} />} hint={t("Last 24 hours, from the operation index")} />
        <Mini label={t("Share assets")} value="1.3.x" hint={t("Pool tokens are user-issued assets")} />
      </div>
      {poolsError ? <ErrorBox message={poolsError} onRetry={retryAll} /> : null}
      <Panel
        title={t("Pools")}
        className="mb-4"
        extra={
          <label className="flex items-center gap-2 text-xs text-muted">
            {t("Sort by")}
            <select
              value={sort}
              aria-label={t("Sort by")}
              onChange={(event) => {
                const copy = new URLSearchParams(params)
                copy.set("sort", event.target.value)
                copy.set("page", "1")
                setParams(copy)
              }}
              className="h-8 rounded-lg border border-line bg-card px-2 text-xs text-ink"
            >
              <option value="swaps">{t("Swaps (24h)")}</option>
              <option value="tvl">{t("Est. TVL")}</option>
              <option value="apy">{t("Fee APY (7d)")}</option>
            </select>
          </label>
        }
      >
        {!tableReady && !poolsError ? <LoadingBlock onRetry={retryAll} /> : null}
        <TableScroll>
          <table className="w-full min-w-[1240px] text-start text-sm">
            <thead className="whitespace-nowrap bg-canvas text-[11px] uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">{t("Pool")}</th>
                <th className="px-4 py-2.5 font-medium">{t("Asset A")}</th>
                <th className="px-4 py-2.5 font-medium">{t("Asset B")}</th>
                <th className="px-4 py-2.5 text-end font-medium">{t("24h volume")}</th>
                <th className="px-4 py-2.5 text-end font-medium">{t("Swaps (24h)")}</th>
                <th className="px-4 py-2.5 text-end font-medium">{t("Fee APY (7d)")}</th>
                <th className="px-4 py-2.5 font-medium">{t("Share asset")}</th>
                <th className="px-4 py-2.5 text-end font-medium">{t("Taker fee")}</th>
                <th className="px-4 py-2.5 text-end font-medium">{t("Est. TVL")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {tableReady ? slice.map((pool) => (
                <PoolRow
                  key={pool.id}
                  pool={pool}
                  btsUsd={btsUsd}
                  volumes={volumes}
                  volumesPending={volumesQ.loading}
                  tvl={tvls?.get(pool.id) ?? null}
                  tvlPending={tvlQ.loading || quoteQ.loading}
                  yieldRow={yields.get(pool.id) ?? null}
                  yieldPending={feeQ.loading || tvlQ.loading}
                />
              )) : null}
            </tbody>
          </table>
        </TableScroll>
        <Pagination
          page={page}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          total={all ? all.length : null}
          unit={t("pools")}
        />
      </Panel>
      <p className="mb-4 text-xs text-muted">{t("24h volume adds both directions of every pool swap in the last 24 hours.")} {withCoreSymbol(t("Fee APY (7d) is fee income over the last {n} days ÷ current TVL, annualized with a simple rate, not compounded, and not net of impermanent loss. Pools without a BTS pricing route have no APY.", { n: POOL_LIST_YIELD_DAYS }))}</p>
      <Panel title={t("Recent pool operations")}>
        {recentQ.loading && !recentQ.data ? <LoadingBlock lines={3} onRetry={recentQ.reload} /> : null}
        {recentQ.error ? <div className="p-4"><ErrorBox message={recentQ.error} onRetry={recentQ.reload} /></div> : null}
        {recentQ.data ? <OpTable rows={recentQ.data.rows} groupByTx /> : null}
        {recentQ.data ? (
          <Pagination
            page={recentPage}
            pageSize={recentPageSize}
            onPageChange={setRecentPage}
            onPageSizeChange={setRecentPageSize}
            total={recentQ.data.hasNext === false ? (recentPage - 1) * recentPageSize + (recentQ.data.groupCount ?? 0) : recentQ.data.total}
            hasNext={recentQ.data.hasNext}
            unit={t("operations")}
          />
        ) : null}
      </Panel>
    </div>
  )
}

function Pending({ on }: { on: boolean }) {
  return on ? <span className="animate-pulse text-muted">…</span> : <>—</>
}

function PoolRow({ pool, btsUsd, volumes, volumesPending, tvl, tvlPending, yieldRow, yieldPending }: { pool: Pool; btsUsd: number; volumes: PoolVolumes | null; volumesPending: boolean; tvl: number | null; tvlPending: boolean; yieldRow: Yield | null; yieldPending: boolean }) {
  const { t } = useI18n()
  const a = peekAsset(pool.asset_a)
  const b = peekAsset(pool.asset_b)
  const activity = volumes?.byPool.get(pool.id)
  const volumeOf = (id: string, precision: number, symbol: string) =>
    volumes ? `${formatRaw(Math.round(activity?.raw.get(id) ?? 0), precision)} ${symbol}` : null
  const num = "whitespace-nowrap px-4 py-3 text-end tabular-nums"
  return (
    <tr className="hover:bg-row">
      <td className="px-4 py-3">
        <Link to={`/pool/${pool.id}`} className={linkClass}>{assetSymbol(pool.asset_a)}/{assetSymbol(pool.asset_b)}</Link>
        <div className="font-mono text-[11px] text-muted">{pool.id}</div>
      </td>
      <td className="whitespace-nowrap px-4 py-3"><span className="tabular-nums">{formatRaw(pool.balance_a, a?.precision ?? 5)}</span> <Link to={`/asset/${assetSymbol(pool.asset_a)}`} className={linkClass}>{a?.symbol ?? pool.asset_a}</Link></td>
      <td className="whitespace-nowrap px-4 py-3"><span className="tabular-nums">{formatRaw(pool.balance_b, b?.precision ?? 5)}</span> <Link to={`/asset/${assetSymbol(pool.asset_b)}`} className={linkClass}>{b?.symbol ?? pool.asset_b}</Link></td>
      <td className={num}>
        <div>{volumeOf(pool.asset_a, a?.precision ?? 5, a?.symbol ?? pool.asset_a) ?? <Pending on={volumesPending} />}</div>
        <div className="text-muted">{volumeOf(pool.asset_b, b?.precision ?? 5, b?.symbol ?? pool.asset_b) ?? <Pending on={volumesPending} />}</div>
      </td>
      <td className={num}>{volumes ? formatCount(activity?.swaps ?? 0) : <Pending on={volumesPending} />}</td>
      <td className={num}>
        {yieldRow ? `${(yieldRow.apr * 100).toLocaleString(localeTag(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%` : <Pending on={yieldPending} />}
        {yieldRow ? <div className="text-[11px] text-muted">≈ {compactNumber(yieldRow.feeBts)} {coreSymbol()}</div> : null}
      </td>
      <td className="px-4 py-3">
        <Link to={`/asset/${assetSymbol(pool.share_asset)}`} className={linkClass}>{assetSymbol(pool.share_asset)}</Link>
        <div className="text-[11px] text-muted">{t("withdraw {fee}", { fee: protocolPercent(pool.withdrawal_fee_percent) })}</div>
      </td>
      <td className={num}>{protocolPercent(pool.taker_fee_percent)}</td>
      <td className={num}>{tvl == null || !Number.isFinite(btsUsd) ? <Pending on={tvlPending} /> : compactUsd(tvl * btsUsd)}</td>
    </tr>
  )
}

function Mini({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="rounded-xl border border-line bg-card p-4">
      <div className="text-xs text-muted">{label}</div>
      <div className="truncate text-lg font-semibold">{value}</div>
      {hint ? <div className="truncate text-xs text-muted">{hint}</div> : null}
    </div>
  )
}
