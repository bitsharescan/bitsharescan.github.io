import { loadConfig, saveConfig } from "./config.ts"
import { NETWORKS, currentNetwork, rpcPinned, setRpcPinned } from "./network.ts"
import { probeNodes, type ListedNode, type NodeProbe } from "./nodes.ts"

export type RpcTarget = { ws: string; http: string }

/** Turn a user-entered ws/wss/http/https node URL into the WebSocket endpoint plus an optional HTTP RPC endpoint. */
export function parseRpcInput(input: string): RpcTarget {
  const text = input.trim()
  let url: URL
  try {
    url = new URL(text)
  } catch {
    throw new Error("Enter a URL starting with ws://, wss://, http:// or https://.")
  }
  if (url.protocol === "ws:" || url.protocol === "wss:") return { ws: text, http: "" }
  if (url.protocol === "http:" || url.protocol === "https:") {
    const ws = new URL(text)
    ws.protocol = url.protocol === "https:" ? "wss:" : "ws:"
    // Public nodes serve JSON-RPC over HTTP at /rpc and WebSocket at /ws. A bare host keeps its path.
    if (/\/rpc\/?$/.test(ws.pathname)) ws.pathname = ws.pathname.replace(/\/rpc\/?$/, "/ws")
    return { ws: ws.toString().replace(/\/$/, ""), http: text }
  }
  throw new Error("Enter a URL starting with ws://, wss://, http:// or https://.")
}

export function applyRpcTarget(target: RpcTarget) {
  const cfg = loadConfig()
  saveConfig({ ws: target.ws, es: cfg.es, http: target.http })
  setRpcPinned(true)
}

export function resetRpcTarget() {
  const defaults = NETWORKS[currentNetwork()].defaults
  saveConfig({ ...defaults })
  setRpcPinned(false)
}

export function activeRpc(): { ws: string; http: string; pinned: boolean; isDefault: boolean } {
  const cfg = loadConfig()
  const defaults = NETWORKS[currentNetwork()].defaults
  return { ws: cfg.ws, http: cfg.http, pinned: rpcPinned(), isDefault: cfg.ws === defaults.ws && !cfg.http }
}

export type SpeedRow = NodeProbe & { name: string; location: string; lag: number | null; http?: boolean }

/** Probe nodes concurrently over WebSocket and compute lag behind the highest head block seen. */
export async function benchmarkNodes(nodes: ListedNode[], onProgress?: (rows: SpeedRow[]) => void): Promise<SpeedRow[]> {
  const meta = new Map(nodes.map((node) => [node.url, node]))
  const probes = await probeNodes(nodes, (done) => onProgress?.(withLag(done, meta)))
  return withLag(probes, meta)
}

function withLag(probes: NodeProbe[], meta: Map<string, ListedNode>): SpeedRow[] {
  const heads = probes.filter((row) => row.online && row.head != null).map((row) => row.head!)
  const best = heads.length ? Math.max(...heads) : null
  return probes.map((row) => ({
    ...row,
    name: meta.get(row.url)?.name ?? row.url,
    location: meta.get(row.url)?.location ?? "",
    lag: best != null && row.head != null ? Math.max(0, best - row.head) : null,
  }))
}

export type HttpProbe = { ok: boolean; latency: number | null; head: number | null; chainId: string; error: string }

/** Test an HTTP JSON-RPC endpoint directly from the browser. */
export async function probeHttp(url: string, timeoutMs = 8000): Promise<HttpProbe> {
  const started = performance.now()
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: 1, jsonrpc: "2.0", method: "call", params: ["database", "get_dynamic_global_properties", []] }),
      signal: controller.signal,
    })
    const msg = (await response.json()) as { result?: { head_block_number?: number }; error?: { message?: string } }
    if (!response.ok || msg.error || !msg.result) throw new Error(msg.error?.message || `HTTP ${response.status}`)
    const latency = Math.round(performance.now() - started)
    let chainId = ""
    try {
      const chain = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: 1, jsonrpc: "2.0", method: "call", params: ["database", "get_chain_id", []] }),
        signal: controller.signal,
      })
      chainId = String(((await chain.json()) as { result?: string }).result ?? "")
    } catch {
      chainId = ""
    }
    return { ok: true, latency, head: msg.result.head_block_number ?? null, chainId, error: "" }
  } catch (error) {
    const message = error instanceof Error ? (error.name === "AbortError" ? "Timed out" : error.message) : String(error)
    return { ok: false, latency: null, head: null, chainId: "", error: message }
  } finally {
    window.clearTimeout(timer)
  }
}

export async function probeWs(url: string): Promise<NodeProbe> {
  const [probe] = await probeNodes([{ name: url, url, location: "" }])
  return probe ?? { url, online: false, latency: null, head: null, chainId: "", chainOk: null, version: "" }
}
