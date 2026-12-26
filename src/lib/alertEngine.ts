import { priceOfAssetInBts } from "./chain.ts"
import { accountLabel, peekAsset, resolveAccounts, resolveAssets } from "./directory.ts"
import { getAlertSettings, showNotification } from "./alerts.ts"
import { formatInt, toFloat } from "./format.ts"
import { translate } from "./i18n.tsx"
import { db, hist } from "./node.ts"
import { coreSymbol } from "./network.ts"
import { collectRefs, fromSignedOp, isMarginCallOrderId, opLabel, opSummary, type SignedOp } from "./ops.ts"
import { getWatchStore } from "./watchlist.ts"

type HistoryRow = { id: string; op: SignedOp; block_num?: number }

const POLL_MS = 12_000
const MAX_ACCOUNTS = 25
/** transfer and fill_order; a fill_order on a call order (1.8.x) is a margin call. */
const WATCH_TYPES = new Set([0, 4])
/** Optional governance/security operations: account_update (6), proposal_create (22), credit_deal_expired (74). */
const SECURITY_TYPES = new Set([6, 22, 74])
const MAX_NOTIFIED = 500

/** Remember a notification key, dropping the oldest keys once the set grows past MAX_NOTIFIED. */
function remember(notified: Set<string>, key: string) {
  notified.add(key)
  while (notified.size > MAX_NOTIFIED) {
    const oldest = notified.values().next().value
    if (oldest === undefined) break
    notified.delete(oldest)
  }
}

/**
 * Polls the node in use while a BitSharesScan tab is open: each watched account's newest history entries, and every
 * new block for transfers above the threshold. Nothing is reported for activity before alerts were switched on.
 */
export function startAlertEngine(): () => void {
  let stopped = false
  let timer = 0
  const lastSeen = new Map<string, number>()
  const accountIds = new Map<string, string>()
  let lastBlock = 0
  const notified = new Set<string>()

  const opNum = (id: string) => Number(id.split(".")[2] ?? 0)

  async function idOf(nameOrId: string): Promise<string | null> {
    if (/^1\.2\.\d+$/.test(nameOrId)) return nameOrId
    const hit = accountIds.get(nameOrId)
    if (hit) return hit
    const rows = await db<Array<{ id: string } | null>>("lookup_account_names", [[nameOrId]]).catch(() => [])
    const id = rows?.[0]?.id ?? null
    if (id) accountIds.set(nameOrId, id)
    return id
  }

  async function pollWatchlist() {
    const accounts = getWatchStore().watchlist.filter((item) => item.kind === "account").slice(0, MAX_ACCOUNTS)
    for (const item of accounts) {
      if (stopped) return
      const id = await idOf(item.id)
      if (!id) continue
      const rows = (await hist<HistoryRow[]>("get_account_history", [id, "1.11.0", 20, "1.11.0"]).catch(() => null)) ?? []
      if (!rows.length) continue
      const newest = Math.max(...rows.map((row) => opNum(row.id)))
      const seen = lastSeen.get(id)
      lastSeen.set(id, Math.max(newest, seen ?? 0))
      if (seen == null) continue
      const security = getAlertSettings().security
      const fresh = rows.filter((row) => opNum(row.id) > seen && (WATCH_TYPES.has(row.op?.[0]) || (security && SECURITY_TYPES.has(row.op?.[0])))).reverse()
      if (!fresh.length) continue
      const ops = fresh.map((row, index) => ({ row, view: fromSignedOp(row.block_num ?? 0, "", "", 0, index, row.op) }))
      const accountsRef = new Set<string>()
      const assetsRef = new Set<string>()
      for (const { view } of ops) collectRefs(view.body, accountsRef, assetsRef)
      await Promise.all([resolveAccounts([...accountsRef, id]), resolveAssets([...assetsRef])]).catch(() => undefined)
      for (const { row, view } of ops.slice(-5)) {
        if (notified.has(row.id)) continue
        remember(notified, row.id)
        const margin = view.type === 4 && isMarginCallOrderId(view.body.order_id)
        const title = `${margin ? "⚠ " : ""}${accountLabel(id)} · ${opLabel(view.type, view.body.order_id)}`
        showNotification(title, opSummary(view), `/op/${row.id}`, row.id)
      }
      if (fresh.length > 5) showNotification(accountLabel(id), translate("{n} more operations", { n: fresh.length - 5 }), `/account/${id}`)
    }
  }

  async function pollBlocks() {
    const { threshold } = getAlertSettings()
    const dyn = await db<{ head_block_number: number }>("get_dynamic_global_properties", [])
    const head = dyn.head_block_number
    if (!lastBlock) {
      lastBlock = head
      return
    }
    const from = Math.max(lastBlock + 1, head - 30)
    for (let num = from; num <= head && !stopped; num += 1) {
      const block = await db<{ transactions?: Array<{ operations?: SignedOp[] }> } | null>("get_block", [num]).catch(() => null)
      const transfers = (block?.transactions ?? []).flatMap((tx, trx) =>
        (tx.operations ?? []).flatMap((op, index) => (op[0] === 0 ? [{ op, trx, index }] : [])),
      )
      if (!transfers.length) continue
      await resolveAssets(transfers.map(({ op }) => (op[1].amount as { asset_id?: string } | undefined)?.asset_id)).catch(() => undefined)
      for (const { op, trx, index } of transfers) {
        const amount = op[1].amount as { amount?: string | number; asset_id?: string } | undefined
        const asset = peekAsset(amount?.asset_id)
        if (!amount || !asset) continue
        const qty = toFloat(amount.amount ?? 0, asset.precision)
        const rate = await priceOfAssetInBts(asset.symbol).catch(() => null)
        if (rate == null) continue
        const value = qty * rate
        if (value < threshold) continue
        const key = `${num}-${trx}-${index}`
        if (notified.has(key)) continue
        remember(notified, key)
        const view = fromSignedOp(num, "", "", trx, index, op)
        await resolveAccounts([String(op[1].from ?? ""), String(op[1].to ?? "")]).catch(() => undefined)
        showNotification(
          translate("Large transfer ≈ {value} {core}", { value: formatInt(Math.round(value)), core: coreSymbol() }),
          opSummary(view),
          `/block/${num}`,
          key,
        )
      }
    }
    lastBlock = head
  }

  async function tick() {
    if (stopped) return
    const settings = getAlertSettings()
    try {
      if (settings.watchlist) await pollWatchlist()
      if (settings.largeTransfers) await pollBlocks()
      else lastBlock = 0
    } catch {
      /* node hiccup: try again next tick */
    }
    if (!stopped) timer = window.setTimeout(tick, POLL_MS)
  }

  void tick()
  return () => {
    stopped = true
    window.clearTimeout(timer)
  }
}
