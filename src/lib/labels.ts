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

const exchange = (venue: string, role?: ExchangeRole): AccountTag =>
  role ? { kind: "exchange", label: "Exchange", detail: venue, role } : { kind: "exchange", label: "Exchange", detail: venue }
/** Account-registration faucet (registrar that pays new accounts' registration fees). */
const faucet = (name: string): AccountTag => ({ kind: "faucet", label: "Faucet", detail: name })

/** Reserved protocol accounts and the maintenance buyback account, with the role each one plays. */
export type SystemAccountRole = { id: string; name: string; label: string; description: string }

const SYSTEM_ROLES: SystemAccountRole[] = [
  { id: "1.2.0", name: "committee-account", label: "Committee account", description: "Reserved protocol account that represents the committee. Committee proposals and global parameter changes are recorded under it." },
  { id: "1.2.1", name: "witness-account", label: "Witness account", description: "Reserved protocol account that represents the witnesses. Witness proposals are recorded under it." },
  { id: "1.2.2", name: "relaxed-committee-account", label: "Relaxed committee account", description: "Reserved protocol account used by relaxed committee authorities." },
  { id: "1.2.3", name: "null-account", label: "Burn account", description: "Burn account (null-account). Funds sent to it can never be spent again, so a transfer to it destroys those funds." },
  { id: "1.2.4", name: "temp-account", label: "Temporary account", description: "Temporary protocol account (temp-account). Confidential transfers are recorded under it; their fees are paid out of the blinded inputs, and its balance stays zero." },
  { id: "1.2.5", name: "proxy-to-self", label: "Proxy to self", description: "Reserved protocol account used as the voting proxy setting that means “vote directly, no proxy”." },
  { id: "1.2.107093", name: "stealth-buyback", label: "Buyback account", description: "Maintenance buyback account (stealth-buyback). During maintenance it places buyback orders that the chain cancels right away." },
]

const systemRoleByKey = new Map<string, SystemAccountRole>()
for (const role of SYSTEM_ROLES) {
  systemRoleByKey.set(role.id, role)
  systemRoleByKey.set(role.name, role)
}

/** Role of a reserved system account or the buyback account, or null for ordinary accounts. */
export function systemAccountRole(...keys: Array<string | null | undefined>): SystemAccountRole | null {
  for (const key of keys) {
    const role = key ? systemRoleByKey.get(key) : undefined
    if (role) return role
  }
  return null
}

const systemTag = (label: string): AccountTag => ({ kind: "system", label })

const STATIC_ENTRIES: StaticEntry[] = [
  ...SYSTEM_ROLES.map((role) => ({ name: role.name, id: role.id, tags: [systemTag(role.label)] })),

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
  // Added 2026-12-20 from the exchange-account discovery report (sections 1-3), as requested by the user;
  // ids checked on-chain (api.bts.mobi and api.bitshares.dev get_accounts).
  { name: "huobi-withdrawal", id: "1.2.813680", tags: [exchange("Huobi", "withdrawal")] },
  { name: "huobi-deposit", id: "1.2.813677", tags: [exchange("Huobi", "deposit")] },
  { name: "huobi-bts-deposit", id: "1.2.813679", tags: [exchange("Huobi", "deposit")] },
  { name: "cloud-deposit", id: "1.2.1063175", tags: [exchange("Huobi", "deposit")] },
  { name: "cloud-withdrawal", id: "1.2.1063176", tags: [exchange("Huobi", "withdrawal")] },
  { name: "zbbts", id: "1.2.433332", tags: [exchange("ZB", "deposit")] },
  { name: "bitkkchubei002", id: "1.2.809079", tags: [exchange("ZB")] },
  { name: "btschbtc", id: "1.2.224081", tags: [exchange("ZB")] },
  { name: "mer-btssend-1", id: "1.2.1047244", tags: [exchange("ZB")] },
  { name: "mer-bts-1", id: "1.2.1047243", tags: [exchange("ZB")] },
  { name: "chbtc", id: "1.2.2629", tags: [exchange("ZB")] },
  { name: "exxsend001", id: "1.2.814237", tags: [exchange("EXX", "withdrawal")] },
  { name: "exxbts", id: "1.2.436668", tags: [exchange("EXX")] },
  { name: "exxbts001", id: "1.2.814236", tags: [exchange("EXX")] },
  { name: "poloniexcoldstorage", id: "1.2.24484", tags: [exchange("Poloniex", "cold")] },
  { name: "polo-wallet-01", id: "1.2.1830586", tags: [exchange("Poloniex")] },
  { name: "polo-wallet-02", id: "1.2.1830587", tags: [exchange("Poloniex")] },
  { name: "mxc-bts-666", id: "1.2.1713736", tags: [exchange("MEXC")] },
  { name: "mxcco", id: "1.2.1720168", tags: [exchange("MEXC")] },
  { name: "mxcnbs", id: "1.2.1792368", tags: [exchange("MEXC")] },
  { name: "yunbi-cold-wallet", id: "1.2.29211", tags: [exchange("Yunbi", "cold")] },
  { name: "yunbi-granary", id: "1.2.170580", tags: [exchange("Yunbi")] },
  { name: "yunbi-exchange", id: "1.2.36093", tags: [exchange("Yunbi")] },
  { name: "yunbi-hotwallet", id: "1.2.35958", tags: [exchange("Yunbi", "hot")] },
  { name: "hitbtc-payout", id: "1.2.891855", tags: [exchange("HitBTC", "withdrawal")] },
  { name: "btercom", id: "1.2.9159", tags: [exchange("Bter")] },
  { name: "gate-io-bts", id: "1.2.697136", tags: [exchange("Gate")] },
  { name: "upbit-hot", id: "1.2.1789413", tags: [exchange("Upbit", "hot")] },
  { name: "upbit-user", id: "1.2.1789414", tags: [exchange("Upbit", "deposit")] },
  { name: "upbit-branch", id: "1.2.1689019", tags: [exchange("Upbit")] },
  { name: "dunamu-hot", id: "1.2.1539481", tags: [exchange("Upbit", "hot")] },
  { name: "dunamu-user", id: "1.2.1539490", tags: [exchange("Upbit", "deposit")] },
  { name: "probit-bts", id: "1.2.1742249", tags: [exchange("ProBit", "deposit")] },
  { name: "probit-bts-red", id: "1.2.1749888", tags: [exchange("ProBit", "withdrawal")] },
  { name: "probit-bts-yellow", id: "1.2.1749890", tags: [exchange("ProBit")] },
  { name: "bitcc-bts", id: "1.2.152119", tags: [exchange("BitCC", "deposit")] },
  { name: "bitcc-bts-withdrawal", id: "1.2.152540", tags: [exchange("BitCC", "withdrawal")] },
  { name: "bitcc-bts-cold", id: "1.2.152313", tags: [exchange("BitCC", "cold")] },
  { name: "btc38-btsx-octo-72722", id: "1.2.29111", tags: [exchange("BTC38", "deposit")] },
  { name: "btc38btsxwithdrawal", id: "1.2.29112", tags: [exchange("BTC38", "withdrawal")] },
  { name: "jubi-bts", id: "1.2.253310", tags: [exchange("Jubi")] },
  { name: "coinegg-main", id: "1.2.444403", tags: [exchange("CoinEgg")] },
  { name: "livecoin-net", id: "1.2.128539", tags: [exchange("Livecoin")] },
  { name: "cointiger-deposit-bts01", id: "1.2.860506", tags: [exchange("CoinTiger", "deposit")] },
  { name: "cointiger-withdraw-b001", id: "1.2.860496", tags: [exchange("CoinTiger", "withdrawal")] },
  { name: "cointiger-deposit", id: "1.2.576650", tags: [exchange("CoinTiger", "deposit")] },
  { name: "cointiger-withdraw", id: "1.2.576691", tags: [exchange("CoinTiger", "withdrawal")] },
  { name: "bts-19800", id: "1.2.168445", tags: [exchange("19800", "deposit")] },
  { name: "bts-198hot", id: "1.2.171428", tags: [exchange("19800", "withdrawal")] },
  { name: "szzc-com-wallet", id: "1.2.290268", tags: [exchange("SZZC")] },
  { name: "szzc-com-withdraw", id: "1.2.361685", tags: [exchange("SZZC", "withdrawal")] },
  { name: "yobit-wallet", id: "1.2.128174", tags: [exchange("YoBit")] },
  { name: "aex8888", id: "1.2.959575", tags: [exchange("AEX")] },
  { name: "aex-bitcny", id: "1.2.453880", tags: [exchange("AEX")] },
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
  EXX: "exx",
  Upbit: "upbit",
  ProBit: "probit",
  BitCC: "bitcc",
  BTC38: "btc38",
  Jubi: "jubi",
  CoinEgg: "coinegg",
  Livecoin: "livecoin",
  CoinTiger: "cointiger",
  19800: "19800",
  SZZC: "szzc",
  YoBit: "yobit",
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
