import { db } from "./node.ts"
import { currentNetwork } from "./network.ts"

/**
 * Transaction ids straight from the node, for when the operation index (Elasticsearch) is missing or down.
 *
 * The BitShares transaction id is the first 20 bytes of SHA-256 over the transaction serialized without its
 * signatures. The node returns that serialization from get_transaction_hex_without_sig, so every operation
 * type is covered and the result always matches the chain (and the index).
 *
 * Every id computed here is remembered together with its (block, transaction index), in memory and in
 * sessionStorage, so a link to #/tx/<id> can still be opened without the index (see history.ts).
 */

export type TxLocation = { blockNum: number; trxInBlock: number }

export type UnsignedTxLike = {
  ref_block_num?: number
  ref_block_prefix?: number
  expiration?: string
  operations?: unknown[]
  extensions?: unknown[]
  [key: string]: unknown
}

const MAX_ENTRIES = 500
const CONCURRENCY = 8

export function locKey(blockNum: number, trxInBlock: number) {
  return `${blockNum}:${trxInBlock}`
}

/** Transaction id of `tx`, or null when the node cannot serialize it. Signatures and operation_results are ignored. */
export async function computeTxId(tx: UnsignedTxLike | null | undefined): Promise<string | null> {
  if (!tx || !Array.isArray(tx.operations) || !globalThis.crypto?.subtle) return null
  try {
    const unsigned = {
      ref_block_num: tx.ref_block_num,
      ref_block_prefix: tx.ref_block_prefix,
      expiration: tx.expiration,
      operations: tx.operations,
      extensions: tx.extensions ?? [],
      signatures: [],
    }
    const hex = await db<string>("get_transaction_hex_without_sig", [unsigned])
    if (typeof hex !== "string" || !/^(?:[0-9a-fA-F]{2})+$/.test(hex)) return null
    const bytes = new Uint8Array(hex.match(/../g)!.map((pair) => parseInt(pair, 16)))
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))
    return [...digest.slice(0, 20)].map((byte) => byte.toString(16).padStart(2, "0")).join("")
  } catch {
    return null
  }
}

// ---- bidirectional cache: (block, index) <-> txid, insertion-ordered and capped ----

type Cache = { byLoc: Map<string, string>; byId: Map<string, TxLocation>; loaded: boolean }
const caches = new Map<string, Cache>()

function storageKey() {
  return `bitscan.txloc.${currentNetwork()}`
}

function cache(): Cache {
  const net = currentNetwork()
  let c = caches.get(net)
  if (!c) {
    c = { byLoc: new Map(), byId: new Map(), loaded: false }
    caches.set(net, c)
  }
  if (!c.loaded) {
    c.loaded = true
    try {
      const raw = sessionStorage.getItem(storageKey())
      const rows = raw ? (JSON.parse(raw) as Array<[string, number, number]>) : []
      for (const [id, blockNum, trxInBlock] of rows) {
        if (typeof id === "string" && Number.isInteger(blockNum) && Number.isInteger(trxInBlock)) put(c, id, { blockNum, trxInBlock })
      }
    } catch {
      /* no stored cache */
    }
  }
  return c
}

function put(c: Cache, id: string, loc: TxLocation) {
  const key = locKey(loc.blockNum, loc.trxInBlock)
  c.byLoc.delete(key)
  c.byId.delete(id)
  c.byLoc.set(key, id)
  c.byId.set(id, loc)
  while (c.byLoc.size > MAX_ENTRIES) {
    const oldest = c.byLoc.keys().next().value as string
    const oldId = c.byLoc.get(oldest)
    c.byLoc.delete(oldest)
    if (oldId) c.byId.delete(oldId)
  }
}

let saveTimer = 0
function scheduleSave() {
  if (saveTimer || typeof sessionStorage === "undefined") return
  saveTimer = setTimeout(() => {
    saveTimer = 0
    try {
      const c = cache()
      const rows: Array<[string, number, number]> = []
      for (const [id, loc] of c.byId) rows.push([id, loc.blockNum, loc.trxInBlock])
      sessionStorage.setItem(storageKey(), JSON.stringify(rows))
    } catch {
      /* storage full or blocked: the memory cache still works */
    }
  }, 200) as unknown as number
}

export function rememberTxLocation(id: string, loc: TxLocation) {
  if (!id) return
  put(cache(), id.toLowerCase(), loc)
  scheduleSave()
}

export function cachedTxId(loc: TxLocation): string | undefined {
  return cache().byLoc.get(locKey(loc.blockNum, loc.trxInBlock))
}

/** Where a transaction id was seen, if this browser computed or listed it (also matches a unique prefix of 8+ chars). */
export function lookupTxLocation(id: string): TxLocation | null {
  const want = id.toLowerCase()
  const c = cache()
  const exact = c.byId.get(want)
  if (exact) return exact
  if (want.length < 8 || want.length >= 40) return null
  let found: TxLocation | null = null
  for (const [known, loc] of c.byId) {
    if (!known.startsWith(want)) continue
    if (found) return null
    found = loc
  }
  return found
}

async function pool<T>(items: T[], limit: number, work: (item: T) => Promise<void>) {
  let next = 0
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++]!
      await work(item)
    }
  })
  await Promise.all(runners)
}

/**
 * Transaction ids for (block, transaction index) pairs. Returns a map keyed by `${blockNum}:${trxInBlock}`;
 * pairs that point at no signed transaction (block-level virtual operations) or fail to load are left out.
 */
export async function resolveTxIdsForLocations(locations: TxLocation[]): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  const byBlock = new Map<number, Set<number>>()
  for (const loc of locations) {
    if (!Number.isInteger(loc.blockNum) || loc.blockNum <= 0 || !Number.isInteger(loc.trxInBlock) || loc.trxInBlock < 0) continue
    const hit = cachedTxId(loc)
    if (hit) {
      out.set(locKey(loc.blockNum, loc.trxInBlock), hit)
      continue
    }
    let set = byBlock.get(loc.blockNum)
    if (!set) byBlock.set(loc.blockNum, (set = new Set()))
    set.add(loc.trxInBlock)
  }
  await pool([...byBlock], CONCURRENCY, async ([blockNum, indexes]) => {
    try {
      let txs: Array<UnsignedTxLike | null> = []
      if (indexes.size > 1) {
        const block = await db<{ transactions?: UnsignedTxLike[] } | null>("get_block", [blockNum])
        txs = block?.transactions ?? []
      }
      await Promise.all(
        [...indexes].map(async (trxInBlock) => {
          try {
            let tx: UnsignedTxLike | null | undefined
            if (indexes.size > 1) {
              if (trxInBlock >= txs.length) return
              tx = txs[trxInBlock]
            } else {
              // An index past the block's signed transactions (a block-level virtual operation) makes the node throw.
              tx = await db<UnsignedTxLike | null>("get_transaction", [blockNum, trxInBlock]).catch(() => null)
              if (!tx || !Array.isArray(tx.operations)) return
            }
            const id = await computeTxId(tx)
            if (!id) return
            rememberTxLocation(id, { blockNum, trxInBlock })
            out.set(locKey(blockNum, trxInBlock), id)
          } catch {
            /* leave this row without an id */
          }
        }),
      )
    } catch {
      /* leave this block's rows without ids */
    }
  })
  return out
}

/** Link target for a transaction; node-sourced rows carry their location so the detail page works without the index. */
export function txPath(id: string, loc?: TxLocation | null, withLocation = false) {
  if (withLocation && loc && loc.blockNum > 0) return `/tx/${id}?block=${loc.blockNum}&trx=${loc.trxInBlock}`
  return `/tx/${id}`
}
