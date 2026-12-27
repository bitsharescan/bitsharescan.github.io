import { fetchDynamic, fetchGlobal } from "./chain.ts"
import { peekAsset, resolveAssets, type AssetInfo } from "./directory.ts"
import { db } from "./node.ts"
import { decimalToRaw } from "./routeScan.ts"

export type BuilderOp = "transfer" | "limit_order_create" | "limit_order_cancel" | "account_update" | "proposal_update" | "liquidity_pool_exchange"

export const BUILDER_OPS: Array<{ id: BuilderOp; type: number; label: string }> = [
  { id: "transfer", type: 0, label: "Transfer (0)" },
  { id: "limit_order_create", type: 1, label: "Limit order create (1)" },
  { id: "limit_order_cancel", type: 2, label: "Limit order cancel (2)" },
  { id: "account_update", type: 6, label: "Account update (6)" },
  { id: "proposal_update", type: 23, label: "Proposal update (23)" },
  { id: "liquidity_pool_exchange", type: 63, label: "Liquidity pool exchange (63)" },
]

export type UnsignedTx = {
  ref_block_num: number
  ref_block_prefix: number
  expiration: string
  operations: Array<[number, Record<string, unknown>]>
  extensions: unknown[]
  signatures: string[]
}

export type RefBlock = { ref_block_num: number; ref_block_prefix: number; head: number; headId: string; time: string }

export async function fetchRefBlock(): Promise<RefBlock> {
  const dyn = await fetchDynamic()
  const id = dyn.head_block_id
  if (!/^[0-9a-f]{40}$/i.test(id)) throw new Error("Head block id is not available.")
  const bytes = [4, 5, 6, 7].map((i) => parseInt(id.slice(i * 2, i * 2 + 2), 16))
  const prefix = (bytes[0]! | (bytes[1]! << 8) | (bytes[2]! << 16) | (bytes[3]! << 24)) >>> 0
  return { ref_block_num: dyn.head_block_number & 0xffff, ref_block_prefix: prefix, head: dyn.head_block_number, headId: id, time: dyn.time }
}

export function expirationFrom(headTime: string, minutes: number): string {
  const base = Date.parse(headTime.endsWith("Z") ? headTime : headTime + "Z")
  const at = new Date((Number.isFinite(base) ? base : Date.now()) + minutes * 60_000)
  return at.toISOString().slice(0, 19)
}

async function accountId(nameOrId: string): Promise<string> {
  const value = nameOrId.trim()
  if (!value) throw new Error("Account is required.")
  if (/^1\.2\.\d+$/.test(value)) return value
  const rows = (await db<Array<{ id: string } | null>>("lookup_account_names", [[value.toLowerCase()]])) ?? []
  if (!rows[0]?.id) throw new Error(`Account ${value} was not found`)
  return rows[0].id
}

async function assetOf(text: string): Promise<AssetInfo> {
  const value = text.trim()
  if (!value) throw new Error("Asset is required.")
  await resolveAssets([value, value.toUpperCase()])
  const asset = peekAsset(value) ?? peekAsset(value.toUpperCase())
  if (!asset?.id) throw new Error(`Asset ${value} was not found`)
  return asset
}

async function amountOf(text: string, asset: AssetInfo): Promise<{ amount: number | string; asset_id: string }> {
  const raw = decimalToRaw(text, asset.precision)
  if (raw == null || raw <= 0n) throw new Error(`Invalid amount for ${asset.symbol}.`)
  return { amount: raw <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(raw) : raw.toString(), asset_id: asset.id }
}

const ZERO_FEE = { amount: 0, asset_id: "1.3.0" }

export type BuilderFields = Record<string, string | boolean>

export async function buildOperation(op: BuilderOp, f: BuilderFields): Promise<[number, Record<string, unknown>]> {
  const s = (key: string) => String(f[key] ?? "").trim()
  switch (op) {
    case "transfer": {
      const [from, to, asset] = await Promise.all([accountId(s("from")), accountId(s("to")), assetOf(s("asset"))])
      const body: Record<string, unknown> = { fee: ZERO_FEE, from, to, amount: await amountOf(s("amount"), asset), extensions: [] }
      const memo = s("memo")
      if (memo) {
        let parsed: unknown
        try {
          parsed = JSON.parse(memo)
        } catch {
          throw new Error("Memo must be an encrypted memo_data JSON object (from, to, nonce, message). Plain text is not encrypted by this tool.")
        }
        body.memo = parsed
      }
      return [0, body]
    }
    case "limit_order_create": {
      const seller = await accountId(s("seller"))
      const [sellAsset, receiveAsset] = await Promise.all([assetOf(s("sellAsset")), assetOf(s("receiveAsset"))])
      if (sellAsset.id === receiveAsset.id) throw new Error("Sell and receive assets must be different.")
      const expiration = s("orderExpiration")
      if (!expiration) throw new Error("Order expiration is required.")
      return [1, {
        fee: ZERO_FEE,
        seller,
        amount_to_sell: await amountOf(s("amountToSell"), sellAsset),
        min_to_receive: await amountOf(s("minToReceive"), receiveAsset),
        expiration: expiration.length === 16 ? expiration + ":00" : expiration,
        fill_or_kill: Boolean(f.fillOrKill),
        extensions: [],
      }]
    }
    case "limit_order_cancel": {
      const payer = await accountId(s("feePayingAccount"))
      const order = s("order")
      if (!/^1\.7\.\d+$/.test(order)) throw new Error("Order id must look like 1.7.x.")
      return [2, { fee: ZERO_FEE, fee_paying_account: payer, order, extensions: [] }]
    }
    case "account_update": {
      const account = await accountId(s("account"))
      const proxy = s("votingAccount")
      if (!proxy) throw new Error("Voting account (proxy) is required.")
      const voting = proxy === "1.2.5" ? "1.2.5" : await accountId(proxy)
      // Keep the account's current memo key, vote counts and votes; only the proxy changes.
      const current = await optionsOf(account)
      return [6, { fee: ZERO_FEE, account, new_options: { memo_key: current.memo_key, voting_account: voting, num_witness: current.num_witness ?? 0, num_committee: current.num_committee ?? 0, votes: current.votes ?? [] }, extensions: [] }]
    }
    case "proposal_update": {
      const payer = await accountId(s("feePayingAccount"))
      const proposal = s("proposal")
      if (!/^1\.10\.\d+$/.test(proposal)) throw new Error("Proposal id must look like 1.10.x.")
      const list = async (key: string) => {
        const items = s(key).split(/[\s,]+/).filter(Boolean)
        return Promise.all(items.map(accountId))
      }
      return [23, {
        fee: ZERO_FEE,
        fee_paying_account: payer,
        proposal,
        active_approvals_to_add: await list("add"),
        active_approvals_to_remove: await list("remove"),
        owner_approvals_to_add: [],
        owner_approvals_to_remove: [],
        key_approvals_to_add: [],
        key_approvals_to_remove: [],
        extensions: [],
      }]
    }
    case "liquidity_pool_exchange": {
      const account = await accountId(s("account"))
      const pool = s("pool")
      if (!/^1\.19\.\d+$/.test(pool)) throw new Error("Pool id must look like 1.19.x.")
      const [sellAsset, receiveAsset] = await Promise.all([assetOf(s("sellAsset")), assetOf(s("receiveAsset"))])
      return [63, {
        fee: ZERO_FEE,
        account,
        pool,
        amount_to_sell: await amountOf(s("amountToSell"), sellAsset),
        min_to_receive: await amountOf(s("minToReceive"), receiveAsset),
        extensions: [],
      }]
    }
  }
}

async function optionsOf(account: string): Promise<{ memo_key: string; voting_account?: string; num_witness?: number; num_committee?: number; votes?: string[] }> {
  const rows = (await db<Array<{ options?: { memo_key: string; voting_account?: string; num_witness?: number; num_committee?: number; votes?: string[] } } | null>>("get_objects", [[account]])) ?? []
  const options = rows[0]?.options
  if (!options?.memo_key) throw new Error("Could not read the account options.")
  return options
}

export async function requiredFee(op: [number, Record<string, unknown>]): Promise<{ amount: string | number; asset_id: string }> {
  const fees = await db<Array<{ amount: string | number; asset_id: string }>>("get_required_fees", [[op], "1.3.0"])
  const fee = fees?.[0]
  if (!fee) throw new Error("The node did not return a fee.")
  return fee
}

// ---------------------------------------------------------------- fee calculator

export type FeeParam = [number, Record<string, string | number>]

export type FeeSchedule = {
  scale: number
  parameters: FeeParam[]
  networkPercent: number
}

export async function fetchFeeSchedule(): Promise<FeeSchedule> {
  const gpo = await fetchGlobal()
  const params = (gpo as unknown as { parameters: { current_fees: { scale: number; parameters: FeeParam[] }; network_percent_of_fee?: number } }).parameters
  return { scale: Number(params.current_fees.scale), parameters: params.current_fees.parameters, networkPercent: Number(params.network_percent_of_fee ?? 0) }
}

export type FeeCalc = {
  base: bigint
  kbyte: bigint
  extra: bigint
  total: bigint
  networkShare: bigint
  rebate: bigint
  net: bigint
  notes: string[]
}

/**
 * Exact core fee from current_fees.
 * Graphene charges fee + price_per_kbyte * size / 1024, then multiplies by scale / 10000.
 * Extra per-unit parameters (per day, per output, …) are added when the caller supplies counts.
 */
export function calculateFee(schedule: FeeSchedule, opType: number, bytes: number, ltm: boolean, units: Record<string, number> = {}): FeeCalc {
  const entry = schedule.parameters.find(([id]) => id === opType)?.[1] ?? {}
  const scale = BigInt(Math.trunc(schedule.scale || 10000))
  const notes: string[] = []
  const raw = (key: string) => BigInt(Math.trunc(Number(entry[key] ?? 0)))
  let base = raw("fee")
  let kbyte = 0n
  if (entry.price_per_kbyte != null) kbyte = (raw("price_per_kbyte") * BigInt(Math.max(0, Math.floor(bytes)))) / 1024n
  let extra = 0n
  for (const [key, value] of Object.entries(entry)) {
    if (key === "fee" || key === "price_per_kbyte") continue
    const count = units[key]
    if (count != null && count > 0) extra += BigInt(Math.trunc(Number(value))) * BigInt(Math.floor(count))
    else notes.push(key)
  }
  const scaled = (value: bigint) => (value * scale) / 10000n
  base = scaled(base)
  kbyte = scaled(kbyte)
  extra = scaled(extra)
  const total = base + kbyte + extra
  const networkShare = (total * BigInt(Math.trunc(schedule.networkPercent))) / 10000n
  const rebate = ltm ? total - networkShare : 0n
  return { base, kbyte, extra, total, networkShare, rebate, net: total - rebate, notes }
}
