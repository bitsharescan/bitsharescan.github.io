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
  const stable = useRef<boolean | null>(null)
  if (stable.current === null) stable.current = true
  else if (fn !== firstFn.current) stable.current = false
  const key = makeQueryKey(fn, deps, stable.current)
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
        if (!cancel) {
          setCached(key, value)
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
