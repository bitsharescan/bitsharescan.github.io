import { resolveAccountInput, type AccountObject } from "./authorityAudit.ts"
import { accountLabel, resolveAccounts, resolveAssets, type Amount } from "./directory.ts"
import { fetchAccountOps, fetchTransaction } from "./history.ts"
import { asBig } from "./format.ts"
import { tagsForAccount } from "./labels.ts"

export type TraceDirection = "out" | "in" | "both"

export type TraceOptions = {
  assetId?: string
  minRaw?: bigint
  direction: TraceDirection
  depth: number
  perHop: number
}

export type TraceEdge = {
  from: string
  to: string
  assetId: string
  count: number
  total: bigint
  latestTx: string
  latestTime: string
  latestOp: string
  depth: number
}

export type TraceNode = {
  id: string
  name: string
  depth: number
  labels: string[]
  root: boolean
}

export type TraceResult = {
  root: AccountObject
  nodes: TraceNode[]
  edges: TraceEdge[]
  scanned: number
  source: "index" | "node"
  truncated: boolean
}

const PAGE = 100
const MAX_PAGES = 3

type Transfer = { from: string; to: string; assetId: string; amount: bigint; tx: string; time: string; opId: string }

async function loadTransfers(accountId: string): Promise<{ rows: Transfer[]; source: "index" | "node"; truncated: boolean }> {
  const rows: Transfer[] = []
  let source: "index" | "node" = "index"
  let truncated = false
  for (let page = 1; page <= MAX_PAGES; page++) {
    const result = await fetchAccountOps(accountId, page, PAGE, 0)
    if (result.source === "node") source = "node"
    for (const op of result.rows) {
      if (op.type !== 0) continue
      const body = op.body as { from?: string; to?: string; amount?: Amount }
      if (!body.from || !body.to || !body.amount) continue
      rows.push({
        from: body.from,
        to: body.to,
        assetId: body.amount.asset_id,
        amount: asBig(body.amount.amount),
        tx: op.trxId,
        time: op.time,
        opId: op.opId,
      })
    }
    if (result.rows.length < PAGE) break
    if (page === MAX_PAGES) truncated = true
  }
  return { rows, source, truncated }
}

/** If the input is a 40-hex transaction id, return the sender and receiver of its first transfer. */
export async function accountFromTx(txid: string): Promise<{ from: string; to: string } | null> {
  const id = txid.trim().toLowerCase()
  if (!/^[0-9a-f]{40}$/.test(id)) return null
  const lookup = await fetchTransaction(id)
  const transfer = lookup.rows.find((row) => row.type === 0)
  if (!transfer) throw new Error("This transaction has no transfer operation.")
  const body = transfer.body as { from?: string; to?: string }
  if (!body.from || !body.to) throw new Error("This transaction has no transfer operation.")
  return { from: body.from, to: body.to }
}

export async function traceFunds(input: string, options: TraceOptions): Promise<TraceResult> {
  const root = await resolveAccountInput(input)
  const depth = Math.min(3, Math.max(1, options.depth))
  const perHop = Math.min(10, Math.max(1, options.perHop))
  const nodes = new Map<string, TraceNode>()
  const edges = new Map<string, TraceEdge>()
  nodes.set(root.id, { id: root.id, name: root.name, depth: 0, labels: [], root: true })
  let frontier = [root.id]
  let scanned = 0
  let source: "index" | "node" = "index"
  let truncated = false
  const expanded = new Set<string>()

  for (let level = 1; level <= depth && frontier.length; level++) {
    const nextFrontier: string[] = []
    for (const accountId of frontier) {
      if (expanded.has(accountId)) continue
      expanded.add(accountId)
      const loaded = await loadTransfers(accountId)
      scanned += loaded.rows.length
      if (loaded.source === "node") source = "node"
      if (loaded.truncated) truncated = true
      const grouped = new Map<string, TraceEdge>()
      for (const row of loaded.rows) {
        if (options.assetId && row.assetId !== options.assetId) continue
        if (options.minRaw != null && options.assetId && row.amount < options.minRaw) continue
        const outgoing = row.from === accountId
        const incoming = row.to === accountId
        if (options.direction === "out" && !outgoing) continue
        if (options.direction === "in" && !incoming) continue
        if (!outgoing && !incoming) continue
        const counterparty = outgoing ? row.to : row.from
        if (counterparty === accountId) continue
        const key = `${row.from}>${row.to}|${row.assetId}`
        const edge = grouped.get(key)
        if (edge) {
          edge.count++
          edge.total += row.amount
          if (row.time > edge.latestTime) {
            edge.latestTime = row.time
            edge.latestTx = row.tx
            edge.latestOp = row.opId
          }
        } else {
          grouped.set(key, {
            from: row.from,
            to: row.to,
            assetId: row.assetId,
            count: 1,
            total: row.amount,
            latestTx: row.tx,
            latestTime: row.time,
            latestOp: row.opId,
            depth: level,
          })
        }
      }
      // Keep the largest counterparties per asset so one account cannot explode the graph.
      const ranked = [...grouped.values()].sort((a, b) => (b.total > a.total ? 1 : b.total < a.total ? -1 : b.count - a.count))
      const keptCounterparties = new Set<string>()
      for (const edge of ranked) {
        const counterparty = edge.from === accountId ? edge.to : edge.from
        if (!keptCounterparties.has(counterparty) && keptCounterparties.size >= perHop) continue
        keptCounterparties.add(counterparty)
        const key = `${edge.from}>${edge.to}|${edge.assetId}`
        if (!edges.has(key)) edges.set(key, edge)
        if (!nodes.has(counterparty)) {
          nodes.set(counterparty, { id: counterparty, name: counterparty, depth: level, labels: [], root: false })
          if (level < depth) nextFrontier.push(counterparty)
        }
      }
      if (ranked.length > keptCounterparties.size) truncated = true
    }
    frontier = nextFrontier
  }

  const ids = [...nodes.keys()]
  await Promise.all([resolveAccounts(ids), resolveAssets([...edges.values()].map((edge) => edge.assetId))])
  for (const node of nodes.values()) {
    node.name = accountLabel(node.id) || node.id
    node.labels = tagsForAccount(node.id, node.name).map((tag) => (tag.detail ? `${tag.label} · ${tag.detail}` : tag.label))
  }
  return { root, nodes: [...nodes.values()], edges: [...edges.values()], scanned, source, truncated }
}
