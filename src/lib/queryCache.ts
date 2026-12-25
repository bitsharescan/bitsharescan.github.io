import { currentNetwork } from "./network.ts"

const TTL_MS = 10_000
const MAX_ENTRIES = 100

type Entry = { value: unknown; at: number }

const cache = new Map<string, Entry>()
const inflight = new Map<string, Promise<unknown>>()

/**
 * Identity of each fetcher function object. Production builds minify unrelated fetchers in
 * different chunks to the same source text (e.g. `()=>a()`), so `fn.toString()` cannot tell
 * queries apart. A module-level fetcher keeps its identity across renders and remounts, so it
 * can be cached; an inline arrow is a new object on every render and is never cached.
 */
const fetcherIds = new WeakMap<() => Promise<unknown>, number>()
let nextFetcherId = 1

function fetcherId(fn: () => Promise<unknown>): number {
  let id = fetcherIds.get(fn)
  if (id === undefined) {
    id = nextFetcherId++
    fetcherIds.set(fn, id)
  }
  return id
}

/** Cache key for a fetcher passed by reference, or null when the fetcher is an inline function (not cacheable). */
export function makeQueryKey(fn: () => Promise<unknown>, deps: unknown[], stable: boolean): string | null {
  if (!stable) return null
  let dep = ""
  try {
    dep = JSON.stringify(deps)
  } catch {
    dep = String(deps)
  }
  return `${currentNetwork()}:${fetcherId(fn)}:${dep}`
}

export function getCached<T>(key: string | null): T | undefined {
  if (key === null) return undefined
  const entry = cache.get(key)
  if (!entry) return undefined
  if (Date.now() - entry.at > TTL_MS) {
    cache.delete(key)
    return undefined
  }
  cache.delete(key)
  cache.set(key, entry)
  return entry.value as T
}

export function setCached(key: string | null, value: unknown) {
  if (key === null) return
  if (cache.has(key)) cache.delete(key)
  cache.set(key, { value, at: Date.now() })
  while (cache.size > MAX_ENTRIES) {
    const oldest = cache.keys().next().value
    if (oldest === undefined) break
    cache.delete(oldest)
  }
}

/** Other module-level caches (e.g. DeFi lists) that must be dropped together with the query cache. */
const clearers = new Set<() => void>()

export function registerCacheClearer(clear: () => void) {
  clearers.add(clear)
}

export function clearQueryCache() {
  cache.clear()
  inflight.clear()
  for (const clear of clearers) clear()
}

export function sharedFetch<T>(key: string | null, fn: () => Promise<T>): Promise<T> {
  if (key === null) return fn()
  const existing = inflight.get(key)
  if (existing) return existing as Promise<T>
  const request = fn().finally(() => {
    if (inflight.get(key) === request) inflight.delete(key)
  })
  inflight.set(key, request)
  return request
}

/** Forget a request that is taking too long so a retry starts a new one instead of joining the stuck one. */
export function forgetInflight(key: string | null) {
  if (key === null) return
  inflight.delete(key)
}
