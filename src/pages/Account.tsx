import { CopyLinkButton } from "../components/PageTools.tsx"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { ChevronDown } from "lucide-react"
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom"
import { FormatTime, TimeAgo } from "../components/Now.tsx"
import { AccountPositions } from "../components/AccountPositions.tsx"
import { AccountProposals } from "../components/AccountProposals.tsx"
import { AccountWhitelist } from "../components/AccountWhitelist.tsx"
import { AccountStorage } from "../components/AccountStorage.tsx"
import { AccountRelations } from "../components/AccountRelations.tsx"
import { AccountHeatmap } from "../components/AccountHeatmap.tsx"
import { AccountChangeHistory, ControlledAccounts, IssuedAssets } from "../components/AccountHistory.tsx"
import { SettlementBadge, takeProfitOf, TakeProfitBadge } from "../components/OrderFlags.tsx"
import { AccountQr } from "../components/AccountQr.tsx"
import { AccountLabelHeader, AccountTags } from "../components/AccountTags.tsx"
import { NoteButton, PrivateNote, WatchStar } from "../components/WatchControls.tsx"
import { AddressBookEditor } from "../components/AddressBookEditor.tsx"
import { AccountLink, CopyButton, Crumbs, Empty, ErrorBox, LoadingBlock, OpTable, Panel } from "../components/widgets.tsx"
import { Pagination, useUrlPaging } from "../components/Pagination.tsx"
import { Tabs, TabsContent } from "../components/ui/tabs.tsx"
import { MobileCollapse, StickyTabBar } from "../components/ui/sticky-tabs.tsx"
import {
  feeAllocationOf,
  fetchAccountOrders,
  fetchFullAccount,
  fetchVoteMap,
  moreFlag,
  priceOfAssetInBts,
  type Authority,
  type FullAccount,
  type LimitOrder,
} from "../lib/chain.ts"
import { assetTitle, peekAsset, resolveAssets } from "../lib/directory.ts"
import type { AssetInfo } from "../lib/directory.ts"
import { asBig, compactUsd, formatFeePercent, formatInt, formatRaw, membershipExpirationDisplay, membershipOf, toFloat } from "../lib/format.ts"
import { fetchAccountOps, type AccountOpsFilter, type OpPage } from "../lib/history.ts"
import { OpKindToggle } from "../components/OpKindToggle.tsx"
import { parseOpKind } from "../lib/ops.ts"
import { opLabel, OPERATIONS } from "../lib/ops.ts"
import { linkClass, pool } from "../lib/utils.ts"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { useI18n } from "../lib/i18n.tsx"
import { systemAccountRole } from "../lib/labels.ts"
import { coreSymbol, networkHasEs } from "../lib/network.ts"
import { fetchBtsUsd } from "../lib/usd.ts"
import { fetchAccountExtras, type AccountExtras, type ExtraCategory } from "../lib/accountValue.ts"
import { accountApprovalKeys } from "../lib/proposals.ts"
import { loadAuthorityTree, type AuthMember, type AuthTree } from "../lib/approvals.ts"
import { TableScroll } from "../components/ui/table-scroll.tsx"
import { RawJsonButton } from "../components/RawJsonButton.tsx"
import { db } from "../lib/node.ts"

const PAGE_SIZE = 25

type PricedBalance = {
  asset: AssetInfo
  raw: string | number
  bts: number | null
  usd: number | null
}

export default function AccountPage() {
  const params = useParams()
  const id = decodeURIComponent(params.id ?? "")
  const [search, setSearch] = useSearchParams()
  const { page, pageSize, setPage, setPageSize } = useUrlPaging(PAGE_SIZE)
  const typeRaw = search.get("type")
  const type = typeRaw == null || typeRaw === "" ? null : Number(typeRaw)
  const tab = search.get("tab") || "operations"
  const { t } = useI18n()
  const navigate = useNavigate()
  useTitle(id)
  const account = useQuery(() => fetchFullAccount(id), [id])
  const accountId = account.data?.account.id ?? ""
  const systemRole = systemAccountRole(account.data?.account.id, account.data?.account.name, id)
  const forceNode = search.get("source") === "node"
  const kind = parseOpKind(search.get("kind"))
  const assetFilter = (search.get("asset") ?? "").trim()
  const fromDate = validDay(search.get("from"))
  const toDate = validDay(search.get("to"))
  const resolvedAsset = useQuery(async () => {
    if (!assetFilter) return null
    const key = /^1\.3\.\d+$/.test(assetFilter) ? assetFilter : assetFilter.toUpperCase()
    await resolveAssets([key])
    const asset = peekAsset(key)
    return asset?.id ? { id: asset.id, symbol: asset.symbol } : { id: "", symbol: assetFilter }
  }, [assetFilter])
  const assetId = assetFilter ? resolvedAsset.data?.id ?? null : null
  const assetMissing = Boolean(assetFilter && resolvedAsset.data && !resolvedAsset.data.id)
  const opsFilter: AccountOpsFilter = {
    assetId: assetId || null,
    from: fromDate ? `${fromDate}T00:00:00` : null,
    // The "to" day is inclusive in the UI; the query end is the next midnight.
    to: toDate ? `${nextDay(toDate)}T00:00:00` : null,
  }
  const filterKey = `${opsFilter.assetId ?? ""}|${opsFilter.from ?? ""}|${opsFilter.to ?? ""}|${assetMissing ? "missing" : ""}`
  const ops = useQuery(
    () => {
      if (!accountId) return Promise.resolve(null)
      if (assetFilter && !resolvedAsset.data) return Promise.resolve(null)
      if (assetMissing) return Promise.resolve({ rows: [], total: 0, relation: "eq" as const, hasNext: false } as OpPage)
      return fetchAccountOps(accountId, page, pageSize, Number.isFinite(type) ? type : null, forceNode ? "node" : "auto", kind, opsFilter)
    },
    [accountId, page, pageSize, type, forceNode, kind, filterKey, resolvedAsset.data],
  )
  const [orders, setOrders] = useState<LimitOrder[] | null>(null)
  const [balances, setBalances] = useState<PricedBalance[] | null>(null)
  const [extras, setExtras] = useState<AccountExtras | null>(null)
  const [showZero, setShowZero] = useState(false)
  const [holdingsQuery, setHoldingsQuery] = useState("")
  const [votes, setVotes] = useState<Awaited<ReturnType<typeof fetchVoteMap>> | null>(null)
  const [voteError, setVoteError] = useState<string | null>(null)

  useEffect(() => {
    const full = account.data
    if (!full) return
    let cancel = false
    setOrders(full.limit_orders)
    if (full.limit_orders.length >= 100 || moreFlag(full.more_data_available, "limit_orders")) {
      void fetchAccountOrders(full.account.name).then((rows) => {
        if (!cancel) setOrders(rows)
      }).catch(() => {
        if (!cancel) setOrders(full.limit_orders)
      })
    }
    void priceBalances(full).then((rows) => {
      if (!cancel) setBalances(rows)
    })
    return () => {
      cancel = true
    }
  }, [account.data])

  useEffect(() => {
    const full = account.data
    setExtras(null)
    if (!full || !balances || !orders) return
    let cancel = false
    const priced = new Set(balances.filter((row) => row.usd != null && asBig(row.raw) !== 0n).map((row) => row.asset.id))
    void fetchBtsUsd().catch(() => ({ price: null })).then((quote) => fetchAccountExtras(full.account.id, full.balances, orders, full, quote.price ?? Number.NaN, priced)).then((next) => {
      if (!cancel) setExtras(next)
    }).catch(() => undefined)
    return () => {
      cancel = true
    }
  }, [account.data, balances, orders])

  useEffect(() => {
    if (tab !== "votes" || votes) return
    let cancel = false
    void fetchVoteMap().then(
      (map) => {
        if (!cancel) setVotes(map)
      },
      (error: unknown) => {
        if (!cancel) setVoteError(error instanceof Error ? error.message : "Could not load votes")
      },
    )
    return () => {
      cancel = true
    }
  }, [tab, votes])

  useEffect(() => {
    setHoldingsQuery("")
  }, [id])

  const full = account.data
  const member = membershipOf(full?.account.membership_expiration_date)
  const fees = full ? feeAllocationOf(full.account) : null
  const expiration = full ? membershipExpirationDisplay(full.account.membership_expiration_date) : null

  const visibleBalances = (balances ?? []).filter((row) => showZero || asBig(row.raw) !== 0n)
  const query = holdingsQuery.trim().toLowerCase()
  const filteredBalances = visibleBalances.filter((row) => {
    if (!query) return true
    const symbol = row.asset.symbol.toLowerCase()
    const name = assetTitle(row.asset).toLowerCase()
    return symbol.includes(query) || name.includes(query)
  })
  const walletUsd = visibleBalances.reduce((sum, row) => sum + (row.usd ?? 0), 0)
  const extraRows: Array<[ExtraCategory, string]> = [
    ["orders", t("Open-order funds")],
    ["shares", t("LP shares")],
    ["tickets", t("Locked tickets")],
    ["credit", t("Credit lent")],
    ["vesting", t("Vesting balances")],
    ["collateral", t("Margin collateral")],
    ["funds", t("Flash-loan pools")],
    ["debt", t("Margin debt")],
  ]
  const totalUsd = walletUsd + (extras ? extraRows.reduce((sum, [key]) => sum + (key === "debt" ? -extras[key].usd : extras[key].usd), 0) : 0)
  const unpricedAssets = extras ? [...new Set(extraRows.flatMap(([key]) => extras[key].unpriced))] : []

  function setTab(next: string) {
    const copy = new URLSearchParams(search)
    copy.set("tab", next)
    setSearch(copy, { replace: true })
  }

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Accounts" }, { label: full?.account.name ?? id }]} />
      {account.loading ? <LoadingBlock lines={5} /> : null}
      {account.error ? <ErrorBox message={account.error} onRetry={account.reload} /> : null}
      {full && fees && expiration ? (
        <Tabs value={tab} onValueChange={setTab}>
          <header className="mb-3 flex flex-wrap items-center gap-4">
            <Identicon name={full.account.name} />
            <div className="min-w-0">
              <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5 max-md:gap-3">
                <h1 className="min-w-0 truncate text-2xl font-semibold leading-none text-ink" title={full.account.name}>{full.account.name}</h1>
                <CopyButton value={full.account.name} />
                <AccountQr name={full.account.name} id={full.account.id} />
                <CopyLinkButton iconOnly />
                <WatchStar kind="account" id={full.account.name} label={full.account.name} />
                <NoteButton kind="account" id={full.account.name} />
                <RawJsonButton
                  filename={`account-${full.account.name || full.account.id}.json`}
                  title={full.account.name}
                  subtitle={full.account.id}
                  load={async () => {
                    const label = `get_full_accounts ["${full.account.id}"]`
                    try {
                      let rows: Array<[string, FullAccount | null]> | null = null
                      try {
                        rows = await db<Array<[string, FullAccount | null]>>("get_full_accounts", [[full.account.id], false])
                      } catch {
                        rows = await db<Array<[string, FullAccount | null]>>("get_full_accounts", [[full.account.id]])
                      }
                      const fresh = rows?.[0]?.[1]
                      if (fresh?.account) return { data: fresh, label }
                    } catch {
                      // fall back to the data this page already loaded
                    }
                    return { data: full, label, note: t("The node did not return the account again; showing the account data already loaded on this page.") }
                  }}
                />
                <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${member.className}`}>{member.label}</span>
                <AccountTags id={full.account.id} name={full.account.name} hideExchange />
              </div>
              <AccountLabelHeader id={full.account.id} name={full.account.name} className="mt-2" />
              <p className="mt-1.5 flex items-center gap-1 font-mono text-sm leading-none text-muted">
                {full.account.id}
                <CopyButton value={full.account.id} />
              </p>
              <p className="mt-2 flex flex-wrap gap-3 text-xs">
                <Link className={linkClass} to={`/authority/${encodeURIComponent(full.account.name)}`}>{t("Authority & proxy audit")}</Link>
                <Link className={linkClass} to={`/trace/${encodeURIComponent(full.account.name)}`}>{t("Fund flow tracer")}</Link>
              </p>
            </div>
          </header>
          <PrivateNote kind="account" id={full.account.name} />
          <AddressBookEditor id={full.account.id} name={full.account.name} />
          {systemRole ? (
            <div className="mt-3 rounded-lg border border-line bg-chip px-3 py-2 text-sm text-ink" data-system-account-note={systemRole.id}>
              <span className="font-medium">{t(systemRole.label)}</span>
              <span className="text-muted"> · {t(systemRole.description)}</span>
            </div>
          ) : null}
          <StickyTabBar
            label={t("Account sections")}
            value={tab}
            onValueChange={setTab}
            primary={["operations", "orders", "votes", "authorities", "positions", "proposals"]}
            items={[
              { value: "operations", label: t("Operations") },
              { value: "orders", label: t("Limit orders") },
              { value: "votes", label: t("Votes") },
              { value: "authorities", label: t("Authorities") },
              { value: "positions", label: t("Positions") },
              { value: "proposals", label: t("Proposals") },
              { value: "updates", label: t("Update history") },
              { value: "controlled", label: t("Controlled accounts") },
              { value: "issued", label: t("Issued assets") },
              { value: "whitelist", label: t("Whitelist") },
              { value: "storage", label: t("On-chain storage") },
              { value: "registered", label: t("Registered") },
              { value: "referred", label: t("Referred") },
              { value: "proxies", label: t("Vote proxies") },
              { value: "analytics", label: t("Analytics") },
            ]}
          />
          <MobileCollapse title={t("Account overview")} summary={btsBalance(full)}>
          <div className="mb-4 grid items-start gap-3 lg:grid-cols-3">
            <InfoCard title={t("Overview")}>
              <InfoRow label={t("{sym} balance", { sym: coreSymbol() })}>
                {btsBalance(full)}
              </InfoRow>
              <InfoRow label={t("Estimated value")}>
                {balances ? compactUsd(totalUsd) : "…"}
                <div className="text-xs text-muted">{extras ? t("Wallet and locked assets, minus margin debt · priced assets only") : t("Priced balances only")}</div>
                {balances ? (
                  <div className="mt-2"><Dropdown label={t("Breakdown")}>
                    <table className="w-full text-start text-sm">
                      <tbody className="divide-y divide-line">
                        <tr>
                          <td className="px-3 py-2">{t("Wallet balances")}</td>
                          <td className="px-3 py-2 text-end text-muted">{compactUsd(walletUsd)}</td>
                        </tr>
                        {extraRows.map(([key, label]) => (
                          <tr key={key}>
                            <td className="px-3 py-2">
                              {label}
                              {extras && extras[key].unpriced.length ? <div className="text-xs text-muted">{t("{n} unpriced", { n: extras[key].unpriced.length })}: {extras[key].unpriced.slice(0, 4).join(", ")}</div> : null}
                            </td>
                            <td className="px-3 py-2 text-end text-muted">{extras ? (key === "debt" && extras[key].usd > 0 ? `−${compactUsd(extras[key].usd)}` : compactUsd(extras[key].usd)) : "…"}</td>
                          </tr>
                        ))}
                        <tr>
                          <td className="px-3 py-2 font-medium">{t("Total")}</td>
                          <td className="px-3 py-2 text-end font-medium">{compactUsd(totalUsd)}</td>
                        </tr>
                      </tbody>
                    </table>
                    {unpricedAssets.length ? <div className="border-t border-line px-3 py-2 text-xs text-muted">{t("Assets without a price are left out of the total.")}</div> : null}
                  </Dropdown></div>
                ) : null}
              </InfoRow>
              <InfoRow label={t("Token holdings")}>
                <Dropdown label={balances ? t(visibleBalances.length === 1 ? "{n} asset" : "{n} assets", { n: visibleBalances.length }) : "…"}>
                  <div>
                    <div className="border-b border-line px-3 py-2">
                      <input
                        type="text"
                        value={holdingsQuery}
                        autoFocus
                        onChange={(event) => setHoldingsQuery(event.target.value)}
                        onMouseDown={(event) => event.stopPropagation()}
                        placeholder={t("Search assets")}
                        aria-label={t("Search assets")}
                        className="h-8 w-full rounded-lg border border-line bg-card px-2 text-sm text-ink outline-none placeholder:text-muted focus:border-link"
                      />
                      <label className="mt-2 flex items-center justify-end gap-2 text-xs text-muted">
                        <input type="checkbox" checked={showZero} onChange={(event) => setShowZero(event.target.checked)} />
                        {t("Show zero")}
                      </label>
                    </div>
                    {!balances ? <LoadingBlock lines={3} /> : !visibleBalances.length ? (
                      <Empty title={t("No balances")} />
                    ) : filteredBalances.length ? (
                      <div className="max-h-80 overflow-auto">
                        <table className="w-full text-start text-sm">
                          <thead className="sticky top-0 bg-card text-[11px] uppercase tracking-wide text-muted">
                            <tr>
                              <th className="px-3 py-2 font-medium">{t("Asset")}</th>
                              <th className="px-3 py-2 font-medium">{t("Balance")}</th>
                              <th className="px-3 py-2 text-end font-medium">{t("Value")}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-line">
                            {filteredBalances.map((row) => (
                              <tr
                                key={row.asset.id}
                                className="cursor-pointer hover:bg-row"
                                onClick={() => navigate(`/asset/${row.asset.symbol}`)}
                              >
                                <td className="px-3 py-2">
                                  <Link to={`/asset/${row.asset.symbol}`} className={linkClass}>{row.asset.symbol}</Link>
                                  <div className="max-w-[9rem] truncate text-xs text-muted">{assetTitle(row.asset)}</div>
                                </td>
                                <td className="break-all px-3 py-2">{formatRaw(row.raw, row.asset.precision)}</td>
                                <td className="px-3 py-2 text-end text-muted">{row.usd == null ? "—" : compactUsd(row.usd)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : <div className="px-3 py-6 text-center text-sm text-muted">{t("No matching assets")}</div>}
                  </div>
                </Dropdown>
              </InfoRow>
            </InfoCard>
            <InfoCard title={t("More Info")}>
                <InfoRow label={t("Registrar")}>
                  <AccountLink id={full.registrar_name || full.account.registrar} />
                </InfoRow>
                <InfoRow label={t("Referrer")}>
                  <AccountLink id={full.referrer_name || full.account.referrer} />
                </InfoRow>
                <InfoRow label={t("Lifetime referrer")}>
                  <AccountLink id={full.lifetime_referrer_name || full.account.lifetime_referrer} />
                </InfoRow>
                <InfoRow label={t("Memo key")}>
                  <div className="flex min-w-0 items-start gap-1"><Link to={`/key/${encodeURIComponent(full.account.options.memo_key)}`} title={t("Public key lookup")} className="min-w-0 flex-1 break-all font-mono text-xs leading-5 hover:text-link hover:underline [overflow-wrap:anywhere]">{full.account.options.memo_key}</Link><span className="shrink-0"><CopyButton value={full.account.options.memo_key} /></span></div>
                </InfoRow>
              </InfoCard>
            <InfoCard title={t("Activity")}>
              <InfoRow label={t("Operations")}>{formatInt(full.statistics?.total_ops ?? ops.data?.total ?? 0)}</InfoRow>
              <InfoRow label={t("Created")}>{full.account.creation_time ? <FormatTime time={full.account.creation_time} /> : "—"}</InfoRow>
              <InfoRow label={t("Creation block")}>
                {full.account.creation_block_num ? <Link className={linkClass} to={`/block/${full.account.creation_block_num}`}>{formatInt(full.account.creation_block_num)}</Link> : "—"}
              </InfoRow>
              <InfoRow label={t("Lifetime fees")}>{`${formatRaw(full.statistics?.lifetime_fees_paid ?? 0, 5)} ${coreSymbol()}`}</InfoRow>
              <InfoRow label={t("Membership")}>{member.label}</InfoRow>
            </InfoCard>
          </div>
          </MobileCollapse>
          <Panel>
              <TabsContent value="operations" className="pt-0">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
                  <p className="text-sm text-muted">
                    {ops.data ? t("{n} operations", { n: `${formatInt(ops.data.total)}${ops.data.relation === "gte" ? "+" : ""}` }) : t("History from Elasticsearch")}
                  </p>
                  <div className="flex max-w-full flex-wrap items-center gap-2 sm:ms-auto">
                  <OpKindToggle
                    value={kind}
                    onChange={(next) => {
                      const copy = new URLSearchParams(search)
                      if (next === "all") copy.delete("kind")
                      else copy.set("kind", next)
                      copy.set("page", "1")
                      copy.set("tab", "operations")
                      setSearch(copy)
                    }}
                  />
                  <select
                    value={type == null || !Number.isFinite(type) ? "" : String(type)}
                    onChange={(event) => {
                      const copy = new URLSearchParams(search)
                      if (event.target.value === "") copy.delete("type")
                      else copy.set("type", event.target.value)
                      copy.set("page", "1")
                      copy.set("tab", "operations")
                      setSearch(copy)
                    }}
                    className="h-9 rounded-lg border border-line bg-card px-2 text-sm text-ink"
                    aria-label={t("Filter by operation type")}
                  >
                    <option value="">{t("All types")}</option>
                    {OPERATIONS.map((op, index) => (
                      <option key={op.slug} value={index}>{opLabel(index)}</option>
                    ))}
                  </select>
                  {networkHasEs() && !forceNode && ops.data?.source !== "node" ? (
                    <HistoryFilters
                      asset={assetFilter}
                      from={fromDate}
                      to={toDate}
                      missing={assetMissing}
                      onApply={(next) => {
                        const copy = new URLSearchParams(search)
                        for (const key of ["asset", "from", "to"] as const) {
                          if (next[key]) copy.set(key, next[key])
                          else copy.delete(key)
                        }
                        copy.set("page", "1")
                        copy.set("tab", "operations")
                        setSearch(copy)
                      }}
                    />
                  ) : null}
                  </div>
                </div>
                {assetMissing ? <p className="border-b border-line px-4 py-2 text-xs text-amber-800">{t("Asset {asset} was not found.", { asset: assetFilter })}</p> : null}
                {ops.loading && !ops.data ? <LoadingBlock /> : null}
                {ops.error ? <div className="p-4"><ErrorBox message={ops.error} onRetry={ops.reload} /></div> : null}
                {ops.data?.source === "node" ? <NodeHistoryNotice page={ops.data} filtered={type != null && Number.isFinite(type)} /> : null}
                {ops.data ? <OpTable rows={ops.data.rows} groupByTx /> : null}
                {ops.data?.source === "node" ? null : (
                  <div className="border-t border-line px-4 py-3 text-start">
                    <Link className="text-sm text-link hover:underline" to={`/export?type=operations&a=${encodeURIComponent(full.account.name)}`}>
                      [ {t("Download CSV Export")} ]
                    </Link>
                  </div>
                )}
                <Pagination
                  page={page}
                  pageSize={pageSize}
                  onPageChange={setPage}
                  onPageSizeChange={setPageSize}
                  total={ops.data ? (ops.data.hasNext === false ? (page - 1) * pageSize + (ops.data.groupCount ?? 0) : ops.data.total) : null}
                  totalIsLowerBound={ops.data?.hasNext === false ? false : ops.data?.relation === "gte"}
                  hasNext={Boolean(ops.data && (ops.data.hasNext ?? (page * pageSize < ops.data.total || (ops.data.relation === "gte" && ops.data.rows.length === pageSize))))}
                  unit={t("operations")}
                />
              </TabsContent>
              <TabsContent value="analytics" className="pt-0">
                <div className="border-b border-line px-4 py-4">
                  <h3 className="mb-3 text-sm font-semibold text-ink">{t("Fee Allocation")}</h3>
                  <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-5">
                      <FeeAllocRow label={feeAllocLabel(t, "Network (fee allocation)", "Network")}>
                        {formatFeePercent(fees.network_fee)}
                      </FeeAllocRow>
                      <FeeAllocRow
                        label={t("Lifetime Referrer")}
                        account={<AccountLink id={full.lifetime_referrer_name || full.account.lifetime_referrer} />}
                      >
                        {formatFeePercent(fees.lifetime_fee)}
                      </FeeAllocRow>
                      <FeeAllocRow
                        label={feeAllocLabel(t, "Registrar (fee allocation)", "Registrar")}
                        account={<AccountLink id={full.registrar_name || full.account.registrar} />}
                      >
                        {formatFeePercent(fees.registrar_fee)}
                      </FeeAllocRow>
                      <FeeAllocRow
                        label={t("Affiliate Referrer")}
                        account={<AccountLink id={full.referrer_name || full.account.referrer} />}
                      >
                        {formatFeePercent(fees.referrer_fee)}
                      </FeeAllocRow>
                      <FeeAllocRow label={t("Membership Expiration")}>
                        {expirationLabel(t, expiration)}
                      </FeeAllocRow>
                      <FeeAllocRow label={t("Pending fees")}>
                        {`${formatRaw(full.statistics?.pending_fees ?? 0, 5)} ${coreSymbol()}`}
                      </FeeAllocRow>
                      <FeeAllocRow label={t("Pending vested fees")}>
                        {`${formatRaw(full.statistics?.pending_vested_fees ?? 0, 5)} ${coreSymbol()}`}
                      </FeeAllocRow>
                      <FeeAllocRow label={t("Removed operations")}>
                        {formatInt(full.statistics?.removed_ops ?? 0)}
                      </FeeAllocRow>
                  </div>
                </div>
                <AccountHeatmap accountId={full.account.id} />
              </TabsContent>
              <TabsContent value="orders">
                <OrderTable orders={orders ?? []} />
              </TabsContent>
              <TabsContent value="votes">
                {voteError ? <div className="p-4"><ErrorBox message={voteError} /></div> : null}
                {!votes && !voteError ? <LoadingBlock /> : null}
                <VotingSummary full={full} />
                {votes ? <VoteTable votes={full.account.options.votes} map={votes} /> : null}
              </TabsContent>
              <TabsContent value="registered">
                <AccountRelations accountId={full.account.id} field="registrar" kind="registered" />
              </TabsContent>
              <TabsContent value="referred">
                <AccountRelations accountId={full.account.id} field="referrer" kind="referred" />
              </TabsContent>
              <TabsContent value="proxies">
                <ProxyLine full={full} />
                <AccountRelations accountId={full.account.id} field="options.voting_account" kind="proxies" />
              </TabsContent>
              <TabsContent value="positions">
                <AccountPositions
                  accountId={full.account.id}
                  vesting={full.vesting_balances ?? []}
                  callOrders={full.call_orders ?? []}
                  settleOrders={full.settle_orders ?? []}
                />
              </TabsContent>
              <TabsContent value="proposals" className="pt-0">
                <AccountProposals accountId={full.account.id} keys={accountApprovalKeys(full.account)} />
              </TabsContent>
              <TabsContent value="storage" className="pt-0">
                <AccountStorage accountId={full.account.id} />
              </TabsContent>
              <TabsContent value="whitelist" className="pt-4">
                <AccountWhitelist account={full.account} />
              </TabsContent>
              <TabsContent value="updates" className="pt-0">
                <AccountChangeHistory accountId={full.account.id} />
              </TabsContent>
              <TabsContent value="controlled" className="pt-0">
                <ControlledAccounts accountId={full.account.id} />
              </TabsContent>
              <TabsContent value="issued" className="pt-0">
                <IssuedAssets accountId={full.account.id} />
              </TabsContent>
              <TabsContent value="authorities">
                <div className="grid gap-4 lg:grid-cols-2">
                  <AuthorityCard title={t("Owner")} authority={full.account.owner} accountId={full.account.id} role="owner" />
                  <AuthorityCard title={t("Active")} authority={full.account.active} accountId={full.account.id} role="active" />
                </div>
              </TabsContent>
          </Panel>
        </Tabs>
      ) : null}
    </div>
  )
}

function InfoCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-card p-4">
      <h2 className="mb-3 text-sm font-semibold text-ink">{title}</h2>
      <div className="space-y-3">{children}</div>
    </section>
  )
}

function Dropdown({ label, children }: { label: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    function onDown(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false)
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false)
    }
    document.addEventListener("mousedown", onDown)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("mousedown", onDown)
      document.removeEventListener("keydown", onKey)
    }
  }, [open])
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center justify-between gap-2 rounded-lg border border-line bg-card px-3 py-2 text-start text-sm hover:bg-line/40"
      >
        <span>{label}</span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-muted transition-transform duration-200 ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {open ? (
        <div className="absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-lg border border-line bg-card shadow-lg">{children}</div>
      ) : null}
    </div>
  )
}

function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="mb-0.5 text-[11px] font-medium uppercase tracking-wide text-muted">{label}</div>
      <div className="text-sm text-ink">{children}</div>
    </div>
  )
}

function expirationLabel(t: (text: string) => string, expiration: ReturnType<typeof membershipExpirationDisplay>) {
  if (expiration.kind === "never") return t("Never")
  if (expiration.kind === "na") return t("N/A")
  return <FormatTime time={expiration.value} />
}

function feeAllocLabel(t: (text: string) => string, key: string, english: string) {
  const value = t(key)
  return value === key ? english : value
}

function FeeAllocRow({ label, account, children }: { label: string; account?: ReactNode; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="mb-0.5 text-[11px] font-medium tracking-wide text-muted">
        <span className="uppercase">{label}</span>
        {account ? <> (<span className="normal-case">{account}</span>)</> : null}
      </div>
      <div className="text-sm text-ink">{children}</div>
    </div>
  )
}

function Identicon({ name }: { name: string }) {
  let hash = 0
  for (const char of name) hash = (hash * 33 + char.charCodeAt(0)) >>> 0
  const color = `hsl(${hash % 360} 58% 42%)`
  const cells = Array.from({ length: 25 }, (_, index) => ((hash >> (index % 24)) ^ index) % 3 !== 0)
  return (
    <div className="grid h-14 w-14 shrink-0 grid-cols-5 gap-0.5 rounded-xl p-1.5" style={{ background: color }} aria-hidden>
      {cells.map((on, index) => (
        <span key={index} className={`rounded-[2px] ${on ? "bg-white/90" : "bg-black/10"}`} />
      ))}
    </div>
  )
}

function btsBalance(full: FullAccount): string {
  const row = full.balances.find((balance) => balance.asset_type === "1.3.0")
  return `${formatRaw(row?.balance ?? 0, 5)} ${coreSymbol()}`
}

async function priceBalances(full: FullAccount): Promise<PricedBalance[]> {
  const core = coreSymbol()
  const quote = await fetchBtsUsd().catch(() => ({ price: null }))
  const btsUsd = quote.price ?? Number.NaN
  const nonzero = full.balances.filter((row) => asBig(row.balance) !== 0n)
  const zeros = full.balances.filter((row) => asBig(row.balance) === 0n)
  const priced: PricedBalance[] = []
  await resolveAssets(full.balances.map((row) => row.asset_type)).catch(() => undefined)
  // Tickers run a few at a time: one by one, 30 balances took over ten seconds.
  const rows = await pool(nonzero, 8, async (row): Promise<PricedBalance | null> => {
    const asset = peekAsset(row.asset_type)
    if (!asset) return null
    const amount = toFloat(row.balance, asset.precision)
    let bts: number | null = asset.symbol === core ? amount : null
    if (asset.symbol !== core) {
      const px = await priceOfAssetInBts(asset.symbol).catch(() => null)
      bts = px == null ? null : amount * px
    }
    const usd = bts != null && Number.isFinite(btsUsd) && btsUsd > 0 ? bts * btsUsd : null
    return { asset, raw: row.balance, bts, usd }
  })
  for (const row of rows) if (row) priced.push(row)
  for (const row of zeros) {
    const asset = peekAsset(row.asset_type)
    if (asset) priced.push({ asset, raw: row.balance, bts: 0, usd: 0 })
  }
  priced.sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1))
  return priced
}

function OrderTable({ orders }: { orders: LimitOrder[] }) {
  const { t } = useI18n()
  if (!orders.length) return <Empty title="No open limit orders" body="This account has no orders in the book." />
  const shown = orders.slice(0, 200)
  return (
    <TableScroll>
      <table className="w-full min-w-[720px] text-start text-sm">
        <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
          <tr>
            <th className="px-4 py-2.5 font-medium">{t("Order")}</th>
            <th className="px-4 py-2.5 font-medium">{t("Selling")}</th>
            <th className="px-4 py-2.5 font-medium">{t("For")}</th>
            <th className="px-4 py-2.5 font-medium">{t("Price")}</th>
            <th className="px-4 py-2.5 font-medium">{t("Expires")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {shown.map((order) => {
            const base = order.sell_price.base
            const quote = order.sell_price.quote
            const baseAsset = peekAsset(base.asset_id)
            const quoteAsset = peekAsset(quote.asset_id)
            const receive = asBig(base.amount) === 0n ? 0n : (asBig(order.for_sale) * asBig(quote.amount)) / asBig(base.amount)
            const price = toFloat(quote.amount, quoteAsset?.precision ?? 0) / toFloat(base.amount, baseAsset?.precision ?? 0)
            return (
              <tr key={order.id}>
                <td className="px-4 py-3">
                  <Link className={`${linkClass} font-mono text-xs`} to={`/object/${order.id}`}>{order.id}</Link>
                  {takeProfitOf(order.on_fill) || order.is_settled_debt ? (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {takeProfitOf(order.on_fill) ? <TakeProfitBadge value={takeProfitOf(order.on_fill)!} /> : null}
                      {order.is_settled_debt ? <SettlementBadge /> : null}
                    </div>
                  ) : null}
                </td>
                <td className="px-4 py-3">{formatRaw(order.for_sale, baseAsset?.precision ?? 0)} {baseAsset?.symbol ?? base.asset_id}</td>
                <td className="px-4 py-3">{formatRaw(receive, quoteAsset?.precision ?? 0)} {quoteAsset?.symbol ?? quote.asset_id}</td>
                <td className="whitespace-nowrap px-4 py-3">{Number.isFinite(price) ? <>{price.toLocaleString("en-US", { maximumFractionDigits: 8 })} <span className="text-xs text-muted">{quoteAsset?.symbol ?? quote.asset_id}/{baseAsset?.symbol ?? base.asset_id}</span></> : "—"}</td>
                <td className="px-4 py-3 text-muted"><TimeAgo time={order.expiration} /></td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {orders.length > shown.length ? <p className="px-4 py-3 text-xs text-muted">{t("Showing {shown} of {total} orders.", { shown: shown.length, total: orders.length })}</p> : null}
    </TableScroll>
  )
}

function VoteTable({ votes, map }: { votes: string[]; map: Awaited<ReturnType<typeof fetchVoteMap>> }) {
  const { t } = useI18n()
  if (!votes.length) return <Empty title="No votes" body="This account is not voting for witnesses, committee members, or workers." />
  const groups = ["Witness", "Committee", "Worker"] as const
  return (
    <div className="space-y-4 px-4 pb-4">
      {groups.map((kind) => {
        const rows = votes
          .map((vote) => map.get(vote))
          .filter((row): row is NonNullable<typeof row> => !!row && row.kind === kind)
        const unknown = votes.filter((vote) => {
          const info = map.get(vote)
          const prefix = vote.split(":")[0]
          const expected = kind === "Witness" ? "1" : kind === "Committee" ? "0" : "2"
          return prefix === expected && !info
        })
        if (!rows.length && !unknown.length) return null
        return (
          <div key={kind}>
            <h3 className="mb-2 text-sm font-semibold">{t(kind === "Witness" ? "Witnesses" : kind === "Committee" ? "Committee" : "Workers")}</h3>
            <ul className="divide-y divide-line rounded-lg border border-line">
              {rows.map((row) => (
                <li key={row.voteId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                  <AccountLink id={row.account} />
                  <span className="text-muted">{row.name}</span>
                  <Link to={`/object/${row.objectId}`} className={`${linkClass} font-mono text-xs`}>{row.objectId}</Link>
                </li>
              ))}
              {unknown.map((vote) => (
                <li key={vote} className="px-3 py-2 font-mono text-xs text-muted">{vote}</li>
              ))}
            </ul>
          </div>
        )
      })}
    </div>
  )
}

function AuthorityCard({ title, authority, accountId, role }: { title: string; authority: Authority; accountId?: string; role?: "owner" | "active" }) {
  const { t } = useI18n()
  const [expanded, setExpanded] = useState(false)
  const nested = authority.account_auths.length > 0 && Boolean(accountId && role)
  const tree = useQuery(async () => (expanded && nested && accountId && role ? loadAuthorityTree(accountId, role) : null), [expanded, nested, accountId, role])
  return (
    <div className="px-4 pb-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{title} · {t("threshold {n}", { n: authority.weight_threshold })}</h3>
        {nested ? (
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            aria-expanded={expanded}
            className="rounded-md border border-line px-2 py-1 text-xs text-ink hover:text-link"
            data-authority-tree-toggle={role}
          >
            {expanded ? t("Hide multisig tree") : t("Show multisig tree")}
          </button>
        ) : null}
      </div>
      {expanded && nested ? (
        <div className="mb-3 rounded-lg border border-line px-3 py-2" data-authority-tree={role}>
          {tree.loading ? <LoadingBlock lines={2} /> : null}
          {tree.error ? <ErrorBox message={tree.error} onRetry={tree.reload} /> : null}
          {tree.data ? <AuthorityBranch tree={tree.data} depth={0} /> : null}
          {tree.data ? <p className="mt-2 text-xs text-muted">{t("Nested account authorities are expanded up to 10 levels; cycles are not expanded again.")}</p> : null}
        </div>
      ) : null}
      <ul className="divide-y divide-line rounded-lg border border-line">
        {authority.account_auths.map(([id, weight]) => (
          <li key={id} className="flex items-center justify-between px-3 py-2 text-sm">
            <AccountLink id={id} />
            <span className="text-muted">{t("weight {n}", { n: weight })}</span>
          </li>
        ))}
        {authority.key_auths.map(([key, weight]) => (
          <li key={key} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
            <span className="inline-flex min-w-0 items-center gap-1 break-all font-mono text-xs">
              <Link to={`/key/${encodeURIComponent(key)}`} className="hover:text-link hover:underline" title={t("Public key lookup")}>{key}</Link>
              <CopyButton value={key} />
            </span>
            <span className="shrink-0 text-muted">{t("weight {n}", { n: weight })}</span>
          </li>
        ))}
        {!authority.account_auths.length && !authority.key_auths.length ? (
          <li className="px-3 py-3 text-sm text-muted">{t("No keys or accounts.")}</li>
        ) : null}
      </ul>
    </div>
  )
}

/** GRAPHENE_PROXY_TO_SELF_ACCOUNT: the account votes with its own vote list. */
const PROXY_TO_SELF = "1.2.5"

function ProxyLine({ full }: { full: FullAccount }) {
  const { t } = useI18n()
  const proxy = full.account.options.voting_account
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3 text-sm">
      <span className="text-muted">{t("This account's voting proxy")}:</span>
      {!proxy || proxy === PROXY_TO_SELF ? <span>{t("None · votes with its own list")}</span> : <AccountLink id={proxy} />}
    </div>
  )
}

function VotingSummary({ full }: { full: FullAccount }) {
  const { t } = useI18n()
  const stats = full.statistics ?? {}
  const core = coreSymbol()
  const stake = (value: string | number | undefined) => (value == null ? "—" : `${formatRaw(value, 5)} ${core}`)
  const proxy = full.account.options.voting_account
  const rows: Array<{ label: string; value: ReactNode; hint?: string }> = [
    { label: t("Voting proxy"), value: !proxy || proxy === PROXY_TO_SELF ? t("None · votes with its own list") : <AccountLink id={proxy} /> },
    { label: t("Voting"), value: stats.is_voting == null ? "—" : stats.is_voting ? t("Yes") : t("No") },
    { label: t("Last vote time"), value: stats.last_vote_time && Date.parse(`${stats.last_vote_time}Z`) > 0 ? <FormatTime time={stats.last_vote_time} /> : "—" },
    { label: t("Voting power (all)"), value: stake(stats.vp_all), hint: t("Stake counted for this account's votes, including stake proxied to it, before the inactivity discount.") },
    { label: t("Voting power (active)"), value: stake(stats.vp_active), hint: t("Voting power after the discount for accounts that have not voted recently.") },
    { label: t("Witness voting power"), value: stake(stats.vp_witness) },
    { label: t("Committee voting power"), value: stake(stats.vp_committee) },
    { label: t("Worker voting power"), value: stake(stats.vp_worker) },
    { label: t("Vote tally time"), value: stats.vote_tally_time ? <FormatTime time={stats.vote_tally_time} /> : "—" },
  ]
  return (
    <div className="grid gap-x-6 gap-y-4 border-b border-line px-4 py-4 sm:grid-cols-2 lg:grid-cols-3" data-voting-summary="">
      {rows.map(({ label, value, hint }) => (
        <div key={label} className="min-w-0">
          <div className="mb-0.5 text-[11px] font-medium uppercase tracking-wide text-muted" title={hint}>{label}</div>
          <div className="text-sm text-ink">{value}</div>
        </div>
      ))}
    </div>
  )
}

/** Shown when the operation index was unavailable and the list came from the node's history API. */
function NodeHistoryNotice({ page, filtered }: { page: OpPage; filtered: boolean }) {
  const { t } = useI18n()
  const info = page.node
  const why = page.fallback === "no-index"
    ? t("This network has no operation index.")
    : page.fallback === "forced"
      ? t("Showing history from the node, as requested.")
      : t("The operation index is not responding.")
  return (
    <div className="border-b border-line bg-amber-50 px-4 py-2.5 text-xs text-amber-900" role="status">
      <span className="font-medium">{why}</span>{" "}
      {t("Showing this account's history from the node instead.")}{" "}
      {info && info.retained < info.total ? t("The node keeps only the newest {kept} of {total} operations for this account.", { kept: formatInt(info.retained), total: formatInt(info.total) }) : ""}
      {filtered && info?.partial ? ` ${t("The type filter has searched the newest {n} operations so far; it searches further back as you page, up to the newest 3,960.", { n: formatInt(info.scanned) })}` : ""}
      {` ${t("Transaction ids are computed from the node.")}`}
    </div>
  )
}

function validDay(value: string | null): string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return ""
  return Number.isFinite(Date.parse(`${value}T00:00:00Z`)) ? value : ""
}

function nextDay(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
}

/** Asset and date-range filters for the account operation history (Elasticsearch only). Dates are UTC days. */
function HistoryFilters({
  asset,
  from,
  to,
  missing,
  onApply,
}: {
  asset: string
  from: string
  to: string
  missing: boolean
  onApply: (next: { asset: string; from: string; to: string }) => void
}) {
  const { t } = useI18n()
  const [draft, setDraft] = useState(asset)
  const [synced, setSynced] = useState(asset)
  if (asset !== synced) {
    // The URL changed elsewhere (clear button, back/forward): follow it without an effect.
    setSynced(asset)
    setDraft(asset)
  }
  const active = Boolean(asset || from || to)
  const input = "h-9 rounded-lg border border-line bg-card px-2 text-sm text-ink"
  return (
    <form
      className="flex max-w-full flex-wrap items-center gap-2"
      data-history-filters=""
      onSubmit={(event) => {
        event.preventDefault()
        onApply({ asset: draft.trim(), from, to })
      }}
    >
      <input
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          if (draft.trim() !== asset) onApply({ asset: draft.trim(), from, to })
        }}
        placeholder={t("Asset symbol or 1.3.x")}
        aria-label={t("Filter by asset")}
        aria-invalid={missing || undefined}
        className={`${input} w-36 font-mono ${missing ? "border-danger" : ""}`}
      />
      <label className="flex items-center gap-1 text-xs text-muted">
        {t("Start date")}
        <input type="date" value={from} max={to || undefined} onChange={(event) => onApply({ asset: draft.trim(), from: event.target.value, to })} className={input} aria-label={t("From date (UTC)")} />
      </label>
      <label className="flex items-center gap-1 text-xs text-muted">
        {t("End date")}
        <input type="date" value={to} min={from || undefined} onChange={(event) => onApply({ asset: draft.trim(), from, to: event.target.value })} className={input} aria-label={t("To date (UTC)")} />
      </label>
      <span className="text-xs text-muted">{t("UTC")}</span>
      {active ? (
        <button
          type="button"
          onClick={() => {
            setDraft("")
            onApply({ asset: "", from: "", to: "" })
          }}
          className="h-9 rounded-lg border border-line px-2 text-xs text-ink hover:text-link"
        >
          {t("Clear filters")}
        </button>
      ) : null}
    </form>
  )
}

/** Recursive authority members with their weights (no approval state, unlike the proposal view). */
function AuthorityBranch({ tree, depth }: { tree: AuthTree; depth: number }) {
  const { t } = useI18n()
  return (
    <ul className="text-sm">
      {tree.members.map((member: AuthMember) => (
        <li key={`${member.kind}:${member.id}`}>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 py-1" style={{ paddingInlineStart: depth * 16 }}>
            {member.kind === "account" ? (
              <span className="inline-flex items-center gap-1.5">
                <AccountLink id={member.id} />
                {member.child ? <span className="text-[11px] text-muted">{t("threshold {n}", { n: member.child.threshold })}</span> : null}
              </span>
            ) : (
              <span className="inline-flex min-w-0 items-center gap-1 break-all font-mono text-xs">
                {member.kind === "key" ? <Link to={`/key/${encodeURIComponent(member.id)}`} className="hover:text-link hover:underline">{member.id}</Link> : member.id}
              </span>
            )}
            <span className="shrink-0 text-muted">{t("weight {n}", { n: member.weight })}</span>
          </div>
          {member.child && member.child.members.length ? <AuthorityBranch tree={member.child} depth={depth + 1} /> : null}
        </li>
      ))}
    </ul>
  )
}
