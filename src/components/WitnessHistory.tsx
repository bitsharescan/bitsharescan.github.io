import { useEffect, useRef, useState } from "react"
import { Link } from "react-router-dom"
import { AccountLink, CopyButton, Empty, ErrorBox, LoadingBlock, Panel } from "./widgets.tsx"
import { ChangeHead, DiffLine } from "./ChangeHistory.tsx"
import { fetchRecentWitnessKeyChanges, fetchWitnessKeyHistory, fetchWitnessSchedule, type WitnessKeyChange, type WitnessScheduleData } from "../lib/changes.ts"
import { formatInt, shortHash } from "../lib/format.ts"
import { cleanError, linkClass } from "../lib/utils.ts"
import { useQuery } from "../hooks/useQuery.ts"
import { useI18n } from "../lib/i18n.tsx"
import { Pagination, useLocalPaging } from "./Pagination.tsx"

function Key({ value }: { value?: string }) {
  if (!value) return <span className="text-muted">—</span>
  return (
    <span className="inline-flex items-center gap-1" title={value}>
      <span dir="ltr">{shortHash(value, 12, 8)}</span>
      <CopyButton value={value} />
    </span>
  )
}

/** Poll the witness schedule while this page is visible; skip the loading skeleton on later ticks. */
export function useLiveWitnessSchedule() {
  const [data, setData] = useState<WitnessScheduleData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)
  const dataRef = useRef<WitnessScheduleData | null>(null)

  useEffect(() => {
    let stop = false
    let timer = 0
    let generation = 0
    const clear = () => {
      if (timer) {
        window.clearTimeout(timer)
        timer = 0
      }
    }
    const scheduleNext = () => {
      clear()
      if (stop || document.hidden) return
      timer = window.setTimeout(() => void tick(), 3000)
    }
    const tick = async () => {
      if (stop || document.hidden) return
      const id = ++generation
      try {
        const next = await fetchWitnessSchedule(dataRef.current)
        if (stop || id !== generation) return
        dataRef.current = next
        setData(next)
        setError(null)
      } catch (err) {
        if (!stop && id === generation) setError(cleanError(err))
      } finally {
        if (!stop) setLoading(false)
        scheduleNext()
      }
    }
    const onVisibility = () => {
      if (document.hidden) {
        clear()
        return
      }
      void tick()
    }
    document.addEventListener("visibilitychange", onVisibility)
    void tick()
    return () => {
      stop = true
      clear()
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [attempt])

  return { data, error, loading, reload: () => setAttempt((value) => value + 1) }
}

/** This round's production order from the witness schedule object 2.12.0. */
export function WitnessSchedule({ query }: { query: ReturnType<typeof useLiveWitnessSchedule> }) {
  const { t } = useI18n()
  const order = query.data?.order ?? []
  return (
    <Panel title={t("Production order this round")} className="mb-4">
      <p className="border-b border-line px-4 py-3 text-xs text-muted">
        {t("The chain shuffles the active witnesses each round; they produce blocks in this order (witness schedule 2.12.0). The marked witness signed the head block.")}
      </p>
      {query.loading && !query.data ? <LoadingBlock lines={3} /> : null}
      {query.error ? <div className="p-4"><ErrorBox message={query.error} onRetry={query.reload} /></div> : null}
      {query.data && !order.length ? <Empty title="No schedule" body="The node returned no witness schedule." /> : null}
      {order.length ? (
        <ol className="grid gap-px bg-line sm:grid-cols-2 lg:grid-cols-4" data-witness-order="">
          {order.map((row, index) => (
            <li key={row.id} className={`flex min-w-0 items-center gap-3 bg-card px-4 py-2.5 text-sm ${row.id === query.data?.current ? "bg-tint" : ""}`}>
              <span className="w-6 shrink-0 text-end font-mono text-xs tabular-nums text-muted">{index + 1}</span>
              <span className="min-w-0 flex-1">
                <AccountLink id={row.account} />
                <span className="block font-mono text-xs"><Link className={linkClass} to={`/object/${row.id}`}>{row.id}</Link></span>
              </span>
              {(() => {
                const block = query.data?.produced?.[row.id]
                const isHead = row.id === query.data?.current
                if (!block && !isHead) return null
                return (
                  <span className="flex shrink-0 flex-col items-end gap-0.5">
                    {isHead ? <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-success">{t("Head block")}</span> : null}
                    {block ? <Link className={`${linkClass} font-mono text-xs tabular-nums`} to={`/block/${block}`}>#{formatInt(block)}</Link> : null}
                  </span>
                )
              })()}
            </li>
          ))}
        </ol>
      ) : null}
    </Panel>
  )
}

function KeyChangeList({ rows, showWitness }: { rows: WitnessKeyChange[]; showWitness: boolean }) {
  const { t } = useI18n()
  const { page, pageSize: PAGE, setPage, setPageSize } = useLocalPaging(20)
  return (
    <>
      <ul className="divide-y divide-line">
        {rows.slice((page - 1) * PAGE, page * PAGE).map((row) => (
          <li key={row.opId} className="px-4 py-3">
            <ChangeHead op={row}>
              {showWitness ? (
                <span className="inline-flex items-center gap-1 text-xs text-muted">
                  <AccountLink id={row.account} />
                  <Link className={`${linkClass} font-mono`} to={`/object/${row.witness}`}>{row.witness}</Link>
                </span>
              ) : null}
            </ChangeHead>
            {!row.key && !row.url ? <p className="mt-2 text-sm text-muted">{t("No effective change: the values were already in force.")}</p> : null}
            <ul className="mt-2 space-y-1 text-sm">
              {row.key ? (
                <li className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <DiffLine label={t("Signing key")} kind={row.key.before ? "changed" : "added"} before={<Key value={row.key.before} />} after={<Key value={row.key.after} />} />
                </li>
              ) : null}
              {row.url ? (
                <li className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <DiffLine label={t("URL")} kind={row.url.before ? "changed" : "added"} before={row.url.before || "—"} after={row.url.after || "—"} />
                </li>
              ) : null}
            </ul>
          </li>
        ))}
      </ul>
      {rows.length > PAGE ? <Pagination page={page} pageSize={PAGE} onPageChange={setPage} onPageSizeChange={setPageSize} total={rows.length} /> : null}
    </>
  )
}

/** Signing-key changes of all witnesses over the last year. */
export function RecentWitnessKeyChanges() {
  const { t } = useI18n()
  const query = useQuery(() => fetchRecentWitnessKeyChanges(365), [])
  const rows = query.data ?? []
  return (
    <Panel title={t("Signing key changes · last 365 days")} className="mt-4">
      <p className="border-b border-line px-4 py-3 text-xs text-muted">
        {t("Witness updates (operation 21) that set a new block signing key, with the key each one replaced.")}
        {query.data ? ` ${t("{n} changes", { n: formatInt(rows.length) })}.` : ""}
      </p>
      {query.loading && !query.data ? <LoadingBlock lines={4} /> : null}
      {query.error ? <div className="p-4"><ErrorBox message={query.error} onRetry={query.reload} /></div> : null}
      {query.data && !rows.length ? <Empty title="No key changes" body="No witness changed its signing key in this window." /> : null}
      <KeyChangeList rows={rows} showWitness />
    </Panel>
  )
}

/** One witness's signing key and URL history. */
export function WitnessKeyHistory({ witnessId }: { witnessId: string }) {
  const { t } = useI18n()
  const query = useQuery(() => fetchWitnessKeyHistory(witnessId), [witnessId])
  const rows = query.data ?? []
  return (
    <Panel title={t("Signing key history")} className="mb-4">
      <p className="border-b border-line px-4 py-3 text-xs text-muted">
        {t("Every witness update (operation 21) of this witness: the new signing key or URL, and the value it replaced.")}
        {query.data ? ` ${t("{n} updates", { n: formatInt(rows.length) })}.` : ""}
      </p>
      {query.loading && !query.data ? <LoadingBlock lines={3} /> : null}
      {query.error ? <div className="p-4"><ErrorBox message={query.error} onRetry={query.reload} /></div> : null}
      {query.data && !rows.length ? <Empty title="No key changes" body="This witness still uses the key it was created with." /> : null}
      <KeyChangeList rows={rows} showWitness={false} />
    </Panel>
  )
}
