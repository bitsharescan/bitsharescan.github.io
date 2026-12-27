import type { Authority } from "./chain.ts"
import { fetchAccountCustomAuthorities, isAuthorityActive, type CustomAuthority } from "./customAuthority.ts"
import { db } from "./node.ts"
import { resolveAccounts } from "./directory.ts"

export const MAX_AUTH_DEPTH = 4
const PROXY_TO_SELF = "1.2.5"

export type AccountObject = {
  id: string
  name: string
  registrar: string
  lifetime_referrer: string
  owner: Authority
  active: Authority
  options: { memo_key: string; voting_account: string; votes: string[] }
}

export type AuthNode = {
  kind: "account" | "key" | "address"
  id: string
  name?: string
  weight: number
  depth: number
  cycle?: boolean
  truncated?: boolean
  owner?: AuthNode[]
  active?: AuthNode[]
  ownerThreshold?: number
  activeThreshold?: number
}

export type ProxyHop = {
  id: string
  name: string
  votes: number
  proxy: string
  proxyName: string
  self: boolean
}

export type RiskLevel = "green" | "amber" | "red"

export type RiskItem = {
  level: RiskLevel
  title: string
  detail: string
  vars?: Record<string, string | number>
}

export type AuthorityReport = {
  account: AccountObject
  ownerTree: AuthNode
  activeTree: AuthNode
  proxies: ProxyHop[]
  proxyCycle: boolean
  withdrawGiven: Array<{ id: string; authorized_account: string; withdrawal_limit: { amount: string | number; asset_id: string }; expiration: string }>
  customAuthorities: CustomAuthority[]
  risks: RiskItem[]
  accountsSeen: number
}

async function loadAccounts(ids: string[]): Promise<Map<string, AccountObject>> {
  const unique = [...new Set(ids.filter((id) => /^1\.2\.\d+$/.test(id)))]
  const map = new Map<string, AccountObject>()
  for (let i = 0; i < unique.length; i += 100) {
    const rows = (await db<Array<AccountObject | null>>("get_objects", [unique.slice(i, i + 100)])) ?? []
    for (const row of rows) if (row?.id) map.set(row.id, row)
  }
  return map
}

export async function resolveAccountInput(text: string): Promise<AccountObject> {
  const value = text.trim()
  if (!value) throw new Error("Enter an account name or 1.2.x id.")
  if (/^1\.2\.\d+$/.test(value)) {
    const map = await loadAccounts([value])
    const row = map.get(value)
    if (!row) throw new Error(`Account ${value} was not found`)
    return row
  }
  const rows = (await db<Array<AccountObject | null>>("lookup_account_names", [[value.toLowerCase()]])) ?? []
  const row = rows[0]
  if (!row?.id) throw new Error(`Account ${value} was not found`)
  return row
}

function weightSum(auth: Authority): number {
  const sum = (rows?: Array<[string, number]>) => (rows ?? []).reduce((total, [, weight]) => total + Number(weight || 0), 0)
  return sum(auth.account_auths) + sum(auth.key_auths) + sum(auth.address_auths)
}

/** Breadth-first collection of every nested account referenced by owner/active up to MAX_AUTH_DEPTH. */
async function collectNested(root: AccountObject): Promise<Map<string, AccountObject>> {
  const known = new Map<string, AccountObject>([[root.id, root]])
  let frontier = [root]
  for (let depth = 0; depth < MAX_AUTH_DEPTH && frontier.length; depth++) {
    const next: string[] = []
    for (const account of frontier) {
      for (const auth of [account.owner, account.active]) {
        for (const [id] of auth?.account_auths ?? []) if (!known.has(id)) next.push(id)
      }
    }
    if (!next.length) break
    const loaded = await loadAccounts(next)
    frontier = []
    for (const [id, row] of loaded) {
      known.set(id, row)
      frontier.push(row)
    }
    for (const id of next) if (!known.has(id)) known.set(id, null as unknown as AccountObject)
  }
  return known
}

function buildTree(account: AccountObject, role: "owner" | "active", known: Map<string, AccountObject>, depth: number, path: Set<string>): AuthNode {
  const auth = account[role]
  const node: AuthNode = {
    kind: "account",
    id: account.id,
    name: account.name,
    weight: 0,
    depth,
    ownerThreshold: account.owner?.weight_threshold,
    activeThreshold: account.active?.weight_threshold,
  }
  const children: AuthNode[] = []
  for (const [key, weight] of auth?.key_auths ?? []) children.push({ kind: "key", id: key, weight: Number(weight), depth: depth + 1 })
  for (const [address, weight] of auth?.address_auths ?? []) children.push({ kind: "address", id: address, weight: Number(weight), depth: depth + 1 })
  for (const [id, weight] of auth?.account_auths ?? []) {
    const child = known.get(id)
    if (path.has(id)) {
      children.push({ kind: "account", id, name: child?.name, weight: Number(weight), depth: depth + 1, cycle: true })
      continue
    }
    if (!child) {
      children.push({ kind: "account", id, weight: Number(weight), depth: depth + 1, truncated: true })
      continue
    }
    if (depth + 1 >= MAX_AUTH_DEPTH) {
      children.push({ kind: "account", id, name: child.name, weight: Number(weight), depth: depth + 1, truncated: (child.owner?.account_auths?.length ?? 0) + (child.active?.account_auths?.length ?? 0) > 0 })
      continue
    }
    const nextPath = new Set(path)
    nextPath.add(id)
    // A nested account authorizes with the same authority type that references it.
    const sub = buildTree(child, role, known, depth + 1, nextPath)
    sub.weight = Number(weight)
    children.push(sub)
  }
  if (role === "owner") node.owner = children
  else node.active = children
  return node
}

async function traceProxy(start: AccountObject): Promise<{ hops: ProxyHop[]; cycle: boolean }> {
  const hops: ProxyHop[] = []
  const seen = new Set<string>()
  let current: AccountObject | null = start
  let cycle = false
  for (let i = 0; i < 16 && current; i++) {
    const proxy: string = current.options?.voting_account || PROXY_TO_SELF
    const self = proxy === PROXY_TO_SELF || proxy === current.id
    let proxyName = proxy
    let next: AccountObject | null = null
    if (!self) {
      const loaded = await loadAccounts([proxy])
      next = loaded.get(proxy) ?? null
      proxyName = next?.name ?? proxy
    }
    hops.push({ id: current.id, name: current.name, votes: current.options?.votes?.length ?? 0, proxy, proxyName: self ? current.name : proxyName, self })
    if (self) break
    if (seen.has(proxy) || proxy === start.id) {
      cycle = true
      break
    }
    seen.add(current.id)
    current = next
  }
  return { hops, cycle }
}

function keysOf(auth: Authority | undefined): Set<string> {
  return new Set((auth?.key_auths ?? []).map(([key]) => key))
}

export async function auditAccount(input: string): Promise<AuthorityReport> {
  const account = await resolveAccountInput(input)
  const known = await collectNested(account)
  const ownerTree = buildTree(account, "owner", known, 0, new Set([account.id]))
  const activeTree = buildTree(account, "active", known, 0, new Set([account.id]))
  const { hops, cycle } = await traceProxy(account)

  let withdrawGiven: AuthorityReport["withdrawGiven"] = []
  let withdrawError = ""
  try {
    withdrawGiven = (await db<AuthorityReport["withdrawGiven"]>("get_withdraw_permissions_by_giver", [account.id, "1.12.0", 100])) ?? []
  } catch (error) {
    withdrawError = error instanceof Error ? error.message : String(error)
  }
  let customAuthorities: CustomAuthority[] = []
  let customError = ""
  try {
    customAuthorities = (await db<CustomAuthority[]>("get_custom_authorities_by_account", [account.id])) ?? []
  } catch {
    try {
      customAuthorities = await fetchAccountCustomAuthorities(account.id)
    } catch (error) {
      customError = error instanceof Error ? error.message : String(error)
    }
  }

  await resolveAccounts([
    account.registrar,
    ...withdrawGiven.map((row) => row.authorized_account),
    ...hops.map((hop) => hop.proxy),
  ])

  const risks: RiskItem[] = []
  const ownerKeys = keysOf(account.owner)
  const activeKeys = keysOf(account.active)
  const shared = [...ownerKeys].filter((key) => activeKeys.has(key))
  const sameAccounts = (account.owner?.account_auths ?? []).some(([id]) => (account.active?.account_auths ?? []).some(([other]) => other === id))
  if (shared.length || sameAccounts) {
    risks.push({
      level: "amber",
      title: "Owner and active share authority",
      detail: "Owner and active use the same key or account. A leaked active key can then also change the owner authority, so the account cannot be recovered from a compromised active key.",
    })
  } else {
    risks.push({ level: "green", title: "Owner and active are separate", detail: "Owner and active do not share a key or nested account." })
  }

  for (const [role, auth] of [["Owner", account.owner], ["Active", account.active]] as const) {
    const total = weightSum(auth)
    const threshold = Number(auth?.weight_threshold ?? 0)
    if (threshold <= 0 || total < threshold) {
      risks.push({
        level: "red",
        title: "{role} threshold cannot be reached",
        vars: { role },
        detail: "The weights of all keys and accounts add up to less than the threshold, so this authority can never sign.",
      })
    } else {
      risks.push({ level: "green", title: "{role} threshold is reachable", vars: { role }, detail: "The combined weights meet the threshold." })
    }
  }

  if (withdrawError) {
    risks.push({ level: "amber", title: "Withdraw permissions could not be checked", detail: withdrawError })
  } else if (withdrawGiven.length) {
    risks.push({
      level: "amber",
      title: "Active withdraw permissions",
      vars: { n: withdrawGiven.length },
      detail: "Other accounts are authorized to withdraw from this account within a periodic limit.",
    })
  } else {
    risks.push({ level: "green", title: "No withdraw permissions granted", detail: "This account has not authorized periodic withdrawals by another account." })
  }

  const activeCustom = customAuthorities.filter((row) => isAuthorityActive(row))
  if (customError) {
    risks.push({ level: "amber", title: "Custom authorities could not be checked", detail: customError })
  } else if (activeCustom.length) {
    risks.push({
      level: "amber",
      title: "Active custom authorities",
      vars: { n: activeCustom.length },
      detail: "Custom authorities let other keys or accounts execute specific operations for this account.",
    })
  } else {
    risks.push({ level: "green", title: "No active custom authorities", detail: "No custom authority currently lets others act for this account." })
  }

  const memo = account.options?.memo_key
  if (memo && (ownerKeys.has(memo) || activeKeys.has(memo))) {
    risks.push({ level: "amber", title: "Memo key equals an owner or active key", detail: "Reusing the memo key as a signing key links message decryption to spending authority." })
  } else {
    risks.push({ level: "green", title: "Memo key is separate", detail: "The memo key is not one of the owner or active keys." })
  }

  if (cycle) {
    risks.push({ level: "amber", title: "Voting proxy chain loops", detail: "The proxy chain returns to an account already in the chain." })
  }

  return {
    account,
    ownerTree,
    activeTree,
    proxies: hops,
    proxyCycle: cycle,
    withdrawGiven,
    customAuthorities,
    risks,
    accountsSeen: [...known.values()].filter(Boolean).length,
  }
}
