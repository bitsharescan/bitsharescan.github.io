import { Fragment, type ReactNode } from "react"
import { Link } from "react-router-dom"
import { PageTools } from "../components/PageTools.tsx"
import { AssetLink, CardValue, Crumbs, ErrorBox, LoadingBlock, Panel } from "../components/widgets.tsx"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { networkNotice } from "../lib/charts.ts"
import { compactNumber, formatCount, formatInt, formatTime } from "../lib/format.ts"
import { localeTag } from "../lib/locale.ts"
import { translate, useI18n } from "../lib/i18n.tsx"
import { coreSymbol, networkHasEs, withCoreSymbol } from "../lib/network.ts"
import { fetchSupplyBreakdown, fetchSupplyHead, fetchSupplyLiquid, type SupplyBreakdown, type SupplyKey } from "../lib/supplyBreakdown.ts"
import { linkClass } from "../lib/utils.ts"
import { TableScroll } from "../components/ui/table-scroll.tsx"

type Group = { id: string; label: string; color: string; keys: SupplyKey[] }

const GROUPS: Group[] = [
  { id: "liquid", label: "Indexed liquid balances", color: "#0784c3", keys: ["liquid"] },
  { id: "orders", label: "Open sell orders", color: "#00a186", keys: ["orders"] },
  { id: "tickets", label: "Tickets (locked)", color: "#7c3aed", keys: ["tickets"] },
  { id: "collateral", label: "Smartcoin collateral", color: "#d97706", keys: ["calls", "globalFunds", "individualFunds", "collateralFees"] },
  { id: "defi", label: "DeFi (pools, lending, SameT)", color: "#0f766e", keys: ["pools", "offers", "deals", "samet"] },
  { id: "unclaimed", label: "Unclaimed genesis balances", color: "#e11d48", keys: ["unclaimed"] },
  { id: "feePools", label: "Asset fee pools", color: "#64748b", keys: ["feePools"] },
  { id: "confidential", label: "Confidential", color: "#a855f7", keys: ["confidential"] },
  { id: "unclassified", label: "Unclassified (vesting etc.)", color: "#9ca3af", keys: ["unclassified"] },
]

const PART_LABEL: Record<SupplyKey, string> = {
  liquid: "Indexed liquid balances",
  orders: "Open sell orders",
  tickets: "Tickets (locked)",
  calls: "Call orders (borrowed positions)",
  globalFunds: "Global settlement funds",
  individualFunds: "Individual settlement funds",
  collateralFees: "Accumulated collateral fees",
  pools: "Liquidity pools",
  offers: "Credit offers",
  deals: "Credit deal collateral",
  samet: "SameT funds",
  unclaimed: "Unclaimed genesis balances",
  feePools: "Asset fee pools",
  confidential: "Confidential",
  unclassified: "Unclassified (vesting etc.)",
}

const PART_HINT: Partial<Record<SupplyKey, string>> = {
  liquid: "Account balances in the Elasticsearch balance index (non-zero BTS balances).",
  orders: "Unfilled BTS in live limit orders that sell BTS. Orders owned by null-account mirror individual settlement funds and are counted under the fund.",
  tickets: "BTS locked in tickets (list_tickets).",
  calls: "Collateral in open call orders of BTS-backed smartcoins and prediction markets (get_call_orders).",
  globalFunds: "BTS held in the settlement fund of globally settled smartcoins.",
  individualFunds: "BTS held in individual settlement funds, including the null-account orders that sell them.",
  collateralFees: "BTS collected as margin call and force-settlement fees, kept in each smartcoin's data.",
  pools: "BTS balance of every liquidity pool that has BTS on one side.",
  offers: "BTS still available in credit offers.",
  deals: "BTS posted as collateral in open credit deals.",
  samet: "BTS held in SameT (flash loan) funds.",
  unclaimed: "Genesis balance objects (1.15.x) never claimed. Static snapshot, not live.",
  feePools: "BTS in the fee pool of every asset, used to pay fees in that asset.",
  confidential: "BTS in blinded (confidential) balances.",
  unclassified: "What is left of the current supply after the parts above. Vesting balances (worker pay, cashback), collateral bids, timing differences between sources and the snapshot's age all land here.",
}

const LOCK_LABEL: Record<string, string> = {
  liquid: "Liquid",
  lock_180_days: "180 days",
  lock_360_days: "360 days",
  lock_720_days: "720 days",
  lock_forever: "Forever",
}

export default function SupplyComposition() {
  const { t } = useI18n()
  useTitle(withCoreSymbol(translate("BTS supply composition")))
  const missingIndex = !networkHasEs()
  // Three queries so the top cards fill in as soon as their own data arrives: supply (one node call), liquid balances
  // (one index aggregation), and the full breakdown (the slow one: call orders, tickets, pools, offers).
  const query = useQuery(() => fetchSupplyBreakdown(), [])
  const head = useQuery(() => fetchSupplyHead(), [])
  const liquid = useQuery(() => fetchSupplyLiquid(), [])
  const data = query.data
  const core = coreSymbol()
  const supply = data?.supply ?? head.data?.supply
  const reserve = data?.reserve ?? head.data?.reserve
  const maxSupply = data?.maxSupply ?? head.data?.maxSupply
  const liquidAmount = data ? (data.parts.find((part) => part.key === "liquid")?.amount ?? 0) : liquid.data?.liquid
  const holders = data?.holders ?? liquid.data?.holders

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Charts", to: "/charts" }, { label: withCoreSymbol(translate("BTS supply composition")) }]} />
      <h1 className="text-2xl font-semibold tracking-tight">{withCoreSymbol(t("BTS supply composition"))}</h1>
      <p className="mt-1 max-w-3xl text-sm text-muted">
        {withCoreSymbol(t("Where is BTS? The current supply split into liquid balances, open orders, tickets, smartcoin collateral, DeFi and the rest. Each part is read from its own source, so the remainder is shown as unclassified."))}
      </p>
      <PageTools
        className="mt-3"
        csv={data ? { name: "bts-supply-composition", rows: () => [
          ["part", "amount_bts", "share_of_supply"],
          ...data.parts.map((part) => [part.key, Math.round(part.amount), data.supply > 0 ? (part.amount / data.supply).toFixed(6) : ""]),
          ["supply", Math.round(data.supply), "1"],
          ["reserve", Math.round(data.reserve), data.supply > 0 ? (data.reserve / data.supply).toFixed(6) : ""],
        ] } : null}
      />
      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={t("Current supply")} value={<CardValue loading={head.loading && !data} onRetry={head.reload} value={supply != null ? `${compactNumber(supply)} ${core}` : null} />} hint={supply != null ? whole(supply) : undefined} />
        <Stat label={t("Reserve (max supply − supply)")} value={<CardValue loading={head.loading && !data} onRetry={head.reload} value={reserve != null ? `${compactNumber(reserve)} ${core}` : null} />} hint={maxSupply != null ? t("Max supply {n}", { n: compactNumber(maxSupply) }) : undefined} />
        <Stat label={t("Indexed liquid balances")} value={<CardValue loading={liquid.loading && !data} onRetry={liquid.reload} value={liquidAmount != null ? `${compactNumber(liquidAmount)} ${core}` : null} />} hint={liquidAmount != null && supply != null && holders != null ? `${pct(liquidAmount, supply)} · ${t("{n} holders", { n: formatCount(holders) })}` : undefined} />
        <Stat label={t("Unclassified")} value={<CardValue loading={query.loading && !data} onRetry={query.reload} value={data ? `${compactNumber(data.unclassified)} ${core}` : null} />} hint={data ? pct(data.unclassified, data.supply) : undefined} />
      </div>
      {missingIndex ? <div className="mt-4"><ErrorBox message={t(networkNotice)} /></div> : null}
      {query.error && !missingIndex ? <div className="mt-4"><ErrorBox message={query.error} onRetry={query.reload} /></div> : null}
      {query.loading && !data ? <div className="mt-4"><LoadingBlock lines={10} onRetry={query.reload} /></div> : null}
      {data ? <Body data={data} /> : null}
      <p className="mt-4 text-sm text-muted">
        <Link to={`/asset/${core}?tab=holders`} className={linkClass}>{withCoreSymbol(t("BTS holder concentration"))}</Link>
        {" · "}
        <Link to="/flows" className={linkClass}>{t("Exchange flows")}</Link>
        {" · "}
        <Link to="/locking" className={linkClass}>{t("Locking")}</Link>
        {" · "}
        <Link to="/open-interest" className={linkClass}>{t("Open interest")}</Link>
        {" · "}
        <Link to="/network" className={linkClass}>{t("Network")}</Link>
      </p>
    </div>
  )
}

const pct = (value: number, total: number) => (total > 0 ? `${((value / total) * 100).toLocaleString(localeTag(), { maximumFractionDigits: 2, minimumFractionDigits: 2 })}%` : "—")
const whole = (value: number) => Math.round(value).toLocaleString(localeTag())

function Body({ data }: { data: SupplyBreakdown }) {
  const { t } = useI18n()
  const byKey = new Map(data.parts.map((part) => [part.key, part]))
  const groups = GROUPS.map((group) => ({ ...group, parts: group.keys.map((key) => byKey.get(key)!).filter(Boolean) })).map((group) => ({
    ...group,
    amount: group.parts.reduce((total, part) => total + part.amount, 0),
  }))
  const shown = groups.filter((group) => group.amount > 0)
  const negative = data.unclassified < 0
  const topCollateral = data.collateral.slice(0, 12)
  const collateralTotal = groups.find((group) => group.id === "collateral")?.amount ?? 0

  return (
    <>
      <Panel className="mt-4" title={t("Where the current supply sits")}>
        <div className="px-4 pt-4">
          <div className="flex h-5 w-full overflow-hidden rounded-md bg-canvas" role="img" aria-label={t("Where the current supply sits")}>
            {shown.map((group) => (
              <div key={group.id} title={`${t(group.label)}: ${whole(group.amount)} (${pct(group.amount, data.supply)})`} style={{ width: `${Math.max(0, (group.amount / data.supply) * 100)}%`, background: group.color }} />
            ))}
          </div>
          <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
            {shown.map((group) => (
              <li key={group.id} className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: group.color }} />
                {t(group.label)} {pct(group.amount, data.supply)}
              </li>
            ))}
          </ul>
        </div>
        <TableScroll className="mt-3">
          <table className="w-full min-w-[640px] text-start text-sm">
            <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">{t("Where")}</th>
                <th className="px-4 py-2.5 text-end font-medium">{withCoreSymbol(t("Amount (BTS)"))}</th>
                <th className="px-4 py-2.5 text-end font-medium">{t("Share of supply")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {groups.map((group) => (
                <Fragment key={group.id}>
                  <tr className="hover:bg-row">
                    <td className="px-4 py-2.5 font-medium">
                      <span className="me-2 inline-block h-2.5 w-2.5 rounded-sm align-middle" style={{ background: group.color }} />
                      {t(group.label)}
                      {group.parts.length === 1 && group.parts[0]!.note ? <Note kind={group.parts[0]!.note!} /> : null}
                      {group.parts.length === 1 && PART_HINT[group.parts[0]!.key] ? <div className="ms-[18px] max-w-2xl text-xs font-normal text-muted">{withCoreSymbol(t(PART_HINT[group.parts[0]!.key]!))}</div> : null}
                    </td>
                    <td className="px-4 py-2.5 text-end font-mono tabular-nums">{whole(group.amount)}</td>
                    <td className="px-4 py-2.5 text-end font-mono tabular-nums">{pct(group.amount, data.supply)}</td>
                  </tr>
                  {group.parts.length > 1
                    ? group.parts.map((part) => (
                        <tr key={part.key} className="text-muted">
                          <td className="py-1.5 pe-4 ps-10 text-xs" title={PART_HINT[part.key] ? withCoreSymbol(t(PART_HINT[part.key]!)) : undefined}>
                            {t(PART_LABEL[part.key])}
                            {part.note ? <Note kind={part.note} /> : null}
                          </td>
                          <td className="px-4 py-1.5 text-end font-mono text-xs tabular-nums">{whole(part.amount)}</td>
                          <td className="px-4 py-1.5 text-end font-mono text-xs tabular-nums">{pct(part.amount, data.supply)}</td>
                        </tr>
                      ))
                    : null}
                </Fragment>
              ))}
              <tr className="bg-canvas font-medium">
                <td className="px-4 py-2.5">{t("Current supply")}</td>
                <td className="px-4 py-2.5 text-end font-mono tabular-nums">{whole(data.supply)}</td>
                <td className="px-4 py-2.5 text-end font-mono tabular-nums">100.00%</td>
              </tr>
              <tr className="text-muted">
                <td className="px-4 py-2.5">{t("Reserve (max supply − supply), not in circulation")}</td>
                <td className="px-4 py-2.5 text-end font-mono tabular-nums">{whole(data.reserve)}</td>
                <td className="px-4 py-2.5 text-end font-mono tabular-nums">{pct(data.reserve, data.supply)}</td>
              </tr>
            </tbody>
          </table>
        </TableScroll>
        {negative ? <p className="border-t border-line px-4 py-2.5 text-xs text-danger">{t("The parts add up to more than the current supply, so the unclassified remainder is negative: sources are read at slightly different times.")}</p> : null}
        <p className="border-t border-line px-4 py-2.5 text-xs text-muted">
          {withCoreSymbol(t("Shares use the current supply as denominator. The holder concentration on the BTS Holders tab uses indexed liquid balances instead, which cover only {n} of the supply.", { n: pct(byKey.get("liquid")?.amount ?? 0, data.supply) }))}
        </p>
      </Panel>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Panel title={t("Smartcoin collateral by asset")}>
          {topCollateral.length ? (
            <TableScroll>
              <table className="w-full min-w-[520px] text-start text-sm">
                <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">{t("Asset")}</th>
                    <th className="px-4 py-2.5 text-end font-medium">{t("Positions")}</th>
                    <th className="px-4 py-2.5 text-end font-medium">{t("In call orders")}</th>
                    <th className="px-4 py-2.5 text-end font-medium">{t("In settlement funds")}</th>
                    <th className="px-4 py-2.5 text-end font-medium">{t("Total")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {topCollateral.map((row) => (
                    <tr key={row.assetId} className="hover:bg-row">
                      <td className="px-4 py-2.5"><AssetLink id={row.assetId} />{row.predictionMarket ? <span className="ms-1.5 text-xs text-muted">{t("Prediction")}</span> : null}</td>
                      <td className="px-4 py-2.5 text-end font-mono tabular-nums">{formatInt(row.positions)}{row.truncated ? "+" : ""}</td>
                      <td className="px-4 py-2.5 text-end font-mono tabular-nums">{row.calls > 0 ? compactNumber(row.calls) : "—"}</td>
                      <td className="px-4 py-2.5 text-end font-mono tabular-nums">{row.globalFund + row.individualFund > 0 ? compactNumber(row.globalFund + row.individualFund) : "—"}</td>
                      <td className="px-4 py-2.5 text-end font-mono tabular-nums font-medium">{compactNumber(row.total)}</td>
                    </tr>
                  ))}
                  <tr className="bg-canvas font-medium">
                    <td className="px-4 py-2.5" colSpan={4}>{withCoreSymbol(t("All BTS-backed smartcoins ({n})", { n: String(data.collateral.length) }))}</td>
                    <td className="px-4 py-2.5 text-end font-mono tabular-nums">{compactNumber(collateralTotal)}</td>
                  </tr>
                </tbody>
              </table>
            </TableScroll>
          ) : (
            <p className="px-4 py-8 text-center text-sm text-muted">{t("No collateral found.")}</p>
          )}
          <p className="border-t border-line px-4 py-2.5 text-xs text-muted">
            {withCoreSymbol(t("Per smartcoin: collateral in call orders, plus settlement funds and accumulated collateral fees in the total. Only smartcoins backed by BTS are included."))}
            {data.failedCollateral ? ` ${t("{n} call order lookups failed, so the totals may be short.", { n: String(data.failedCollateral) })}` : ""}
          </p>
        </Panel>

        <Panel title={t("Tickets")}>
          <div className="grid grid-cols-2 gap-3 px-4 py-3 sm:grid-cols-3">
            <Stat label={t("Tickets")} value={formatInt(data.tickets.count)} hint={withCoreSymbol(t("{n} BTS locked", { n: compactNumber(byKey.get("tickets")?.amount ?? 0) }))} />
            <Stat label={t("Share of supply")} value={pct(byKey.get("tickets")?.amount ?? 0, data.supply)} />
          </div>
          <TableScroll>
            <table className="w-full text-start text-sm">
              <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-4 py-2.5 font-medium">{t("Lock")}</th>
                  <th className="px-4 py-2.5 text-end font-medium">{t("Tickets")}</th>
                  <th className="px-4 py-2.5 text-end font-medium">{withCoreSymbol(t("Amount (BTS)"))}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.tickets.byType.map((row) => (
                  <tr key={row.type}>
                    <td className="px-4 py-2">{t(LOCK_LABEL[row.type] ?? row.type)}</td>
                    <td className="px-4 py-2 text-end font-mono tabular-nums">{formatInt(row.count)}</td>
                    <td className="px-4 py-2 text-end font-mono tabular-nums">{whole(row.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
          {data.tickets.years.length ? (
            <TableScroll className="border-t border-line">
              <table className="w-full text-start text-sm">
                <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">{t("Year")}</th>
                    <th className="px-4 py-2.5 text-end font-medium">{t("Tickets created")}</th>
                    <th className="px-4 py-2.5 text-end font-medium">{withCoreSymbol(t("BTS locked"))}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.tickets.years.map((row) => (
                    <tr key={row.year}>
                      <td className="px-4 py-2 font-mono">{row.year}</td>
                      <td className="px-4 py-2 text-end font-mono tabular-nums">{formatInt(row.created)}</td>
                      <td className="px-4 py-2 text-end font-mono tabular-nums">{compactNumber(row.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          ) : null}
          <p className="border-t border-line px-4 py-2.5 text-xs text-muted">{ticketNote(data, t)}</p>
        </Panel>
      </div>

      <div className="mt-4 space-y-1 text-xs text-muted">
        <p>{t("Live parts are read from the node and the Elasticsearch index within a minute of each other; small differences end up in the unclassified remainder.")}</p>
        {data.unclaimedAt ? (
          <p>
            {t("Unclaimed genesis balances come from a static snapshot taken at {time}; claims since then are not reflected.", { time: formatTime(data.unclaimedAt) })}
          </p>
        ) : null}
      </div>
    </>
  )
}

function ticketNote(data: SupplyBreakdown, t: (key: string, vars?: Record<string, string | number>) => string): string {
  const years = data.tickets.years.filter((row) => row.created > 0)
  const last = years.slice(-3)
  if (!last.length) return t("No ticket creation history in the operation index.")
  const parts = last.map((row) => `${row.year}: ${formatInt(row.created)} / ${compactNumber(row.amount)}`).join(" · ")
  const peak = years.reduce((best, row) => (row.created > best.created ? row : best), years[0]!)
  return withCoreSymbol(t("Ticket trend (created / BTS locked): {parts}. Most tickets were created in {year} ({n}).", { parts, year: peak.year, n: formatInt(peak.created) }))
}

function Note({ kind }: { kind: "snapshot" | "lowerBound" | "residual" }) {
  const { t } = useI18n()
  const label = kind === "snapshot" ? t("Snapshot") : kind === "lowerBound" ? t("At least") : t("Residual")
  return <span className="ms-2 rounded-full bg-chip px-1.5 py-0.5 text-[10px] font-medium text-link">{label}</span>
}

function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="rounded-xl border border-line bg-card px-4 py-3">
      <div className="text-[11px] uppercase tracking-wide text-muted">{label}</div>
      <div className="mt-1 truncate text-lg font-semibold text-ink">{value}</div>
      {hint ? <div className="truncate text-xs text-muted">{hint}</div> : null}
    </div>
  )
}
