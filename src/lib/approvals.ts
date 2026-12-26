import { resolveAccounts } from "./directory.ts"
import { allOpIndexes, esSearch, monthIndexes } from "./es.ts"
import { parseChainTime } from "./format.ts"
import { networkHasEs } from "./network.ts"
import { db } from "./node.ts"
import type { ProposalRow } from "./proposals.ts"

const MAX_AUTH_DEPTH = 10
const COMMITTEE = "1.2.0"
const WITNESS = "1.2.1"

export type Authority = {
  weight_threshold?: number
  account_auths?: unknown[]
  key_auths?: unknown[]
  address_auths?: unknown[]
}

export type AccountAuth = {
  id: string
  name?: string
  active?: Authority
  owner?: Authority
}

export type AuthMember = {
  kind: "account" | "key" | "address"
  id: string
  weight: number
  approved: boolean
  child?: AuthTree
}

export type AuthTree = {
  id: string
  role: "active" | "owner"
  threshold: number
  approvedWeight: number
  authorized: boolean
  voteWeighted: boolean
  members: AuthMember[]
}

export type ApprovalSet = {
  active: Set<string>
  owner: Set<string>
  keys: Set<string>
}

export type ApprovalEvent = {
  type: 22 | 23 | 24
  time?: string
  block?: number
  trxId?: string
  payer?: string
  activeAdd: string[]
  activeRemove: string[]
  ownerAdd: string[]
  ownerRemove: string[]
  keyAdd: string[]
  keyRemove: string[]
  opId?: number
}

export type ApprovalSummary = {
  roots: AuthTree[]
  authorized: boolean
  reconstructed: boolean
  available: ApprovalSet
  events: ApprovalEvent[]
}

type AccountRecord = AccountAuth & { active?: Authority; owner?: Authority }

const accountCache = new Map<string, AccountRecord | null>()

function pairs(value: unknown): Array<[string, number]> {
  if (!Array.isArray(value)) return []
  const out: Array<[string, number]> = []
  for (const row of value) {
    if (Array.isArray(row) && typeof row[0] === "string") out.push([row[0], Number(row[1] ?? 0)])
    else if (row && typeof row === "object" && typeof (row as { key_string?: unknown }).key_string === "string") {
      const item = row as { key_string: string; data_int?: number }
      out.push([item.key_string, Number(item.data_int ?? 0)])
    }
  }
  return out
}

async function getObjects<T>(ids: string[]): Promise<Array<T | null>> {
  const unique = [...new Set(ids.filter(Boolean))]
  const rows: Array<T | null> = []
  for (let i = 0; i < unique.length; i += 50) {
    const chunk = unique.slice(i, i + 50)
    const page = await db<Array<T | null>>("get_objects", [chunk])
    const byId = new Map<string, T>()
    for (const row of page ?? []) {
      const id = (row as { id?: string } | null)?.id
      if (id && row) byId.set(id, row)
    }
    for (const id of chunk) rows.push(byId.get(id) ?? null)
  }
  return rows
}

/** Load active/owner authorities, following nested account_auths, with an in-memory cache. */
export async function loadAuthorities(ids: Array<string | undefined | null>): Promise<Map<string, AccountRecord>> {
  const pending = [...new Set(ids.filter((id): id is string => !!id && /^1\.2\.\d+$/.test(id)))]
  const seen = new Set<string>()
  while (pending.length) {
    const batch = pending.filter((id) => !accountCache.has(id) && !seen.has(id))
    if (!batch.length) break
    let rows: Array<AccountRecord | null>
    try {
      rows = await getObjects<AccountRecord>(batch)
    } catch {
      break
    }
    batch.forEach((id) => seen.add(id))
    for (let i = 0; i < batch.length; i++) {
      const id = batch[i]!
      const row = rows[i]
      accountCache.set(id, row ?? null)
      if (!row) continue
      for (const role of [row.active, row.owner]) {
        for (const [account] of pairs(role?.account_auths)) {
          if (/^1\.2\.\d+$/.test(account) && !accountCache.has(account) && !seen.has(account)) pending.push(account)
        }
      }
    }
  }
  const map = new Map<string, AccountRecord>()
  for (const id of seen) {
    const row = accountCache.get(id)
    if (row) map.set(id, row)
  }
  return map
}

export function emptyApprovals(): ApprovalSet {
  return { active: new Set(), owner: new Set(), keys: new Set() }
}

export function approvalsFrom(row: ProposalRow | null | undefined): ApprovalSet {
  return {
    active: new Set(row?.available_active_approvals ?? []),
    owner: new Set(row?.available_owner_approvals ?? []),
    keys: new Set(row?.available_key_approvals ?? []),
  }
}

export function applyEvent(set: ApprovalSet, event: ApprovalEvent): void {
  event.activeAdd.forEach((id) => set.active.add(id))
  event.activeRemove.forEach((id) => set.active.delete(id))
  event.ownerAdd.forEach((id) => set.owner.add(id))
  event.ownerRemove.forEach((id) => set.owner.delete(id))
  event.keyAdd.forEach((id) => set.keys.add(id))
  event.keyRemove.forEach((id) => set.keys.delete(id))
}

export function replayApprovals(events: ApprovalEvent[]): ApprovalSet {
  const set = emptyApprovals()
  for (const event of events) applyEvent(set, event)
  return set
}

function sameSet(a: Set<string>, b: Set<string>) {
  if (a.size !== b.size) return false
  for (const value of a) if (!b.has(value)) return false
  return true
}

function memberApproved(
  kind: AuthMember["kind"],
  id: string,
  available: ApprovalSet,
  accounts: Map<string, AccountRecord>,
  depth: number,
  stack: Set<string>,
): boolean {
  if (kind === "key") return available.keys.has(id)
  if (kind === "address") return false
  if (available.active.has(id) || available.owner.has(id)) return true
  if (depth >= MAX_AUTH_DEPTH || stack.has(id)) return false
  const account = accounts.get(id)
  if (!account) return false
  const next = new Set(stack)
  next.add(id)
  return (
    authorityWeight(account.active, available, accounts, depth + 1, next).authorized ||
    authorityWeight(account.owner, available, accounts, depth + 1, next).authorized
  )
}

function authorityWeight(
  auth: Authority | undefined,
  available: ApprovalSet,
  accounts: Map<string, AccountRecord>,
  depth: number,
  stack: Set<string>,
): { approvedWeight: number; authorized: boolean; members: AuthMember[] } {
  if (!auth) return { approvedWeight: 0, authorized: false, members: [] }
  const threshold = Number(auth.weight_threshold ?? 0)
  const members: AuthMember[] = []
  let approvedWeight = 0
  const push = (kind: AuthMember["kind"], id: string, weight: number, child?: AuthTree) => {
    const approved = memberApproved(kind, id, available, accounts, depth, stack)
    if (approved) approvedWeight += weight
    members.push({ kind, id, weight, approved, child })
  }
  for (const [id, weight] of pairs(auth?.account_auths)) {
    let child: AuthTree | undefined
    if (!available.active.has(id) && !available.owner.has(id) && !stack.has(id) && depth < MAX_AUTH_DEPTH) {
      const account = accounts.get(id)
      if (account) {
        const next = new Set(stack)
        next.add(id)
        child = buildTree(id, "active", account.active, available, accounts, depth + 1, next)
      }
    }
    if (child && !child.members.some((member) => member.kind === "account" || member.approved)) child = undefined
    push("account", id, weight, child)
  }
  for (const [id, weight] of pairs(auth?.key_auths)) push("key", id, weight)
  for (const [id, weight] of pairs(auth?.address_auths)) push("address", id, weight)
  return { approvedWeight, authorized: approvedWeight >= threshold, members }
}

function buildTree(
  id: string,
  role: "active" | "owner",
  auth: Authority | undefined,
  available: ApprovalSet,
  accounts: Map<string, AccountRecord>,
  depth: number,
  stack: Set<string>,
): AuthTree {
  const { approvedWeight, authorized, members } = authorityWeight(auth, available, accounts, depth, stack)
  return {
    id,
    role,
    threshold: Number(auth?.weight_threshold ?? 0),
    approvedWeight,
    authorized: available.active.has(id) || available.owner.has(id) || authorized,
    voteWeighted: id === COMMITTEE || id === WITNESS,
    members,
  }
}

export function summarizeApprovals(
  row: ProposalRow,
  available: ApprovalSet,
  accounts: Map<string, AccountRecord>,
  events: ApprovalEvent[] = [],
  reconstructed = false,
): ApprovalSummary {
  const roots: AuthTree[] = []
  for (const id of row.required_active_approvals ?? []) {
    const account = accounts.get(id)
    roots.push(buildTree(id, "active", account?.active, available, accounts, 0, new Set([id])))
  }
  for (const id of row.required_owner_approvals ?? []) {
    const account = accounts.get(id)
    roots.push(buildTree(id, "owner", account?.owner, available, accounts, 0, new Set([id])))
  }
  return {
    roots,
    authorized: roots.length > 0 && roots.every((root) => root.authorized),
    reconstructed,
    available,
    events,
  }
}

export function listedApprovers(summary: ApprovalSummary): Array<{ kind: "account" | "key"; id: string }> {
  const out: Array<{ kind: "account" | "key"; id: string }> = []
  const seen = new Set<string>()
  const add = (kind: "account" | "key", id: string) => {
    const key = `${kind}:${id}`
    if (seen.has(key)) return
    seen.add(key)
    out.push({ kind, id })
  }
  summary.available.active.forEach((id) => add("account", id))
  summary.available.owner.forEach((id) => add("account", id))
  summary.available.keys.forEach((id) => add("key", id))
  return out
}

type EsOp = {
  operation_type?: number
  operation_id_num?: number
  block_data?: { block_num?: number; block_time?: string; trx_id?: string }
  operation_history?: {
    fee_payer?: string
    op_object?: {
      fee_paying_account?: string
      proposal?: string
      active_approvals_to_add?: string[]
      active_approvals_to_remove?: string[]
      owner_approvals_to_add?: string[]
      owner_approvals_to_remove?: string[]
      key_approvals_to_add?: string[]
      key_approvals_to_remove?: string[]
    }
    operation_result_object?: { which?: number; data_string?: string }
  }
}

function asEvent(src: EsOp): ApprovalEvent | null {
  const type = src.operation_type
  if (type !== 22 && type !== 23 && type !== 24) return null
  const op = src.operation_history?.op_object ?? {}
  return {
    type,
    time: src.block_data?.block_time,
    block: src.block_data?.block_num,
    trxId: src.block_data?.trx_id,
    payer: src.operation_history?.fee_payer ?? op.fee_paying_account,
    activeAdd: op.active_approvals_to_add ?? [],
    activeRemove: op.active_approvals_to_remove ?? [],
    ownerAdd: op.owner_approvals_to_add ?? [],
    ownerRemove: op.owner_approvals_to_remove ?? [],
    keyAdd: op.key_approvals_to_add ?? [],
    keyRemove: op.key_approvals_to_remove ?? [],
    opId: src.operation_id_num,
  }
}

function indexesFor(rows: ProposalRow[]): string {
  const starts = rows.map((row) => parseChainTime(row.block_time)).filter((value) => Number.isFinite(value))
  const ends = rows.map((row) => parseChainTime(row.expiration_time)).filter((value) => Number.isFinite(value))
  if (!starts.length) return allOpIndexes()
  const from = new Date(Math.min(...starts) - 2 * 86400000)
  const to = new Date(Math.max(Date.now(), ...ends, ...starts))
  return monthIndexes(from, to)
}

/** proposal_create / update / delete ops for one or more proposal ids, oldest first, de-duplicated. */
export async function fetchApprovalEvents(ids: string[], rows: ProposalRow[] = []): Promise<Map<string, ApprovalEvent[]>> {
  const out = new Map<string, ApprovalEvent[]>()
  const want = [...new Set(ids.filter((id) => /^1\.10\.\d+$/.test(id)))]
  if (!want.length || !networkHasEs()) return out
  const index = rows.length ? indexesFor(rows) : allOpIndexes()
  const data = await esSearch<EsOp>(index, {
    size: Math.min(200, Math.max(50, want.length * 8)),
    sort: [{ "block_data.block_time": "asc" }, { operation_id_num: "asc" }],
    query: {
      bool: {
        filter: [
          { terms: { operation_type: [22, 23, 24] } },
          {
            bool: {
              should: [
                { terms: { "operation_history.op_object.proposal.keyword": want } },
                { terms: { "operation_history.operation_result_object.data_string.keyword": want } },
              ],
              minimum_should_match: 1,
            },
          },
        ],
      },
    },
    _source: ["operation_type", "operation_id_num", "block_data", "operation_history.fee_payer", "operation_history.op_object", "operation_history.operation_result_object"],
  }).catch(() => null)
  const seen = new Set<string>()
  for (const hit of data?.hits?.hits ?? []) {
    const src = hit._source ?? {}
    const event = asEvent(src)
    if (!event) continue
    const proposal =
      src.operation_history?.op_object?.proposal ?? src.operation_history?.operation_result_object?.data_string ?? ""
    if (!want.includes(proposal)) continue
    const key = `${proposal}:${event.opId ?? event.trxId}:${event.type}:${event.activeAdd.join()}:${event.keyAdd.join()}`
    if (seen.has(key)) continue
    seen.add(key)
    const list = out.get(proposal) ?? []
    list.push(event)
    out.set(proposal, list)
  }
  return out
}

export async function attachApprovals<T extends ProposalRow>(rows: T[], liveById?: Map<string, ProposalRow | null>): Promise<Array<T & { live: boolean; approval: ApprovalSummary }>> {
  const merged = rows.map((row) => {
    const live = row.id ? liveById?.get(row.id) : undefined
    const liveFlag = liveById ? live != null : Boolean((row as T & { live?: boolean }).live)
    const obj: T = live ? { ...row, ...live, block_time: row.block_time, block_number: row.block_number, proposer: row.proposer ?? live.proposer } : row
    return { row: obj, live: liveFlag }
  })
  const ids = merged.map(({ row }) => row.id).filter((id): id is string => !!id)
  const eventsById = await fetchApprovalEvents(ids, merged.map(({ row }) => row)).catch(() => new Map<string, ApprovalEvent[]>())
  const required = merged.flatMap(({ row }) => [...(row.required_active_approvals ?? []), ...(row.required_owner_approvals ?? [])])
  const accounts = await loadAuthorities(required)
  const nested = [...accounts.values()].flatMap((account) => [
    account.id,
    ...pairs(account.active?.account_auths).map(([id]) => id),
    ...pairs(account.owner?.account_auths).map(([id]) => id),
  ])
  await resolveAccounts([
    ...required,
    ...nested,
    ...merged.flatMap(({ row }) => [
      row.proposer,
      ...(row.available_active_approvals ?? []),
      ...(row.available_owner_approvals ?? []),
    ]),
    ...[...eventsById.values()].flatMap((events) => events.flatMap((event) => [event.payer, ...event.activeAdd, ...event.activeRemove, ...event.ownerAdd, ...event.ownerRemove])),
  ])
  return merged.map(({ row, live }) => {
    const events = (row.id && eventsById.get(row.id)) || []
    const replayed = replayApprovals(events)
    const indexed = approvalsFrom(row)
    const reconstructed = !live && events.length > 0 && (!sameSet(indexed.keys, replayed.keys) || !sameSet(indexed.active, replayed.active) || !sameSet(indexed.owner, replayed.owner))
    const available = live ? indexed : events.length ? replayed : indexed
    return { ...row, live, approval: summarizeApprovals(row, available, accounts, events, reconstructed || (!live && Boolean(replayed.keys.size && !indexed.keys.size)) ) }
  })
}

export async function fetchLiveProposals(ids: string[]): Promise<Map<string, ProposalRow | null>> {
  const map = new Map<string, ProposalRow | null>()
  const want = [...new Set(ids.filter((id) => /^1\.10\.\d+$/.test(id)))]
  if (!want.length) return map
  const rows = await getObjects<ProposalRow>(want)
  for (let i = 0; i < want.length; i++) map.set(want[i]!, rows[i] ?? null)
  return map
}

export function shortKey(key: string, keep = 8): string {
  if (key.length <= keep * 2 + 1) return key
  return `${key.slice(0, keep)}…${key.slice(-keep)}`
}

export function isVoteWeighted(id?: string) {
  return id === COMMITTEE || id === WITNESS
}

/**
 * Nested authority tree of one account's owner or active authority, for display without any proposal approvals.
 * Follows account_auths recursively (depth-limited, cycle-safe).
 */
export async function loadAuthorityTree(accountId: string, role: "active" | "owner"): Promise<AuthTree | null> {
  if (!/^1\.2\.\d+$/.test(accountId)) return null
  const accounts = await loadAuthorities([accountId])
  const account = accounts.get(accountId)
  if (!account) return null
  const auth = role === "owner" ? account.owner : account.active
  return buildTree(accountId, role, auth, emptyApprovals(), accounts, 0, new Set([accountId]))
}
