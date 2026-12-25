import { fetchCommittee, fetchWitnesses, type CommitteeRow, type WitnessRow } from "./chain.ts"
import { accountLabel, resolveAccounts } from "./directory.ts"
import { objectIndex, esSearch } from "./es.ts"
import { toFloat } from "./format.ts"
import { networkHasEs } from "./network.ts"
import { db } from "./node.ts"

const PROXY_TO_SELF = "1.2.5"
const TOP_VOTERS = 25
/** Cap on accounts fetched per vote from the account index (then filtered to active self-voters). */
const VOTER_FETCH_CAP = 2000
const VOTER_PAGE = 200

export type VoterStake = {
  id: string
  name: string
  /** Voting power attributed to this account (vp_active when available). */
  power: number
  proxy: string | null
  proxyName: string | null
}

export type TargetConcentration = {
  kind: "Witness" | "Committee"
  id: string
  account: string
  name: string
  voteId: string
  totalVotes: number
  active: boolean
  voters: VoterStake[]
  voterCount: number
  /** Share of chain total_votes held by the largest active (self-voting) voter (0–1). */
  topShare: number
  /**
   * Among accounts that list this vote but have set a voting proxy, the share of their
   * combined vp_active relative to chain total_votes. Those accounts' own votes are inactive on
   * chain; the figure shows how much stake sits behind a proxy rather than voting directly.
   */
  proxiedShare: number
}

export type VoteConcentration = {
  targets: TargetConcentration[]
  proxies: Array<{ id: string; name: string; power: number; targets: number }>
  note: string | null
}

export async function fetchVoteConcentration(): Promise<VoteConcentration> {
  const [witnesses, committee] = await Promise.all([fetchWitnesses(), fetchCommittee()])
  const activeWitnesses = witnesses.rows.filter((row) => row.active)
  const activeCommittee = committee.rows.filter((row) => row.active)
  const targets = [...activeWitnesses.map((row) => ({ kind: "Witness" as const, row })), ...activeCommittee.map((row) => ({ kind: "Committee" as const, row }))]

  if (!networkHasEs()) {
    return {
      targets: [],
      proxies: [],
      note: "Vote concentration needs the public account index (Elasticsearch).",
    }
  }

  const built: TargetConcentration[] = []
  /** Proxy id → unique voter id → power (so the same proxied account is not summed once per target). */
  const proxyVoters = new Map<string, Map<string, { power: number; name: string; targets: Set<string> }>>()

  for (const target of targets) {
    const voteId = target.row.voteId
    if (!voteId) continue
    const page = await votersFor(voteId)
    const accounts = page.rows.map((row) => row.id)
    await resolveAccounts(accounts)
    const stats = await loadVotingStats(accounts)
    const activeVoters: VoterStake[] = []
    let proxiedPower = 0
    for (const row of page.rows) {
      const st = stats.get(row.id)
      const power = st?.power ?? 0
      const proxy = st?.proxy && st.proxy !== PROXY_TO_SELF ? st.proxy : null
      if (proxy) {
        proxiedPower += power
        const byVoter = proxyVoters.get(proxy) ?? new Map()
        const prev = byVoter.get(row.id)
        if (prev) {
          prev.targets.add(target.row.id)
          if (power > prev.power) prev.power = power
        } else {
          byVoter.set(row.id, { power, name: accountLabel(row.id) || row.name, targets: new Set([target.row.id]) })
        }
        proxyVoters.set(proxy, byVoter)
        continue
      }
      // Only accounts that vote for themselves cast the votes listed in options.votes.
      activeVoters.push({
        id: row.id,
        name: accountLabel(row.id) || row.name,
        power,
        proxy: null,
        proxyName: null,
      })
    }
    activeVoters.sort((a, b) => b.power - a.power)
    const voters = activeVoters.slice(0, TOP_VOTERS)
    const totalVotes = toFloat(target.row.votes, 5)
    const denom = totalVotes > 0 ? totalVotes : 1
    const topShare = (voters[0]?.power ?? 0) / denom
    const proxiedShare = proxiedPower / denom
    built.push({
      kind: target.kind,
      id: target.row.id,
      account: target.row.account,
      name: target.row.name,
      voteId,
      totalVotes,
      active: true,
      voters,
      voterCount: page.total,
      topShare,
      proxiedShare,
    })
  }

  await resolveAccounts([...proxyVoters.keys()])
  const proxies = [...proxyVoters.entries()]
    .map(([id, voters]) => {
      let power = 0
      const targetsHit = new Set<string>()
      for (const row of voters.values()) {
        power += row.power
        for (const targetId of row.targets) targetsHit.add(targetId)
      }
      return { id, name: accountLabel(id), power, targets: targetsHit.size }
    })
    .sort((a, b) => b.power - a.power)
    .slice(0, 30)

  built.sort((a, b) => b.totalVotes - a.totalVotes)
  return {
    targets: built,
    proxies,
    note: "Top voters are self-voting accounts (voting_account is proxy-to-self) that list this vote, ranked by vp_active. Concentration uses each target's on-chain total_votes as the denominator. Accounts that set a proxy are excluded from the top-voter list because their own votes are inactive; their stake is summarized under Proxies. Full recursive proxy trees are not expanded.",
  }
}

/** Every account in the index that lists this vote (up to VOTER_FETCH_CAP), for later filtering by active proxy. */
async function votersFor(voteId: string): Promise<{ rows: Array<{ id: string; name: string }>; total: number }> {
  const rows: Array<{ id: string; name: string }> = []
  let after: unknown[] | null = null
  let total = 0
  for (;;) {
    const data: Awaited<ReturnType<typeof esSearch<{ id?: string; name?: string }>>> = await esSearch<{ id?: string; name?: string }>(objectIndex("account"), {
      size: VOTER_PAGE,
      track_total_hits: rows.length === 0,
      sort: [{ "id.keyword": "asc" }],
      query: { term: { "options.votes.keyword": voteId } },
      _source: ["id", "name"],
      ...(after ? { search_after: after } : {}),
    })
    if (rows.length === 0) {
      total = typeof data.hits?.total === "number" ? data.hits.total : data.hits?.total?.value ?? 0
    }
    const hits: NonNullable<NonNullable<typeof data.hits>["hits"]> = data.hits?.hits ?? []
    for (const hit of hits) {
      const id = hit._source?.id ?? hit._id ?? ""
      if (!id) continue
      rows.push({ id, name: hit._source?.name ?? "" })
    }
    if (hits.length < VOTER_PAGE || rows.length >= VOTER_FETCH_CAP) break
    after = hits[hits.length - 1]?.sort ?? null
    if (!after) break
  }
  return { rows, total: total || rows.length }
}

async function loadVotingStats(accountIds: string[]): Promise<Map<string, { power: number; proxy: string | null }>> {
  const out = new Map<string, { power: number; proxy: string | null }>()
  if (!accountIds.length) return out
  for (let i = 0; i < accountIds.length; i += 50) {
    const chunk = accountIds.slice(i, i + 50)
    const rows = await db<Array<[string, {
      account?: { id?: string; options?: { voting_account?: string } }
      statistics?: { vp_active?: string | number }
    } | null]>>("get_full_accounts", [chunk, false]).catch(() => null)
    if (rows) {
      for (const pair of rows) {
        const full = pair?.[1]
        const id = full?.account?.id
        if (!id) continue
        out.set(id, {
          power: toFloat(full.statistics?.vp_active ?? 0, 5),
          proxy: full.account?.options?.voting_account ?? null,
        })
      }
      continue
    }
    const objects = (await db<Array<{ id?: string; options?: { voting_account?: string } } | null>>("get_objects", [chunk])) ?? []
    for (const row of objects) {
      if (!row?.id) continue
      out.set(row.id, { power: 0, proxy: row.options?.voting_account ?? null })
    }
  }
  return out
}

export type { WitnessRow, CommitteeRow }
