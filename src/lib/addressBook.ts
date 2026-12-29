/**
 * Private local address book: short labels (and an optional color) for accounts, stored only in this browser.
 * Entries are keyed by account id (1.2.x) when known, and also indexed by lower-case name, so a link that
 * carries either the id or the name finds the label.
 */
export const ADDRESS_BOOK_COLORS = ["slate", "blue", "green", "amber", "red", "purple"] as const
export type AddressBookColor = (typeof ADDRESS_BOOK_COLORS)[number]

export type AddressBookEntry = {
  /** Account id (1.2.x) or, when the id is unknown, the name as typed. */
  key: string
  id?: string
  name?: string
  label: string
  color: AddressBookColor
  updatedAt: number
}

const KEY = "bitscan.addressbook"
const listeners = new Set<() => void>()
let cache: AddressBookEntry[] | null = null

function isColor(value: unknown): value is AddressBookColor {
  return typeof value === "string" && (ADDRESS_BOOK_COLORS as readonly string[]).includes(value)
}

export function normalizeAccountRef(value: string): string {
  return value.trim().replace(/^@/, "")
}

export function parseAddressBook(raw: unknown): AddressBookEntry[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as { entries?: unknown }).entries)
      ? ((raw as { entries: unknown[] }).entries)
      : []
  const out: AddressBookEntry[] = []
  const seen = new Set<string>()
  for (const row of list) {
    if (!row || typeof row !== "object") continue
    const item = row as Record<string, unknown>
    const id = typeof item.id === "string" && /^1\.2\.\d+$/.test(item.id) ? item.id : undefined
    const name = typeof item.name === "string" && item.name.trim() ? normalizeAccountRef(item.name).toLowerCase() : undefined
    const key = id ?? (typeof item.key === "string" && item.key.trim() ? normalizeAccountRef(item.key).toLowerCase() : name)
    const label = typeof item.label === "string" ? item.label.trim().slice(0, 60) : ""
    if (!key || !label || seen.has(key)) continue
    seen.add(key)
    out.push({
      key,
      id,
      name,
      label,
      color: isColor(item.color) ? item.color : "slate",
      updatedAt: typeof item.updatedAt === "number" && Number.isFinite(item.updatedAt) ? item.updatedAt : Date.now(),
    })
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt)
}

function read(): AddressBookEntry[] {
  if (cache) return cache
  try {
    cache = parseAddressBook(JSON.parse(localStorage.getItem(KEY) || "[]"))
  } catch {
    cache = []
  }
  return cache
}

function write(next: AddressBookEntry[]) {
  cache = [...next].sort((a, b) => b.updatedAt - a.updatedAt)
  try {
    localStorage.setItem(KEY, JSON.stringify(cache))
  } catch {
    /* private mode */
  }
  for (const fn of listeners) fn()
}

export function getAddressBook(): AddressBookEntry[] {
  return read()
}

export function subscribeAddressBook(fn: () => void) {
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

function matches(entry: AddressBookEntry, ref: string): boolean {
  const r = normalizeAccountRef(ref)
  if (!r) return false
  if (entry.key === r || entry.id === r) return true
  return Boolean(entry.name && entry.name === r.toLowerCase()) || (!entry.id && entry.key === r.toLowerCase())
}

/** Look up by account id or name. `alt` is the other identifier when the caller knows both. */
export function findAddressBookEntry(ref: string | null | undefined, alt?: string | null): AddressBookEntry | undefined {
  if (!ref && !alt) return undefined
  const list = read()
  return list.find((entry) => (ref ? matches(entry, ref) : false) || (alt ? matches(entry, alt) : false))
}

export function saveAddressBookEntry(input: { ref: string; id?: string; name?: string; label: string; color?: AddressBookColor }) {
  const ref = normalizeAccountRef(input.ref)
  const id = input.id && /^1\.2\.\d+$/.test(input.id) ? input.id : /^1\.2\.\d+$/.test(ref) ? ref : undefined
  const name = input.name ? normalizeAccountRef(input.name).toLowerCase() : !/^1\.2\.\d+$/.test(ref) ? ref.toLowerCase() : undefined
  const label = input.label.trim().slice(0, 60)
  if (!ref || !label) return
  const list = read().filter((entry) => !(matches(entry, ref) || (id && matches(entry, id)) || (name && matches(entry, name))))
  list.unshift({ key: id ?? name ?? ref, id, name, label, color: input.color ?? "slate", updatedAt: Date.now() })
  write(list)
}

export function removeAddressBookEntry(key: string) {
  write(read().filter((entry) => entry.key !== key && !matches(entry, key)))
}

export function exportAddressBook(): { version: 1; entries: AddressBookEntry[] } {
  return { version: 1, entries: read() }
}

/** Merge imported entries (imported wins on the same account). Returns how many entries were imported. */
export function importAddressBook(raw: unknown): number {
  const incoming = parseAddressBook(raw)
  if (!incoming.length) return 0
  const list = read().filter(
    (entry) => !incoming.some((item) => matches(entry, item.key) || (item.id && matches(entry, item.id)) || (item.name && matches(entry, item.name))),
  )
  write([...incoming, ...list])
  return incoming.length
}

export const ADDRESS_BOOK_PILL: Record<AddressBookColor, string> = {
  slate: "bg-slate-500/15 text-slate-700 dark:text-slate-200",
  blue: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  green: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  amber: "bg-amber-500/20 text-amber-800 dark:text-amber-300",
  red: "bg-red-500/15 text-red-700 dark:text-red-300",
  purple: "bg-purple-500/15 text-purple-700 dark:text-purple-300",
}
