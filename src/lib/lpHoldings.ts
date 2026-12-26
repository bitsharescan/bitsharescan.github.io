import { peekAsset, resolveAccounts, resolveAssets } from "./directory.ts"
import { esSearch, esTotal, objectIndex } from "./es.ts"
import { asBig } from "./format.ts"
import { networkHasEs } from "./network.ts"
import { db } from "./node.ts"
import type { Pool } from "./defi.ts"

/** A liquidity pool position held through the pool's share asset. Amounts are raw integers. */
export type HeldLpPosition = {
  pool: Pool
  shares: bigint
  supply: bigint
  /** shares / supply, 0..1, or null when the supply is unknown. */
  share: number | null
  redeemA: bigint
  redeemB: bigint
}

export type LpHolder = {
  owner: string
  shares: bigint
  share: number | null
  amountA: bigint
  amountB: bigint
}

export type LpHolders = {
  holders: number
  supply: bigint
  rows: LpHolder[]
}

/** get_account_balances returns asset amounts, not balance objects. */
type BalanceRow = { asset_id: string; amount: string | number }

async function poolsByShareAsset(ids: string[]): Promise<Map<string, Pool>> {
  const found = new Map<string, Pool>()
  for (let i = 0; i < ids.length; i += 50) {
    const part = await db<Array<Pool | null>>("get_liquidity_pools_by_share_asset", [ids.slice(i, i + 50), 50, false]).catch(() => [] as Array<Pool | null>)
    for (const row of part ?? []) if (row?.share_asset) found.set(row.share_asset, row)
  }
  return found
}

/** Current supply of each share asset, keyed by share asset id. */
async function shareSupplies(shareIds: string[]): Promise<Map<string, bigint>> {
  await resolveAssets(shareIds).catch(() => undefined)
  const dynOf = new Map<string, string>()
  for (const id of shareIds) {
    const dyn = peekAsset(id)?.dynamic_asset_data_id
    if (dyn) dynOf.set(id, dyn)
  }
  const dynIds = [...new Set(dynOf.values())]
  const supplyByDyn = new Map<string, bigint>()
  for (let i = 0; i < dynIds.length; i += 50) {
    const rows = await db<Array<{ id: string; current_supply?: string | number } | null>>("get_objects", [dynIds.slice(i, i + 50)]).catch(() => [])
    for (const row of rows ?? []) if (row?.id) supplyByDyn.set(row.id, asBig(row.current_supply ?? 0))
  }
  const out = new Map<string, bigint>()
  for (const [share, dyn] of dynOf) {
    const supply = supplyByDyn.get(dyn)
    if (supply != null) out.set(share, supply)
  }
  return out
}

function portion(total: string | number, shares: bigint, supply: bigint): bigint {
  if (supply <= 0n) return 0n
  return (asBig(total) * shares) / supply
}

function ratio(shares: bigint, supply: bigint): number | null {
  if (supply <= 0n) return null
  return Number((shares * 1_000_000n) / supply) / 1_000_000
}

/**
 * Pools in which the account holds LP share tokens (the share asset sits in the wallet).
 * A holder's claim is balance / share supply of each reserve, before the pool withdrawal fee.
 */
export async function fetchHeldLpPositions(accountId: string): Promise<HeldLpPosition[]> {
  const balances = (await db<BalanceRow[]>("get_account_balances", [accountId, []])) ?? []
  const held = balances.filter((row) => asBig(row.amount) > 0n)
  if (!held.length) return []
  const pools = await poolsByShareAsset(held.map((row) => row.asset_id))
  if (!pools.size) return []
  const shareIds = [...pools.keys()]
  const supplies = await shareSupplies(shareIds)
  await resolveAssets([...pools.values()].flatMap((pool) => [pool.asset_a, pool.asset_b])).catch(() => undefined)
  const out: HeldLpPosition[] = []
  for (const row of held) {
    const pool = pools.get(row.asset_id)
    if (!pool) continue
    const shares = asBig(row.amount)
    const supply = supplies.get(row.asset_id) ?? 0n
    out.push({
      pool,
      shares,
      supply,
      share: ratio(shares, supply),
      redeemA: portion(pool.balance_a, shares, supply),
      redeemB: portion(pool.balance_b, shares, supply),
    })
  }
  return out.sort((a, b) => (b.share ?? 0) - (a.share ?? 0))
}

/** Top holders of a pool's share asset from the Elasticsearch balance index. Null when the index is unavailable. */
export async function fetchLpHolders(pool: Pool, limit = 20): Promise<LpHolders | null> {
  if (!networkHasEs() || !pool.share_asset) return null
  const data = await esSearch<{ owner_?: string; balance?: string | number }>(objectIndex("balance"), {
    size: limit,
    track_total_hits: true,
    query: { bool: { filter: [{ term: { asset_type: pool.share_asset } }, { range: { balance: { gt: 0 } } }] } },
    sort: [{ balance: "desc" }],
    _source: ["owner_", "balance"],
  })
  const supplies = await shareSupplies([pool.share_asset])
  const supply = supplies.get(pool.share_asset) ?? 0n
  const rows: LpHolder[] = (data.hits?.hits ?? []).map((hit) => {
    const shares = asBig(hit._source?.balance ?? 0)
    return {
      owner: hit._source?.owner_ ?? "",
      shares,
      share: ratio(shares, supply),
      amountA: portion(pool.balance_a, shares, supply),
      amountB: portion(pool.balance_b, shares, supply),
    }
  })
  await resolveAccounts(rows.map((row) => row.owner)).catch(() => undefined)
  return { holders: esTotal(data).value, supply, rows }
}
