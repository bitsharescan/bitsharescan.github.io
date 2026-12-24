import { CopyLinkButton } from "../components/PageTools.tsx"
import { useSearchParams } from "react-router-dom"
import { Crumbs, ErrorBox, LoadingBlock, OpTable, Panel } from "../components/widgets.tsx"
import { esWindowMaxPage, Pagination, useUrlPaging } from "../components/Pagination.tsx"
import { formatInt } from "../lib/format.ts"
import type { OpPage } from "../lib/history.ts"
import { fetchLatestOperations, fetchLatestTransactions } from "../lib/history.ts"
import { OPERATIONS, opLabel, parseOpKind } from "../lib/ops.ts"
import { OpKindToggle } from "../components/OpKindToggle.tsx"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { useI18n } from "../lib/i18n.tsx"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/tabs.tsx"

const PAGE_SIZE = 50

function matchingTypes(test: (slug: string) => boolean) {
  return OPERATIONS.map((op, index) => (test(op.slug) ? index : -1)).filter((index) => index >= 0)
}

const TYPE_GROUPS = [
  { id: "transfers", label: "Transfers", types: matchingTypes((slug) => slug === "transfer" || slug.includes("blind") || slug === "override_transfer" || slug === "account_transfer") },
  { id: "market", label: "Market", types: matchingTypes((slug) => /limit_order|fill_order|call_order|bid_collateral|execute_bid/.test(slug)) },
  { id: "accounts", label: "Accounts", types: matchingTypes((slug) => slug.startsWith("account_")) },
  { id: "assets", label: "Assets", types: matchingTypes((slug) => slug.startsWith("asset_")) },
  { id: "governance", label: "Governance", types: matchingTypes((slug) => /^(witness_|committee_|proposal_|worker_)/.test(slug)) },
  { id: "defi", label: "DeFi", types: matchingTypes((slug) => /^(liquidity_pool_|credit_|samet_|ticket_|htlc_)/.test(slug)) },
]

const COMMON_TYPES = [0, 1, 2, 4, 5, 63, 72]

function selectedTypes(value: string): number[] {
  if (!value) return []
  if (value.startsWith("g:")) return TYPE_GROUPS.find((group) => group.id === value.slice(2))?.types ?? []
  const type = Number(value)
  return Number.isInteger(type) ? [type] : []
}

export default function Transactions() {
  const { t } = useI18n()
  useTitle("Transactions")
  const [params, setParams] = useSearchParams()
  const { page, pageSize, setPage, setPageSize } = useUrlPaging(PAGE_SIZE, { windowed: true })
  const view = params.get("view") === "ops" ? "ops" : "tx"
  const op = params.get("op") || ""
  const types = selectedTypes(op)
  const kind = view === "ops" ? parseOpKind(params.get("kind")) : "all"
  const query = useQuery(
    () => (view === "ops" ? fetchLatestOperations(pageSize, page, types, kind) : fetchLatestTransactions(pageSize, page, types)),
    [view, page, pageSize, op, kind],
  )

  function setView(next: string) {
    const copy = new URLSearchParams(params)
    copy.set("view", next === "ops" ? "ops" : "tx")
    copy.set("page", "1")
    setParams(copy)
  }

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Transactions" }]} />
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mb-1 text-2xl font-semibold text-ink">{t("Transactions")}</h1>
        <CopyLinkButton iconOnly />
      </div>
      <p className="mb-4 text-sm text-muted">
        {t("Signed transactions are grouped by transaction id. The operations view includes virtual operations such as order fills.")}
      </p>
      <Panel>
        <Tabs value={view} onValueChange={setView}>
          <TabsList className="px-2">
            <TabsTrigger value="tx">{t("Transactions")}</TabsTrigger>
            <TabsTrigger value="ops">{t("All operations")}</TabsTrigger>
          </TabsList>
          <TabsContent value={view} className="pt-0">
            <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
              <label className="flex items-center gap-2 text-sm">
                <span className="text-muted">{t("Operation type")}</span>
                <select
                  value={op}
                  aria-label={t("Operation type")}
                  onChange={(event) => {
                    const copy = new URLSearchParams(params)
                    if (event.target.value) copy.set("op", event.target.value)
                    else copy.delete("op")
                    copy.set("page", "1")
                    setParams(copy)
                  }}
                  className="h-9 rounded-lg border border-line bg-card px-2 text-sm text-ink"
                >
                  <option value="">{t("All types")}</option>
                  <optgroup label={t("Categories")}>
                    {TYPE_GROUPS.map((group) => <option key={group.id} value={`g:${group.id}`}>{t(group.label)}</option>)}
                  </optgroup>
                  <optgroup label={t("Common types")}>
                    {COMMON_TYPES.map((type) => <option key={type} value={String(type)}>{opLabel(type)}</option>)}
                  </optgroup>
                </select>
              </label>
              {view === "ops" ? (
                <OpKindToggle
                  value={kind}
                  onChange={(next) => {
                    const copy = new URLSearchParams(params)
                    if (next === "all") copy.delete("kind")
                    else copy.set("kind", next)
                    copy.set("page", "1")
                    setParams(copy)
                  }}
                />
              ) : null}
            </div>
            {query.data?.source === "node" ? <NodeScanNotice page={query.data} view={view} /> : null}
            {query.loading && !query.data ? <LoadingBlock /> : null}
            {query.error ? <div className="p-4"><ErrorBox message={query.error} onRetry={query.reload} /></div> : null}
            {query.data ? <OpTable rows={query.data.rows} groupByTx={view === "ops"} /> : null}
            {query.data || page > 1 ? (
              <Pagination
                page={page}
                pageSize={pageSize}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
                total={query.data ? (query.data.hasNext === false ? (page - 1) * pageSize + (query.data.groupCount ?? 0) : query.data.total) : null}
                totalIsLowerBound={query.data?.hasNext === false ? false : Boolean(query.data && (query.data.relation === "gte" || query.data.approx))}
                hasNext={query.data ? (query.data.hasNext ?? (query.data.rows.length === pageSize && (query.data.total > page * pageSize || query.data.relation === "gte" || Boolean(query.data.approx)))) : false}
                maxPage={query.data?.source === "node" ? undefined : esWindowMaxPage(pageSize)}
                windowRows={esWindowMaxPage(pageSize) * pageSize}
                unit={
                  !query.data
                    ? undefined
                    : query.data.source === "node"
                      ? `${t("Scanned blocks")} ${formatInt(query.data.scan?.toBlock ?? 0)} – ${formatInt(query.data.scan?.fromBlock ?? 0)}`
                      : `${view === "ops" ? t("operations") : t("transactions")} · ${t("last 3 days")}`
                }
                summary={
                  query.data?.source !== "node" && query.data?.approx
                    ? `≈${formatInt(query.data.total)} ${view === "ops" ? t("operations") : t("transactions")} · ${t("last 3 days")}`
                    : undefined
                }
              />
            ) : null}
          </TabsContent>
        </Tabs>
      </Panel>
    </div>
  )
}

/** Shown when the operation index was unavailable and the list was read from recent blocks on the node. */
function NodeScanNotice({ page, view }: { page: OpPage; view: "tx" | "ops" }) {
  const { t } = useI18n()
  const why = page.fallback === "no-index" ? t("This network has no operation index.") : t("The operation index is not responding.")
  const scan = page.scan
  return (
    <div className="border-b border-line bg-amber-50 px-4 py-2.5 text-xs text-amber-900" role="status" data-node-scan-notice="">
      <span className="font-medium">{why}</span>{" "}
      {view === "ops"
        ? t("Showing recent operations read from the newest blocks on the node instead.")
        : t("Showing recent transactions read from the newest blocks on the node instead.")}{" "}
      {t("Transaction ids are computed from the node.")}{" "}
      {scan ? t("Scanned {n} blocks, from {from} back to {to}.", { n: formatInt(scan.blocks), from: formatInt(scan.fromBlock), to: formatInt(scan.toBlock) }) : ""}
      {scan?.limited ? ` ${t("The scan stopped at its block limit, so older entries are not listed.")}` : ""}
    </div>
  )
}
