import { attachApprovals, fetchLiveProposals, type ApprovalSummary } from "./approvals.ts"
import { resolveAccounts } from "./directory.ts"
import { esSearch, esSearchDeep, esTotal, objectIndex } from "./es.ts"
import { parseChainTime } from "./format.ts"
import { parseChainJson } from "./json.ts"
import { networkHasEs } from "./network.ts"
import { db } from "./node.ts"
import { fromSignedOp, hydrateOps, type OpView, type SignedOp } from "./ops.ts"
import { fetchProposalOutcome, fetchProposalOutcomes, type ProposalOutcome } from "./proposalOutcome.ts"

export const PROPOSAL_PAGE_SIZE = 25

export type ProposalTab = "open" | "all"

export type ProposalRow = {
  id?: string
  expiration_time?: string
  review_period_time?: string
  proposer?: string
  required_active_approvals?: string[]
  available_active_approvals?: string[]
  required_owner_approvals?: string[]
  available_owner_approvals?: string[]
  available_key_approvals?: string[]
  fail_reason?: string
  live?: boolean
  approval?: ApprovalSummary
  outcome?: ProposalOutcome
  block_time?: string
  block_number?: number
  proposed_transaction?: {
    operations?: unknown
    operations_object?: { which?: number }[]
  }
}

const LIST_FIELDS = [
  "id",
  "expiration_time",
  "review_period_time",
  "proposer",
  "required_active_approvals",
  "available_active_approvals",
  "required_owner_approvals",
  "available_owner_approvals",
  "available_key_approvals",
  "fail_reason",
  "block_time",
  "block_number",
  "proposed_transaction.operations_object.which",
]

function proposalIndex() {
  return objectIndex("proposal")
}

export type ProposalFilter = {
  /** Only proposals that need the committee account (1.2.0) to approve. */
  committee?: boolean
  /** Only proposals whose proposed transaction contains this operation type. */
  opType?: number | null
}

function tabQuery(tab: ProposalTab, filter: ProposalFilter = {}) {
  const clauses: Record<string, unknown>[] = []
  if (tab === "open") clauses.push({ range: { expiration_time: { gte: new Date().toISOString().slice(0, 19) } } })
  if (filter.committee) {
    clauses.push({
      bool: {
        should: [
          { term: { "required_active_approvals.keyword": "1.2.0" } },
          { term: { "required_owner_approvals.keyword": "1.2.0" } },
        ],
        minimum_should_match: 1,
      },
    })
  }
  if (filter.opType != null && Number.isInteger(filter.opType) && filter.opType >= 0) {
    clauses.push({ term: { "proposed_transaction.operations_object.which": filter.opType } })
  }
  if (!clauses.length) return { match_all: {} }
  return clauses.length === 1 ? clauses[0] : { bool: { filter: clauses } }
}

export function proposalOpen(row: ProposalRow | null | undefined): boolean {
  const at = parseChainTime(row?.expiration_time)
  return Number.isFinite(at) && at > Date.now()
}

export function approvalCount(row: ProposalRow): number {
  return (
    (row.available_active_approvals?.length ?? 0) +
    (row.available_owner_approvals?.length ?? 0) +
    (row.available_key_approvals?.length ?? 0)
  )
}

/** One page of proposals from the Elasticsearch object index, newest first. */
export async function fetchProposals(tab: ProposalTab, page: number, pageSize = PROPOSAL_PAGE_SIZE, filter: ProposalFilter = {}) {
  const body = {
    size: pageSize,
    track_total_hits: true,
    sort: [{ block_time: "desc" }, { "id.keyword": "desc" }],
    query: tabQuery(tab, filter),
    _source: LIST_FIELDS,
  }
  const [data, open] = await Promise.all([
    esSearchDeep<ProposalRow>(proposalIndex(), body, (page - 1) * pageSize),
    esSearch<ProposalRow>(proposalIndex(), {
      size: pageSize,
      track_total_hits: true,
      query: tabQuery("open"),
      _source: ["id"],
    }).catch(() => null),
  ])
  const indexed = (data.hits?.hits ?? []).map((hit) => hit._source ?? {})
  const openIds = (open?.hits?.hits ?? []).map((hit) => hit._source?.id).filter((id): id is string => !!id)
  const liveIds = [...new Set([...indexed.map((row) => row.id), ...openIds].filter((id): id is string => !!id))]
  const liveById = await fetchLiveProposals(liveIds).catch(() => new Map())
  let rows = await attachApprovals(indexed, liveById)
  const outcomes = await fetchProposalOutcomes(
    rows.map((row) => ({
      row,
      live: row.live,
      events: row.approval.events,
      types: (row.proposed_transaction?.operations_object ?? []).map((op) => Number(op.which ?? -1)),
    })),
  ).catch(() => null)
  if (outcomes) rows = rows.map((row) => ({ ...row, outcome: row.id ? outcomes.get(row.id) : undefined }))
  const total = esTotal(data)
  let totalValue = total.value
  let openCount = open ? esTotal(open).value : null
  if (open && openCount != null && openCount <= pageSize) {
    openCount = openIds.filter((id) => liveById.get(id) != null).length
  }
  if (tab === "open") {
    rows = rows.filter((row) => row.live)
    if (page === 1 && total.value <= pageSize) totalValue = rows.length
  }
  return { rows, total: totalValue, relation: total.relation, open: openCount }
}

function operationsOf(value: unknown): SignedOp[] {
  if (Array.isArray(value)) return value as SignedOp[]
  if (typeof value === "string") {
    try {
      const parsed = parseChainJson(value)
      return Array.isArray(parsed) ? (parsed as SignedOp[]) : []
    } catch {
      return []
    }
  }
  return []
}

export class ProposalNotFound extends Error {}

/** A proposal from the node when it still exists, merged over the indexed copy. */
export async function fetchProposal(id: string): Promise<{ obj: ProposalRow; live: boolean; ops: OpView[]; approval?: ApprovalSummary; outcome?: ProposalOutcome }> {
  if (!/^1\.10\.\d+$/.test(id)) throw new ProposalNotFound(id)
  const [live, indexed] = await Promise.all([
    db<Array<ProposalRow | null>>("get_objects", [[id]]).then((rows) => rows?.[0] ?? null).catch(() => null),
    networkHasEs()
      ? esSearch<ProposalRow>(proposalIndex(), {
          size: 1,
          query: { term: { "id.keyword": id } },
          _source: { excludes: ["proposed_transaction.operations_object"] },
        })
          .then((data) => data.hits?.hits?.[0]?._source ?? null)
          .catch(() => null)
      : Promise.resolve(null),
  ])
  if (!live && !indexed) throw new ProposalNotFound(id)
  const obj: ProposalRow = { ...(indexed ?? {}), ...(live ?? {}) }
  const ops = operationsOf(live?.proposed_transaction?.operations ?? indexed?.proposed_transaction?.operations).map(
    (op, index) => fromSignedOp(0, obj.expiration_time ?? "", "", 0, index, op),
  )
  await hydrateOps(ops)
  const [enriched] = await attachApprovals([{ ...obj, live: Boolean(live) }], new Map([[id, live]]))
  const outcome = await fetchProposalOutcome({
    row: obj,
    live: Boolean(live),
    events: enriched?.approval.events ?? [],
    types: ops.map((op) => op.type),
  }).catch(() => undefined)
  return { obj: enriched ?? obj, live: Boolean(live), ops, approval: enriched?.approval, outcome }
}

export type AccountProposalRole = "active" | "owner" | "key"

export type AccountProposalStatus = "pending" | "approved"

export type AccountProposedTx = {
  row: ProposalRow
  ops: OpView[]
  status: AccountProposalStatus
  approvedAs: AccountProposalRole[]
}

const ACCOUNT_PROPOSAL_HYDRATE_OPS = 80

function accountKeysOf(keys?: string[]): Set<string> {
  return new Set((keys ?? []).filter(Boolean))
}


/** Active, owner, and memo keys used to detect a key approval from this account. */
export function accountApprovalKeys(account?: {
  active?: { key_auths?: unknown }
  owner?: { key_auths?: unknown }
  options?: { memo_key?: string }
}): string[] {
  const out: string[] = []
  for (const list of [account?.active?.key_auths, account?.owner?.key_auths]) {
    if (!Array.isArray(list)) continue
    for (const row of list) {
      if (Array.isArray(row) && typeof row[0] === "string") out.push(row[0])
      else if (row && typeof row === "object" && typeof (row as { key_string?: unknown }).key_string === "string") {
        out.push((row as { key_string: string }).key_string)
      }
    }
  }
  if (account?.options?.memo_key) out.push(account.options.memo_key)
  return [...new Set(out)]
}

/** Whether this account has already approved a live proposal, and in which roles. */
export function proposalApprovalByAccount(row: ProposalRow, accountId: string, keys?: string[]): {
  status: AccountProposalStatus
  approvedAs: AccountProposalRole[]
} {
  const keySet = accountKeysOf(keys)
  const approvedAs: AccountProposalRole[] = []
  if (row.available_active_approvals?.includes(accountId)) approvedAs.push("active")
  if (row.available_owner_approvals?.includes(accountId)) approvedAs.push("owner")
  if (row.available_key_approvals?.some((key) => keySet.has(key))) approvedAs.push("key")
  return { status: approvedAs.length ? "approved" : "pending", approvedAs }
}

/**
 * Proposed transactions that currently require this account's approval.
 * Uses the node's get_proposed_transactions API (not the ES proposal index).
 */
async function resolveAccountId(account: string): Promise<string> {
  if (/^1\.2\.\d+$/.test(account)) return account
  const rows = await db<Array<{ id?: string } | null>>("get_accounts", [[account]])
  const id = rows?.[0]?.id
  return id && /^1\.2\.\d+$/.test(id) ? id : account
}

export async function fetchAccountProposedTransactions(account: string, keys?: string[]): Promise<AccountProposedTx[]> {
  const [rows, accountId] = await Promise.all([
    db<ProposalRow[]>("get_proposed_transactions", [account]).then((value) => value ?? []),
    resolveAccountId(account),
  ])
  const items = rows
    .filter((row) => typeof row?.id === "string" && /^1\.10\.\d+$/.test(row.id))
    .map((row) => {
      const ops = operationsOf(row.proposed_transaction?.operations).map((op, index) =>
        fromSignedOp(0, row.expiration_time ?? "", "", 0, index, op),
      )
      return { row: { ...row, live: true }, ops, ...proposalApprovalByAccount(row, accountId, keys) }
    })
  items.sort((a, b) => {
    const at = parseChainTime(a.row.expiration_time)
    const bt = parseChainTime(b.row.expiration_time)
    if (at !== bt) return (Number.isFinite(at) ? at : Infinity) - (Number.isFinite(bt) ? bt : Infinity)
    return (a.row.id ?? "").localeCompare(b.row.id ?? "", "en", { numeric: true })
  })
  const toHydrate: OpView[] = []
  for (const item of items) {
    if (toHydrate.length >= ACCOUNT_PROPOSAL_HYDRATE_OPS) break
    toHydrate.push(...item.ops.slice(0, ACCOUNT_PROPOSAL_HYDRATE_OPS - toHydrate.length))
  }
  await Promise.all([
    hydrateOps(toHydrate).catch(() => undefined),
    resolveAccounts(
      items.flatMap(({ row }) => [
        row.proposer,
        ...(row.required_active_approvals ?? []),
        ...(row.available_active_approvals ?? []),
        ...(row.required_owner_approvals ?? []),
        ...(row.available_owner_approvals ?? []),
      ]),
    ).catch(() => undefined),
  ])
  return items
}
