import { useState } from "react"
import { AssetFeeValue } from "../components/AssetFees.tsx"
import { assetFees } from "../lib/assetFees.ts"
import { Link, useNavigate, useParams } from "react-router-dom"
import { AccountLink, AssetLink, Crumbs, Empty, ErrorBox, LoadingBlock, Panel } from "../components/widgets.tsx"
import { TableScroll } from "../components/ui/table-scroll.tsx"
import { FormatTime } from "../components/Now.tsx"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { assetSymbol } from "../lib/directory.ts"
import { formatInt, formatRaw, protocolPercent } from "../lib/format.ts"
import { useI18n } from "../lib/i18n.tsx"
import { fetchIssuerAudit, fetchIssuerDirectory, type FlagBadge } from "../lib/issuerAudit.ts"
import { marketAssetPath } from "../lib/marketPath.ts"
import { coreSymbol } from "../lib/network.ts"
import { opLabel } from "../lib/ops.ts"
import { linkClass } from "../lib/utils.ts"

function amount(raw: bigint, precision: number, digits = 2): string {
  return (Number(raw) / 10 ** precision).toLocaleString("en-US", { maximumFractionDigits: digits })
}

export default function Issuers() {
  const { account } = useParams()
  return account ? <IssuerDetail account={decodeURIComponent(account)} /> : <IssuerDirectory />
}

function SearchBox({ initial = "" }: { initial?: string }) {
  const { t } = useI18n()
  const navigate = useNavigate()
  const [value, setValue] = useState(initial)
  return (
    <form
      className="flex flex-wrap gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        const clean = value.trim().replace(/^@/, "")
        if (clean) navigate(`/issuers/${encodeURIComponent(clean)}`)
      }}
    >
      <input
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder={t("Audit any issuer account (name or 1.2.x)")}
        aria-label={t("Audit any issuer account (name or 1.2.x)")}
        className="h-9 w-72 rounded-md border border-line bg-card px-2 text-sm"
        data-issuer-search=""
      />
      <button type="submit" className="h-9 rounded-md bg-link px-3 text-sm font-medium text-white">{t("Audit")}</button>
    </form>
  )
}

function IssuerDirectory() {
  const { t } = useI18n()
  useTitle(t("Gateway & issuer audit"))
  const query = useQuery(() => fetchIssuerDirectory(), [])
  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Assets", to: "/assets" }, { label: "Gateway & issuer audit" }]} />
      <h1 className="text-2xl font-semibold">{t("Gateway & issuer audit")}</h1>
      <p className="mb-4 mt-1 max-w-3xl text-sm text-muted">
        {t("Issuers of well-known gateway assets, resolved live on chain, with the assets each one issues, permission flags, fee pools and recent issuer activity.")}
        {" "}
        <Link to="/issuer-income" className={linkClass}>{t("Issuer income")}</Link>
      </p>
      <div className="mb-4"><SearchBox /></div>
      {query.loading ? <LoadingBlock lines={6} /> : null}
      {query.error ? <ErrorBox message={query.error} onRetry={query.reload} /> : null}
      {query.data ? (
        <Panel title={t("Known gateways & issuers")}>
          <TableScroll>
            <table className="w-full min-w-[640px] text-start text-sm" data-issuer-directory="">
              <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-4 py-2 font-medium">{t("Issuer")}</th>
                  <th className="px-4 py-2 font-medium">{t("Gateway")}</th>
                  <th className="px-4 py-2 font-medium">{t("Example assets")}</th>
                  <th className="px-4 py-2 text-end font-medium">{t("Issued assets")}</th>
                  <th className="px-4 py-2 font-medium" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {query.data.map((row) => (
                  <tr key={row.name} className="hover:bg-row">
                    <td className="px-4 py-2"><AccountLink id={row.id ?? row.name} /> <span className="font-mono text-xs text-muted">{row.id ?? ""}</span></td>
                    <td className="px-4 py-2">{row.group}</td>
                    <td className="px-4 py-2 font-mono text-xs">{row.examples}</td>
                    <td className="px-4 py-2 text-end font-mono tabular-nums">{row.assets == null ? "—" : formatInt(row.assets)}</td>
                    <td className="px-4 py-2 text-end">
                      <Link to={`/issuers/${encodeURIComponent(row.name)}`} className={linkClass}>{t("Audit")}</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </Panel>
      ) : null}
    </div>
  )
}

function Badge({ badge }: { badge: FlagBadge }) {
  const { t } = useI18n()
  if (!badge.enabled && !badge.allowed) return null
  const tone = !badge.enabled
    ? "border border-line text-muted"
    : badge.tone === "red"
      ? "bg-red-500/15 text-red-700 dark:text-red-300"
      : badge.tone === "amber"
        ? "bg-amber-500/20 text-amber-800 dark:text-amber-300"
        : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
  return (
    <span className={`inline-block rounded-full px-1.5 py-0.5 text-[11px] ${tone}`} title={badge.enabled ? t("Enabled") : t("Permitted but not enabled")}>
      {t(badge.label)}{badge.enabled ? "" : ` (${t("permitted")})`}
    </span>
  )
}

function IssuerDetail({ account }: { account: string }) {
  const { t } = useI18n()
  useTitle(`${t("Issuer audit")} ${account}`)
  const query = useQuery(() => fetchIssuerAudit(account), [account])
  const data = query.data
  const active = data ? data.assets.filter((row) => row.supply > 0n).length : 0
  const feePool = data ? data.assets.reduce((sum, row) => sum + row.feePool, 0n) : 0n
  const risky = data ? data.assets.filter((row) => row.risk > 0).length : 0
  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Gateway & issuer audit", to: "/issuers" }, { label: account }]} />
      <h1 className="text-2xl font-semibold">{t("Issuer audit")}: <span className="font-mono">{data?.account.name ?? account}</span></h1>
      <div className="my-4"><SearchBox /></div>
      {query.loading ? <LoadingBlock lines={8} /> : null}
      {query.error ? <ErrorBox message={query.error} onRetry={query.reload} /> : null}
      {data ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-issuer-kpis="">
            <Kpi label={t("Issued assets")} value={formatInt(data.assets.length)} />
            <Kpi label={t("Assets with supply")} value={formatInt(active)} />
            <Kpi label={t("Total fee pool ({sym})", { sym: coreSymbol() })} value={amount(feePool, 5)} />
            <Kpi label={t("Assets with risk flags")} value={formatInt(risky)} />
          </div>
          <Panel title={t("Issued assets")} extra={data.capped ? <span className="text-xs text-muted">{t("List truncated")}</span> : null}>
            {!data.assets.length ? <Empty title={t("This account does not issue any assets.")} /> : (
              <TableScroll>
                <table className="w-full min-w-[900px] text-start text-sm" data-issuer-assets="">
                  <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
                    <tr>
                      <th className="px-4 py-2 font-medium">{t("Asset")}</th>
                      <th className="px-4 py-2 text-end font-medium">{t("Supply / max supply")}</th>
                      <th className="px-4 py-2 text-end font-medium">{t("Fee pool")} ({coreSymbol()})</th>
                      <th className="px-4 py-2 text-end font-medium">{t("Maker fee")}</th>
                      <th className="px-4 py-2 text-end font-medium">{t("Taker fee")}</th>
                      <th className="px-4 py-2 font-medium">{t("Flags")}</th>
                      <th className="px-4 py-2 font-medium">{t("Links")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {data.assets.map((row) => (
                      <tr key={row.id} className="hover:bg-row">
                        <td className="px-4 py-2"><AssetLink id={row.id} /> <span className="font-mono text-xs text-muted">{row.id}</span></td>
                        <td className="px-4 py-2 text-end font-mono text-xs tabular-nums">{amount(row.supply, row.precision)} / {amount(row.maxSupply, row.precision, 0)}</td>
                        <td className="px-4 py-2 text-end font-mono text-xs tabular-nums">{amount(row.feePool, 5)}</td>
                        <td className="px-4 py-2 text-end font-mono text-xs tabular-nums">
                          <AssetFeeValue options={row.feeOptions} role="maker" />
                          <div className="mt-1 font-sans text-muted">{t("Max market fee")}: {formatRaw(assetFees(row.feeOptions).max, row.precision)} {row.symbol}</div>
                        </td>
                        <td className="px-4 py-2 text-end font-mono text-xs tabular-nums">
                          <AssetFeeValue options={row.feeOptions} role="taker" />
                          <div className="mt-1 font-sans text-muted">{t("Referral reward")}: {protocolPercent(assetFees(row.feeOptions).reward)}</div>
                        </td>
                        <td className="px-4 py-2">
                          <div className="flex max-w-md flex-wrap gap-1">
                            {row.badges.map((badge) => <Badge key={badge.label} badge={badge} />)}
                            {row.badges.every((b) => !b.enabled && !b.allowed) ? <span className="text-xs text-muted">—</span> : null}
                          </div>
                        </td>
                        <td className="px-4 py-2 text-xs">
                          <Link to={`/asset/${encodeURIComponent(row.symbol)}`} className={linkClass}>{t("Asset")}</Link>
                          {" · "}
                          <Link to={marketAssetPath(row.symbol)} className={linkClass}>{t("Markets")}</Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            )}
          </Panel>
          <Panel title={t("Issuer activity (last 30 days)")} extra={<span className="text-xs text-muted">{t("From the issuer's newest {n} retained operations", { n: data.activityScanned })}</span>}>
            {data.activityError ? <div className="px-4 py-3 text-sm text-danger">{t("Could not load account history: {error}", { error: data.activityError })}</div> : null}
            {!data.activityError && !data.activity.length ? (
              <Empty title={t("No issue, reserve, update or fee-claim operations in the last 30 days")} body={t("Only the issuer's newest retained operations are scanned.")} />
            ) : null}
            {data.activity.length ? (
              <TableScroll>
                <table className="w-full min-w-[640px] text-start text-sm" data-issuer-activity="">
                  <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
                    <tr>
                      <th className="px-4 py-2 font-medium">{t("Time")}</th>
                      <th className="px-4 py-2 font-medium">{t("Block")}</th>
                      <th className="px-4 py-2 font-medium">{t("Operation")}</th>
                      <th className="px-4 py-2 font-medium">{t("Asset")}</th>
                      <th className="px-4 py-2 text-end font-medium">{t("Amount")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {data.activity.map((row) => (
                      <tr key={row.id}>
                        <td className="px-4 py-2 text-xs">{row.time ? <FormatTime time={row.time} /> : "—"}</td>
                        <td className="px-4 py-2 font-mono text-xs"><Link to={`/block/${row.block}`} className={linkClass}>#{formatInt(row.block)}</Link></td>
                        <td className="px-4 py-2">{t(opLabel(row.type))}</td>
                        <td className="px-4 py-2">{row.assetId ? <AssetLink id={row.assetId} /> : "—"}</td>
                        <td className="px-4 py-2 text-end font-mono text-xs">{row.amount ?? "—"}{row.assetId ? ` ${assetSymbol(row.assetId)}` : ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            ) : null}
          </Panel>
        </div>
      ) : null}
    </div>
  )
}

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-line bg-card px-3 py-2">
      <div className="text-[11px] uppercase tracking-wide text-muted">{label}</div>
      <div className="mt-0.5 text-lg font-semibold tabular-nums text-ink">{value}</div>
    </div>
  )
}
