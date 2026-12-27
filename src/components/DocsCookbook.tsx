import { useState } from "react"
import { Link } from "react-router-dom"
import { Check, Copy } from "lucide-react"
import { useI18n } from "../lib/i18n.tsx"
import { TableScroll } from "./ui/table-scroll.tsx"

const CARD = "rounded-xl border border-line bg-card"

function Block({ title, code }: { title: string; code: string }) {
  const { t } = useI18n()
  const [done, setDone] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      setDone(true)
      window.setTimeout(() => setDone(false), 1500)
    } catch {
      /* clipboard unavailable */
    }
  }
  return (
    <div className={"my-3 overflow-hidden " + CARD}>
      <div className="flex items-center justify-between gap-2 border-b border-line bg-canvas px-3 py-1.5">
        <span className="truncate font-mono text-xs text-muted">{title}</span>
        <button type="button" onClick={copy} className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-muted hover:text-link" aria-label={t("Copy")}>
          {done ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {done ? t("Copied") : t("Copy")}
        </button>
      </div>
      <pre className="overflow-x-auto px-3 py-2 font-mono text-[12px] leading-relaxed text-ink"><code>{code}</code></pre>
    </div>
  )
}

const BJS = `import { Apis } from "bitsharesjs-ws"
import { TransactionBuilder } from "bitsharesjs"

// npm install bitsharesjs bitsharesjs-ws
await Apis.instance("wss://api.bts.mobi/ws", true).init_promise

const dyn = await Apis.db.get_dynamic_global_properties()
console.log("head", dyn.head_block_number)

// Build a transfer. Amounts are integers: 1 BTS = 100000 (precision 5).
// Do not put a private key in frontend code.
const tr = new TransactionBuilder()
tr.add_type_operation("transfer", {
  fee: { amount: 0, asset_id: "1.3.0" },
  from: "1.2.x",
  to: "1.2.y",
  amount: { amount: 100000, asset_id: "1.3.0" },
})
await tr.set_required_fees()
await tr.update_head_block()
tr.add_signer(privateKey, publicKey)
await tr.broadcast()
await Apis.close()
`

const PY_REQUESTS = `import requests

URL = "https://api.bts.mobi/rpc"

def call(api, method, params):
    body = {"jsonrpc": "2.0", "id": 1, "method": "call", "params": [api, method, params]}
    r = requests.post(URL, json=body, timeout=15)
    r.raise_for_status()
    data = r.json()
    if "error" in data:
        raise RuntimeError(data["error"])
    return data["result"]

print(call("database", "get_dynamic_global_properties", []))
print(call("database", "get_objects", [["2.0.0"]]))
`

const PY_URLLIB = `import json
import urllib.request

URL = "https://api.bts.mobi/rpc"

def call(api, method, params):
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "call", "params": [api, method, params]}).encode()
    req = urllib.request.Request(URL, data=body, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=15) as res:
        data = json.load(res)
    if "error" in data:
        raise RuntimeError(data["error"])
    return data["result"]

print(call("database", "get_chain_id", []))
`

const WS_SUB = `// Browser or Node with a WebSocket implementation.
// Subscriptions are WebSocket-only. Callbacks are delivered as "notice" messages.
const ws = new WebSocket("wss://api.bts.mobi/ws")
let nextId = 1
const pending = new Map()

function call(api, method, params) {
  const id = nextId++
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method: "call", params: [api, method, params] }))
  })
}

ws.onmessage = (event) => {
  const msg = JSON.parse(event.data)
  if (msg.method === "notice") {
    console.log("notice", msg.params)
    return
  }
  const p = pending.get(msg.id)
  if (!p) return
  pending.delete(msg.id)
  if (msg.error) p.reject(msg.error)
  else p.resolve(msg.result)
}

ws.onopen = async () => {
  await call(1, "login", ["", ""])
  const db = await call(1, "database", [])
  // New blocks: callback id 1
  await call(db, "set_block_applied_callback", [1])
  // Market trades: callback id 2, assets BTS and CNY
  await call(db, "subscribe_to_market", [2, "BTS", "CNY"])
}
`

const CUB = `// CubWallet injects window.bitshares.
// provider.request({ method, params })
const provider = window.bitshares
if (!provider) throw new Error("CubWallet not found")

const accounts = await provider.request({ method: "bts_requestAccounts" })
const from = accounts[0].id

// The wallet fills fee, reference block and expiration.
const result = await provider.request({
  method: "bts_signTransaction",
  params: {
    operations: [[
      "transfer",
      {
        from,
        to: "1.2.0",
        amount: { amount: 100000, asset_id: "1.3.0" },
        extensions: [],
      },
    ]],
  },
})
console.log(result.signed_transaction, result.txid, result.broadcasted)

// Or ask the wallet to sign and broadcast:
// await provider.request({ method: "bts_signAndBroadcast", params: { operations } })
`

const BEET = `import { connect, link } from "@beetapp/beet-js"
import { TransactionBuilder } from "bitsharesjs"
import { Apis } from "bitsharesjs-ws"

const connection = await connect("My dApp", "Browser type", "localhost", null, null)
await link("BTS", connection)

// Injection redirects signing and broadcasting to Beet.
const TXBuilder = connection.inject(TransactionBuilder, { sign: true, broadcast: true })
await Apis.instance("wss://api.bts.mobi/ws", true).init_promise

const tr = new TXBuilder()
tr.add_type_operation("transfer", {
  fee: { amount: 0, asset_id: "1.3.0" },
  from: "1.2.x",
  to: "1.2.y",
  amount: { amount: 100000, asset_id: "1.3.0" },
})
await tr.set_required_fees()
await tr.update_head_block()
await tr.broadcast()
`

const PITFALLS: { title: string; detail: string }[] = [
  {
    title: "missing required active authority",
    detail: "The signatures do not satisfy the active authority of an account required by the operation. Sign with the active key, or include the required account. Owner authority failures use the separate text for missing owner authority.",
  },
  {
    title: "transaction expiration",
    detail: "A transaction is valid only while head_block_time <= expiration and expiration <= head_block_time + maximum_time_until_expiration. expiration is a UTC time_point_sec.",
  },
  {
    title: "TaPoS: ref_block_num and ref_block_prefix",
    detail: "set_reference_block stores ref_block_num = endian_reverse(reference_block._hash[0]) and ref_block_prefix = reference_block._hash[1]. The node checks ref_block_prefix against block_summary_id_type(ref_block_num).block_id._hash[1]. ref_block_num is the low 16 bits, so it wraps every 65536 blocks.",
  },
  {
    title: "10^precision integer amounts",
    detail: "On-chain amounts are integers. Human amount × 10^precision. Core asset BTS uses precision 5, so 1 BTS = 100000. Use integers or BigInt; binary floating point can round.",
  },
  {
    title: "base / quote price",
    detail: "A price object stores base and quote assets. The real ratio of quote per base is (quote.amount / 10^quote_precision) / (base.amount / 10^base_precision).",
  },
  {
    title: "get_transaction_hex trailing byte",
    detail: "get_transaction_hex returns fc::raw::pack of the signed transaction, including the signatures vector. An empty signatures vector is one 00 byte at the end. get_transaction_hex_without_sig packs the transaction without signatures.",
  },
]

export function Cookbook() {
  const { t } = useI18n()
  return (
    <div>
      <h2 className="mt-2 text-lg font-semibold">6. {t("Cookbook and pitfalls")}</h2>
      <p className="mt-2 text-sm leading-relaxed text-ink">
        {t("Minimal examples for querying a node, building a transfer, subscribing over WebSocket, and signing from a web page. Replace placeholder account ids before use.")}
      </p>
      <p className="mt-2 flex flex-wrap gap-3 text-xs">
        <Link to="/dev-tools?tab=rpc" className="text-link hover:underline">{t("Developer tools")}</Link>
        <Link to="/tx-tools" className="text-link hover:underline">{t("Fee & signature tools")}</Link>
      </p>

      <h3 className="mt-6 text-base font-semibold">6.1 bitsharesjs</h3>
      <Block title="bitsharesjs + bitsharesjs-ws" code={BJS} />

      <h3 className="mt-6 text-base font-semibold">6.2 Python JSON-RPC</h3>
      <Block title="Python · requests" code={PY_REQUESTS} />
      <Block title="Python · urllib" code={PY_URLLIB} />

      <h3 className="mt-6 text-base font-semibold">6.3 WebSocket</h3>
      <p className="mt-2 text-sm leading-relaxed text-ink">{t("Subscribe to applied blocks and to market updates. Notices arrive as JSON-RPC notifications with method notice.")}</p>
      <Block title="WebSocket · set_block_applied_callback / subscribe_to_market" code={WS_SUB} />

      <h3 className="mt-6 text-base font-semibold">6.4 CubWallet / Beet</h3>
      <p className="mt-2 text-sm leading-relaxed text-ink">{t("CubWallet injects window.bitshares. Beet is a separate desktop signer; BeetJS can be injected into bitsharesjs. CubWallet does not provide a Beet compatibility layer.")}</p>
      <Block title="CubWallet · window.bitshares" code={CUB} />
      <Block title="Beet · @beetapp/beet-js injection" code={BEET} />

      <h3 className="mt-6 text-base font-semibold">6.5 {t("Common pitfalls")}</h3>
      <div className={"mt-3 " + CARD}>
        <TableScroll>
          <table className="w-full text-sm">
            <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
              <tr>
                <th className="px-3 py-2 text-start font-medium">{t("Topic")}</th>
                <th className="px-3 py-2 text-start font-medium">{t("What to check")}</th>
              </tr>
            </thead>
            <tbody>
              {PITFALLS.map((p) => (
                <tr key={p.title} className="border-t border-line align-top">
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">{p.title}</td>
                  <td className="px-3 py-2 text-sm leading-relaxed">{p.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </div>
    </div>
  )
}
