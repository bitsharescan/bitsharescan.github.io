import { getNode } from "./node.ts"
import { currentEndpoints } from "./network.ts"

/** API groups reachable through login_api, keyed by the name accepted over HTTP. */
export const RPC_API_GROUPS: { api: string; login: string }[] = [
  { api: "database_api", login: "database" },
  { api: "history_api", login: "history" },
  { api: "network_broadcast_api", login: "network_broadcast" },
  { api: "block_api", login: "block" },
  { api: "network_node_api", login: "network_node" },
  { api: "crypto_api", login: "crypto" },
  { api: "asset_api", login: "asset" },
  { api: "orders_api", login: "orders" },
  { api: "custom_operations_api", login: "custom_operations" },
  { api: "login_api", login: "login" },
]

/** Accept "database_api", "database" or a numeric id; return the HTTP API name. */
export function normalizeApiName(value: string): string {
  const v = value.trim()
  const hit = RPC_API_GROUPS.find((g) => g.api === v || g.login === v)
  if (hit) return hit.login
  if (v === "0") return "database"
  if (v === "1") return "login"
  return v
}

export function apiGroupLabel(login: string): string {
  return RPC_API_GROUPS.find((g) => g.login === login)?.api ?? login
}

/** Methods that write to the chain or change node state. The console warns before sending them. */
export const WRITE_METHODS = new Set([
  "broadcast_transaction",
  "broadcast_transaction_with_callback",
  "broadcast_transaction_synchronous",
  "broadcast_block",
  "add_node",
  "set_advanced_node_parameters",
])

export type RpcOutcome = {
  ok: boolean
  ms: number
  transport: "websocket" | "http"
  node: string
  request: unknown
  response: unknown
  error?: string
}

function endpoints() {
  const e = currentEndpoints()
  return { ws: e.ws, http: e.http }
}

async function httpCall(api: string, method: string, params: unknown[]): Promise<{ response: unknown; error?: string }> {
  const { http } = endpoints()
  if (!http) throw new Error("No HTTP RPC endpoint configured")
  const body = { jsonrpc: "2.0", id: 1, method: "call", params: [api, method, params] }
  const res = await fetch(http, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
  const text = await res.text()
  let msg: { result?: unknown; error?: { message?: string; data?: unknown } }
  try {
    msg = JSON.parse(text)
  } catch {
    throw new Error(`HTTP RPC failed (${res.status})`)
  }
  if (msg.error) return { response: msg, error: msg.error.message || "RPC error" }
  return { response: msg }
}

/**
 * Send one JSON-RPC call to the node the explorer is using. Database and history calls reuse the
 * explorer's connection; other API groups go over HTTP with the API name, falling back to the
 * WebSocket plugin lookup. Never called automatically.
 */
export async function sendRpc(apiInput: string, method: string, params: unknown[]): Promise<RpcOutcome> {
  const api = normalizeApiName(apiInput)
  const started = performance.now()
  const { ws, http } = endpoints()
  const request = { jsonrpc: "2.0", id: 1, method: "call", params: [api, method, params] }
  const done = (partial: Partial<RpcOutcome> & { ok: boolean; transport: "websocket" | "http"; node: string; response: unknown }): RpcOutcome => ({
    ms: Math.round((performance.now() - started) * 10) / 10,
    request,
    ...partial,
  })
  try {
    if (api === "database" || api === "history") {
      try {
        const result = await getNode().call(api, method, params)
        const node = getNode()
        return done({ ok: true, transport: node.status === "http" ? "http" : "websocket", node: node.status === "http" ? http : node.url || ws, response: { id: 1, jsonrpc: "2.0", result } })
      } catch (error) {
        // Node errors (unknown method, bad params) are results to show, not transport failures.
        return done({ ok: false, transport: "websocket", node: getNode().url || ws, response: { error: error instanceof Error ? error.message : String(error) }, error: error instanceof Error ? error.message : String(error) })
      }
    }
    if (http) {
      const out = await httpCall(api, method, params)
      return done({ ok: !out.error, transport: "http", node: http, response: out.response, error: out.error })
    }
    if (api === "login") throw new Error("login API calls need an HTTP RPC endpoint")
    const result = await getNode().pluginCall(api, method, params)
    return done({ ok: true, transport: "websocket", node: getNode().url || ws, response: { id: 1, jsonrpc: "2.0", result } })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return done({ ok: false, transport: http ? "http" : "websocket", node: http || ws, response: { error: message }, error: message })
  }
}

export function curlSnippet(apiInput: string, method: string, params: unknown[]): string {
  const api = normalizeApiName(apiInput)
  const { http, ws } = endpoints()
  const url = http || ws
  const body = JSON.stringify({ jsonrpc: "2.0", method: "call", params: [api, method, params], id: 1 })
  return `curl -s ${url} \\\n  -H 'Content-Type: application/json' \\\n  --data '${body.replace(/'/g, "'\\''")}'`
}

export function fetchSnippet(apiInput: string, method: string, params: unknown[]): string {
  const api = normalizeApiName(apiInput)
  const { http, ws } = endpoints()
  const body = JSON.stringify({ jsonrpc: "2.0", method: "call", params: [api, method, params], id: 1 })
  const httpPart = http
    ? `const res = await fetch(${JSON.stringify(http)}, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(${body}),
})
console.log(await res.json())`
    : ""
  const wsPart = `// WebSocket: log in, get the API id, then call
const ws = new WebSocket(${JSON.stringify(ws)})
let id = 0
const pending = new Map()
const call = (api, method, params) => new Promise((resolve, reject) => {
  const i = ++id
  pending.set(i, { resolve, reject })
  ws.send(JSON.stringify({ id: i, method: "call", params: [api, method, params] }))
})
ws.onmessage = (e) => {
  const msg = JSON.parse(e.data)
  const p = pending.get(msg.id)
  if (!p) return
  pending.delete(msg.id)
  msg.error ? p.reject(msg.error) : p.resolve(msg.result)
}
ws.onopen = async () => {
  await call(1, "login", ["", ""])
  const apiId = ${api === "login" ? "1" : `await call(1, ${JSON.stringify(api)}, [])`}
  console.log(await call(apiId, ${JSON.stringify(method)}, ${JSON.stringify(params)}))
  ws.close()
}`
  return httpPart ? httpPart + "\n\n" + wsPart : wsPart
}
