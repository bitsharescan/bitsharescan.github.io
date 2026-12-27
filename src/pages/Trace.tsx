import { useEffect, useMemo, useState, type FormEvent } from "react"
import { Link, useNavigate, useParams } from "react-router-dom"
import { AccountLink, Crumbs, ErrorBox, LoadingBlock, Panel, TxLink } from "../components/widgets.tsx"
import { TableScroll } from "../components/ui/table-scroll.tsx"
import { useTitle } from "../hooks/useQuery.ts"
import { peekAsset } from "../lib/directory.ts"
import { formatRaw } from "../lib/format.ts"
import { accountFromTx, traceFunds, type TraceDirection, type TraceResult } from "../lib/fundTrace.ts"
import { useI18n } from "../lib/i18n.tsx"
import { decimalToRaw, resolveAssetInput } from "../lib/routeScan.ts"
import { cleanError, linkClass } from "../lib/utils.ts"

const INPUT = "h-10 w-full rounded-md border border-line bg-card px-3 font-mono text-sm"

export default function TracePage() {
  const { t } = useI18n()
  const { id } = useParams()
  const navigate = useNavigate()
  useTitle("Fund flow tracer")
  const [input, setInput] = useState(id ?? "")
  const [asset, setAsset] = useState("")
  const [min, setMin] = useState("")
  const [direction, setDirection] = useState<TraceDirection>("both")
  const [depth, setDepth] = useState(2)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<TraceResult | null>(null)
  const [txEnds, setTxEnds] = useState<{ from: string; to: string } | null>(null)
  const [sort, setSort] = useState<"total" | "count" | "time">("total")

  useEffect(() => {
    if (!id) return
    let cancel = false
    setBusy(true)
    setError(null)
    setTxEnds(null)
    setInput(id)
    void (async () => {
      try {
        let target = id
        if (/^[0-9a-fA-F]{40}$/.test(id.trim())) {
          const ends = await accountFromTx(id)
          if (!ends) throw new Error("Transaction not found")
          if (!cancel) setTxEnds(ends)
          target = ends.from
        }
        let assetId: string | undefined
        let minRaw: bigint | undefined
        if (asset.trim()) {
          const info = await resolveAssetInput(asset)
          assetId = info.id
          if (min.trim()) {
            const raw = decimalToRaw(min, info.precision)
            if (raw == null) throw new Error("Minimum amount is not valid.")
            minRaw = raw
          }
        }
        const traced = await traceFunds(target, { assetId, minRaw, direction, depth, perHop: 8 })
        if (!cancel) setResult(traced)
      } catch (err) {
        if (!cancel) {
          setResult(null)
          setError(t(cleanError(err)))
        }
      } finally {
        if (!cancel) setBusy(false)
      }
    })()
    return () => { cancel = true }
  }, [id, asset, min, direction, depth, t])

  function submit(event: FormEvent) {
    event.preventDefault()
    const value = input.trim()
    if (value) navigate(`/trace/${encodeURIComponent(value)}`)
  }

  const edges = useMemo(() => {
    const rows = [...(result?.edges ?? [])]
    rows.sort((a, b) => {
      if (sort === "count") return b.count - a.count
      if (sort === "time") return b.latestTime.localeCompare(a.latestTime)
      return b.total > a.total ? 1 : b.total < a.total ? -1 : 0
    })
    return rows
  }, [result, sort])

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Exchange flows", to: "/flows" }, { label: "Fund flow tracer" }]} />
      <h1 className="text-2xl font-semibold">{t("Fund flow tracer")}</h1>
      <p className="mb-4 mt-1 max-w-3xl text-sm text-muted">{t("Follow transfers of one account, or of the sender of a transaction, up to 3 hops. Each hop keeps the largest counterparties.")}</p>
      <Panel title={t("Trace")} className="mb-4">
        <form onSubmit={submit} className="grid gap-3 p-4 sm:grid-cols-3 lg:grid-cols-6">
          <label className="text-sm sm:col-span-2"><span className="mb-1 block text-muted">{t("Account, 1.2.x or transaction id")}</span><input className={INPUT} value={input} onChange={(e) => setInput(e.target.value)} spellCheck={false} autoCapitalize="off" /></label>
          <label className="text-sm"><span className="mb-1 block text-muted">{t("Asset (optional)")}</span><input className={INPUT} value={asset} onChange={(e) => setAsset(e.target.value)} spellCheck={false} /></label>
          <label className="text-sm"><span className="mb-1 block text-muted">{t("Minimum amount")}</span><input className={INPUT} value={min} onChange={(e) => setMin(e.target.value)} inputMode="decimal" disabled={!asset.trim()} /></label>
          <label className="text-sm"><span className="mb-1 block text-muted">{t("Direction")}</span>
            <select className={INPUT} value={direction} onChange={(e) => setDirection(e.target.value as TraceDirection)}>
              <option value="both">{t("Both")}</option>
              <option value="out">{t("Outgoing")}</option>
              <option value="in">{t("Incoming")}</option>
            </select>
          </label>
          <label className="text-sm"><span className="mb-1 block text-muted">{t("Depth")}</span>
            <select className={INPUT} value={depth} onChange={(e) => setDepth(Number(e.target.value))}>
              {[1, 2, 3].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <div className="flex items-end"><button className="h-10 rounded-md bg-link px-4 text-sm font-medium text-white" type="submit">{t("Trace")}</button></div>
        </form>
        <p className="px-4 pb-3 text-xs text-muted">{t("Minimum amount applies only when an asset is selected. History comes from the operation index, or from the node when the index is unavailable.")}</p>
      </Panel>
      {txEnds ? (
        <p className="mb-3 text-sm">
          {t("Transaction transfer")}: <AccountLink id={txEnds.from} /> → <AccountLink id={txEnds.to} />
          {" · "}
          <Link className={linkClass} to={`/trace/${txEnds.to}`}>{t("Trace receiver")}</Link>
        </p>
      ) : null}
      {error ? <ErrorBox message={error} /> : null}
      {busy ? <LoadingBlock lines={6} /> : null}
      {result && !busy ? (
        <div className="grid gap-4">
          <Panel title={`${result.root.name} · ${result.root.id}`}>
            <p className="px-4 py-2 text-xs text-muted">
              {t("{n} transfers scanned", { n: result.scanned })}
              {" · "}
              {result.source === "node" ? t("Node history") : t("Operation index")}
              {result.truncated ? " · " + t("Some history or counterparties were left out to keep the trace small.") : ""}
            </p>
            <FlowGraph result={result} onPivot={(name) => navigate(`/trace/${encodeURIComponent(name)}`)} />
          </Panel>
          <Panel title={t("Transfer edges")}>
            <div className="flex gap-2 px-4 py-2 text-xs">
              <span className="text-muted">{t("Sort")}</span>
              {(["total", "count", "time"] as const).map((key) => (
                <button key={key} type="button" className={sort === key ? "font-medium text-link" : "text-muted"} onClick={() => setSort(key)}>{key === "total" ? t("Amount") : key === "count" ? t("Transfers") : t("Latest")}</button>
              ))}
            </div>
            <TableScroll>
              <table className="w-full min-w-[760px] text-start text-sm">
                <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-4 py-2 font-medium">{t("From")}</th>
                    <th className="px-4 py-2 font-medium">{t("To")}</th>
                    <th className="px-4 py-2 font-medium">{t("Labels")}</th>
                    <th className="px-4 py-2 text-end font-medium">{t("Transfers")}</th>
                    <th className="px-4 py-2 text-end font-medium">{t("Amount")}</th>
                    <th className="px-4 py-2 font-medium">{t("Latest")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {edges.map((edge) => {
                    const info = peekAsset(edge.assetId)
                    const from = result.nodes.find((n) => n.id === edge.from)
                    const to = result.nodes.find((n) => n.id === edge.to)
                    const labels = [...new Set([...(from?.labels ?? []), ...(to?.labels ?? [])])]
                    return (
                      <tr key={`${edge.from}>${edge.to}|${edge.assetId}`}>
                        <td className="px-4 py-2"><AccountLink id={edge.from} /></td>
                        <td className="px-4 py-2"><AccountLink id={edge.to} /></td>
                        <td className="px-4 py-2 text-xs text-muted">{labels.map((label) => t(label)).join(", ") || "—"}</td>
                        <td className="px-4 py-2 text-end font-mono">{edge.count}</td>
                        <td className="px-4 py-2 text-end font-mono tabular-nums">{formatRaw(edge.total, info?.precision ?? 5)} {info?.symbol ?? edge.assetId}</td>
                        <td className="px-4 py-2">{edge.latestTx ? <TxLink id={edge.latestTx} /> : <Link className={linkClass} to={`/op/${edge.latestOp}`}>{edge.latestOp}</Link>}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </TableScroll>
            {!edges.length ? <p className="px-4 py-6 text-sm text-muted">{t("No transfers matched these filters.")}</p> : null}
          </Panel>
        </div>
      ) : null}
    </div>
  )
}

function FlowGraph({ result, onPivot }: { result: TraceResult; onPivot: (name: string) => void }) {
  const levels = new Map<number, typeof result.nodes>()
  for (const node of result.nodes) {
    const list = levels.get(node.depth) ?? []
    list.push(node)
    levels.set(node.depth, list)
  }
  const depths = [...levels.keys()].sort((a, b) => a - b)
  const colW = 220
  const rowH = 46
  const maxRows = Math.max(1, ...depths.map((d) => levels.get(d)!.length))
  const width = Math.max(480, depths.length * colW + 40)
  const height = maxRows * rowH + 30
  const pos = new Map<string, { x: number; y: number }>()
  depths.forEach((depth, col) => {
    const list = levels.get(depth)!
    list.forEach((node, row) => {
      pos.set(node.id, { x: 30 + col * colW, y: 24 + row * rowH + ((maxRows - list.length) * rowH) / 2 })
    })
  })
  return (
    <div className="overflow-x-auto px-2 pb-3">
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" style={{ minWidth: Math.min(width, 720), height }} role="img">
        <defs>
          <marker id="trace-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor" /></marker>
        </defs>
        {result.edges.map((edge) => {
          const a = pos.get(edge.from)
          const b = pos.get(edge.to)
          if (!a || !b) return null
          return <line key={`${edge.from}>${edge.to}|${edge.assetId}`} x1={a.x + 150} y1={a.y + 14} x2={b.x} y2={b.y + 14} stroke="currentColor" strokeOpacity={0.35} markerEnd="url(#trace-arrow)" className="text-muted" />
        })}
        {result.nodes.map((node) => {
          const p = pos.get(node.id)
          if (!p) return null
          return (
            <g key={node.id} transform={`translate(${p.x}, ${p.y})`} className="cursor-pointer" onClick={() => onPivot(node.name || node.id)}>
              <rect width="150" height="30" rx="6" className={node.root ? "fill-link" : "fill-card stroke-line"} stroke="currentColor" strokeOpacity={node.root ? 0 : 0.4} />
              <text x="8" y="19" fontSize="11" className={node.root ? "fill-white" : "fill-ink"}>{(node.name || node.id).slice(0, 18)}</text>
            </g>
          )
        })}
      </svg>
      <p className="px-2 text-xs text-muted">
        {result.nodes.filter((n) => n.labels.length).slice(0, 12).map((n) => (
          <span key={n.id} className="me-3">{n.name}: {n.labels.join(", ")}</span>
        ))}
      </p>
    </div>
  )
}
