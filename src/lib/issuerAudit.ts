/** Gateway / issuer audit (#/issuers): assets issued by an account, permission flags, fee pools and recent issuer activity. */
import { db, hist } from "./node.ts"
import type { AssetFeeOptions } from "./assetFees.ts"
import { fetchBlockHeaders } from "./chain.ts"
import { resolveAccounts, resolveAssets } from "./directory.ts"

/**
 * Well-known gateways. Each account was checked on mainnet as the live issuer of the listed assets
 * (lookup_asset_symbols -> issuer -> account name). Counts and flags are always loaded live.
 */
export const KNOWN_ISSUERS: Array<{ name: string; group: string; examples: string }> = [
  { name: "gdex-team", group: "GDEX", examples: "GDEX.BTC, GDEX.USDT" },
  { name: "xbtsx-wallet", group: "XBTSX", examples: "XBTSX.BTC" },
  { name: "xbtsx-eth", group: "XBTSX", examples: "XBTSX.USDT" },
  { name: "ioxbank-gateway", group: "IOB", examples: "IOB.XRP, IOB.XLM" },
  { name: "honest-quorum", group: "HONEST", examples: "HONEST.USD, HONEST.BTC" },
  { name: "rudex-bitcoin", group: "RUDEX", examples: "RUDEX.BTC" },
  { name: "rudex-usdt", group: "RUDEX", examples: "RUDEX.USDT" },
  { name: "cryptobridge", group: "BRIDGE", examples: "BRIDGE.BTC, BRIDGE.ETH" },
  { name: "blocktrades", group: "TRADE", examples: "TRADE.BTC" },
  { name: "bitspark-deposit", group: "SPARKDEX", examples: "SPARKDEX.BTC" },
  { name: "citadel", group: "CITADEL", examples: "CITADEL.BTC" },
  { name: "btwty-btc-gateway", group: "BTWTY", examples: "BTWTY.BTC" },
  { name: "committee-account", group: "BitShares", examples: "CNY, USD" },
]

export type FlagTone = "red" | "amber" | "green" | "muted"

export const AUDIT_FLAGS: Array<{ bit: number; label: string; tone: FlagTone }> = [
  { bit: 0x04, label: "Override authority", tone: "red" },
  { bit: 0x08, label: "Transfer restricted", tone: "red" },
  { bit: 0x02, label: "Whitelist", tone: "amber" },
  { bit: 0x10, label: "Disable force settle", tone: "amber" },
  { bit: 0x40, label: "Disable confidential", tone: "amber" },
  { bit: 0x01, label: "Charge market fee", tone: "green" },
]

export type FlagBadge = { label: string; tone: FlagTone; enabled: boolean; allowed: boolean }

/** Badges for the audited flags: enabled = set in flags, allowed = still permitted by issuer_permissions. */
export function auditFlags(flags: number, permissions: number): FlagBadge[] {
  return AUDIT_FLAGS.map((flag) => ({
    label: flag.label,
    tone: flag.tone,
    enabled: Boolean(flags & flag.bit),
    allowed: Boolean(permissions & flag.bit),
  }))
}

/** Number of risk flags (red/amber) currently enabled on the asset. */
export function riskFlagCount(flags: number, _permissions?: number): number {
  let n = 0
  for (const flag of AUDIT_FLAGS) {
    if (flag.tone === "green") continue
    if (flags & flag.bit) n += 1
  }
  return n
}

type NodeAsset = {
  id: string
  symbol: string
  precision: number
  issuer: string
  dynamic_asset_data_id?: string
  options?: AssetFeeOptions & { max_supply?: string | number; flags?: number; issuer_permissions?: number; market_fee_percent?: number }
}

export type IssuerAssetRow = {
  id: string
  symbol: string
  precision: number
  supply: bigint
  maxSupply: bigint
  feePool: bigint
  flags: number
  permissions: number
  marketFee: number
  feeOptions: AssetFeeOptions
  badges: FlagBadge[]
  risk: number
}

export type IssuerActivityRow = {
  id: string
  type: number
  block: number
  time: string | null
  assetId: string | null
  amount: string | null
}

export type IssuerAudit = {
  account: { id: string; name: string }
  assets: IssuerAssetRow[]
  capped: boolean
  activity: IssuerActivityRow[]
  activityError: string | null
  activityScanned: number
}

function big(value: unknown): bigint {
  try {
    if (typeof value === "bigint") return value
    if (typeof value === "number" && Number.isFinite(value)) return BigInt(Math.trunc(value))
    if (typeof value === "string" && /^-?\d+$/.test(value.trim())) return BigInt(value.trim())
  } catch {
    /* ignore */
  }
  return 0n
}

export async function resolveIssuer(ref: string): Promise<{ id: string; name: string }> {
  const clean = ref.trim().replace(/^@/, "")
  if (!clean) throw new Error("Enter an issuer account name or id.")
  const rows = await db<Array<{ id: string; name: string } | null>>("get_accounts", [[clean]])
  const account = rows?.[0]
  if (!account?.id) throw new Error(`Account ${clean} was not found`)
  return { id: account.id, name: account.name }
}

async function issuedAssets(accountId: string): Promise<{ rows: NodeAsset[]; capped: boolean }> {
  const assets: NodeAsset[] = []
  let start = "1.3.0"
  let capped = false
  for (let round = 0; round < 30; round += 1) {
    const batch = (await db<NodeAsset[]>("get_assets_by_issuer", [accountId, start, 100])) ?? []
    const fresh = batch.filter((row) => row?.id && row.issuer === accountId && !assets.some((have) => have.id === row.id))
    assets.push(...fresh)
    if (batch.length < 100 || !fresh.length) break
    const last = batch[batch.length - 1]?.id ?? ""
    start = `1.3.${Number(last.split(".")[2] ?? 0) + 1}`
    if (round === 29) capped = true
  }
  return { rows: assets, capped }
}

const ISSUER_OPS = new Set([11, 13, 14, 15, 43])

async function issuerActivity(accountId: string, days = 30): Promise<{ rows: IssuerActivityRow[]; scanned: number }> {
  type H = { id: string; op: [number, Record<string, unknown>]; block_num: number }
  const history = (await hist<H[]>("get_account_history", [accountId, "1.11.0", 100, "1.11.0"])) ?? []
  const blocks = [...new Set(history.map((row) => row.block_num).filter((n) => n > 0))]
  const headers = blocks.length ? await fetchBlockHeaders(blocks).catch(() => []) : []
  const times = new Map<number, string>()
  for (const header of headers) if (header?.num) times.set(header.num, header.time)
  const cutoff = Date.now() - days * 86_400_000
  const rows: IssuerActivityRow[] = []
  for (const row of history) {
    const type = row.op?.[0]
    if (!ISSUER_OPS.has(type)) continue
    const time = times.get(row.block_num) ?? null
    if (time) {
      const at = Date.parse(time.endsWith("Z") ? time : `${time}Z`)
      if (Number.isFinite(at) && at < cutoff) continue
    }
    const body = row.op?.[1] ?? {}
    const amountObj = (body.asset_to_issue ?? body.amount_to_reserve ?? body.amount) as { amount?: string | number; asset_id?: string } | undefined
    const assetId = typeof body.asset_to_update === "string" ? body.asset_to_update : typeof body.asset_to_claim === "string" ? body.asset_to_claim : amountObj?.asset_id ?? null
    rows.push({
      id: row.id,
      type,
      block: row.block_num,
      time,
      assetId,
      amount: amountObj?.amount != null ? String(amountObj.amount) : null,
    })
  }
  await resolveAssets(rows.map((row) => row.assetId).filter((id): id is string => !!id)).catch(() => undefined)
  return { rows, scanned: history.length }
}

export async function fetchIssuerAudit(ref: string): Promise<IssuerAudit> {
  const account = await resolveIssuer(ref)
  await resolveAccounts([account.id]).catch(() => undefined)
  const { rows, capped } = await issuedAssets(account.id)
  const dynIds = rows.map((row) => row.dynamic_asset_data_id).filter((id): id is string => !!id)
  const dyn = new Map<string, { current_supply?: string | number; fee_pool?: string | number }>()
  for (let i = 0; i < dynIds.length; i += 100) {
    for (const row of (await db<Array<{ id: string; current_supply?: string | number; fee_pool?: string | number } | null>>("get_objects", [dynIds.slice(i, i + 100)])) ?? []) {
      if (row?.id) dyn.set(row.id, row)
    }
  }
  await resolveAssets(rows.map((row) => row.id)).catch(() => undefined)
  const assets: IssuerAssetRow[] = rows.map((row) => {
    const d = row.dynamic_asset_data_id ? dyn.get(row.dynamic_asset_data_id) : undefined
    const flags = Number(row.options?.flags ?? 0)
    const permissions = Number(row.options?.issuer_permissions ?? 0)
    return {
      id: row.id,
      symbol: row.symbol,
      precision: row.precision,
      supply: big(d?.current_supply),
      maxSupply: big(row.options?.max_supply),
      feePool: big(d?.fee_pool),
      flags,
      permissions,
      marketFee: Number(row.options?.market_fee_percent ?? 0),
      feeOptions: row.options ?? {},
      badges: auditFlags(flags, permissions),
      risk: riskFlagCount(flags, permissions),
    }
  })
  assets.sort((a, b) => (b.supply > a.supply ? 1 : b.supply < a.supply ? -1 : a.symbol.localeCompare(b.symbol)))
  let activity: IssuerActivityRow[] = []
  let activityError: string | null = null
  let activityScanned = 0
  try {
    const result = await issuerActivity(account.id)
    activity = result.rows
    activityScanned = result.scanned
  } catch (error) {
    activityError = error instanceof Error ? error.message : String(error)
  }
  return { account, assets, capped, activity, activityError, activityScanned }
}

/** Directory summary for the known issuers: live account id and issued asset count. */
export async function fetchIssuerDirectory(): Promise<Array<{ name: string; group: string; examples: string; id: string | null; assets: number | null }>> {
  const names = KNOWN_ISSUERS.map((item) => item.name)
  const accounts = (await db<Array<{ id: string; name: string } | null>>("get_accounts", [names]).catch(() => [])) ?? []
  const byName = new Map(accounts.filter(Boolean).map((a) => [a!.name, a!.id]))
  return Promise.all(
    KNOWN_ISSUERS.map(async (item) => {
      const id = byName.get(item.name) ?? null
      if (!id) return { ...item, id, assets: null }
      try {
        const { rows } = await issuedAssets(id)
        return { ...item, id, assets: rows.length }
      } catch {
        return { ...item, id, assets: null }
      }
    }),
  )
}
