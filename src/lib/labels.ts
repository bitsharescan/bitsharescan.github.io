import { fetchCommittee, fetchWitnesses } from "./chain.ts"
import { currentNetwork, type NetworkId } from "./network.ts"

/**
 * Curated name tags for well-known BitShares accounts.
 *
 * System accounts are reserved at genesis in bitshares-core
 * (`libraries/chain/db_genesis.cpp` and `libraries/protocol/include/graphene/protocol/config.hpp`):
 * committee-account 1.2.0, witness-account 1.2.1, relaxed-committee-account 1.2.2,
 * null-account 1.2.3, temp-account 1.2.4, proxy-to-self 1.2.5.
 *
 * Exchange labels are a curated local list (account name → venue), resolved
 * by name. Do not invent entries without a source.
 *
 * Active witnesses and committee members are loaded from the connected node
 * and tagged "Witness" / "Committee".
 */

export type TagKind = "system" | "witness" | "committee" | "exchange" | "gateway" | "faucet"

/** Wallet role, only set when the account name itself says so (e.g. aex-bts-deposit-wallet). */
export type ExchangeRole = "deposit" | "withdrawal" | "hot" | "cold"

export type AccountTag = {
  kind: TagKind
  /** English UI key, passed through t(). */
  label: string
  /** Venue name shown after the kind, e.g. "Gate" in "Exchange · Gate". */
  detail?: string
  /** Exchange wallet role, when the curated entry records one. */
  role?: ExchangeRole
}

type StaticEntry = { name: string; id: string; tags: AccountTag[] }

const SYSTEM: AccountTag = { kind: "system", label: "System" }
const exchange = (venue: string, role?: ExchangeRole): AccountTag =>
  role ? { kind: "exchange", label: "Exchange", detail: venue, role } : { kind: "exchange", label: "Exchange", detail: venue }
/** Account-registration faucet (registrar that pays new accounts' registration fees). */
const faucet = (name: string): AccountTag => ({ kind: "faucet", label: "Faucet", detail: name })

const STATIC_ENTRIES: StaticEntry[] = [
  { name: "committee-account", id: "1.2.0", tags: [SYSTEM] },
  { name: "witness-account", id: "1.2.1", tags: [SYSTEM] },
  { name: "relaxed-committee-account", id: "1.2.2", tags: [SYSTEM] },
  { name: "null-account", id: "1.2.3", tags: [SYSTEM] },
  { name: "temp-account", id: "1.2.4", tags: [SYSTEM] },
  { name: "proxy-to-self", id: "1.2.5", tags: [SYSTEM] },
  { name: "gate-io-bts66", id: "1.2.881242", tags: [exchange("Gate")] },
  { name: "gate-bts-off001", id: "1.2.891553", tags: [exchange("Gate")] },
  { name: "bit2020bts", id: "1.2.1698075", tags: [exchange("ZB")] },
  { name: "zbsend001", id: "1.2.814225", tags: [exchange("ZB")] },
  { name: "zbbts001", id: "1.2.814231", tags: [exchange("ZB")] },
  // Added 2026-12-20 as named by the user; ids checked on-chain (api.bts.mobi get_account_by_name).
  { name: "zbsend", id: "1.2.436667", tags: [exchange("ZB")] },
  { name: "chbts", id: "1.2.224015", tags: [exchange("ZB")] },
  { name: "chsend", id: "1.2.224033", tags: [exchange("ZB")] },
  { name: "aex-bts-withdrawal-wallet", id: "1.2.454190", tags: [exchange("AEX", "withdrawal")] },
  { name: "aex-bts-deposit-wallet", id: "1.2.453016", tags: [exchange("AEX", "deposit")] },
  { name: "aex-bitcny-deposit-wallet", id: "1.2.454152", tags: [exchange("AEX", "deposit")] },
  { name: "aex-bitcny-withdrawal-wallet", id: "1.2.458848", tags: [exchange("AEX", "withdrawal")] },
  { name: "polo-wallet-03", id: "1.2.1830666", tags: [exchange("Poloniex")] },
  // Evidence (checked 2026-12-06 against ES + node): same registrar (onboarding.bitshares.foundation) and referrer
  // (bitshares-services) as polo-wallet-03, account id 1.2.1834073 created three weeks later (2024-07-05); it only ever
  // sends BTS to polo-wallet-03 (2 BTS test transfer 2024-07-18, then 5,760,000 BTS on 2024-12-05) and was funded in bulk
  // by Gate's hot wallet with memos on 2024-07-30. Only 30 operations in its history, none other than those transfers.
  { name: "polo-2024-abcd", id: "1.2.1834073", tags: [exchange("Poloniex")] },
  { name: "poloniexwallet", id: "1.2.20067", tags: [exchange("Poloniex")] },
  { name: "mxccom", id: "1.2.1720172", tags: [exchange("MEXC")] },
  { name: "binance-bts-1", id: "1.2.463816", tags: [exchange("Binance", "deposit")] },
  { name: "binance-bitshares-tss1", id: "1.2.1819140", tags: [exchange("Binance")] },
  { name: "binance-bitshares-gvbdb84k6h", id: "1.2.463833", tags: [exchange("Binance")] },
  { name: "binance-bts-0103", id: "1.2.1820306", tags: [exchange("Binance")] },
  { name: "binance-5", id: "1.2.1159825", tags: [exchange("Binance")] },
  { name: "binance-cold-1", id: "1.2.479516", tags: [exchange("Binance", "cold")] },
  { name: "binance-cold-2", id: "1.2.1120962", tags: [exchange("Binance", "cold")] },
  { name: "binance-cold-3", id: "1.2.1121413", tags: [exchange("Binance", "cold")] },
  { name: "bittrex-deposit", id: "1.2.22583", tags: [exchange("Bittrex", "deposit")] },
  { name: "hitbtc-exchange", id: "1.2.891852", tags: [exchange("HitBTC")] },
  { name: "coinex-deposit", id: "1.2.1788982", tags: [exchange("CoinEx", "deposit")] },
  { name: "coinex-hot", id: "1.2.1788979", tags: [exchange("CoinEx", "hot")] },
  { name: "coinex-bts-11", id: "1.2.1828369", tags: [exchange("CoinEx")] },
  { name: "coinex-bts-22", id: "1.2.1828370", tags: [exchange("CoinEx")] },
  { name: "huobi-pro", id: "1.2.813676", tags: [exchange("Huobi")] },
  { name: "huobi-bts-withdrawal", id: "1.2.813681", tags: [exchange("Huobi", "withdrawal")] },
  { name: "indodax-cold", id: "1.2.1704337", tags: [exchange("Indodax", "cold")] },
  { name: "bitcoinindonesia", id: "1.2.35250", tags: [exchange("Indodax")] },
  { name: "bterdeposit", id: "1.2.9173", tags: [exchange("Bter", "deposit")] },
  { name: "yun-bts", id: "1.2.96993", tags: [exchange("Yunbi")] },
  { name: "a2dcdf323a8a576408f62604b17a8a52", id: "1.2.421868", tags: [exchange("BigONE")] },
  // Account-registration faucets (registrars), as named by the user on 2026-12-08. These are not exchanges, so
  // exchangeAccounts() (exchange flows board) leaves them out.
  { name: "cryptobridge", id: "1.2.374566", tags: [faucet("CryptoBridge")] },
  { name: "openledger", id: "1.2.96393", tags: [faucet("OpenLedger")] },
  { name: "icowallet.reg", id: "1.2.385725", tags: [faucet("ICOWallet")] },
  { name: "onboarding.bitshares.foundation", id: "1.2.450921", tags: [faucet("BitShares Foundation")] },
  { name: "citadel", id: "1.2.694571", tags: [faucet("Citadel")] },
  { name: "bts-unicorn", id: "1.2.1113662", tags: [faucet("BTS Unicorn")] },
  { name: "deex-faucet", id: "1.2.643864", tags: [faucet("DEEX")] },
  { name: "gdex-faucet", id: "1.2.466046", tags: [faucet("GDEX")] },
  { name: "algo-reg", id: "1.2.1066089", tags: [faucet("Algo")] },
  { name: "register.hellobts", id: "1.2.380507", tags: [faucet("HelloBTS")] },
  { name: "superledger.reg", id: "1.2.520432", tags: [faucet("Superledger")] },
  { name: "bts.api", id: "1.2.17266", tags: [faucet("BTS API")] },
]

/** Logo file (public/exchanges/<slug>.png) for each curated exchange venue. */
const EXCHANGE_LOGOS: Record<string, string> = {
  Gate: "gate",
  ZB: "zb",
  AEX: "aex",
  Poloniex: "poloniex",
  MEXC: "mexc",
  Binance: "binance",
  Bittrex: "bittrex",
  HitBTC: "hitbtc",
  CoinEx: "coinex",
  Huobi: "huobi",
  Indodax: "indodax",
  Bter: "bter",
  Yunbi: "yunbi",
  BigONE: "bigone",
}

/** URL of the venue logo, or null when there is none. Relative base so it works on any static host. */
export function exchangeLogoUrl(venue: string | undefined): string | null {
  const slug = venue ? EXCHANGE_LOGOS[venue] : undefined
  return slug ? `${import.meta.env.BASE_URL}exchanges/${slug}.png` : null
}

/** Route slug of a venue label, e.g. "Binance" -> "binance" (used by #/accounts/label/<slug>). */
export function exchangeLabelSlug(venue: string): string {
  return venue.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-")
}

export function labelPath(venue: string): string {
  return `/accounts/label/${encodeURIComponent(exchangeLabelSlug(venue))}`
}

/** English UI key for a wallet role. */
export const ROLE_LABEL: Record<ExchangeRole, string> = {
  deposit: "Deposit",
  withdrawal: "Withdrawal",
  hot: "Hot Wallet",
  cold: "Cold Wallet",
}

/** Curated exchange accounts carrying the label `slug`, in list order. */
export function exchangeAccountsForLabel(slug: string): { venue: string; accounts: Array<{ name: string; id: string; role?: ExchangeRole }> } | null {
  const want = decodeURIComponent(slug).trim().toLowerCase()
  let venue: string | null = null
  const accounts: Array<{ name: string; id: string; role?: ExchangeRole }> = []
  for (const entry of STATIC_ENTRIES) {
    const tag = entry.tags.find((item) => item.kind === "exchange")
    if (!tag?.detail || exchangeLabelSlug(tag.detail) !== want) continue
    venue = tag.detail
    accounts.push({ name: entry.name, id: entry.id, role: tag.role })
  }
  return venue ? { venue, accounts } : null
}

/** Every curated exchange label (venue), sorted by name. */
export function exchangeLabels(): string[] {
  return [...new Set(exchangeAccounts().map((row) => row.venue))].sort()
}

const staticByKey = new Map<string, AccountTag[]>()
for (const entry of STATIC_ENTRIES) {
  staticByKey.set(entry.name, entry.tags)
  staticByKey.set(entry.id, entry.tags)
}

/** Every curated exchange account, for balance and flow boards. */
export function exchangeAccounts(): Array<{ name: string; id: string; venue: string }> {
  const out: Array<{ name: string; id: string; venue: string }> = []
  for (const entry of STATIC_ENTRIES) {
    const tag = entry.tags.find((item) => item.kind === "exchange")
    if (tag) out.push({ name: entry.name, id: entry.id, venue: tag.detail ?? tag.label })
  }
  return out
}

/** Display detail of a curated entry: the exchange venue, else the faucet name. */
function curatedDetail(entry: StaticEntry): string | undefined {
  const tag = entry.tags.find((item) => item.kind === "exchange") ?? entry.tags.find((item) => item.kind === "faucet")
  return tag?.detail
}

/**
 * Curated accounts whose name, id, exchange name or faucet name starts with `prefix`, so "gate" and "mexc" find the exchange wallets
 * even when the account name does not spell the venue.
 */
export function knownAccountsMatching(prefix: string): Array<{ name: string; id: string; venue?: string }> {
  const q = prefix.trim().toLowerCase()
  if (!q) return []
  return STATIC_ENTRIES.filter((entry) => {
    if (entry.name.startsWith(q) || entry.id === q || entry.id.startsWith(q)) return true
    const venue = curatedDetail(entry)?.toLowerCase()
    return Boolean(venue && q.length >= 2 && venue.startsWith(q))
  }).map((entry) => ({ name: entry.name, id: entry.id, venue: curatedDetail(entry) }))
}

/** True when `name` (an account name or 1.2.x id) is in the curated list: exchange wallets and system accounts. */
export function isKnownAccount(name: string): boolean {
  return staticByKey.has(name.trim().toLowerCase())
}

const ROLE_KEY = "bitscan.role-tags"
const ROLE_TTL_MS = 10 * 60 * 1000

type RoleSnapshot = {
  network: NetworkId
  at: number
  /** key (name or 1.2.x id) -> tag kinds present */
  roles: Record<string, TagKind[]>
}

let roles: RoleSnapshot | null = loadCachedRoles()
let inflight: Promise<void> | null = null
const listeners = new Set<() => void>()

function loadCachedRoles(): RoleSnapshot | null {
  try {
    const raw = sessionStorage.getItem(ROLE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as RoleSnapshot
    if (!parsed || typeof parsed !== "object" || !parsed.roles) return null
    if (parsed.network !== currentNetwork()) return null
    if (Date.now() - parsed.at > ROLE_TTL_MS) return null
    return parsed
  } catch {
    return null
  }
}

function saveCachedRoles(snapshot: RoleSnapshot) {
  try {
    sessionStorage.setItem(ROLE_KEY, JSON.stringify(snapshot))
  } catch {
    /* private mode */
  }
}

function emit() {
  for (const fn of listeners) fn()
}

export function subscribeAccountTags(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

function roleTagsFor(key: string): AccountTag[] {
  if (!roles) return []
  const kinds = roles.roles[key]
  if (!kinds?.length) return []
  const out: AccountTag[] = []
  if (kinds.includes("witness")) out.push({ kind: "witness", label: "Witness" })
  if (kinds.includes("committee")) out.push({ kind: "committee", label: "Committee" })
  return out
}

export function tagsForAccount(...keys: Array<string | null | undefined>): AccountTag[] {
  const seen = new Set<string>()
  const out: AccountTag[] = []
  for (const key of keys) {
    if (!key) continue
    for (const tag of staticByKey.get(key) ?? []) {
      if (seen.has(tag.kind)) continue
      seen.add(tag.kind)
      out.push(tag)
    }
    for (const tag of roleTagsFor(key)) {
      if (seen.has(tag.kind)) continue
      seen.add(tag.kind)
      out.push(tag)
    }
  }
  return out
}

export function ensureAccountRoleTags(): Promise<void> {
  const network = currentNetwork()
  if (roles && roles.network === network && Date.now() - roles.at < ROLE_TTL_MS) {
    return Promise.resolve()
  }
  if (inflight) return inflight
  inflight = (async () => {
    try {
      const [witnesses, committee] = await Promise.all([fetchWitnesses(), fetchCommittee()])
      if (currentNetwork() !== network) return
      const map: Record<string, TagKind[]> = {}
      const add = (key: string, kind: TagKind) => {
        if (!key) return
        const list = map[key] ?? (map[key] = [])
        if (!list.includes(kind)) list.push(kind)
      }
      for (const row of witnesses.rows) {
        if (!row.active) continue
        add(row.account, "witness")
        add(row.name, "witness")
      }
      for (const row of committee.rows) {
        if (!row.active) continue
        add(row.account, "committee")
        add(row.name, "committee")
      }
      roles = { network, at: Date.now(), roles: map }
      saveCachedRoles(roles)
      emit()
    } catch {
      /* leave whatever we already have */
    } finally {
      inflight = null
    }
  })()
  return inflight
}

export const TAG_CLASS: Record<TagKind, string> = {
  system: "bg-chip text-muted",
  witness: "bg-chip text-link",
  committee: "bg-emerald-50 text-emerald-800 dim:bg-emerald-950/50 dim:text-emerald-300 black:bg-emerald-950/40 black:text-emerald-300",
  exchange: "bg-amber-50 text-amber-900 dim:bg-amber-950/50 dim:text-amber-200 black:bg-amber-950/40 black:text-amber-200",
  gateway: "bg-amber-50 text-amber-900 dim:bg-amber-950/50 dim:text-amber-200 black:bg-amber-950/40 black:text-amber-200",
  faucet: "bg-sky-50 text-sky-800 dim:bg-sky-950/50 dim:text-sky-200 black:bg-sky-950/40 black:text-sky-200",
}
