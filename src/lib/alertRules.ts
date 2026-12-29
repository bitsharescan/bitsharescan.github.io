/**
 * Lightweight in-browser alert rules (#/watchlist?tab=alerts). Rules, baselines and triggered history live in
 * localStorage only. Evaluation runs against live RPC while the tab is open (see startRuleChecker).
 */
import { fetchFullAccount } from "./chain.ts"
import { db } from "./node.ts"
import { parseChainTime } from "./format.ts"
import { fetchPositionRatios, positionRatioKey } from "./positionRatio.ts"
import { showNotification } from "./alerts.ts"

export type RuleKind = "balance" | "witness" | "cr" | "proposal"

export type AlertRule = {
  id: string
  kind: RuleKind
  /** Account name/id, witness account, or proposal id (1.10.x). */
  target: string
  /** Balance: minimum change in BTS. Witness: minimum new missed blocks. CR: ratio percent (e.g. 180). Proposal: hours before expiry. */
  threshold: number
  enabled: boolean
  createdAt: number
  /** Last observed value used to detect changes (balance raw, missed count). */
  baseline?: string
  lastChecked?: number
  lastError?: string
  /** Proposal rules fire once. */
  fired?: boolean
}

export type AlertEvent = {
  id: string
  ruleId: string
  kind: RuleKind
  target: string
  message: string
  path: string
  at: number
  read: boolean
}

type Store = { rules: AlertRule[]; events: AlertEvent[]; notify: boolean; lastRun: number | null }

const KEY = "bitscan.alertRules"
const MAX_EVENTS = 100
export const RULE_POLL_MS = 60_000
const listeners = new Set<() => void>()
let cache: Store | null = null

const KINDS: RuleKind[] = ["balance", "witness", "cr", "proposal"]

export function parseRules(raw: unknown): AlertRule[] {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === "object" && Array.isArray((raw as { rules?: unknown }).rules) ? (raw as { rules: unknown[] }).rules : []
  const out: AlertRule[] = []
  for (const row of list) {
    if (!row || typeof row !== "object") continue
    const item = row as Record<string, unknown>
    const kind = item.kind as RuleKind
    const target = typeof item.target === "string" ? item.target.trim() : ""
    const threshold = Number(item.threshold)
    if (!KINDS.includes(kind) || !target || !Number.isFinite(threshold) || threshold < 0) continue
    out.push({
      id: typeof item.id === "string" && item.id ? item.id : `${kind}-${target}-${out.length}`,
      kind,
      target,
      threshold,
      enabled: item.enabled !== false,
      createdAt: typeof item.createdAt === "number" ? item.createdAt : Date.now(),
      baseline: typeof item.baseline === "string" ? item.baseline : undefined,
      fired: item.fired === true,
    })
  }
  return out
}

function parseEvents(raw: unknown): AlertEvent[] {
  if (!Array.isArray(raw)) return []
  const out: AlertEvent[] = []
  for (const row of raw) {
    if (!row || typeof row !== "object") continue
    const item = row as Record<string, unknown>
    if (typeof item.message !== "string" || !KINDS.includes(item.kind as RuleKind)) continue
    out.push({
      id: String(item.id ?? `${item.at}-${out.length}`),
      ruleId: String(item.ruleId ?? ""),
      kind: item.kind as RuleKind,
      target: String(item.target ?? ""),
      message: item.message,
      path: typeof item.path === "string" ? item.path : "/watchlist?tab=alerts",
      at: typeof item.at === "number" ? item.at : Date.now(),
      read: item.read === true,
    })
  }
  return out.slice(0, MAX_EVENTS)
}

export function parseRuleStore(raw: unknown): Store {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  return {
    rules: parseRules(src.rules),
    events: parseEvents(src.events),
    notify: src.notify === true,
    lastRun: typeof src.lastRun === "number" ? src.lastRun : null,
  }
}

function read(): Store {
  if (cache) return cache
  try {
    cache = parseRuleStore(JSON.parse(localStorage.getItem(KEY) || "null"))
  } catch {
    cache = { rules: [], events: [], notify: false, lastRun: null }
  }
  return cache
}

function write(next: Store) {
  cache = next
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    /* private mode */
  }
  for (const fn of listeners) fn()
}

export function getRuleStore(): Store {
  return read()
}

export function subscribeRules(fn: () => void) {
  listeners.add(fn)
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY) {
      cache = null
      fn()
    }
  }
  if (typeof window !== "undefined") window.addEventListener("storage", onStorage)
  return () => {
    listeners.delete(fn)
    if (typeof window !== "undefined") window.removeEventListener("storage", onStorage)
  }
}

export function addRule(kind: RuleKind, target: string, threshold: number): AlertRule | null {
  const clean = target.trim().replace(/^@/, "")
  if (!clean || !Number.isFinite(threshold) || threshold < 0) return null
  const rule: AlertRule = { id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, kind, target: clean, threshold, enabled: true, createdAt: Date.now() }
  const store = read()
  write({ ...store, rules: [rule, ...store.rules] })
  return rule
}

export function updateRule(id: string, patch: Partial<Pick<AlertRule, "enabled" | "threshold" | "target">>) {
  const store = read()
  write({ ...store, rules: store.rules.map((rule) => (rule.id === id ? { ...rule, ...patch, baseline: patch.target ? undefined : rule.baseline, fired: false } : rule)) })
}

export function removeRule(id: string) {
  const store = read()
  write({ ...store, rules: store.rules.filter((rule) => rule.id !== id) })
}

export function setRuleNotify(on: boolean) {
  write({ ...read(), notify: on })
}

export function markAllRead() {
  const store = read()
  write({ ...store, events: store.events.map((event) => ({ ...event, read: true })) })
}

export function clearEvents() {
  write({ ...read(), events: [] })
}

export function unreadCount(store: Store = read()): number {
  return store.events.filter((event) => !event.read).length
}

export function exportRules(): { rules: AlertRule[]; events: AlertEvent[]; notify: boolean } {
  const store = read()
  return { rules: store.rules, events: store.events, notify: store.notify }
}

export function importRules(raw: unknown): number {
  const incoming = parseRules(raw)
  if (!incoming.length) return 0
  const store = read()
  const keep = store.rules.filter((rule) => !incoming.some((item) => item.kind === rule.kind && item.target.toLowerCase() === rule.target.toLowerCase()))
  write({ ...store, rules: [...incoming, ...keep] })
  return incoming.length
}

/** Pure decision helpers (unit tested). */
export function balanceChanged(baselineRaw: string | undefined, currentRaw: string, thresholdBts: number): { changed: boolean; deltaBts: number } {
  if (baselineRaw == null) return { changed: false, deltaBts: 0 }
  let delta: bigint
  try {
    delta = BigInt(currentRaw) - BigInt(baselineRaw)
  } catch {
    return { changed: false, deltaBts: 0 }
  }
  const deltaBts = Number(delta) / 1e5
  return { changed: Math.abs(deltaBts) >= thresholdBts && delta !== 0n, deltaBts }
}

export function missedIncreased(baseline: string | undefined, current: number, threshold: number): boolean {
  if (baseline == null) return false
  const before = Number(baseline)
  if (!Number.isFinite(before)) return false
  return current - before >= Math.max(1, threshold)
}

export function proposalExpiringSoon(expiration: string | undefined, hours: number, now = Date.now()): boolean {
  const at = parseChainTime(expiration)
  if (!Number.isFinite(at)) return false
  return at > now && at - now <= hours * 3_600_000
}

function fmt(n: number, digits = 5): string {
  return n.toLocaleString("en-US", { maximumFractionDigits: digits })
}

async function evaluate(rule: AlertRule): Promise<{ patch: Partial<AlertRule>; event?: Omit<AlertEvent, "id" | "at" | "read"> }> {
  if (rule.kind === "balance") {
    const full = await fetchFullAccount(rule.target)
    const raw = String(full.balances.find((row) => row.asset_type === "1.3.0")?.balance ?? 0)
    const { changed, deltaBts } = balanceChanged(rule.baseline, raw, rule.threshold)
    return {
      patch: { baseline: changed || rule.baseline == null ? raw : rule.baseline },
      event: changed
        ? {
            ruleId: rule.id,
            kind: rule.kind,
            target: rule.target,
            message: `${full.account.name}: BTS balance ${deltaBts > 0 ? "+" : ""}${fmt(deltaBts)} (now ${fmt(Number(raw) / 1e5)})`,
            path: `/account/${encodeURIComponent(full.account.name)}`,
          }
        : undefined,
    }
  }
  if (rule.kind === "witness") {
    const witness = await db<{ total_missed?: number; witness_account?: string } | null>("get_witness_by_account", [rule.target])
    if (!witness) throw new Error(`${rule.target} is not a witness`)
    const missed = Number(witness.total_missed ?? 0)
    const fired = missedIncreased(rule.baseline, missed, rule.threshold)
    const before = Number(rule.baseline ?? missed)
    return {
      patch: { baseline: String(missed) },
      event: fired
        ? { ruleId: rule.id, kind: rule.kind, target: rule.target, message: `Witness ${rule.target}: missed blocks ${before} -> ${missed}`, path: "/witnesses" }
        : undefined,
    }
  }
  if (rule.kind === "cr") {
    const full = await fetchFullAccount(rule.target)
    const calls = full.call_orders ?? []
    if (!calls.length) return { patch: {} }
    const ratios = await fetchPositionRatios(calls as never)
    let lowest: { ratio: number; id: string } | null = null
    calls.forEach((row, index) => {
      const info = ratios.get(positionRatioKey(row as never, index))
      const ratio = info?.ratio
      if (ratio != null && Number.isFinite(ratio) && (!lowest || ratio < lowest.ratio)) lowest = { ratio, id: row.id ?? "" }
    })
    if (!lowest) return { patch: {} }
    const pct = (lowest as { ratio: number }).ratio * 100
    const below = pct < rule.threshold
    // Fire when crossing below; re-arm once it is back above the threshold.
    const event =
      below && !rule.fired
        ? { ruleId: rule.id, kind: rule.kind, target: rule.target, message: `${full.account.name}: collateral ratio ${fmt(pct, 1)}% is below ${fmt(rule.threshold, 1)}%`, path: `/account/${encodeURIComponent(full.account.name)}` }
        : undefined
    return { patch: { fired: below }, event }
  }
  const id = rule.target.startsWith("1.10.") ? rule.target : `1.10.${rule.target}`
  const rows = await db<Array<{ id?: string; expiration_time?: string } | null>>("get_objects", [[id]])
  const proposal = rows?.[0]
  if (!proposal?.id) return { patch: {}, event: rule.fired ? undefined : undefined }
  const soon = proposalExpiringSoon(proposal.expiration_time, rule.threshold)
  return {
    patch: { fired: soon ? true : rule.fired },
    event:
      soon && !rule.fired
        ? { ruleId: rule.id, kind: rule.kind, target: id, message: `Proposal ${id} expires within ${fmt(rule.threshold, 1)} h (${proposal.expiration_time} UTC)`, path: `/proposal/${id}` }
        : undefined,
  }
}

let running: Promise<number> | null = null

/** Evaluate every enabled rule once. Returns the number of newly triggered alerts. */
export function checkRulesNow(): Promise<number> {
  if (running) return running
  running = (async () => {
    const rules = read().rules
    const patches = new Map<string, Partial<AlertRule>>()
    const fresh: AlertEvent[] = []
    for (const rule of rules) {
      if (!rule.enabled) continue
      try {
        const result = await evaluate(rule)
        patches.set(rule.id, { ...result.patch, lastChecked: Date.now(), lastError: undefined })
        if (result.event) fresh.push({ ...result.event, id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, at: Date.now(), read: false })
      } catch (error) {
        patches.set(rule.id, { lastChecked: Date.now(), lastError: error instanceof Error ? error.message : String(error) })
      }
    }
    const store = read()
    write({
      ...store,
      rules: store.rules.map((rule) => (patches.has(rule.id) ? { ...rule, ...patches.get(rule.id) } : rule)),
      events: [...fresh, ...store.events].slice(0, MAX_EVENTS),
      lastRun: Date.now(),
    })
    if (fresh.length && store.notify && typeof Notification !== "undefined" && Notification.permission === "granted") {
      for (const event of fresh) showNotification("BitSharesScan alert", event.message, event.path, event.id)
    }
    return fresh.length
  })().finally(() => {
    running = null
  })
  return running
}

let started = 0

/** Poll enabled rules every minute while the tab is open. Reference counted. */
export function startRuleChecker(): () => void {
  started += 1
  let timer = 0
  if (started === 1 && typeof window !== "undefined") {
    const tick = () => {
      if (read().rules.some((rule) => rule.enabled)) void checkRulesNow().catch(() => undefined)
    }
    window.setTimeout(tick, 4000)
    timer = window.setInterval(tick, RULE_POLL_MS)
    timerStore = timer
  }
  return () => {
    started -= 1
    if (started <= 0 && timerStore) {
      window.clearInterval(timerStore)
      timerStore = 0
    }
  }
}
let timerStore = 0
