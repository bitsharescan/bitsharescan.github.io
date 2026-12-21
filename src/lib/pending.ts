import { resolveAccounts, resolveAssets } from "./directory.ts"
import { parseChainJson } from "./json.ts"
import { db, getNode } from "./node.ts"
import { computeTxId } from "./txid.ts"
import { networkInfo } from "./network.ts"
import { collectRefs, fromSignedOp, type OpView, type SignedOp } from "./ops.ts"

/** A transaction the node has accepted into its pending pool but not yet put in a block. */
export type PendingTx = {
  key: string
  seenAt: number
  expiration: string
  signatures: string[]
  ops: OpView[]
  trxId: string | null
  /** Block number once a new block carries a transaction with the same signatures. */
  includedIn: number | null
}

type RawTx = {
  ref_block_num?: number
  ref_block_prefix?: number
  expiration?: string
  operations?: SignedOp[]
  extensions?: unknown[]
  signatures?: string[]
}

export type PendingStatus = "connecting" | "live" | "unsupported" | "closed"

/**
 * Opens its own WebSocket to the node in use and calls set_pending_transaction_callback. Nodes that refuse the
 * callback (or never push a notice) are reported as "unsupported" so the page can say so instead of sitting empty.
 */
export function watchPending(handlers: {
  onTx: (tx: PendingTx) => void
  onUpdate: (key: string, patch: Partial<PendingTx>) => void
  onStatus: (status: PendingStatus, detail?: string) => void
}): () => void {
  let closed = false
  let ws: WebSocket | null = null
  let nextId = 1
  const callbackId = 77
  const pending = new Map<number, (msg: { result?: unknown; error?: { message?: string } }) => void>()
  const bySignature = new Map<string, string>()
  let lastBlock = 0
  let blockTimer = 0
  let silenceTimer = 0
  let gotNotice = false

  const call = (api: number | string, method: string, params: unknown[]) =>
    new Promise<unknown>((resolve, reject) => {
      if (!ws || ws.readyState !== WebSocket.OPEN) return reject(new Error("WebSocket is not open"))
      const id = nextId++
      pending.set(id, (msg) => (msg.error ? reject(new Error(msg.error.message || "RPC error")) : resolve(msg.result)))
      ws.send(JSON.stringify({ id, jsonrpc: "2.0", method: "call", params: [api, method, params] }))
    })

  const handleTx = async (raw: RawTx) => {
    const signatures = Array.isArray(raw.signatures) ? raw.signatures : []
    const key = signatures[0] ?? `${raw.ref_block_num}-${raw.ref_block_prefix}-${raw.expiration}-${Math.random()}`
    if (bySignature.has(key)) return
    bySignature.set(key, key)
    const operations = Array.isArray(raw.operations) ? raw.operations : []
    const ops = operations.map((op, index) => fromSignedOp(0, raw.expiration ?? "", "", 0, index, op))
    const accounts = new Set<string>()
    const assets = new Set<string>()
    for (const op of ops) collectRefs(op.body, accounts, assets)
    await Promise.all([resolveAccounts([...accounts]), resolveAssets([...assets])]).catch(() => undefined)
    if (closed) return
    handlers.onTx({ key, seenAt: Date.now(), expiration: raw.expiration ?? "", signatures, ops, trxId: null, includedIn: null })
    const trxId = await computeTxId(raw)
    if (trxId && !closed) handlers.onUpdate(key, { trxId })
  }

  /** Mark pending entries that show up in new blocks (matched by their first signature). */
  const pollBlocks = async () => {
    if (closed) return
    try {
      const dyn = await db<{ head_block_number: number }>("get_dynamic_global_properties", [])
      const head = dyn.head_block_number
      if (!lastBlock) lastBlock = head
      for (let num = lastBlock + 1; num <= head && num <= lastBlock + 10; num += 1) {
        const block = await db<{ transactions?: RawTx[] } | null>("get_block", [num])
        for (const tx of block?.transactions ?? []) {
          const sig = tx.signatures?.[0]
          if (sig && bySignature.has(sig)) handlers.onUpdate(sig, { includedIn: num })
        }
      }
      lastBlock = Math.min(head, lastBlock + 10)
    } catch {
      /* next tick */
    }
    if (!closed) blockTimer = window.setTimeout(pollBlocks, 3000)
  }

  const open = () => {
    handlers.onStatus("connecting")
    let url = ""
    try {
      url = getNode().url
    } catch {
      url = ""
    }
    if (!url) {
      handlers.onStatus("unsupported", "No WebSocket node is configured.")
      return
    }
    ws = new WebSocket(url)
    ws.onmessage = (event) => {
      if (typeof event.data !== "string") return
      let msg: { id?: number; method?: string; params?: unknown[]; result?: unknown; error?: { message?: string } }
      try {
        msg = parseChainJson(event.data) as typeof msg
      } catch {
        return
      }
      if (msg.id != null) {
        const done = pending.get(msg.id)
        pending.delete(msg.id)
        done?.(msg)
        return
      }
      if (msg.method === "notice" && Array.isArray(msg.params) && msg.params[0] === callbackId) {
        if (!gotNotice) {
          gotNotice = true
          window.clearTimeout(silenceTimer)
          handlers.onStatus("live")
        }
        const list = Array.isArray(msg.params[1]) ? msg.params[1] : []
        for (const tx of list) if (tx && typeof tx === "object") void handleTx(tx as RawTx)
      }
    }
    ws.onclose = () => {
      if (!closed) handlers.onStatus("closed")
    }
    ws.onopen = async () => {
      try {
        await call(1, "login", ["", ""])
        const dbApi = await call(1, "database", [])
        const chainId = await call(typeof dbApi === "number" ? dbApi : 0, "get_chain_id", [])
        const expected = networkInfo().chainId
        if (expected && chainId !== expected) throw new Error("Node is on a different chain")
        await call(typeof dbApi === "number" ? dbApi : 0, "set_pending_transaction_callback", [callbackId])
        handlers.onStatus("live")
        // A node can accept the call yet never push anything (e.g. API restrictions). After 60 s of silence say so.
        silenceTimer = window.setTimeout(() => {
          if (!gotNotice && !closed) handlers.onStatus("unsupported", "The node accepted the subscription but sent no pending transactions for 60 seconds.")
        }, 60000)
      } catch (error) {
        handlers.onStatus("unsupported", error instanceof Error ? error.message : String(error))
        ws?.close()
      }
    }
  }

  open()
  void pollBlocks()
  return () => {
    closed = true
    window.clearTimeout(blockTimer)
    window.clearTimeout(silenceTimer)
    ws?.close()
    ws = null
  }
}
