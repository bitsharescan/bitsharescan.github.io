import { useEffect, useMemo, useRef, useState } from "react"
import { Link } from "react-router-dom"
import { AccountLink, Crumbs, Empty, ErrorBox, LoadingBlock, OpSummary, Panel, TypeBadge } from "../components/widgets.tsx"
import { TableScroll } from "../components/ui/table-scroll.tsx"
import { FormatTime } from "../components/Now.tsx"
import { useTitle } from "../hooks/useQuery.ts"
import { fetchBlock, fetchDynamic, type BlockRow } from "../lib/chain.ts"
import { accountLabel, assetSymbol, peekAsset, resolveAccounts, resolveAssets } from "../lib/directory.ts"
import { formatInt, toFloat } from "../lib/format.ts"
import { collectIds, FIREHOSE_CATEGORIES, inCategory, matchesSearch, opAmount, rollingTps, type FeedBlock, type FirehoseCategory } from "../lib/firehose.ts"
import { useI18n } from "../lib/i18n.tsx"
import { watchBlocks, type LiveStatus } from "../lib/live.ts"
import { fromSignedOp, opLabel, type OpView } from "../lib/ops.ts"
import { computeTxId, rememberTxLocation, txPath } from "../lib/txid.ts"
import { linkClass } from "../lib/utils.ts"

const MAX_OPS = 200
const MAX_BLOCKS = 60
const POLL_MS = 3000

type FeedOp = OpView & { witnessName: string; size: number }
type Rotation = { block: number; time: string; from: string; to: string }

export default function LiveMonitor() {
  const { t } = useI18n()
  useTitle(t("Live chain monitor"))
  const [ops, setOps] = useState<FeedOp[]>([])
  const [blocks, setBlocks] = useState<FeedBlock[]>([])
  const [head, setHead] = useState<number | null>(null)
  const [witness, setWitness] = useState<string>("")
  const [rotations, setRotations] = useState<Rotation[]>([])
  const [lastSize, setLastSize] = useState<number | null>(null)
  const [paused, setPaused] = useState(false)
  const [status, setStatus] = useState<LiveStatus | "polling">("connecting")
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [category, setCategory] = useState<FirehoseCategory>("all")
  const [minAmount, setMinAmount] = useState("")
  const [search, setSearch] = useState("")
  const [, setTick] = useState(0)

  const lastSeen = useRef(0)
  const pausedRef = useRef(false)
  const busy = useRef(false)
  const pending = useRef<number[]>([])
  const lastWitness = useRef("")

  useEffect(() => {
    pausedRef.current = paused
  }, [paused])

  useEffect(() => {
    let stopped = false

    const ingest = async (block: BlockRow) => {
      const rows: FeedOp[] = []
      const accounts = new Set<string>()
      const assets = new Set<string>()
      const size = JSON.stringify(block.transactions).length
      for (let ti = 0; ti < block.transactions.length; ti += 1) {
        const tx = block.transactions[ti]!
        let trxId = ""
        try {
          trxId = (await computeTxId(tx)) ?? ""
        } catch {
          trxId = ""
        }
        if (trxId) rememberTxLocation(trxId, { blockNum: block.num, trxInBlock: ti })
        tx.operations.forEach((op, oi) => {
          const view = fromSignedOp(block.num, block.time, trxId, ti, oi, op)
          if (!trxId) view.nodeTx = true
          collectIds(op[1], accounts)
          collectIds(op[1], assets)
          rows.push({ ...view, witnessName: block.witnessName, size })
        })
      }
      await Promise.all([resolveAccounts([...accounts]).catch(() => undefined), resolveAssets([...assets].filter((id) => id.startsWith("1.3."))).catch(() => undefined)])
      if (stopped || pausedRef.current) return
      if (block.txCount > 0 || lastWitness.current === "") setLastSize(size)
      else setLastSize((prev) => prev ?? size)
      setHead(block.num)
      setWitness(block.witnessName)
      if (lastWitness.current && lastWitness.current !== block.witnessName) {
        const from = lastWitness.current
        setRotations((prev) => [{ block: block.num, time: block.time, from, to: block.witnessName }, ...prev].slice(0, 12))
      }
      lastWitness.current = block.witnessName
      setBlocks((prev) => [...prev, { num: block.num, time: block.time, ops: rows.length, txs: block.txCount }].slice(-MAX_BLOCKS))
      if (rows.length) setOps((prev) => [...rows.reverse(), ...prev].slice(0, MAX_OPS))
      setTick((n) => n + 1)
    }

    const catchUp = async (target: number) => {
      if (busy.current) {
        pending.current.push(target)
        return
      }
      busy.current = true
      try {
        let next = target
        do {
          if (lastSeen.current === 0) lastSeen.current = next - 1
          // Limit catch-up so a long pause does not flood the node.
          const from = Math.max(lastSeen.current + 1, next - 20)
          for (let num = from; num <= next; num += 1) {
            if (stopped) return
            const block = await fetchBlock(num)
            if (!block) break
            lastSeen.current = num
            await ingest(block)
            setError(null)
          }
          setLoaded(true)
          const queued = pending.current.filter((n) => n > lastSeen.current)
          pending.current = []
          next = queued.length ? Math.max(...queued) : 0
        } while (next > lastSeen.current && !stopped)
      } catch (err) {
        if (!stopped) setError(err instanceof Error ? err.message : String(err))
        setLoaded(true)
      } finally {
        busy.current = false
      }
    }

    const poll = async () => {
      try {
        const dyn = await fetchDynamic()
        if (stopped) return
        if (dyn.head_block_number > lastSeen.current) await catchUp(dyn.head_block_number)
        else setLoaded(true)
      } catch (err) {
        if (!stopped) {
          setError(err instanceof Error ? err.message : String(err))
          setLoaded(true)
        }
      }
    }

    void poll()
    const stop = watchBlocks({
      onBlock: ({ num }) => {
        if (!stopped && num > lastSeen.current) void catchUp(num)
      },
      onStatus: (s) => {
        if (!stopped) setStatus(s === "live" ? "live" : s === "connecting" ? "connecting" : "polling")
      },
    })
    const timer = window.setInterval(() => void poll(), POLL_MS)
    return () => {
      stopped = true
      stop()
      window.clearInterval(timer)
    }
  }, [])

  const stats = useMemo(() => rollingTps(blocks), [blocks])

  const filtered = useMemo(() => {
    const min = Number(minAmount)
    return ops.filter((op) => {
      if (!inCategory(op.type, category)) return false
      if (minAmount.trim() && Number.isFinite(min) && min > 0) {
        const amount = opAmount(op.type, op.body)
        if (!amount?.asset_id) return false
        const asset = peekAsset(amount.asset_id)
        const value = toFloat(amount.amount ?? 0, asset?.precision ?? 5)
        if (!(value >= min)) return false
      }
      if (search.trim()) {
        const ids = new Set<string>()
        collectIds(op.body, ids)
        const names = [...ids].map((id) => (id.startsWith("1.2.") ? accountLabel(id) : assetSymbol(id)))
        const hay = [...ids, ...names, opLabel(op.type), String(op.blockNum), op.trxId, JSON.stringify(op.body)]
        if (!matchesSearch(hay, search)) return false
      }
      return true
    })
  }, [ops, category, minAmount, search])

  const statusText = paused ? t("Paused") : status === "live" ? t("Live (WebSocket)") : status === "connecting" ? t("Connecting") : t("Polling every 3 s")

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Live chain monitor" }]} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-semibold">{t("Live chain monitor")}</h1>
        <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ${paused ? "bg-amber-100 text-amber-900" : status === "live" ? "bg-emerald-50 text-emerald-800" : "bg-canvas text-muted"}`} data-live-status="">
          <span className={`h-2 w-2 rounded-full ${paused ? "bg-amber-500" : status === "live" ? "bg-emerald-500" : "bg-slate-400"}`} />
          {statusText}
        </span>
      </div>
      <p className="mb-4 max-w-3xl text-sm text-muted">
        {t("New blocks and their operations as they arrive, pushed over WebSocket with a 3-second polling fallback. Only operations inside signed transactions are shown (virtual operations are not part of a block's transactions).")}
      </p>

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6" data-live-telemetry="">
        <Stat label={t("Head block")} value={head ? <Link to={`/block/${head}`} className={linkClass}>#{formatInt(head)}</Link> : "—"} />
        <Stat label={t("Live TPS")} value={blocks.length ? stats.tps.toFixed(2) : "—"} hint={t("Operations per second over the last received blocks")} />
        <Stat label={t("Avg ops / block")} value={blocks.length ? stats.opsPerBlock.toFixed(2) : "—"} />
        <Stat label={t("Transactions / block")} value={blocks.length ? stats.txPerBlock.toFixed(2) : "—"} />
        <Stat label={t("Block size (bytes, approx.)")} value={lastSize != null ? formatInt(lastSize) : "—"} hint={t("Size of the block's transactions as JSON")} />
        <Stat label={t("Active witness")} value={witness ? <AccountLink id={witness} /> : "—"} />
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setPaused((p) => !p)} className="h-9 rounded-md bg-link px-3 text-sm font-medium text-white" data-live-pause="">
          {paused ? t("Resume") : t("Pause")}
        </button>
        <button
          type="button"
          onClick={() => {
            setOps([])
            setBlocks([])
            setRotations([])
          }}
          className="h-9 rounded-md border border-line px-3 text-sm hover:border-link"
        >
          {t("Clear")}
        </button>
        {rotations.length ? (
          <span className="text-xs text-muted" data-live-rotations="">
            {t("Witness rotation")}: {rotations.slice(0, 3).map((r) => `#${formatInt(r.block)} ${r.from} → ${r.to}`).join(" · ")}
          </span>
        ) : (
          <span className="text-xs text-muted">{t("Witness rotation")}: {t("No change yet")}</span>
        )}
      </div>

      {error ? <div className="mb-4"><ErrorBox message={error} /></div> : null}

      <Panel
        title={t("Live operations")}
        extra={<span className="text-xs text-muted">{t("{n} shown / {m} buffered", { n: filtered.length, m: ops.length })}</span>}
      >
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          {FIREHOSE_CATEGORIES.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setCategory(item.id)}
              aria-pressed={category === item.id}
              data-live-filter={item.id}
              className={`rounded-full border px-2.5 py-1 text-xs ${category === item.id ? "border-link bg-link text-white" : "border-line text-ink hover:border-link"}`}
            >
              {t(item.label)}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 border-b border-line px-4 py-3">
          <input
            type="number"
            min={0}
            value={minAmount}
            onChange={(event) => setMinAmount(event.target.value)}
            placeholder={t("Minimum amount (asset units)")}
            aria-label={t("Minimum amount (asset units)")}
            className="h-9 w-56 rounded-md border border-line bg-card px-2 text-sm"
          />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t("Search account, asset or type")}
            aria-label={t("Search account, asset or type")}
            className="h-9 w-64 rounded-md border border-line bg-card px-2 text-sm"
          />
        </div>
        {!loaded ? <LoadingBlock lines={6} /> : null}
        {loaded && !ops.length ? <Empty title={t("Waiting for the next block…")} body={t("Operations appear here as new blocks arrive (about every 3 seconds).") } /> : null}
        {ops.length && !filtered.length ? <Empty title={t("No operations match these filters")} /> : null}
        {filtered.length ? (
          <TableScroll>
            <table className="w-full min-w-[760px] text-start text-sm" data-live-table="">
              <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-4 py-2 font-medium">{t("Block")}</th>
                  <th className="px-4 py-2 font-medium">{t("Time")}</th>
                  <th className="px-4 py-2 font-medium">{t("Type")}</th>
                  <th className="px-4 py-2 font-medium">{t("Summary")}</th>
                  <th className="px-4 py-2 font-medium">{t("Transaction")}</th>
                  <th className="px-4 py-2 font-medium">{t("Witness")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filtered.map((op) => (
                  <tr key={op.key} className="hover:bg-row">
                    <td className="px-4 py-2 font-mono text-xs">
                      <Link to={`/block/${op.blockNum}`} className={linkClass}>#{formatInt(op.blockNum)}</Link>
                    </td>
                    <td className="px-4 py-2 text-xs text-muted"><FormatTime time={op.time} /></td>
                    <td className="px-4 py-2"><TypeBadge type={op.type} virtual={false} op={op} /></td>
                    <td className="px-4 py-2"><OpSummary op={op} /></td>
                    <td className="px-4 py-2 font-mono text-xs">
                      {op.trxId ? (
                        <Link to={txPath(op.trxId, { blockNum: op.blockNum, trxInBlock: op.trxInBlock }, Boolean(op.nodeTx))} className={linkClass}>{op.trxId.slice(0, 10)}…</Link>
                      ) : (
                        <Link to={`/block/${op.blockNum}`} className={linkClass}>{t("Block")}</Link>
                      )}
                    </td>
                    <td className="px-4 py-2 text-xs"><AccountLink id={op.witnessName} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        ) : null}
      </Panel>
      <p className="mt-2 text-xs text-muted">{t("The feed keeps the latest {n} operations in memory.", { n: MAX_OPS })}</p>
    </div>
  )
}

function Stat({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="rounded-lg border border-line bg-card px-3 py-2" title={hint}>
      <div className="text-[11px] uppercase tracking-wide text-muted">{label}</div>
      <div className="mt-0.5 truncate text-base font-semibold tabular-nums text-ink">{value}</div>
    </div>
  )
}
