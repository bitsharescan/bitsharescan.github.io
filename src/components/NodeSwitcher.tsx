import { useEffect, useState, type FormEvent } from "react"
import { Panel } from "./widgets.tsx"
import { TableScroll } from "./ui/table-scroll.tsx"
import { useI18n } from "../lib/i18n.tsx"
import { listedApiNodes } from "../lib/nodes.ts"
import { networkInfo } from "../lib/network.ts"
import { activeRpc, applyRpcTarget, benchmarkNodes, parseRpcInput, probeHttp, probeWs, resetRpcTarget, type SpeedRow } from "../lib/rpcSwitch.ts"
import { cleanError } from "../lib/utils.ts"

const INPUT = "h-10 w-full rounded-md border border-line bg-card px-3 font-mono text-sm"
const BTN = "h-9 rounded-md bg-link px-3 text-sm font-medium text-white disabled:opacity-60"
const BTN2 = "h-9 rounded-md border border-line px-3 text-sm font-medium text-ink hover:border-link disabled:opacity-60"

export function NodeSwitcher() {
  const { t } = useI18n()
  const [rows, setRows] = useState<SpeedRow[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [custom, setCustom] = useState("")
  const [test, setTest] = useState<string | null>(null)
  const [testOk, setTestOk] = useState(false)
  const [testing, setTesting] = useState(false)
  const [active, setActive] = useState(activeRpc())
  const nodes = listedApiNodes()

  useEffect(() => {
    setActive(activeRpc())
  }, [])

  async function run() {
    setBusy(true)
    setRows([])
    try {
      setRows(await benchmarkNodes(nodes, (done) => setRows(done)))
    } finally {
      setBusy(false)
    }
  }

  function use(url: string) {
    applyRpcTarget(parseRpcInput(url))
    window.location.reload()
  }

  function reset() {
    resetRpcTarget()
    window.location.reload()
  }

  async function testCustom(event?: FormEvent) {
    event?.preventDefault()
    setTesting(true)
    setTest(null)
    setTestOk(false)
    try {
      const target = parseRpcInput(custom)
      const expected = networkInfo().chainId
      if (target.http) {
        const http = await probeHttp(target.http)
        if (http.ok) {
          const match = !http.chainId || http.chainId === expected
          setTestOk(match)
          setTest(match
            ? t("HTTP RPC answered in {ms} ms at head block {head}.", { ms: http.latency ?? 0, head: http.head ?? "—" })
            : t("This node is on a different chain."))
          return
        }
        const ws = await probeWs(target.ws)
        if (ws.online) {
          const match = ws.chainOk !== false
          setTestOk(match)
          setTest(match
            ? t("HTTP RPC failed ({error}); WebSocket {url} answered in {ms} ms at head block {head}.", { error: http.error, url: target.ws, ms: ws.latency ?? 0, head: ws.head ?? "—" })
            : t("This node is on a different chain."))
          return
        }
        setTest(t("Could not reach this node: {error}", { error: http.error }))
        return
      }
      const ws = await probeWs(target.ws)
      if (!ws.online) {
        setTest(t("Could not reach this node: {error}", { error: t("Offline") }))
        return
      }
      const match = ws.chainOk !== false
      setTestOk(match)
      setTest(match
        ? t("WebSocket answered in {ms} ms at head block {head}.", { ms: ws.latency ?? 0, head: ws.head ?? "—" })
        : t("This node is on a different chain."))
    } catch (error) {
      setTest(t(cleanError(error)))
    } finally {
      setTesting(false)
    }
  }

  function applyCustom() {
    try {
      applyRpcTarget(parseRpcInput(custom))
      window.location.reload()
    } catch (error) {
      setTest(t(cleanError(error)))
      setTestOk(false)
    }
  }

  const sorted = [...(rows ?? [])].sort((a, b) => Number(b.online) - Number(a.online) || (a.latency ?? 1e9) - (b.latency ?? 1e9))

  return (
    <Panel title={t("RPC speed test & switcher")} className="mb-4">
      <div className="space-y-3 p-4 text-sm" id="rpc-switcher">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted">{t("Active node")}:</span>
          <span className="break-all font-mono text-xs">{active.http || active.ws}</span>
          {active.pinned ? <span className="rounded-full bg-tint px-2 py-0.5 text-xs text-link">{t("Pinned")}</span> : null}
          <button type="button" className={BTN2} onClick={reset} disabled={active.isDefault && !active.pinned}>{t("Reset to default")}</button>
          <button type="button" className={BTN} onClick={() => void run()} disabled={busy}>{busy ? t("Checking") : t("Run speed test")}</button>
        </div>
        <p className="text-xs text-muted">{t("The speed test opens each public node from this browser and measures latency and head block. A node you choose is saved in this browser and is not replaced by fallback nodes.")}</p>
        {rows ? (
          <TableScroll>
            <table className="w-full min-w-[720px] text-start text-sm">
              <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">{t("Node")}</th>
                  <th className="px-3 py-2 font-medium">{t("Status")}</th>
                  <th className="px-3 py-2 text-end font-medium">{t("Latency")}</th>
                  <th className="px-3 py-2 text-end font-medium">{t("Head block")}</th>
                  <th className="px-3 py-2 text-end font-medium">{t("Lag")}</th>
                  <th className="px-3 py-2 font-medium">{t("Chain id")}</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {sorted.map((row) => {
                  const current = row.url === active.ws
                  return (
                    <tr key={row.url} className={current ? "bg-tint" : ""}>
                      <td className="px-3 py-2"><div className="font-medium">{row.name}</div><div className="font-mono text-xs text-muted">{row.url}</div></td>
                      <td className={`px-3 py-2 ${row.online ? "text-success" : "text-danger"}`}>{row.online ? t("Online") : t("Offline")}</td>
                      <td className="px-3 py-2 text-end font-mono tabular-nums">{row.latency == null ? "—" : `${row.latency} ms`}</td>
                      <td className="px-3 py-2 text-end font-mono tabular-nums">{row.head ?? "—"}</td>
                      <td className="px-3 py-2 text-end font-mono tabular-nums">{row.lag == null ? "—" : row.lag}</td>
                      <td className="px-3 py-2 text-xs">{row.chainOk == null ? "—" : row.chainOk ? t("Match") : t("Other chain")}</td>
                      <td className="px-3 py-2 text-end">
                        <button type="button" className={BTN2} disabled={!row.online || row.chainOk === false || current} onClick={() => use(row.url)}>{current ? t("In use") : t("Use this node")}</button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </TableScroll>
        ) : null}
        <form onSubmit={(event) => void testCustom(event)} className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
          <label className="text-sm">
            <span className="mb-1 block text-muted">{t("Custom node URL (public, private or intranet)")}</span>
            <input className={INPUT} value={custom} onChange={(e) => { setCustom(e.target.value); setTest(null); setTestOk(false) }} placeholder="https://api.bts.mobi/rpc  ·  http://192.168.1.10:8090" spellCheck={false} autoCapitalize="off" />
          </label>
          <div className="flex items-end"><button type="submit" className={BTN2} disabled={testing || !custom.trim()}>{testing ? t("Checking") : t("Test connection")}</button></div>
          <div className="flex items-end"><button type="button" className={BTN} disabled={!testOk} onClick={applyCustom}>{t("Use this node")}</button></div>
        </form>
        {test ? <p className={`text-xs ${testOk ? "text-success" : "text-danger"}`}>{test}</p> : <p className="text-xs text-muted">{t("Test the connection before applying it. HTTP nodes are used when the matching WebSocket cannot connect.")}</p>}
      </div>
    </Panel>
  )
}
