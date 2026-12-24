import { useEffect, useRef, useState } from "react"
import { Link } from "react-router-dom"
import { TimeAgo } from "../components/Now.tsx"
import { AccountLink, Crumbs, Empty, OpSummary, Panel, TxLink, TypeBadge } from "../components/widgets.tsx"
import { useTitle } from "../hooks/useQuery.ts"
import { formatInt } from "../lib/format.ts"
import { useI18n } from "../lib/i18n.tsx"
import { watchPending, type PendingStatus, type PendingTx } from "../lib/pending.ts"
import { linkClass } from "../lib/utils.ts"

const MAX_ROWS = 200

function isoOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 19)
}

export default function Pending() {
  const { t } = useI18n()
  useTitle("Pending transactions")
  const [rows, setRows] = useState<PendingTx[]>([])
  const [status, setStatus] = useState<PendingStatus>("connecting")
  const [detail, setDetail] = useState<string | null>(null)
  const [paused, setPaused] = useState(false)
  const [seen, setSeen] = useState(0)
  const pausedRef = useRef(false)
  useEffect(() => {
    pausedRef.current = paused
  }, [paused])

  useEffect(() => {
    return watchPending({
      onTx: (tx) => {
        setSeen((n) => n + 1)
        if (pausedRef.current) return
        setRows((list) => [tx, ...list].slice(0, MAX_ROWS))
      },
      onUpdate: (key, patch) => setRows((list) => list.map((row) => (row.key === key ? { ...row, ...patch } : row))),
      onStatus: (next, why) => {
        setStatus(next)
        setDetail(why ?? null)
      },
    })
  }, [])

  const included = rows.filter((row) => row.includedIn != null).length
  const statusText =
    status === "live" ? t("Live") : status === "connecting" ? t("Connecting…") : status === "closed" ? t("Disconnected") : t("Not available on this node")

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Blockchain" }, { label: "Pending transactions" }]} />
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{t("Pending transactions")}</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted">
            {t("Transactions the connected node has accepted but not yet put in a block, streamed with set_pending_transaction_callback. Each node only sees what reached it, so this is not a global mempool.")}
          </p>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
              status === "live" ? "bg-emerald-50 text-success" : status === "connecting" ? "bg-amber-50 text-amber-700" : "bg-red-50 text-red-700"
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${status === "live" ? "animate-pulse bg-success" : "bg-current"}`} />
            {statusText}
          </span>
          <button type="button" onClick={() => setPaused((value) => !value)} className="h-8 rounded-md border border-line px-3 text-xs font-medium text-ink">
            {paused ? t("Resume") : t("Pause")}
          </button>
          <button type="button" onClick={() => setRows([])} className="h-8 rounded-md border border-line px-3 text-xs font-medium text-ink">
            {t("Clear")}
          </button>
        </div>
      </div>
      {status === "unsupported" || status === "closed" ? (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <p>{t("This node does not stream pending transactions. Pick another node under Settings → API endpoints, or open a recent block instead.")}</p>
          {detail ? <p className="mt-1 font-mono text-xs opacity-80">{t(detail)}</p> : null}
          <p className="mt-2">
            <Link to="/blocks" className={linkClass}>{t("Blocks")}</Link>
          </p>
        </div>
      ) : null}
      <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <span>{t("Seen since opening: {n}", { n: formatInt(seen) })}</span>
        <span>{t("Shown: {n}", { n: formatInt(rows.length) })}</span>
        <span>{t("Already in a block: {n}", { n: formatInt(included) })}</span>
      </div>
      <Panel>
        {!rows.length ? (
          <Empty title={status === "live" ? "Waiting for pending transactions…" : "No pending transactions yet"} />
        ) : (
          <ul className="divide-y divide-line" data-pending-list="">
            {rows.map((row) => (
              <li key={row.key} className="px-4 py-3 text-sm">
                <div className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                  <TimeAgo time={isoOf(row.seenAt)} compact />
                  {row.ops[0]?.feePayer ? <AccountLink id={row.ops[0].feePayer} /> : null}
                  <span>{t("{n} operations", { n: row.ops.length })}</span>
                  {row.trxId ? <TxLink id={row.trxId} /> : <span>{t("Computing id…")}</span>}
                  {row.includedIn != null ? (
                    <Link to={`/block/${row.includedIn}`} className="rounded-full bg-emerald-50 px-2 py-0.5 font-medium text-success">
                      {t("In block {n}", { n: formatInt(row.includedIn) })}
                    </Link>
                  ) : (
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-700">{t("Awaiting block")}</span>
                  )}
                </div>
                <ul className="space-y-1">
                  {row.ops.slice(0, 6).map((op) => (
                    <li key={op.key} className="flex min-w-0 flex-wrap items-center gap-2">
                      <TypeBadge type={op.type} orderId={op.body.order_id} op={op} />
                      <span className="min-w-0 break-words">
                        <OpSummary op={op} />
                      </span>
                    </li>
                  ))}
                  {row.ops.length > 6 ? <li className="text-xs text-muted">+{t("{n} more operations", { n: row.ops.length - 6 })}</li> : null}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  )
}
