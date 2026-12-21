import { currentNetwork } from "./network.ts"

/**
 * Where operation history records (1.11.x) were seen, for when the operation index (Elasticsearch) is down.
 * The node cannot look up an arbitrary 1.11.x id by itself on most nodes, but get_block_operation_history
 * lists a block's records, so remembering the block of each operation id shown from the node lets
 * #/op/1.11.x open without the index. Kept in memory and in sessionStorage, per network, capped.
 */

const MAX_ENTRIES = 500

type Cache = { map: Map<string, number>; loaded: boolean }
const caches = new Map<string, Cache>()

function storageKey() {
  return `bitscan.oploc.${currentNetwork()}`
}

function cache(): Cache {
  const net = currentNetwork()
  let c = caches.get(net)
  if (!c) {
    c = { map: new Map(), loaded: false }
    caches.set(net, c)
  }
  if (!c.loaded) {
    c.loaded = true
    try {
      const raw = sessionStorage.getItem(storageKey())
      const rows = raw ? (JSON.parse(raw) as Array<[string, number]>) : []
      for (const [opId, blockNum] of rows) {
        if (typeof opId === "string" && Number.isInteger(blockNum) && blockNum > 0) put(c, opId, blockNum)
      }
    } catch {
      /* no stored cache */
    }
  }
  return c
}

function put(c: Cache, opId: string, blockNum: number) {
  c.map.delete(opId)
  c.map.set(opId, blockNum)
  while (c.map.size > MAX_ENTRIES) {
    c.map.delete(c.map.keys().next().value as string)
  }
}

let saveTimer = 0
function scheduleSave() {
  if (saveTimer || typeof sessionStorage === "undefined") return
  saveTimer = setTimeout(() => {
    saveTimer = 0
    try {
      sessionStorage.setItem(storageKey(), JSON.stringify([...cache().map]))
    } catch {
      /* storage full or blocked: the memory cache still works */
    }
  }, 200) as unknown as number
}

export function rememberOpBlock(opId: string | undefined, blockNum: number) {
  if (!opId || !/^1\.11\.\d+$/.test(opId) || !Number.isInteger(blockNum) || blockNum <= 0) return
  put(cache(), opId, blockNum)
  scheduleSave()
}

export function rememberOpBlocks(rows: Array<{ opId?: string; blockNum: number }>) {
  for (const row of rows) rememberOpBlock(row.opId, row.blockNum)
}

export function lookupOpBlock(opId: string): number | null {
  return cache().map.get(opId) ?? null
}

/** Link target for an operation id; node-sourced rows carry their block so the detail page works without the index. */
export function opPath(opId: string, blockNum?: number, withBlock = false) {
  if (withBlock && blockNum && blockNum > 0) return `/op/${opId}?block=${blockNum}`
  return `/op/${opId}`
}
