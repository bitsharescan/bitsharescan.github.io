import { asBig, parseChainTime } from "./format.ts"
import { db } from "./node.ts"
import type { WorkerRow } from "./chain.ts"

export type WorkerBudget = {
  /** Unclaimed balance of the worker's vesting balance (1.13.x), raw core units. Null when the worker has none or it could not be read. */
  unpaid: bigint | null
  totalDays: number
  elapsedDays: number
  remainingDays: number
  /** daily pay × total days of the worker period, raw core units. */
  totalBudget: bigint
  /** daily pay × remaining days, raw core units. An estimate: actual pay depends on votes each maintenance interval. */
  remainingBudget: bigint
}

const DAY_MS = 86_400_000

export function workerPeriod(row: Pick<WorkerRow, "begin" | "end" | "dailyPay">, now: number) {
  const begin = parseChainTime(row.begin)
  const end = parseChainTime(row.end)
  const totalDays = Number.isFinite(begin) && Number.isFinite(end) && end > begin ? (end - begin) / DAY_MS : 0
  const elapsedDays = Number.isFinite(begin) ? Math.min(totalDays, Math.max(0, (now - begin) / DAY_MS)) : 0
  const remainingDays = Math.max(0, totalDays - elapsedDays)
  const daily = asBig(row.dailyPay)
  // Budgets are whole core units; scale days by 1000 to keep fractional days.
  const totalBudget = (daily * BigInt(Math.round(totalDays * 1000))) / 1000n
  const remainingBudget = (daily * BigInt(Math.round(remainingDays * 1000))) / 1000n
  return { totalDays, elapsedDays, remainingDays, totalBudget, remainingBudget }
}

/** Unpaid vesting balances and period budgets for the given workers. */
export async function fetchWorkerBudgets(rows: WorkerRow[], now = Date.now()): Promise<Map<string, WorkerBudget>> {
  const ids = [...new Set(rows.map((row) => row.vestingId).filter((id) => /^1\.13\.\d+$/.test(id)))]
  const unpaidById = new Map<string, bigint>()
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50)
    const objects = await db<Array<{ id?: string; balance?: { amount?: string | number } } | null>>("get_objects", [chunk]).catch(() => [])
    for (const object of objects ?? []) {
      if (object?.id) unpaidById.set(object.id, asBig(object.balance?.amount ?? 0))
    }
  }
  const out = new Map<string, WorkerBudget>()
  for (const row of rows) {
    out.set(row.id, {
      unpaid: row.vestingId && unpaidById.has(row.vestingId) ? unpaidById.get(row.vestingId)! : null,
      ...workerPeriod(row, now),
    })
  }
  return out
}
