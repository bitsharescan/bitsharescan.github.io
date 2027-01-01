import { useState, type ReactNode } from "react"
import { AccountLink, AssetLink, Empty, ErrorBox, IdLink, LoadingBlock, TxLink, TypeBadge } from "./widgets.tsx"
import { FormatTime } from "./Now.tsx"
import { Segmented } from "./PriceCharts.tsx"
import { ASSET_CHANGE_TYPES, fetchAssetChanges, fetchChainParameterChanges, type AssetChange, type AssetChangeType, type OpRef } from "../lib/changes.ts"
import type { FlatDiff, FlatValue } from "../lib/diff.ts"
import { flagNames, peekAsset } from "../lib/directory.ts"
import { formatDuration, formatInt, formatRaw, percentFromScale, protocolPercent } from "../lib/format.ts"
import { priceText, type Price } from "../lib/assetPage.ts"
import { opLabel } from "../lib/ops.ts"
import { coreSymbol } from "../lib/network.ts"
import { useQuery } from "../hooks/useQuery.ts"
import { findExecutingProposals } from "../lib/proposalOutcome.ts"
import { Link } from "react-router-dom"
import { linkClass } from "../lib/utils.ts"
import { useI18n } from "../lib/i18n.tsx"
import { esWindowMaxPage, Pagination, useLocalPaging } from "./Pagination.tsx"

/* ---------------------------------------------------------------- shared pieces */

/** Time, operation link and transaction link for one change. Proposal-executed operations have no transaction id. */
export function ChangeHead({ op, children }: { op: OpRef; children?: ReactNode }) {
  const { t } = useI18n()
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <span className="text-ink"><FormatTime time={op.time} /></span>
      <TypeBadge type={op.type} />
      <IdLink id={op.opId} />
      {op.trxId ? <TxLink id={op.trxId} /> : <span className="text-xs text-muted">{t("Executed by a proposal")}</span>}
      {children}
    </div>
  )
}

const ROW_LIMIT = 12

/** Rows of one change; long lists fold after a dozen lines. */
export function ChangeRows({ rows }: { rows: ReactNode[] }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  if (!rows.length) return null
  const shown = open ? rows : rows.slice(0, ROW_LIMIT)
  return (
    <div className="mt-2">
      <ul className="space-y-1 text-sm">{shown.map((row, index) => <li key={index} className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">{row}</li>)}</ul>
      {rows.length > ROW_LIMIT ? (
        <button type="button" onClick={() => setOpen(!open)} className="mt-1.5 text-xs font-medium text-link hover:underline">
          {open ? t("Show fewer") : t("Show all {n} changes", { n: formatInt(rows.length) })}
        </button>
      ) : null}
    </div>
  )
}

export function Arrow() {
  return <span className="text-muted" aria-hidden>→</span>
}

/** One "label: before → after" line, or a plus/minus line for added and removed values. */
export function DiffLine({ label, kind, before, after }: { label: ReactNode; kind: FlatDiff["kind"]; before?: ReactNode; after?: ReactNode }) {
  const { t } = useI18n()
  return (
    <>
      <span className={kind === "added" ? "font-mono text-success" : kind === "removed" ? "font-mono text-danger" : "font-mono text-muted"} aria-hidden>{kind === "added" ? "+" : kind === "removed" ? "−" : "~"}</span>
      <span className="text-muted">{label}</span>
      {kind === "changed" ? (
        <>
          <span className="break-all font-mono text-[13px] text-ink">{before}</span>
          <Arrow />
          <span className="break-all font-mono text-[13px] font-medium text-ink">{after}</span>
        </>
      ) : kind === "added" ? (
        <span className="break-all font-mono text-[13px] text-ink">{after}</span>
      ) : (
        <span className="break-all font-mono text-[13px] text-muted line-through decoration-danger/60">{before}</span>
      )}
      <span className="sr-only">{t(kind === "added" ? "added" : kind === "removed" ? "removed" : "changed")}</span>
    </>
  )
}


/* ---------------------------------------------------------------- chain parameters */

const PARAM_TIME = new Set([
  "block_interval",
  "maintenance_interval",
  "committee_proposal_review_period",
  "maximum_time_until_expiration",
  "maximum_proposal_lifetime",
  "cashback_vesting_period_seconds",
])
const PARAM_PERCENT = new Set(["reserve_percent_of_fee", "network_percent_of_fee", "lifetime_referrer_percent_of_fee"])
const PARAM_CORE = new Set(["witness_pay_per_block", "worker_budget_per_day", "cashback_vesting_threshold", "fee_liquidation_threshold"])

function isRawAmount(value: FlatValue | undefined): value is string | number {
  return typeof value === "number" || (typeof value === "string" && /^-?\d+$/.test(value))
}

function paramLabel(path: string): string {
  const fee = /^fee\.(\d+)(?:\.(.+))?$/.exec(path)
  if (fee) return `${opLabel(Number(fee[1]))} (${fee[1]})${fee[2] ? ` · ${fee[2].replaceAll("_", " ")}` : ""}`
  if (path === "fee_scale") return "fee scale"
  return path.replaceAll("_", " ")
}

function paramValue(path: string, value: FlatValue | undefined, emptyFee: string): string {
  if (value == null) return "—"
  if (/^fee\.\d+$/.test(path)) return emptyFee
  if (path.startsWith("fee.")) return isRawAmount(value) ? `${formatRaw(value, 5)} ${coreSymbol()}` : String(value)
  if (path === "fee_scale" && typeof value === "number") return `${formatInt(value)} (${percentFromScale(value)})`
  const leaf = path.split(".").pop() ?? path
  if (typeof value === "number" && PARAM_TIME.has(path)) return formatDuration(value)
  if (typeof value === "number" && PARAM_PERCENT.has(path)) return percentFromScale(value)
  if (isRawAmount(value) && PARAM_CORE.has(path)) return `${formatRaw(value, 5)} ${coreSymbol()}`
  if (typeof value === "number" && /(_secs|_seconds|_lifetime|_period)$/.test(leaf)) return formatDuration(value)
  if (typeof value === "number" && /_percent$/.test(leaf)) return percentFromScale(value)
  return String(value)
}

export function ChainParameterHistory() {
  const { t } = useI18n()
  const query = useQuery(() => fetchChainParameterChanges(), [])
  const { page: paramPage, pageSize: PAGE, setPage: setParamPage, setPageSize: setParamPageSize } = useLocalPaging(10)
  const changes = query.data?.changes ?? []
  const pager = { page: Math.min(paramPage, Math.max(1, Math.ceil(changes.length / PAGE))), from: 0, to: 0 }
  pager.from = (pager.page - 1) * PAGE
  pager.to = pager.page * PAGE
  const emptyFee = t("fee entry with default values")
  const visible = changes.slice(pager.from, pager.to)
  const visibleKey = visible.map((change) => change.opId).join(",")
  const proposals = useQuery(() => (visible.length ? findExecutingProposals(visible) : Promise.resolve(new Map<string, string>())), [visibleKey])
  return (
    <div data-param-history="">
      <p className="border-b border-line px-4 py-3 text-xs text-muted">
        {t("Each committee update of the global parameters (operation 31), compared with the update before it. Fee amounts are the values in the schedule, before the fee scale.")}
        {query.data ? ` ${t("{n} updates in the operation index.", { n: formatInt(query.data.total) })}` : ""}
      </p>
      {query.loading && !query.data ? <LoadingBlock lines={4} /> : null}
      {query.error ? <div className="p-4"><ErrorBox message={query.error} onRetry={query.reload} /></div> : null}
      {query.data && !changes.length ? <Empty title="No parameter changes" body="The operation index has no global parameter updates." /> : null}
      <ul className="divide-y divide-line">
        {visible.map((change) => (
          <li key={change.opId} className="px-4 py-3">
            <ChangeHead op={change}>
              {proposals.data?.get(change.opId) ? (
                <span className="text-xs text-muted">{t("Proposal")} <Link className={`${linkClass} font-mono`} to={`/proposal/${proposals.data.get(change.opId)}`}>{proposals.data.get(change.opId)}</Link></span>
              ) : null}
              <span className="text-xs text-muted">{change.first ? t("First recorded update · values as set") : t("{n} changes", { n: formatInt(change.rows.length) })}</span>
            </ChangeHead>
            {!change.rows.length ? <p className="mt-2 text-sm text-muted">{t("No effective change: the values were already in force.")}</p> : null}
            <ChangeRows rows={change.rows.map((row) => (
              <DiffLine key={row.path} label={paramLabel(row.path)} kind={change.first ? "added" : row.kind} before={paramValue(row.path, row.before, emptyFee)} after={paramValue(row.path, row.after, emptyFee)} />
            ))} />
          </li>
        ))}
      </ul>
      {changes.length > PAGE ? <Pagination page={pager.page} pageSize={PAGE} onPageChange={setParamPage} onPageSizeChange={setParamPageSize} total={changes.length} unit={t("updates")} /> : null}
    </div>
  )
}

/* ---------------------------------------------------------------- asset options */

const BSRM = ["Global settlement", "No settlement", "Individual settlement to fund", "Individual settlement to order"]

const ASSET_LABELS: Record<string, string> = {
  max_supply: "Max supply",
  market_fee_percent: "Maker fee",
  max_market_fee: "Max market fee",
  issuer_permissions: "Permissions",
  flags: "Flags",
  core_exchange_rate: "Core exchange rate",
  whitelist_authorities: "Whitelist authorities",
  blacklist_authorities: "Blacklist authorities",
  whitelist_markets: "Whitelist markets",
  blacklist_markets: "Blacklist markets",
  description: "Description",
  "extensions.reward_percent": "Referral reward",
  "extensions.taker_fee_percent": "Taker fee",
  "extensions.whitelist_market_fee_sharing": "Market fee sharing whitelist",
  feed_lifetime_sec: "Feed lifetime",
  minimum_feeds: "Minimum feeds",
  force_settlement_delay_sec: "Force settlement delay",
  force_settlement_offset_percent: "Force settlement offset",
  maximum_force_settlement_volume: "Max settlement volume",
  short_backing_asset: "Short backing asset",
  "extensions.initial_collateral_ratio": "ICR",
  "extensions.maintenance_collateral_ratio": "MCR",
  "extensions.maximum_short_squeeze_ratio": "MSSR",
  "extensions.margin_call_fee_ratio": "MCFR",
  "extensions.force_settle_fee_percent": "Force settlement fee",
  "extensions.black_swan_response_method": "Black swan response",
  new_precision: "Precision",
}

const ASSET_PERCENT = new Set([
  "market_fee_percent",
  "extensions.reward_percent",
  "extensions.taker_fee_percent",
  "force_settlement_offset_percent",
  "maximum_force_settlement_volume",
  "extensions.force_settle_fee_percent",
])
const ASSET_RATIO = new Set(["extensions.initial_collateral_ratio", "extensions.maintenance_collateral_ratio", "extensions.maximum_short_squeeze_ratio", "extensions.margin_call_fee_ratio"])

function assetValue(path: string, value: FlatValue | undefined, precision: number, t: (text: string) => string): ReactNode {
  if (value == null) return "—"
  if (path === "max_supply" || path === "max_market_fee") return isRawAmount(value) ? formatRaw(value, precision) : String(value)
  if (ASSET_PERCENT.has(path) && typeof value === "number") return percentFromScale(value)
  if (ASSET_RATIO.has(path) && typeof value === "number") return `${(value / 10).toFixed(1)}%`
  if ((path === "flags" || path === "issuer_permissions") && typeof value === "number") return flagNames(value).join(", ") || t("None")
  if (path === "core_exchange_rate" && typeof value === "string") {
    try {
      return priceText(JSON.parse(value) as Price)
    } catch {
      return value
    }
  }
  if (path === "short_backing_asset" && typeof value === "string") return <AssetLink id={value} />
  if (path === "extensions.black_swan_response_method" && typeof value === "number") return t(BSRM[value] ?? `Method ${value}`)
  if (/_sec$/.test(path) && typeof value === "number") return formatDuration(value)
  if (path === "description" && typeof value === "string") return <span title={value}>{value.length > 160 ? `${value.slice(0, 160)}…` : value}</span>
  return String(value)
}

function assetRows(change: AssetChange, precision: number, t: (text: string) => string): ReactNode[] {
  if (change.type === 13) {
    return [
      ...change.added.map((id) => <DiffLine key={`+${id}`} label={t("Feed producer")} kind="added" after={<AccountLink id={id} />} />),
      ...change.removed.map((id) => <DiffLine key={`-${id}`} label={t("Feed producer")} kind="removed" before={<AccountLink id={id} />} />),
    ]
  }
  if (change.type === 48) {
    const before = change.removed[0]
    const after = change.added[0]
    return [<DiffLine key="issuer" label={t("Issuer")} kind="changed" before={before ? <AccountLink id={before} /> : "—"} after={after ? <AccountLink id={after} /> : "—"} />]
  }
  return change.rows.map((row) => {
    const [key, member] = row.path.split("#")
    const label = t(ASSET_LABELS[key] ?? key.replace(/^extensions\./, "").replaceAll("_", " "))
    if (member) {
      const link = /^1\.3\./.test(member) ? <AssetLink id={member} /> : <AccountLink id={member} />
      return <DiffLine key={row.path} label={label} kind={change.first ? "added" : row.kind} before={link} after={link} />
    }
    if (change.type === 11 && (key === "market_fee_percent" || key === "extensions.taker_fee_percent" || key === "extensions.reward_percent")) {
      const show = (value: FlatValue | undefined, before: boolean): ReactNode => {
        if (value == null && key === "extensions.taker_fee_percent" && !(before && change.first)) {
          return <span className="text-muted">{t("same as maker (not set)")}</span>
        }
        return typeof value === "number" ? protocolPercent(value) : assetValue(key, value, precision, t)
      }
      return <DiffLine key={row.path} label={label} kind={change.first ? "added" : row.kind} before={show(row.before, true)} after={show(row.after, false)} />
    }
    return <DiffLine key={row.path} label={label} kind={change.first ? "added" : row.kind} before={assetValue(key, row.before, precision, t)} after={assetValue(key, row.after, precision, t)} />
  })
}

const TYPE_LABELS: Record<AssetChangeType, string> = {
  11: "Asset options",
  12: "Smart asset options",
  13: "Feed producers",
  48: "Issuer",
}

export function AssetChangeHistory({ assetId, smart }: { assetId: string; smart: boolean }) {
  const { t } = useI18n()
  const [filter, setFilter] = useState<"all" | AssetChangeType>("all")
  const { page, pageSize: PAGE, setPage, setPageSize } = useLocalPaging(20)
  const types = filter === "all" ? ASSET_CHANGE_TYPES : [filter]
  const query = useQuery(() => fetchAssetChanges(assetId, types, page, PAGE), [assetId, filter, page, PAGE])
  const precision = peekAsset(assetId)?.precision ?? 0
  const counts = query.data?.counts
  const options: Array<{ value: "all" | AssetChangeType; label: string }> = [
    { value: "all", label: t("All") },
    ...ASSET_CHANGE_TYPES.filter((type) => smart || type === 11 || type === 48).map((type) => ({
      value: type,
      label: counts ? `${t(TYPE_LABELS[type])} · ${formatInt(counts[type])}` : t(TYPE_LABELS[type]),
    })),
  ]
  const total = query.data?.total ?? 0
  return (
    <div data-asset-changes="">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
        <p className="text-xs text-muted">{t("Asset option, smart-asset option, feed-producer and issuer updates for this asset, each compared with the previous update of the same kind.")}</p>
        <Segmented value={filter} options={options} onChange={(next) => { setFilter(next); setPage(1) }} label={t("Change type")} />
      </div>
      {query.loading && !query.data ? <LoadingBlock lines={4} /> : null}
      {query.error ? <div className="p-4"><ErrorBox message={query.error} onRetry={query.reload} /></div> : null}
      {query.data && !query.data.rows.length ? <Empty title="No changes" body="The operation index has no updates of this kind for this asset." /> : null}
      <ul className="divide-y divide-line">
        {(query.data?.rows ?? []).map((change) => {
          const rows = assetRows(change, precision, t)
          return (
            <li key={change.opId} className="px-4 py-3">
              <ChangeHead op={change}>
                {change.issuer ? <span className="inline-flex items-center gap-1 text-xs text-muted">{t("by")} <AccountLink id={change.issuer} /></span> : null}
                {change.first ? <span className="text-xs text-muted">{t("First recorded update · values as set")}</span> : change.sinceCreate ? <span className="text-xs text-muted">{t("Compared with the asset creation")}</span> : null}
              </ChangeHead>
              {!rows.length ? <p className="mt-2 text-sm text-muted">{t("No effective change: the values were already in force.")}</p> : null}
              <ChangeRows rows={rows} />
            </li>
          )
        })}
      </ul>
      {query.data && total > PAGE ? (
        <Pagination page={page} pageSize={PAGE} onPageChange={setPage} onPageSizeChange={setPageSize} total={total} maxPage={esWindowMaxPage(PAGE)} unit={t("updates")} />
      ) : null}
    </div>
  )
}
