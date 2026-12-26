import { CopyLinkButton } from "../components/PageTools.tsx"
import { Link, useSearchParams } from "react-router-dom"
import { FormatTime, TimeAgo } from "../components/Now.tsx"
import { Crumbs, ErrorBox, LoadingBlock, Panel } from "../components/widgets.tsx"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { formatInt } from "../lib/format.ts"
import { useI18n } from "../lib/i18n.tsx"
import { networkHasEs } from "../lib/network.ts"
import { fetchProposals, PROPOSAL_PAGE_SIZE, type ProposalFilter, type ProposalTab } from "../lib/proposals.ts"
import { opLabel, OPERATIONS } from "../lib/ops.ts"
import { linkClass } from "../lib/utils.ts"
import { AccountList, ApprovalProgress, ProposalStatus, ProposalTypes } from "./proposalWidgets.tsx"
import { TableScroll } from "../components/ui/table-scroll.tsx"
import { Pagination, useUrlPaging } from "../components/Pagination.tsx"

const COLUMNS = ["ID", "Proposer", "Operations", "Required approvals", "Approval progress", "Created", "Expires", "Status"]

export default function Proposals() {
  const { t } = useI18n()
  useTitle("Proposals")
  const [search, setSearch] = useSearchParams()
  const tab: ProposalTab = search.get("tab") === "all" ? "all" : "open"
  const { page, pageSize, setPage, setPageSize } = useUrlPaging(PROPOSAL_PAGE_SIZE)
  const hasEs = networkHasEs()
  const committee = search.get("committee") === "1"
  const opRaw = search.get("op")
  const opType = opRaw != null && opRaw !== "" && Number.isInteger(Number(opRaw)) && Number(opRaw) >= 0 && Number(opRaw) < OPERATIONS.length ? Number(opRaw) : null
  const filter: ProposalFilter = { committee, opType }
  const query = useQuery(() => (hasEs ? fetchProposals(tab, page, pageSize, filter) : Promise.resolve(null)), [tab, page, pageSize, hasEs, committee, opType])
  const rows = query.data?.rows ?? []

  function setTab(next: ProposalTab) {
    const params = new URLSearchParams(search)
    params.set("tab", next)
    params.delete("page")
    setSearch(params, { replace: true })
  }

  function setFilter(key: "committee" | "op", value: string | null) {
    const params = new URLSearchParams(search)
    if (value) params.set(key, value)
    else params.delete(key)
    params.delete("page")
    setSearch(params, { replace: true })
  }


  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Proposals" }]} />
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-semibold">{t("Proposals")}</h1>
        <CopyLinkButton iconOnly />
      </div>
      <p className="mb-4 mt-1 max-w-3xl text-sm text-muted">
        {t(
          "Proposed transactions waiting for approvals. Data comes from the Elasticsearch proposal index; a proposal disappears from the chain once it is executed or expires.",
        )}
      </p>
      <p className="mb-4 max-w-3xl text-xs text-muted">
        {t("The in-progress list hides proposals that have already left the chain. The index can lag behind proposal updates and executions.")}
      </p>
      {hasEs ? null : (
        <ErrorBox message={t("This network has no public operation index. Blocks and accounts still load from the node.")} />
      )}
      {hasEs ? (
        <Panel>
          <div className="flex gap-1 overflow-x-auto border-b border-line px-2">
            {(["open", "all"] as const).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`shrink-0 border-b-2 px-3 py-2.5 text-sm font-medium ${tab === key ? "border-link text-link" : "border-transparent text-muted"}`}
              >
                {t(key === "open" ? "In progress" : "All")}
                {key === "open" && query.data?.open != null
                  ? ` (${formatInt(query.data.open)})`
                  : key === "all" && tab === "all" && query.data
                    ? ` (${formatInt(query.data.total)})`
                    : ""}
              </button>
            ))}
            <div className="flex flex-wrap items-center gap-2 px-2 py-2 sm:ms-auto" data-proposal-filters="">
              <button
                type="button"
                aria-pressed={committee}
                onClick={() => setFilter("committee", committee ? null : "1")}
                className={`h-8 rounded-md border px-2.5 text-xs font-medium ${committee ? "border-link bg-tint text-link" : "border-line text-ink"}`}
              >
                {t("Needs committee (1.2.0)")}
              </button>
              <select
                value={opType == null ? "" : String(opType)}
                onChange={(event) => setFilter("op", event.target.value || null)}
                className="h-8 max-w-full rounded-md border border-line bg-card px-2 text-xs text-ink"
                aria-label={t("Proposed operation type")}
              >
                <option value="">{t("Any proposed operation")}</option>
                {OPERATIONS.map((op, index) => (
                  <option key={op.slug} value={index}>{opLabel(index)}</option>
                ))}
              </select>
            </div>
          </div>
          {query.loading ? <LoadingBlock /> : null}
          {query.error ? (
            <div className="p-4">
              <ErrorBox message={query.error} onRetry={query.reload} />
            </div>
          ) : null}
          {query.data && !rows.length && !query.loading ? (
            <p className="px-4 py-8 text-center text-sm text-muted">{committee || opType != null ? t("No proposals match these filters.") : t("No proposals in this tab.")}</p>
          ) : null}
          {rows.length && !query.loading ? (
            <>
              <TableScroll>
                <table className="w-full min-w-[720px] text-start text-sm">
                  <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
                    <tr>
                      {COLUMNS.map((label) => (
                        <th key={label} className="px-4 py-2.5 font-medium">
                          {t(label)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {rows.map((row) => (
                      <tr key={row.id} className="hover:bg-row">
                        <td className="px-4 py-3">
                          <Link to={`/proposal/${row.id}`} className={`${linkClass} font-mono text-xs`}>
                            {row.id}
                          </Link>
                        </td>
                        <td className="px-4 py-3">
                          <AccountList ids={row.proposer ? [row.proposer] : []} />
                        </td>
                        <td className="px-4 py-3">
                          <ProposalTypes
                            types={(row.proposed_transaction?.operations_object ?? []).map((op) => op.which ?? -1)}
                          />
                        </td>
                        <td className="px-4 py-3">
                          <AccountList
                            ids={[...(row.required_active_approvals ?? []), ...(row.required_owner_approvals ?? [])]}
                          />
                        </td>
                        <td className="px-4 py-3"><ApprovalProgress summary={row.approval} compact /></td>
                        <td className="px-4 py-3 text-xs text-muted">
                          {row.block_time ? <TimeAgo time={row.block_time} /> : "—"}
                          {row.block_number ? (
                            <div>
                              <Link to={`/block/${row.block_number}`} className={linkClass}>
                                #{formatInt(row.block_number)}
                              </Link>
                            </div>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 text-xs text-muted"><FormatTime time={row.expiration_time} /></td>
                        <td className="px-4 py-3">
                          <ProposalStatus row={row} live={row.live} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            </>
          ) : null}
          {query.data && (query.data.total > PROPOSAL_PAGE_SIZE || pageSize !== PROPOSAL_PAGE_SIZE || page > 1) ? (
            <Pagination
              page={page}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              total={query.data.total}
              totalIsLowerBound={query.data.relation === "gte"}
              unit={t("proposals")}
            />
          ) : null}
        </Panel>
      ) : null}
    </div>
  )
}
