import { useSyncExternalStore } from "react"
import { allOpIndexes, esSearch } from "./es.ts"
import { networkHasEs } from "./network.ts"
import { isForceSettlementOrderId, isMarginCallOrderId } from "./ops.ts"
import type { OpView } from "./ops.ts"

/**
 * Distinguishes the two reasons a call order (1.8.x) can be filled:
 * - a margin call, matched against limit orders (1.7.x);
 * - a force settlement, matched against a settlement order (1.4.x).
 *
 * Every match writes its two fill_order operations back to back, so the counterparty of a fill is the
 * neighbouring operation id in the same block. Amounts alone are not enough: the market or settlement fee
 * is taken out of one side, so the two sides' pays/receives are often not exact mirrors.
 */
export type FillKind = "force-settlement" | "settled-margin" | "margin-call"

type FillSide = {
  num: number
  block: number
  orderId: string
  paysAsset: string
  paysAmount: bigint
  receivesAsset: string
  receivesAmount: bigint
  feeAsset: string
  feeAmount: bigint
}

function toBig(value: unknown): bigint | null {
  if (typeof value === "bigint") return value
  if (typeof value === "number" && Number.isFinite(value)) return BigInt(Math.trunc(value))
  if (typeof value === "string" && /^-?\d+$/.test(value.trim())) return BigInt(value.trim())
  return null
}

function sideOf(block: number, num: number, body: Record<string, unknown> | undefined): FillSide | null {
  if (!body || !num || !block) return null
  const orderId = typeof body.order_id === "string" ? body.order_id : ""
  const pays = body.pays as { amount?: unknown; asset_id?: unknown } | undefined
  const receives = body.receives as { amount?: unknown; asset_id?: unknown } | undefined
  const fee = body.fee as { amount?: unknown; asset_id?: unknown } | undefined
  if (!pays || !receives || typeof pays.asset_id !== "string" || typeof receives.asset_id !== "string") return null
  const paysAmount = toBig(pays.amount)
  const receivesAmount = toBig(receives.amount)
  if (paysAmount == null || receivesAmount == null) return null
  return {
    num,
    block,
    orderId,
    paysAsset: pays.asset_id,
    paysAmount,
    receivesAsset: receives.asset_id,
    receivesAmount,
    feeAsset: typeof fee?.asset_id === "string" ? fee.asset_id : "",
    feeAmount: toBig(fee?.amount) ?? 0n,
  }
}

function opNumOf(op: OpView): number {
  if (op.opNum) return op.opNum
  if (op.opId?.startsWith("1.11.")) return Number(op.opId.slice(5)) || 0
  return 0
}

/** Assets are swapped between the two sides of a match. */
function swapped(a: FillSide, b: FillSide): boolean {
  return a.paysAsset === b.receivesAsset && a.receivesAsset === b.paysAsset && a.paysAsset !== a.receivesAsset
}

/** Exact mirror: each side receives what the other pays. */
function exactMirror(a: FillSide, b: FillSide): boolean {
  return swapped(a, b) && a.paysAmount === b.receivesAmount && a.receivesAmount === b.paysAmount
}

/** Mirror where the difference on one asset equals the fee charged on that asset. */
function feeMirror(a: FillSide, b: FillSide): boolean {
  if (!swapped(a, b)) return false
  for (const [payer, receiver] of [[a, b], [b, a]] as const) {
    const diff = payer.paysAmount - receiver.receivesAmount
    if (diff < 0n) return false
    if (diff === 0n) continue
    const explained = [a, b].some((side) => side.feeAsset === payer.paysAsset && side.feeAmount === diff)
    if (!explained) return false
  }
  return true
}

function isCounterparty(call: FillSide, settle: FillSide): boolean {
  if (call.block !== settle.block || call.num === settle.num) return false
  if (!isMarginCallOrderId(call.orderId) || !isForceSettlementOrderId(settle.orderId)) return false
  if (!swapped(call, settle)) return false
  if (Math.abs(call.num - settle.num) === 1) return true
  return exactMirror(call, settle) || feeMirror(call, settle)
}

/** Fills seen on screen, by operation number. */
const seen = new Map<number, FillSide>()
/** 1.4.x fills loaded from the index, by block. */
const indexed = new Map<number, FillSide[]>()
/** Blocks whose index lookup finished (successfully or not). */
const checkedBlocks = new Set<number>()
/** 1.8.x operation numbers paired with a 1.4.x fill. */
const settled = new Set<number>()
const pendingBlocks = new Set<number>()

let version = 0
const listeners = new Set<() => void>()
let scheduled = false
let running = false

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getVersion() {
  return version
}

function bump() {
  version += 1
  for (const listener of listeners) listener()
}

function settlementsInBlock(block: number): FillSide[] {
  const out: FillSide[] = []
  for (const side of seen.values()) if (side.block === block && isForceSettlementOrderId(side.orderId)) out.push(side)
  for (const side of indexed.get(block) ?? []) out.push(side)
  return out
}

/** Re-pairs every known 1.8.x fill. Returns true when a new settled fill was found. */
function repair(): boolean {
  let changed = false
  const byBlock = new Map<number, FillSide[]>()
  for (const call of seen.values()) {
    if (!isMarginCallOrderId(call.orderId) || settled.has(call.num)) continue
    let list = byBlock.get(call.block)
    if (!list) byBlock.set(call.block, (list = settlementsInBlock(call.block)))
    if (list.some((settle) => isCounterparty(call, settle))) {
      settled.add(call.num)
      changed = true
    }
  }
  return changed
}

function unresolvedBlocks(): number[] {
  const blocks = new Set<number>()
  for (const call of seen.values()) {
    if (!isMarginCallOrderId(call.orderId) || settled.has(call.num)) continue
    if (checkedBlocks.has(call.block) || pendingBlocks.has(call.block)) continue
    blocks.add(call.block)
  }
  return [...blocks]
}

async function lookupBlocks(blocks: number[]): Promise<void> {
  for (const block of blocks) pendingBlocks.add(block)
  try {
    const data = await esSearch<{ block_data?: { block_num?: number }; operation_id_num?: number; operation_history?: { op_object?: Record<string, unknown> } }>(
      allOpIndexes(),
      {
        size: Math.min(10000, Math.max(100, blocks.length * 50)),
        track_total_hits: false,
        query: {
          bool: {
            filter: [
              { term: { operation_type: 4 } },
              { terms: { "block_data.block_num": blocks } },
              { prefix: { "operation_history.op_object.order_id.keyword": "1.4." } },
            ],
          },
        },
        collapse: { field: "operation_id_num" },
        _source: ["block_data.block_num", "operation_id_num", "operation_history.op_object"],
      },
    )
    for (const hit of data.hits?.hits ?? []) {
      const src = hit._source
      const block = Number(src?.block_data?.block_num ?? 0)
      const side = sideOf(block, Number(src?.operation_id_num ?? 0), src?.operation_history?.op_object)
      if (!side) continue
      const list = indexed.get(block) ?? []
      if (!list.some((item) => item.num === side.num)) list.push(side)
      indexed.set(block, list)
    }
  } catch {
    // Index unavailable: keep the local pairing and the default margin-call label.
  } finally {
    for (const block of blocks) {
      pendingBlocks.delete(block)
      checkedBlocks.add(block)
    }
  }
}

async function run(): Promise<void> {
  scheduled = false
  if (running) return
  running = true
  try {
    let changed = repair()
    const blocks = networkHasEs() ? unresolvedBlocks() : []
    if (blocks.length) {
      // One batched lookup for every block that still has an unpaired 1.8.x fill.
      await lookupBlocks(blocks)
      changed = repair() || changed
    }
    if (changed) bump()
    if (networkHasEs() && unresolvedBlocks().length) schedule()
  } finally {
    running = false
  }
}

function schedule() {
  if (scheduled) return
  scheduled = true
  queueMicrotask(() => {
    void run()
  })
}

function isFill(op: OpView): boolean {
  return op.type === 4
}

/** Records fills so they can be paired. Safe to call during render; pairing runs afterwards. */
export function rememberFillOps(ops: Iterable<OpView | null | undefined>): void {
  let added = false
  for (const op of ops) {
    if (!op || !isFill(op)) continue
    const orderId = op.body?.order_id
    if (!isMarginCallOrderId(orderId) && !isForceSettlementOrderId(orderId)) continue
    const num = opNumOf(op)
    if (!num || seen.has(num)) continue
    const side = sideOf(op.blockNum, num, op.body)
    if (!side) continue
    seen.set(num, side)
    added = true
  }
  if (added) schedule()
}

export function fillKindOf(op: OpView | null | undefined): FillKind | undefined {
  if (!op || !isFill(op)) return undefined
  const orderId = op.body?.order_id
  if (isForceSettlementOrderId(orderId)) return "force-settlement"
  if (!isMarginCallOrderId(orderId)) return undefined
  return settled.has(opNumOf(op)) ? "settled-margin" : "margin-call"
}

/** Subscribes a component to pairing results. */
export function useFillKinds(): number {
  return useSyncExternalStore(subscribe, getVersion, getVersion)
}
