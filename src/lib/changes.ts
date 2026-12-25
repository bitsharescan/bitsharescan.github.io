/**
 * Change histories rebuilt from the operation index: chain parameters (op 31), asset options
 * (ops 11, 12, 13, 48), account votes and authorities (op 6) and witness signing keys (op 21).
 * Each operation carries the complete new value, so a change is the difference from the previous
 * operation of the same kind.
 */
import { resolveAccounts, resolveAssets } from "./directory.ts"
import { diffAuthority, diffMaps, diffSets, flatten, flattenChainParameters, type AuthorityDiff, type AuthorityLike, type FlatDiff, type FlatValue } from "./diff.ts"
import { allOpIndexes, esSearch, MAX_RESULT_WINDOW } from "./es.ts"
import type { EsResponse } from "./es.ts"
import { parseChainJson } from "./json.ts"
import { db } from "./node.ts"

type RawSource = {
  account_history?: { operation_id?: string }
  operation_history?: { op?: string; trx_in_block?: number; op_in_trx?: number }
  operation_type?: number
  operation_id_num?: number | string
  block_data?: { block_num?: number; block_time?: string; trx_id?: string }
}

export type RawOp = {
  opId: string
  opNum: number
  type: number
  time: string
  blockNum: number
  trxId: string
  body: Record<string, unknown>
}

const RAW_SOURCE = ["account_history.operation_id", "operation_history.op", "operation_type", "operation_id_num", "block_data"]

function toRaw(src: RawSource): RawOp {
  let body: Record<string, unknown> = {}
  try {
    const parsed = parseChainJson(src.operation_history?.op ?? "") as [number, Record<string, unknown>]
    body = parsed?.[1] ?? {}
  } catch {
    body = {}
  }
  const opNum = Number(src.operation_id_num ?? 0)
  return {
    opId: src.account_history?.operation_id || (opNum ? `1.11.${opNum}` : ""),
    opNum,
    type: Number(src.operation_type ?? -1),
    time: src.block_data?.block_time ?? "",
    blockNum: src.block_data?.block_num ?? 0,
    trxId: src.block_data?.trx_id ?? "",
    body,
  }
}

function rawRows(data: EsResponse<RawSource>): RawOp[] {
  return (data.hits?.hits ?? []).map((hit) => toRaw(hit._source ?? {}))
}

/** Every operation matching `filter`, oldest first, one row per operation. Stops at `cap` rows. */
async function fetchAllRaw(filter: unknown[], cap = 5000): Promise<{ rows: RawOp[]; capped: boolean }> {
  const PAGE = 500
  const rows: RawOp[] = []
  let after: unknown[] | null = null
  while (rows.length < cap) {
    const data: EsResponse<RawSource> = await esSearch<RawSource>(allOpIndexes(), {
      size: PAGE,
      track_total_hits: false,
      sort: [{ operation_id_num: "asc" }],
      query: { bool: { filter } },
      collapse: { field: "operation_id_num" },
      _source: RAW_SOURCE,
      ...(after ? { search_after: after } : {}),
    })
    const hits = data.hits?.hits ?? []
    rows.push(...rawRows(data))
    if (hits.length < PAGE) return { rows, capped: false }
    after = hits[hits.length - 1]?.sort ?? null
    if (!after) break
  }
  return { rows: rows.slice(0, cap), capped: true }
}

/** Exact hit count. Use only with a filter on account_history.account, which holds each operation once. */
async function accountHitCount(filter: unknown[]): Promise<number> {
  const data = await esSearch<never>(allOpIndexes(), { size: 0, track_total_hits: true, query: { bool: { filter } } })
  const total = data.hits?.total
  return typeof total === "number" ? total : Number(total?.value ?? 0)
}

const PAYER_ONCE = {
  script: {
    script: {
      source:
        "doc['operation_history.fee_payer.keyword'].size()!=0 && doc['account_history.account.keyword'].size()!=0 && doc['operation_history.fee_payer.keyword'].value==doc['account_history.account.keyword'].value",
    },
  },
}

export type OpRef = Pick<RawOp, "opId" | "time" | "blockNum" | "trxId" | "type">

function refOf(op: RawOp): OpRef {
  return { opId: op.opId, time: op.time, blockNum: op.blockNum, trxId: op.trxId, type: op.type }
}

/* ---------------------------------------------------------------- chain parameters (op 31) */

export type ParamChange = OpRef & { rows: FlatDiff[]; first: boolean }

export async function fetchChainParameterChanges(): Promise<{ changes: ParamChange[]; total: number }> {
  const { rows } = await fetchAllRaw([{ term: { operation_type: 31 } }], 2000)
  let prev: Map<string, FlatValue> | null = null
  const changes: ParamChange[] = []
  for (const op of rows) {
    const flat = flattenChainParameters(op.body.new_parameters)
    changes.push({ ...refOf(op), rows: diffMaps(prev, flat), first: prev == null })
    prev = flat
  }
  return { changes: changes.reverse(), total: rows.length }
}

/* ---------------------------------------------------------------- asset options (ops 11, 12, 13, 48) */

export const ASSET_CHANGE_TYPES = [11, 12, 13, 48] as const
export type AssetChangeType = (typeof ASSET_CHANGE_TYPES)[number]

export type AssetChange = OpRef & {
  issuer: string
  /** Op 11 and 12: option paths that changed. */
  rows: FlatDiff[]
  /** Op 13: feed producers added and removed. Op 48: new issuer in `added`. */
  added: string[]
  removed: string[]
  /** No earlier version in the index: `rows` lists the values as set. */
  first: boolean
  /** The earlier version is the asset_create operation. */
  sinceCreate: boolean
}

const LIST_KEYS = new Set([
  "whitelist_authorities",
  "blacklist_authorities",
  "whitelist_markets",
  "blacklist_markets",
  "extensions.whitelist_market_fee_sharing",
])

/** Asset or bitasset options flattened; id lists become one `key#id` path per member so additions and removals show singly. */
export function flattenAssetOptions(options: unknown): Map<string, FlatValue> {
  const out = new Map<string, FlatValue>()
  const walk = (value: unknown, prefix: string) => {
    if (Array.isArray(value) && LIST_KEYS.has(prefix)) {
      for (const item of value) out.set(`${prefix}#${String(item)}`, true)
      return
    }
    if (prefix === "core_exchange_rate" && value && typeof value === "object") {
      const price = value as { base?: { amount?: unknown; asset_id?: string }; quote?: { amount?: unknown; asset_id?: string } }
      out.set(prefix, JSON.stringify(price))
      return
    }
    if (value && typeof value === "object" && !Array.isArray(value)) {
      for (const [key, inner] of Object.entries(value as Record<string, unknown>)) walk(inner, prefix ? `${prefix}.${key}` : key)
      return
    }
    flatten(value, prefix, out)
  }
  walk(options, "")
  return out
}

function assetFilter(assetId: string, types: readonly number[]): unknown[] {
  return [
    { terms: { operation_type: [...types] } },
    { term: { "operation_history.op_object.asset_to_update": assetId } },
  ]
}

async function previousOfType(assetId: string, type: number, beforeNum: number): Promise<RawOp | null> {
  const data = await esSearch<RawSource>(allOpIndexes(), {
    size: 1,
    track_total_hits: false,
    sort: [{ operation_id_num: "desc" }],
    query: { bool: { filter: [...assetFilter(assetId, [type]), { range: { operation_id_num: { lt: beforeNum } } }] } },
    _source: RAW_SOURCE,
  })
  return rawRows(data)[0] ?? null
}

async function assetCreateOp(assetId: string): Promise<RawOp | null> {
  const data = await esSearch<RawSource>(allOpIndexes(), {
    size: 1,
    track_total_hits: false,
    query: { bool: { filter: [{ term: { operation_type: 10 } }, { term: { "operation_history.operation_result_object.data_string.keyword": assetId } }] } },
    _source: RAW_SOURCE,
  })
  return rawRows(data)[0] ?? null
}

/** The version that `op` replaced: options for 11/12, producer list for 13, issuer for 48. */
function versionOf(op: RawOp): unknown {
  if (op.type === 10) return op.body
  if (op.type === 11 || op.type === 12) return op.body.new_options
  if (op.type === 13) return op.body.new_feed_producers
  if (op.type === 48) return op.body.new_issuer
  return null
}

function createVersion(create: RawOp, type: number, assetId: string): unknown {
  if (type === 11) {
    // asset_create refers to the asset being created as 1.3.1 in its core exchange rate.
    const options = JSON.parse(JSON.stringify(create.body.common_options ?? {})) as { core_exchange_rate?: { base?: { asset_id?: string }; quote?: { asset_id?: string } } }
    for (const side of [options.core_exchange_rate?.base, options.core_exchange_rate?.quote]) {
      if (side && side.asset_id === "1.3.1") side.asset_id = assetId
    }
    return options
  }
  if (type === 12) return create.body.bitasset_opts
  if (type === 13) return []
  if (type === 48) return create.body.issuer
  return null
}

function buildAssetChange(op: RawOp, prev: unknown, hasPrev: boolean, sinceCreate: boolean): AssetChange {
  const base: AssetChange = { ...refOf(op), issuer: String(op.body.issuer ?? ""), rows: [], added: [], removed: [], first: !hasPrev, sinceCreate }
  if (op.type === 11 || op.type === 12) {
    base.rows = diffMaps(hasPrev ? flattenAssetOptions(prev) : null, flattenAssetOptions(op.body.new_options))
    const ext = op.body.extensions as Record<string, unknown> | undefined
    if (op.type === 11 && ext && typeof ext === "object" && !Array.isArray(ext) && ext.new_precision != null) {
      base.rows.push({ path: "new_precision", kind: "changed", after: Number(ext.new_precision) })
    }
  } else if (op.type === 13) {
    const after = (op.body.new_feed_producers as string[] | undefined) ?? []
    if (hasPrev) {
      const diff = diffSets(prev as string[], after)
      base.added = diff.added
      base.removed = diff.removed
    } else {
      base.added = after
    }
  } else if (op.type === 48) {
    base.added = [String(op.body.new_issuer ?? "")].filter(Boolean)
    if (hasPrev && typeof prev === "string" && prev) base.removed = [prev]
    else if (!hasPrev && base.issuer) base.removed = [base.issuer]
  }
  return base
}

export type AssetChangePage = { rows: AssetChange[]; total: number; counts: Record<AssetChangeType, number> }

export async function fetchAssetChanges(assetId: string, types: readonly AssetChangeType[], page: number, pageSize = 20): Promise<AssetChangePage> {
  const from = Math.min((page - 1) * pageSize, MAX_RESULT_WINDOW - pageSize)
  const [data, countData] = await Promise.all([
    esSearch<RawSource>(allOpIndexes(), {
      from,
      size: pageSize,
      track_total_hits: false,
      sort: [{ operation_id_num: "desc" }],
      query: { bool: { filter: assetFilter(assetId, types) } },
      collapse: { field: "operation_id_num" },
      _source: RAW_SOURCE,
    }),
    esSearch<never>(allOpIndexes(), {
      size: 0,
      track_total_hits: false,
      // One document per (operation, account): counting the fee payer's copy gives exact operation counts.
      query: { bool: { filter: [...assetFilter(assetId, ASSET_CHANGE_TYPES), PAYER_ONCE] } },
      aggs: { t: { terms: { field: "operation_type", size: 8 } } },
    }),
  ])
  const counts = { 11: 0, 12: 0, 13: 0, 48: 0 } as Record<AssetChangeType, number>
  for (const bucket of ((countData.aggregations as unknown as { t?: { buckets?: Array<{ key: number; doc_count?: number }> } } | undefined)?.t?.buckets ?? [])) {
    if ((ASSET_CHANGE_TYPES as readonly number[]).includes(bucket.key)) counts[bucket.key as AssetChangeType] = Number(bucket.doc_count ?? 0)
  }
  const ops = rawRows(data)
  // Previous version for each row: the next older row of the same type on this page, else one lookup per type.
  const oldest = new Map<number, RawOp>()
  for (const op of ops) oldest.set(op.type, op)
  const before = new Map<number, RawOp | null>()
  await Promise.all([...oldest.entries()].map(async ([type, op]) => {
    before.set(type, await previousOfType(assetId, type, op.opNum))
  }))
  const needCreate = [...before.values()].some((value) => value == null)
  const create = needCreate ? await assetCreateOp(assetId).catch(() => null) : null
  const rows = ops.map((op, index) => {
    const olderSame = ops.slice(index + 1).find((other) => other.type === op.type) ?? before.get(op.type) ?? null
    if (olderSame) return buildAssetChange(op, versionOf(olderSame), true, false)
    if (create) return buildAssetChange(op, createVersion(create, op.type, assetId), true, true)
    return buildAssetChange(op, null, false, false)
  })
  const ids = rows.flatMap((row) => [row.issuer, ...row.added, ...row.removed, ...row.rows.flatMap((diff) => (diff.path.includes("#") ? [diff.path.split("#")[1]] : []))])
  const assetIds = rows.flatMap((row) => row.rows.flatMap((diff) => [diff.before, diff.after].filter((value): value is string => typeof value === "string" && /^1\.3\.\d+$/.test(value))))
  await Promise.all([resolveAccounts(ids.filter((id) => /^1\.2\./.test(id))), resolveAssets([...ids.filter((id) => /^1\.3\./.test(id)), ...assetIds])]).catch(() => undefined)
  const total = types.reduce((sum, type) => sum + (counts[type] ?? 0), 0)
  return { rows, total, counts }
}

/* ---------------------------------------------------------------- account updates (op 6) */

export type AccountChange = OpRef & {
  votesAdded: string[]
  votesRemoved: string[]
  proxy?: { before?: string; after?: string }
  numWitness?: { before?: number; after?: number }
  numCommittee?: { before?: number; after?: number }
  memoKey?: { before?: string; after?: string }
  owner?: AuthorityDiff | null
  active?: AuthorityDiff | null
  /** Special authorities or other extensions set by this update. */
  extensions: string[]
  /** The first version in the index: lists the votes and authorities as set. */
  first: boolean
  /** The update repeated the values already in force. */
  noop: boolean
}

type AccountOptions = { voting_account?: string; votes?: string[]; num_witness?: number; num_committee?: number; memo_key?: string }

export async function fetchAccountChanges(accountId: string): Promise<{ changes: AccountChange[]; total: number; capped: boolean; inHistory: number; fromCreate: boolean }> {
  const ownFilter = [{ term: { operation_type: 6 } }, { term: { "operation_history.op_object.account": accountId } }]
  const [own, create, inHistory] = await Promise.all([
    fetchAllRaw(ownFilter, 3000),
    esSearch<RawSource>(allOpIndexes(), {
      size: 1,
      track_total_hits: false,
      query: { bool: { filter: [{ term: { operation_type: 5 } }, { term: { "operation_history.operation_result_object.data_string.keyword": accountId } }] } },
      _source: RAW_SOURCE,
    }).then(rawRows).then((rows) => rows[0] ?? null).catch(() => null),
    accountHitCount([{ term: { operation_type: 6 } }, { term: { "account_history.account": accountId } }]).catch(() => 0),
  ])
  let options: AccountOptions | null = create ? ((create.body.options as AccountOptions | undefined) ?? null) : null
  let owner: AuthorityLike | null = create ? ((create.body.owner as AuthorityLike | undefined) ?? null) : null
  let active: AuthorityLike | null = create ? ((create.body.active as AuthorityLike | undefined) ?? null) : null
  const changes: AccountChange[] = []
  for (const op of own.rows) {
    const change: AccountChange = { ...refOf(op), votesAdded: [], votesRemoved: [], extensions: [], first: false, noop: false }
    const next = op.body.new_options as AccountOptions | undefined
    if (next) {
      change.first = options == null
      const votes = diffSets(options?.votes ?? [], next.votes ?? [])
      change.votesAdded = votes.added
      change.votesRemoved = votes.removed
      if ((options?.voting_account ?? null) !== (next.voting_account ?? null)) change.proxy = { before: options?.voting_account, after: next.voting_account }
      if ((options?.num_witness ?? null) !== (next.num_witness ?? null)) change.numWitness = { before: options?.num_witness, after: next.num_witness }
      if ((options?.num_committee ?? null) !== (next.num_committee ?? null)) change.numCommittee = { before: options?.num_committee, after: next.num_committee }
      if ((options?.memo_key ?? null) !== (next.memo_key ?? null)) change.memoKey = { before: options?.memo_key, after: next.memo_key }
      options = next
    }
    if (op.body.owner) {
      change.owner = diffAuthority(owner, op.body.owner as AuthorityLike)
      owner = op.body.owner as AuthorityLike
    }
    if (op.body.active) {
      change.active = diffAuthority(active, op.body.active as AuthorityLike)
      active = op.body.active as AuthorityLike
    }
    const ext = op.body.extensions
    if (ext && typeof ext === "object" && !Array.isArray(ext)) change.extensions = Object.keys(ext as Record<string, unknown>)
    change.noop = !change.votesAdded.length && !change.votesRemoved.length && !change.proxy && !change.numWitness && !change.numCommittee && !change.memoKey && !change.owner && !change.active && !change.extensions.length
    changes.push(change)
  }
  const accounts = changes.flatMap((change) => [
    change.proxy?.before,
    change.proxy?.after,
    ...[change.owner, change.active].flatMap((auth) => [...(auth?.added ?? []), ...(auth?.removed ?? []), ...(auth?.reweighted ?? [])].filter((entry) => entry.kind === "account").map((entry) => entry.id)),
  ])
  await resolveAccounts(accounts).catch(() => undefined)
  return { changes: changes.reverse(), total: own.rows.length, capped: own.capped, inHistory, fromCreate: create != null }
}

/* ---------------------------------------------------------------- witness keys (op 21) */

export type WitnessKeyChange = OpRef & {
  witness: string
  account: string
  key?: { before?: string; after: string }
  url?: { before?: string; after: string }
}

type WitnessVersion = { key?: string; url?: string }

function applyWitnessOp(op: RawOp, prev: WitnessVersion | undefined, witness: string): { change: WitnessKeyChange | null; next: WitnessVersion } {
  if (op.type === 20) {
    return { change: null, next: { key: String(op.body.block_signing_key ?? ""), url: String(op.body.url ?? "") } }
  }
  const next: WitnessVersion = { ...(prev ?? {}) }
  const change: WitnessKeyChange = { ...refOf(op), witness, account: String(op.body.witness_account ?? "") }
  // Only values that differ from the version in force; a repeated value is not a change.
  if (typeof op.body.new_signing_key === "string") {
    if (op.body.new_signing_key !== prev?.key) change.key = { before: prev?.key, after: op.body.new_signing_key }
    next.key = op.body.new_signing_key
  }
  if (typeof op.body.new_url === "string") {
    if (op.body.new_url !== (prev?.url ?? "")) change.url = { before: prev?.url, after: op.body.new_url }
    next.url = op.body.new_url
  }
  return { change, next }
}

/** All signing-key and URL changes of one witness, newest first. */
export async function fetchWitnessKeyHistory(witnessId: string): Promise<WitnessKeyChange[]> {
  const [updates, create] = await Promise.all([
    fetchAllRaw([{ term: { operation_type: 21 } }, { term: { "operation_history.op_object.witness.keyword": witnessId } }], 3000),
    esSearch<RawSource>(allOpIndexes(), {
      size: 1,
      track_total_hits: false,
      query: { bool: { filter: [{ term: { operation_type: 20 } }, { term: { "operation_history.operation_result_object.data_string.keyword": witnessId } }] } },
      _source: RAW_SOURCE,
    }).then(rawRows).catch((): RawOp[] => []),
  ])
  let version: WitnessVersion | undefined = create[0] ? applyWitnessOp(create[0], undefined, witnessId).next : undefined
  const out: WitnessKeyChange[] = []
  for (const op of updates.rows) {
    const { change, next } = applyWitnessOp(op, version, witnessId)
    version = next
    if (change) out.push(change)
  }
  await resolveAccounts(out.map((row) => row.account)).catch(() => undefined)
  return out.reverse()
}

/** Signing-key changes of every witness in the last `days` days, newest first, with the key each replaced. */
export async function fetchRecentWitnessKeyChanges(days = 365): Promise<WitnessKeyChange[]> {
  const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 19)
  const { rows } = await fetchAllRaw([
    { term: { operation_type: 21 } },
    { exists: { field: "operation_history.op_object.new_signing_key" } },
    { range: { "block_data.block_time": { gte: since } } },
  ], 3000)
  const witnesses = [...new Set(rows.map((op) => String(op.body.witness ?? "")).filter(Boolean))]
  // The key in force when the window opened: the newest earlier key change, else the key the witness was created with.
  const earlier = new Map<string, WitnessVersion>()
  if (witnesses.length) {
    const data = await esSearch<never>(allOpIndexes(), {
      size: 0,
      track_total_hits: false,
      query: { bool: { filter: [
        { term: { operation_type: 21 } },
        { exists: { field: "operation_history.op_object.new_signing_key" } },
        { terms: { "operation_history.op_object.witness.keyword": witnesses } },
        { range: { "block_data.block_time": { lt: since } } },
      ] } },
      aggs: { w: { terms: { field: "operation_history.op_object.witness.keyword", size: witnesses.length }, aggs: { last: { top_hits: { size: 1, sort: [{ operation_id_num: "desc" }], _source: RAW_SOURCE } } } } },
    })
    type Bucket = { key: string; last?: { hits?: { hits?: Array<{ _source?: RawSource }> } } }
    for (const bucket of ((data.aggregations as unknown as { w?: { buckets?: Bucket[] } } | undefined)?.w?.buckets ?? [])) {
      const src = bucket.last?.hits?.hits?.[0]?._source
      if (src) earlier.set(bucket.key, { key: String(toRaw(src).body.new_signing_key ?? "") })
    }
    const missing = witnesses.filter((id) => !earlier.has(id))
    if (missing.length) {
      const creates = await esSearch<RawSource>(allOpIndexes(), {
        size: missing.length,
        track_total_hits: false,
        query: { bool: { filter: [{ term: { operation_type: 20 } }, { terms: { "operation_history.operation_result_object.data_string.keyword": missing } }] } },
        _source: [...RAW_SOURCE, "operation_history.operation_result_object.data_string"],
      })
      for (const hit of creates.hits?.hits ?? []) {
        const src = hit._source as RawSource & { operation_history?: { operation_result_object?: { data_string?: string } } }
        const id = src?.operation_history?.operation_result_object?.data_string
        if (id) earlier.set(id, { key: String(toRaw(src).body.block_signing_key ?? "") })
      }
    }
  }
  const out: WitnessKeyChange[] = []
  const state = new Map(earlier)
  for (const op of rows) {
    const witness = String(op.body.witness ?? "")
    const { change, next } = applyWitnessOp(op, state.get(witness), witness)
    state.set(witness, next)
    if (change) out.push(change)
  }
  await resolveAccounts(out.map((row) => row.account)).catch(() => undefined)
  return out.reverse()
}

/* ---------------------------------------------------------------- node lookups */

export type ControlledAccount = {
  id: string
  name: string
  owner?: { weight: number; threshold: number }
  active?: { weight: number; threshold: number }
}

type NodeAccount = { id: string; name: string; owner?: AuthorityLike; active?: AuthorityLike }

/** Accounts whose owner or active authority lists `accountId` (get_account_references), with its weight there. */
export async function fetchControlledAccounts(accountId: string): Promise<ControlledAccount[]> {
  const ids = (await db<string[]>("get_account_references", [accountId])) ?? []
  const accounts: NodeAccount[] = []
  for (let index = 0; index < ids.length; index += 50) {
    const chunk = await db<Array<NodeAccount | null>>("get_accounts", [ids.slice(index, index + 50)])
    accounts.push(...(chunk ?? []).filter((row): row is NodeAccount => !!row?.id))
  }
  const weightIn = (auth: AuthorityLike | undefined) => {
    const entry = (auth?.account_auths ?? []).find(([id]) => id === accountId)
    return entry ? { weight: entry[1], threshold: Number(auth?.weight_threshold ?? 0) } : undefined
  }
  return accounts
    .map((row) => ({ id: row.id, name: row.name, owner: weightIn(row.owner), active: weightIn(row.active) }))
    .filter((row) => row.id !== accountId)
    .sort((a, b) => a.name.localeCompare(b.name))
}

export type IssuedAsset = {
  id: string
  symbol: string
  precision: number
  kind: "UIA" | "SmartCoin" | "Prediction"
  supply: string | number | null
  maxSupply: string | number
}

/** Assets issued by an account (get_assets_by_issuer), with current supply. */
export async function fetchIssuedAssets(accountId: string): Promise<{ rows: IssuedAsset[]; capped: boolean }> {
  type NodeAsset = { id: string; symbol: string; precision: number; bitasset_data_id?: string; dynamic_asset_data_id?: string; options?: { max_supply?: string | number } }
  const assets: NodeAsset[] = []
  let start = "1.3.0"
  const PAGE = 100
  let capped = false
  for (let round = 0; round < 30; round += 1) {
    const batch = (await db<NodeAsset[]>("get_assets_by_issuer", [accountId, start, PAGE])) ?? []
    const fresh = batch.filter((row) => !assets.some((have) => have.id === row.id))
    assets.push(...fresh)
    if (batch.length < PAGE || !fresh.length) break
    const last = batch[batch.length - 1]?.id ?? ""
    start = `1.3.${Number(last.split(".")[2] ?? 0) + 1}`
    if (round === 29) capped = true
  }
  const dynIds = assets.map((row) => row.dynamic_asset_data_id).filter((id): id is string => !!id)
  const bitIds = assets.map((row) => row.bitasset_data_id).filter((id): id is string => !!id)
  const supply = new Map<string, string | number>()
  const prediction = new Set<string>()
  for (let index = 0; index < dynIds.length; index += 100) {
    for (const row of (await db<Array<{ id: string; current_supply?: string | number } | null>>("get_objects", [dynIds.slice(index, index + 100)])) ?? []) {
      if (row?.id && row.current_supply != null) supply.set(row.id, row.current_supply)
    }
  }
  for (let index = 0; index < bitIds.length; index += 100) {
    for (const row of (await db<Array<{ id: string; is_prediction_market?: boolean } | null>>("get_objects", [bitIds.slice(index, index + 100)])) ?? []) {
      if (row?.id && row.is_prediction_market) prediction.add(row.id)
    }
  }
  await resolveAssets(assets.map((row) => row.id)).catch(() => undefined)
  return {
    capped,
    rows: assets.map((row) => ({
      id: row.id,
      symbol: row.symbol,
      precision: row.precision,
      kind: row.bitasset_data_id ? (prediction.has(row.bitasset_data_id) ? "Prediction" : "SmartCoin") : "UIA",
      supply: row.dynamic_asset_data_id ? supply.get(row.dynamic_asset_data_id) ?? null : null,
      maxSupply: row.options?.max_supply ?? 0,
    })),
  }
}

export type WitnessScheduleData = {
  order: Array<{ id: string; account: string }>
  current: string
  headBlock: number
  /** Block number each witness produced in the current schedule round, keyed by witness id. */
  produced: Record<string, number>
}

/**
 * Blocks produced so far in the schedule round that is in force at `headBlock`.
 * The chain reshuffles when head_block_num % active_witnesses == 0, after that block is applied,
 * so the round in force covers the blocks after the previous multiple of the witness count.
 * When the head itself is such a multiple, that block closed the round and the schedule has
 * already been reshuffled, so the finished round (the last n blocks) is shown instead.
 */
async function producedInCurrentRound(ids: string[], headBlock: number, current: string): Promise<Record<string, number>> {
  const produced: Record<string, number> = {}
  if (current && headBlock > 0) produced[current] = headBlock
  const n = ids.length
  if (!n || headBlock <= 0) return produced
  const intoRound = headBlock % n
  const from = Math.max(1, intoRound === 0 ? headBlock - n + 1 : headBlock - intoRound + 1)
  const nums: number[] = []
  for (let num = from; num <= headBlock; num++) nums.push(num)
  try {
    let pairs: Array<[number, { witness?: string } | null]> = []
    try {
      const raw = await db<Array<[number, { witness?: string } | null] | null>>("get_block_header_batch", [nums])
      if (!Array.isArray(raw)) throw new Error("get_block_header_batch returned a non-array")
      pairs = raw.filter((row): row is [number, { witness?: string } | null] => Array.isArray(row) && typeof row[0] === "number")
    } catch {
      pairs = await Promise.all(nums.map(async (num) => {
        const header = await db<{ witness?: string } | null>("get_block_header", [num]).catch(() => null)
        return [num, header] as [number, { witness?: string } | null]
      }))
    }
    const known = new Set(ids)
    for (const [num, header] of pairs) {
      const witness = header?.witness
      if (!witness || !known.has(witness)) continue
      const prev = produced[witness]
      if (prev == null || num > prev) produced[witness] = num
    }
  } catch {
    // Keep the head-block attribution if headers cannot be read.
  }
  return produced
}

/** Witness schedule object 2.12.0: this round's block production order. */
export async function fetchWitnessSchedule(previous?: WitnessScheduleData | null): Promise<WitnessScheduleData> {
  const [rows, dynamic] = await Promise.all([
    db<Array<{ current_shuffled_witnesses?: string[] } | null>>("get_objects", [["2.12.0"]]),
    db<Array<{ current_witness?: string; head_block_number?: number } | null>>("get_objects", [["2.1.0"]]),
  ])
  const ids = rows?.[0]?.current_shuffled_witnesses ?? []
  const current = dynamic?.[0]?.current_witness ?? ""
  const headBlock = Number(dynamic?.[0]?.head_block_number ?? 0)
  const sameOrder = !!previous && previous.order.length === ids.length && previous.order.every((row, index) => row.id === ids[index])
  if (sameOrder && previous && previous.headBlock === headBlock && previous.current === current) {
    return { order: previous.order, current, headBlock, produced: previous.produced }
  }
  const produced = await producedInCurrentRound(ids, headBlock, current)
  if (sameOrder && previous) return { order: previous.order, current, headBlock, produced }
  const witnesses = ids.length ? (await db<Array<{ id: string; witness_account?: string } | null>>("get_objects", [ids])) ?? [] : []
  const accountOf = new Map(witnesses.filter((row): row is { id: string; witness_account?: string } => !!row?.id).map((row) => [row.id, row.witness_account ?? ""]))
  await resolveAccounts([...accountOf.values()]).catch(() => undefined)
  return { order: ids.map((id) => ({ id, account: accountOf.get(id) ?? "" })), current, headBlock, produced }
}

