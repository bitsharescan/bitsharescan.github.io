import type { FullAccount } from "./chain.ts"
import { accountLabel, resolveAccounts, resolveAssets } from "./directory.ts"
import { asBig } from "./format.ts"
import { fetchDynamic } from "./chain.ts"
import { fetchHolders } from "./history.ts"
import { tagsForAccount } from "./labels.ts"
import { db } from "./node.ts"
import { inspectPublicKey } from "./offlineKeys.ts"
import { resolveAssetInput } from "./routeScan.ts"

export type BatchRow = {
  input: string
  kind: "account" | "key"
  ok: boolean
  error?: string
  id: string
  name: string
  ltm: boolean | null
  registrar: string
  registrarName: string
  proxy: string
  proxyName: string
  bts: string | number | null
  assetBalance: string | number | null
  totalOps: number | null
  keyAccounts?: string[]
}

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

export function splitBatchInput(text: string): string[] {
  return [...new Set(text.split(/[\s,;]+/).map((item) => item.trim()).filter(Boolean))].slice(0, 100)
}

async function fullAccounts(names: string[]): Promise<Map<string, FullAccount | null>> {
  const map = new Map<string, FullAccount | null>()
  const groups = chunks(names, 50)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(3, groups.length) }, async () => {
    while (next < groups.length) {
      const group = groups[next++]!
      let rows: Array<[string, FullAccount | null]> | null = null
      try {
        rows = await db<Array<[string, FullAccount | null]>>("get_full_accounts", [group, false])
      } catch {
        rows = await db<Array<[string, FullAccount | null]>>("get_full_accounts", [group])
      }
      // Nodes do not always return get_full_accounts rows in the requested order, so match by name and id.
      const byKey = new Map<string, FullAccount>()
      for (const row of rows ?? []) {
        const full = row?.[1]
        if (!full?.account) continue
        byKey.set(full.account.name, full)
        byKey.set(full.account.id, full)
        if (row?.[0]) byKey.set(String(row[0]), full)
      }
      group.forEach((name, index) => {
        const hit = byKey.get(name) ?? byKey.get(name.toLowerCase())
        if (hit) map.set(name, hit)
        else if ((rows?.length ?? 0) === group.length && rows?.[index]?.[1]?.account && !byKey.size) map.set(name, rows[index]![1])
        else map.set(name, null)
      })
    }
  }))
  return map
}

export async function batchLookup(text: string, assetText: string): Promise<{ rows: BatchRow[]; assetSymbol: string; assetPrecision: number | null }> {
  const inputs = splitBatchInput(text)
  if (!inputs.length) throw new Error("Paste at least one account name, 1.2.x id or public key.")
  let assetId = ""
  let assetSymbol = ""
  let assetPrecision: number | null = null
  if (assetText.trim()) {
    const asset = await resolveAssetInput(assetText)
    assetId = asset.id
    assetSymbol = asset.symbol
    assetPrecision = asset.precision
  }

  const keyInputs = inputs.filter((item) => /^(BTS|TEST|GPH)/.test(item) && inspectPublicKey(item).decodedBytes > 0 && !/^1\.2\./.test(item))
  const accountInputs = inputs.filter((item) => !keyInputs.includes(item))

  const keyRefs = new Map<string, string[]>()
  if (keyInputs.length) {
    for (const group of chunks(keyInputs, 50)) {
      const refs = (await db<string[][]>("get_key_references", [group])) ?? []
      group.forEach((key, index) => keyRefs.set(key, refs[index] ?? []))
    }
  }
  const keyAccountIds = [...keyRefs.values()].flat()
  const full = await fullAccounts([...accountInputs, ...keyAccountIds])

  const rows: BatchRow[] = []
  const accountIds: string[] = []
  for (const input of inputs) {
    if (keyInputs.includes(input)) {
      const check = inspectPublicKey(input)
      const refs = keyRefs.get(input) ?? []
      rows.push({
        input,
        kind: "key",
        ok: check.valid,
        error: check.valid ? (refs.length ? undefined : "No account references this key.") : check.problems[0],
        id: "",
        name: "",
        ltm: null,
        registrar: "",
        registrarName: "",
        proxy: "",
        proxyName: "",
        bts: null,
        assetBalance: null,
        totalOps: null,
        keyAccounts: refs,
      })
      for (const id of refs) accountIds.push(id)
      continue
    }
    const found = full.get(input)
    if (!found?.account) {
      rows.push({ input, kind: "account", ok: false, error: "Account not found", id: "", name: "", ltm: null, registrar: "", registrarName: "", proxy: "", proxyName: "", bts: null, assetBalance: null, totalOps: null })
      continue
    }
    const account = found.account
    const balanceOf = (id: string) => found.balances.find((row) => row.asset_type === id)?.balance ?? 0
    accountIds.push(account.registrar, account.options.voting_account)
    rows.push({
      input,
      kind: "account",
      ok: true,
      id: account.id,
      name: account.name,
      ltm: account.lifetime_referrer === account.id,
      registrar: account.registrar,
      registrarName: account.registrar,
      proxy: account.options.voting_account,
      proxyName: account.options.voting_account,
      bts: balanceOf("1.3.0"),
      assetBalance: assetId ? balanceOf(assetId) : null,
      totalOps: found.statistics?.total_ops ?? null,
    })
  }
  await resolveAccounts(accountIds)
  for (const row of rows) {
    if (row.kind !== "account" || !row.ok) continue
    row.registrarName = accountLabel(row.registrar) || row.registrar
    row.proxyName = row.proxy === "1.2.5" ? row.name : accountLabel(row.proxy) || row.proxy
  }
  return { rows, assetSymbol, assetPrecision }
}

export type HolderSnapshotRow = {
  rank: number
  id: string
  name: string
  balance: string | number
  sharePct: number | null
  labels: string[]
}

export type HolderSnapshot = {
  assetId: string
  symbol: string
  precision: number
  supply: string | number
  head: number
  time: string
  totalHolders: number
  rows: HolderSnapshotRow[]
}

export async function holderSnapshot(assetText: string, topN: number, minText: string): Promise<HolderSnapshot> {
  const asset = await resolveAssetInput(assetText)
  const limit = Math.min(1000, Math.max(1, Math.floor(topN) || 50))
  const bundle = await db<Array<{ current_supply?: string | number } | null>>("get_objects", [[asset.dynamic_asset_data_id]])
  const supply = bundle?.[0]?.current_supply ?? 0
  const dynamic = await fetchDynamic()
  const collected: Array<{ owner: string; balance: string | number }> = []
  const pageSize = 100
  let totalHolders = 0
  for (let page = 1; collected.length < limit && page <= Math.ceil(limit / pageSize) + 2; page++) {
    const result = await fetchHolders(asset.id, page, pageSize)
    totalHolders = result.total
    if (!result.rows.length) break
    collected.push(...result.rows)
    if (result.rows.length < pageSize) break
  }
  let minRaw: bigint | null = null
  if (minText.trim()) {
    const { decimalToRaw } = await import("./routeScan.ts")
    minRaw = decimalToRaw(minText, asset.precision)
    if (minRaw == null) throw new Error("Minimum balance is not a valid amount.")
  }
  const filtered = collected.filter((row) => minRaw == null || asBig(row.balance) >= minRaw).slice(0, limit)
  await resolveAccounts(filtered.map((row) => row.owner))
  await resolveAssets([asset.id])
  const supplyBig = asBig(supply)
  const rows = filtered.map((row, index) => {
    const name = accountLabel(row.owner) || row.owner
    const share = supplyBig > 0n ? Number((asBig(row.balance) * 1000000n) / supplyBig) / 10000 : null
    return {
      rank: index + 1,
      id: row.owner,
      name,
      balance: row.balance,
      sharePct: share,
      labels: tagsForAccount(row.owner, name).map((tag) => (tag.detail ? `${tag.label} · ${tag.detail}` : tag.label)),
    }
  })
  return {
    assetId: asset.id,
    symbol: asset.symbol,
    precision: asset.precision,
    supply,
    head: dynamic.head_block_number,
    time: new Date().toISOString(),
    totalHolders,
    rows,
  }
}
