import { useEffect, useRef, useState } from "react"
import { useI18n } from "../lib/i18n.tsx"
import { forgetInflight, getCached, makeQueryKey, setCached, sharedFetch } from "../lib/queryCache.ts"
import { cleanError } from "../lib/utils.ts"

/** After this long a pending query is shown as "still loading" with a retry button. */
export const SLOW_AFTER_MS = 8_000
/** After this long a pending query fails with a timeout error and a retry button, so nothing spins forever. */
export const QUERY_TIMEOUT_MS = 45_000

const TIMEOUT_MESSAGE = "This is taking too long. Try again."

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(TIMEOUT_MESSAGE)), ms)
    promise.then(
      (value) => {
        window.clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        window.clearTimeout(timer)
        reject(error)
      },
    )
  })
}

/** True once `active` has been true for `ms`; resets when it turns false. Drives "still loading" hints. */
export function useDeadline(active: boolean, ms = SLOW_AFTER_MS): boolean {
  const [late, setLate] = useState(false)
  useEffect(() => {
    if (!active) return
    const timer = window.setTimeout(() => setLate(true), ms)
    return () => {
      window.clearTimeout(timer)
      setLate(false)
    }
  }, [active, ms])
  return active && late
}

export function useQuery<T>(fn: () => Promise<T>, deps: unknown[], options?: { timeoutMs?: number }) {
  const timeoutMs = options?.timeoutMs ?? QUERY_TIMEOUT_MS
  // A fetcher written inline (`() => ...`) is recreated on every render; only a fetcher passed by
  // reference (a module-level function) has a stable identity that can key the cache safely.
  const firstFn = useRef(fn)
  // null = not known yet. On the first render an inline arrow cannot be told apart from a module-level
  // fetcher, so nothing is written to the cache until a later render shows the same function object again.
  const stable = useRef<boolean | null>(null)
  const rendered = useRef(false)
  if (rendered.current && stable.current !== false && fn !== firstFn.current) stable.current = false
  else if (rendered.current && fn === firstFn.current && stable.current === null) stable.current = true
  rendered.current = true
  // Reading is safe with the fetcher identity alone: a fresh inline arrow has never been stored.
  const key = makeQueryKey(fn, deps, stable.current !== false)
  // Only a confirmed stable fetcher may store results, so one-off inline fetchers never fill the cache.
  const writeKey = stable.current === true ? key : null
  const pendingWrite = useRef<{ key: string; value: T } | null>(null)
  if (writeKey !== null && pendingWrite.current) {
    if (pendingWrite.current.key === writeKey) setCached(writeKey, pendingWrite.current.value)
    pendingWrite.current = null
  }
  const [data, setData] = useState<T | null>(() => getCached<T>(key) ?? null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(() => getCached<T>(key) === undefined)
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    let cancel = false
    const hit = getCached<T>(key)
    if (hit !== undefined) {
      setData(hit)
      setError(null)
      setLoading(false)
    } else {
      setLoading(true)
      setError(null)
    }
    withTimeout(sharedFetch(key, fn), timeoutMs).then(
      (value) => {
        // Decide at completion time: a later render may have confirmed the fetcher as stable since this effect started.
        if (stable.current === true && key !== null) setCached(makeQueryKey(fn, deps, true), value)
        else if (stable.current === null && key !== null) pendingWrite.current = { key, value }
        if (!cancel) {
          setData(value)
          setError(null)
          setLoading(false)
        }
      },
      (err: unknown) => {
        if (err instanceof Error && err.message === TIMEOUT_MESSAGE) forgetInflight(key)
        if (!cancel) {
          if (hit === undefined) setData(null)
          setError(cleanError(err))
          setLoading(false)
        }
      },
    )
    return () => {
      cancel = true
    }
    // Caller-supplied deps are the refetch inputs. The key is derived from fn and deps, and a key change
    // caused only by detecting an inline fetcher must not trigger a second fetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, reloadToken])

  const slow = useDeadline(loading && data === null)
  return { data, error, loading, slow, reload: () => setReloadToken((value) => value + 1) }
}

export function useTitle(title: string) {
  const { lang, t } = useI18n()
  useEffect(() => {
    const brand = `BitSharesScan — ${t("BitShares (BTS) Blockchain Explorer")}`
    const heading = title ? t(title) : ""
    document.title = heading ? `${heading} | BitSharesScan` : brand
  }, [title, lang, t])
}
