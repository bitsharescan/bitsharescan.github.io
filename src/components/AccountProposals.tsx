import { Pagination, useLocalPaging } from "./Pagination.tsx"
import { Link } from "react-router-dom"
import { AccountLink, Empty, ErrorBox, LoadingBlock, OpSummary } from "./widgets.tsx"
import { FormatTime } from "./Now.tsx"
import { AccountList, ProposalTypes } from "../pages/proposalWidgets.tsx"
import { useQuery } from "../hooks/useQuery.ts"
import { useI18n } from "../lib/i18n.tsx"
import { formatInt } from "../lib/format.ts"
import { shortKey } from "../lib/approvals.ts"
import {
  fetchAccountProposedTransactions,
  type AccountProposedTx,
  type ProposalRow,
} from "../lib/proposals.ts"
import { linkClass } from "../lib/utils.ts"
import { TableScroll } from "./ui/table-scroll.tsx"

const ACCOUNT_PROPOSAL_PAGE_SIZE = 25

const COLUMNS = ["Proposal", "Operations", "Required vs available approvals", "Expires", "Status"]

function ApprovalLine({
  label,
  required,
  available,
}: {
  label: string
  required?: string[]
  available?: string[]
}) {
  const { t } = useI18n()
  const need = required ?? []
  const have = new Set(available ?? [])
  if (!need.length && !have.size) return null
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wide text-muted">
        {t(label)} {t("{available} / {required}", { available: formatInt(have.size), required: formatInt(need.length) })}
      </div>
      {need.length ? (
        <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-1">
          {need.map((id) => (
            <span key={id} className="inline-flex items-center gap-1">
              <AccountLink id={id} />
              <span className={`text-[11px] ${have.has(id) ? "text-emerald-700" : "text-amber-800"}`}>
                {t(have.has(id) ? "Approved" : "Not yet approved")}
              </span>
            </span>
          ))}
        </div>
      ) : (
        <AccountList ids={[...have]} />
      )}
    </div>
  )
}

function KeyApprovals({ keys }: { keys?: string[] }) {
  const { t } = useI18n()
  if (!keys?.length) return null
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wide text-muted">{t("Key approvals")} ({formatInt(keys.length)})</div>
      <div className="mt-0.5 flex flex-wrap gap-x-2 gap-y-1 font-mono text-[11px] text-muted">
        {keys.map((key) => (
          <span key={key} title={key}>{shortKey(key, 6)}</span>
        ))}
      </div>
    </div>
  )
}

function ApprovalsCell({ row }: { row: ProposalRow }) {
  const hasActive = (row.required_active_approvals?.length ?? 0) + (row.available_active_approvals?.length ?? 0) > 0
  const hasOwner = (row.required_owner_approvals?.length ?? 0) + (row.available_owner_approvals?.length ?? 0) > 0
  const hasKeys = (row.available_key_approvals?.length ?? 0) > 0
  if (!hasActive && !hasOwner && !hasKeys) return <span className="text-muted">—</span>
  return (
    <div className="flex min-w-[12rem] flex-col gap-2">
      {hasActive ? (
        <ApprovalLine label="Active approvals" required={row.required_active_approvals} available={row.available_active_approvals} />
      ) : null}
      {hasOwner ? (
        <ApprovalLine label="Owner approvals" required={row.required_owner_approvals} available={row.available_owner_approvals} />
      ) : null}
      {hasKeys ? <KeyApprovals keys={row.available_key_approvals} /> : null}
    </div>
  )
}

function StatusBadge({ item }: { item: AccountProposedTx }) {
  const { t } = useI18n()
  if (item.status === "approved") {
    const roles = item.approvedAs.map((role) => t(role === "key" ? "Key" : role === "owner" ? "Owner" : "Active")).join(", ")
    return (
      <span
        className="inline-block rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-800"
        title={roles ? t("Already approved by this account") + ` (${roles})` : undefined}
        data-proposal-account-status="approved"
      >
        {t("Already approved by this account")}
      </span>
    )
  }
  return (
    <span className="inline-block rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-800" data-proposal-account-status="pending">
      {t("Waiting for this account")}
    </span>
  )
}

function OperationsCell({ item }: { item: AccountProposedTx }) {
  const { t } = useI18n()
  const preview = item.ops[0]
  const extra = item.ops.length - 1
  return (
    <div className="min-w-[12rem]">
      <ProposalTypes types={item.ops.map((op) => op.type)} />
      {preview ? (
        <div className="mt-1 text-xs text-ink">
          <OpSummary op={preview} />
          {extra > 0 ? <div className="mt-0.5 text-muted">{t("{n} more operations", { n: formatInt(extra) })}</div> : null}
        </div>
      ) : (
        <span className="text-xs text-muted">—</span>
      )}
    </div>
  )
}

/** Proposed transactions from get_proposed_transactions that still need this account's approval. */
export function AccountProposals({
  accountId,
  keys,
}: {
  accountId: string
  keys?: string[]
}) {
  const { t } = useI18n()
  const { page, pageSize, setPage, setPageSize } = useLocalPaging(ACCOUNT_PROPOSAL_PAGE_SIZE)
  const query = useQuery(() => fetchAccountProposedTransactions(accountId, keys), [accountId, (keys ?? []).join(",")])
  const rows = query.data ?? []
  const pages = Math.max(1, Math.ceil(rows.length / pageSize))
  const current = Math.min(page, pages)
  const shown = rows.slice((current - 1) * pageSize, current * pageSize)
  const waiting = rows.filter((row) => row.status === "pending").length

  return (
    <div data-account-proposals="">
      <div className="border-b border-line px-4 py-3">
        <h3 className="text-sm font-semibold text-ink">{t("Proposals waiting for approval")}</h3>
        <p className="mt-1 text-xs text-muted">
          {t("Proposed transactions that require this account's approval, loaded live from the node (get_proposed_transactions).")}
          {rows.length ? ` ${t("{n} proposals", { n: formatInt(rows.length) })}${waiting !== rows.length ? ` · ${t("{n} still waiting", { n: formatInt(waiting) })}` : ""}` : ""}
        </p>
      </div>
      {query.loading && !query.data ? <LoadingBlock lines={4} /> : null}
      {query.error ? (
        <div className="p-4">
          <ErrorBox message={query.error} onRetry={query.reload} />
        </div>
      ) : null}
      {query.data && !rows.length && !query.loading ? (
        <Empty
          title="No proposals waiting for this account's approval."
          body="The node has no proposed transactions that currently require a signature from this account."
        />
      ) : null}
      {shown.length && !query.loading ? (
        <>
          <TableScroll>
            <table className="w-full min-w-[720px] text-start text-sm">
              <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
                <tr>
                  {COLUMNS.map((label) => (
                    <th key={label} className="px-4 py-2.5 font-medium">{t(label)}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {shown.map((item) => {
                  const id = item.row.id ?? ""
                  return (
                    <tr key={id} className="hover:bg-row" data-proposal-id={id}>
                      <td className="px-4 py-3 align-top">
                        <Link to={`/proposal/${id}`} className={`${linkClass} font-mono text-xs`}>{id}</Link>
                        {item.row.proposer ? (
                          <div className="mt-1 text-xs text-muted">
                            {t("Proposer")} <AccountLink id={item.row.proposer} />
                          </div>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 align-top">
                        <OperationsCell item={item} />
                      </td>
                      <td className="px-4 py-3 align-top">
                        <ApprovalsCell row={item.row} />
                      </td>
                      <td className="px-4 py-3 align-top text-xs text-muted">
                        {item.row.expiration_time ? <FormatTime time={item.row.expiration_time} /> : "—"}
                        {item.row.review_period_time ? (
                          <div className="mt-1">
                            {t("Review period")} · <FormatTime time={item.row.review_period_time} />
                          </div>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 align-top">
                        <StatusBadge item={item} />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </TableScroll>
        </>
      ) : null}
      {rows.length > Math.min(ACCOUNT_PROPOSAL_PAGE_SIZE, 10) || page > 1 ? (
        <Pagination
          page={current}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          total={rows.length}
          unit={t("proposals")}
        />
      ) : null}
    </div>
  )
}
