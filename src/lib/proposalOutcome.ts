/**
 * What happened to a proposal after it left the chain.
 *
 * A proposal object (1.10.x) is removed when it executes, when the proposer deletes it
 * (proposal_delete, op 24), or when it expires unexecuted. The chain keeps no record of
 * which one happened, so this rebuilds it from the operation index:
 * - executed early: the final proposal_update (op 23) runs the proposed operations in the
 *   same transaction; they are indexed as virtual operations with that transaction id.
 * - executed at expiration: proposals with a review period (all committee proposals) run in
 *   the first block at or after the expiration time; their operations are virtual and carry
 *   no transaction id.
 * - failed: the chain tried to execute it and stored fail_reason.
 */
import type { ApprovalEvent } from "./approvals.ts"
import { esSearch, monthIndexes, objectIndex } from "./es.ts"
import { feePayerOf } from "./feePayer.ts"
import { parseChainTime } from "./format.ts"
import { parseChainJson } from "./json.ts"
import { networkHasEs } from "./network.ts"
import type { ProposalRow } from "./proposals.ts"

export type ProposalOutcomeKind =
  | "pending"
  | "failed-pending"
  | "failed"
  | "deleted"
  | "executed-early"
  | "executed-expiry"
  | "expired"
  | "removed"

export type ExecutedOp = { opId: string; type: number; blockNum: number; time: string; trxId: string; feePayer: string }

export type ProposalOutcome = {
  kind: ProposalOutcomeKind
  time?: string
  blockNum?: number
  trxId?: string
  /** Account that paid for the deciding proposal_update / proposal_delete. */
  by?: string
  /** Virtual operations the execution produced (de-duplicated, oldest first). */
  ops: ExecutedOp[]
}

/** Seconds after expiration in which the executing block is looked for (blocks are 3 s; allow missed slots). */
const EXPIRY_WINDOW_SEC = 60

type EsOp = {
  operation_type?: number
  operation_id_num?: number
  block_data?: { block_num?: number; block_time?: string; trx_id?: string }
  operation_history?: { fee_payer?: string }
}

export type OutcomeInput = {
  row: ProposalRow
  live: boolean
  events: ApprovalEvent[]
  /** Operation types inside the proposed transaction. */
  types: number[]
}

function toExecuted(src: EsOp): ExecutedOp {
  const num = Number(src.operation_id_num ?? 0)
  return {
    opId: num ? `1.11.${num}` : "",
    type: Number(src.operation_type ?? -1),
    blockNum: Number(src.block_data?.block_num ?? 0),
    time: src.block_data?.block_time ?? "",
    trxId: src.block_data?.trx_id ?? "",
    feePayer: src.operation_history?.fee_payer ?? "",
  }
}

function chainTime(ms: number) {
  return new Date(ms).toISOString().slice(0, 19)
}

async function searchVirtual(index: string, filter: unknown[]): Promise<ExecutedOp[]> {
  const data = await esSearch<EsOp>(index, {
    size: 1000,
    track_total_hits: false,
    sort: [{ operation_id_num: "asc" }],
    collapse: { field: "operation_id_num" },
    query: { bool: { filter: [{ term: { "operation_history.is_virtual": true } }, ...filter] } },
    _source: ["operation_type", "operation_id_num", "block_data", "operation_history.fee_payer"],
  })
  return (data.hits?.hits ?? []).map((hit) => toExecuted(hit._source ?? {}))
}

/** Outcomes for many proposals with at most two index queries. */
export async function fetchProposalOutcomes(inputs: OutcomeInput[]): Promise<Map<string, ProposalOutcome>> {
  const out = new Map<string, ProposalOutcome>()
  const now = Date.now()
  const needEarly: Array<{ id: string; input: OutcomeInput; candidates: ApprovalEvent[] }> = []
  const needExpiry: Array<{ id: string; input: OutcomeInput; exp: number }> = []

  for (const input of inputs) {
    const id = input.row.id
    if (!id) continue
    const exp = parseChainTime(input.row.expiration_time)
    const failed = Boolean(input.row.fail_reason)
    if (input.live) {
      out.set(id, { kind: failed ? "failed-pending" : "pending", ops: [] })
      continue
    }
    const del = input.events.find((event) => event.type === 24)
    if (del) {
      out.set(id, { kind: "deleted", time: del.time, blockNum: del.block, trxId: del.trxId, by: del.payer, ops: [] })
      continue
    }
    const candidates = input.events.filter(
      (event) => event.type === 23 && event.trxId && (!Number.isFinite(exp) || parseChainTime(event.time) <= exp),
    )
    if (candidates.length) needEarly.push({ id, input, candidates })
    if (Number.isFinite(exp) && exp <= now) needExpiry.push({ id, input, exp })
    out.set(id, { kind: failed ? "failed" : Number.isFinite(exp) && exp <= now ? "expired" : "removed", ops: [] })
  }
  if (!networkHasEs()) return out

  const types = (input: OutcomeInput) => [...new Set(input.types.filter((type) => type >= 0))]

  // 1) Executed by the final approval: virtual ops inside the proposal_update transaction.
  if (needEarly.length) {
    const trxIds = [...new Set(needEarly.flatMap((item) => item.candidates.map((event) => event.trxId!)))]
    const times = needEarly.flatMap((item) => item.candidates.map((event) => parseChainTime(event.time))).filter(Number.isFinite)
    const index = times.length ? monthIndexes(new Date(Math.min(...times)), new Date(Math.max(...times))) : monthIndexes(new Date(now), new Date(now))
    const allTypes = [...new Set(needEarly.flatMap((item) => types(item.input)))]
    const ops = await searchVirtual(index, [
      { terms: { "block_data.trx_id": trxIds } },
      ...(allTypes.length ? [{ terms: { operation_type: allTypes } }] : []),
    ]).catch(() => [] as ExecutedOp[])
    for (const item of needEarly) {
      const want = new Set(types(item.input))
      // Latest approval first: that is the one that completed the authority.
      for (const event of [...item.candidates].reverse()) {
        const hits = ops.filter((op) => op.trxId === event.trxId && (!want.size || want.has(op.type)))
        if (!hits.length) continue
        out.set(item.id, { kind: "executed-early", time: event.time, blockNum: event.block ?? hits[0]!.blockNum, trxId: event.trxId, by: event.payer, ops: hits })
        break
      }
    }
  }

  // 2) Executed at expiration: virtual ops without a transaction, in the first blocks after expiration.
  const pending = needExpiry.filter((item) => out.get(item.id)?.kind !== "executed-early")
  if (pending.length) {
    const lo = Math.min(...pending.map((item) => item.exp))
    const hi = Math.max(...pending.map((item) => item.exp)) + EXPIRY_WINDOW_SEC * 1000
    const index = monthIndexes(new Date(lo), new Date(hi))
    const should = pending.map((item) => ({
      bool: {
        filter: [
          { range: { "block_data.block_time": { gte: chainTime(item.exp), lte: chainTime(item.exp + EXPIRY_WINDOW_SEC * 1000) } } },
          ...(types(item.input).length ? [{ terms: { operation_type: types(item.input) } }] : []),
        ],
      },
    }))
    const ops = await searchVirtual(index, [{ bool: { should, minimum_should_match: 1 } }]).catch(() => [] as ExecutedOp[])
    const subjects = await loadProposalSubjects(pending.map((item) => item.input)).catch(() => new Map<string, Set<string>>())
    for (const item of pending) {
      const want = new Set(types(item.input))
      const allowed = subjects.get(item.id)
      const inWindow = ops.filter((op) => {
        const at = parseChainTime(op.time)
        if (op.trxId || at < item.exp || at > item.exp + EXPIRY_WINDOW_SEC * 1000 || (want.size && !want.has(op.type))) return false
        // Virtual operations without a transaction also include unrelated chain actions (expired orders, automatic
        // repayments, ...). Keep only operations recorded for an account that belongs to this proposal.
        if (!allowed || !allowed.size) return true
        return Boolean(op.feePayer) && allowed.has(op.feePayer)
      })
      if (!inWindow.length) continue
      // All operations of one execution land in the same block: take the first block in the window.
      const block = Math.min(...inWindow.map((op) => op.blockNum))
      const hits = inWindow.filter((op) => op.blockNum === block)
      out.set(item.id, { kind: "executed-expiry", time: hits[0]!.time, blockNum: block, ops: hits })
    }
  }
  return out
}

export async function fetchProposalOutcome(input: OutcomeInput): Promise<ProposalOutcome> {
  const id = input.row.id ?? ""
  const map = await fetchProposalOutcomes([input])
  return map.get(id) ?? { kind: input.live ? "pending" : "removed", ops: [] }
}


type ProposalSubjectSource = {
  id?: string
  proposer?: string
  required_active_approvals?: string[]
  required_owner_approvals?: string[]
  proposed_transaction?: { operations?: unknown }
}

function proposedOperations(value: unknown): Array<[number, Record<string, unknown>]> {
  let parsed: unknown = value
  if (typeof value === "string") {
    try {
      parsed = parseChainJson(value)
    } catch {
      return []
    }
  }
  if (!Array.isArray(parsed)) return []
  return parsed.filter((op): op is [number, Record<string, unknown>] => Array.isArray(op) && typeof op[0] === "number" && Boolean(op[1]) && typeof op[1] === "object")
}

/**
 * Accounts a proposal's executed operations can be recorded for: the fee payer of each proposed operation, the
 * accounts whose approval the proposal required, and the proposer.
 */
async function loadProposalSubjects(inputs: OutcomeInput[]): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>()
  const sources = new Map<string, ProposalSubjectSource>()
  const missing: string[] = []
  for (const input of inputs) {
    const row = input.row as ProposalSubjectSource
    if (!row.id) continue
    sources.set(row.id, row)
    if (row.proposed_transaction?.operations == null) missing.push(row.id)
  }
  if (missing.length) {
    const data = await esSearch<ProposalSubjectSource>(proposalIndexName(), {
      size: Math.min(missing.length, 1000),
      query: { terms: { id: missing } },
      _source: ["id", "proposer", "required_active_approvals", "required_owner_approvals", "proposed_transaction.operations"],
    })
    for (const hit of data.hits?.hits ?? []) {
      const src = hit._source
      if (src?.id) sources.set(src.id, { ...sources.get(src.id), ...src })
    }
  }
  for (const [id, src] of sources) {
    const set = new Set<string>()
    for (const [type, body] of proposedOperations(src.proposed_transaction?.operations)) {
      const payer = feePayerOf(type, body)
      if (payer) set.add(payer)
    }
    for (const account of [...(src.required_active_approvals ?? []), ...(src.required_owner_approvals ?? [])]) {
      if (typeof account === "string" && account) set.add(account)
    }
    if (src.proposer) set.add(src.proposer)
    out.set(id, set)
  }
  return out
}

/* ---------------------------------------------------------------- reverse link: executed op → proposal */

type ProposalHit = { id?: string; expiration_time?: string }

/**
 * Proposal ids behind operations that a proposal executed.
 * Ops without a transaction id ran at a proposal's expiration: match the proposal that
 * expired just before the block and contains that op type. Ops with a transaction id ran
 * in a proposal_update: match its `proposal` field.
 */
export async function findExecutingProposals(refs: Array<{ opId: string; type: number; time: string; trxId: string }>): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (!networkHasEs() || !refs.length) return out
  const atExpiry = refs.filter((ref) => !ref.trxId && Number.isFinite(parseChainTime(ref.time)))
  const inUpdate = refs.filter((ref) => ref.trxId)
  const jobs: Promise<void>[] = []
  if (atExpiry.length) {
    const should = atExpiry.map((ref) => {
      const at = parseChainTime(ref.time)
      return {
        bool: {
          filter: [
            { term: { "proposed_transaction.operations_object.which": ref.type } },
            { range: { expiration_time: { gte: chainTime(at - EXPIRY_WINDOW_SEC * 1000), lte: chainTime(at) } } },
          ],
        },
      }
    })
    jobs.push(
      esSearch<ProposalHit>(proposalIndexName(), {
        size: 200,
        query: { bool: { should, minimum_should_match: 1 } },
        _source: ["id", "expiration_time", "proposed_transaction.operations_object.which"],
      })
        .then((data) => {
          const hits = (data.hits?.hits ?? []).map((hit) => hit._source as ProposalHit & { proposed_transaction?: { operations_object?: { which?: number }[] } })
          for (const ref of atExpiry) {
            const at = parseChainTime(ref.time)
            const match = hits
              .filter((hit) => {
                const exp = parseChainTime(hit.expiration_time)
                const kinds = (hit.proposed_transaction?.operations_object ?? []).map((op) => op.which)
                return exp <= at && exp >= at - EXPIRY_WINDOW_SEC * 1000 && kinds.includes(ref.type)
              })
              .sort((a, b) => parseChainTime(b.expiration_time) - parseChainTime(a.expiration_time))[0]
            if (match?.id) out.set(ref.opId, match.id)
          }
        })
        .catch(() => undefined),
    )
  }
  if (inUpdate.length) {
    const times = inUpdate.map((ref) => parseChainTime(ref.time)).filter(Number.isFinite)
    const index = times.length ? monthIndexes(new Date(Math.min(...times)), new Date(Math.max(...times))) : monthIndexes(new Date(), new Date())
    jobs.push(
      esSearch<{ block_data?: { trx_id?: string }; operation_history?: { op_object?: { proposal?: string } } }>(index, {
        size: 200,
        query: { bool: { filter: [{ term: { operation_type: 23 } }, { terms: { "block_data.trx_id": inUpdate.map((ref) => ref.trxId) } }] } },
        _source: ["block_data.trx_id", "operation_history.op_object.proposal"],
      })
        .then((data) => {
          const byTrx = new Map<string, string>()
          for (const hit of data.hits?.hits ?? []) {
            const trx = hit._source?.block_data?.trx_id
            const proposal = hit._source?.operation_history?.op_object?.proposal
            if (trx && proposal) byTrx.set(trx, proposal)
          }
          for (const ref of inUpdate) {
            const id = byTrx.get(ref.trxId)
            if (id) out.set(ref.opId, id)
          }
        })
        .catch(() => undefined),
    )
  }
  await Promise.all(jobs)
  return out
}

function proposalIndexName() {
  return objectIndex("proposal")
}
