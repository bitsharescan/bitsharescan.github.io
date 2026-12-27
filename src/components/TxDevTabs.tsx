import { useState } from "react"
import { Link } from "react-router-dom"
import { CopyButton } from "./widgets.tsx"
import { useI18n } from "../lib/i18n.tsx"
import { db } from "../lib/node.ts"
import { sendRpc } from "../lib/devRpc.ts"
import { parseTxHex, type TxHexInfo } from "../lib/txHex.ts"
import { DOC_OPERATIONS } from "../lib/docsOperations.ts"
import { cleanError, linkClass } from "../lib/utils.ts"

const CARD = "rounded-xl border border-line bg-card"
const BTN = "inline-flex h-9 items-center rounded-md bg-link px-4 text-sm font-medium text-white disabled:opacity-60"
const BTN2 = "inline-flex h-9 items-center rounded-md border border-line px-3 text-sm text-ink hover:border-link"
const AREA = "w-full rounded-md border border-line bg-card p-3 font-mono text-xs leading-relaxed text-ink"

type TxJson = {
  ref_block_num?: number
  ref_block_prefix?: number
  expiration?: string
  operations?: [number, Record<string, unknown>][]
  extensions?: unknown[]
  signatures?: string[]
}

function parseTx(text: string): TxJson {
  const v = JSON.parse(text) as unknown
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("Transaction JSON must be an object")
  const tx = v as TxJson
  if (!Array.isArray(tx.operations)) throw new Error("Transaction JSON needs an operations array")
  return tx
}

function opName(id: number) {
  const op = DOC_OPERATIONS[id]
  return op ? op.name + " · " + op.zh : "?"
}

type Check = { label: string; ok: boolean | null; detail: string }

export function BroadcastTab() {
  const { t } = useI18n()
  const [json, setJson] = useState("")
  const [checks, setChecks] = useState<Check[]>([])
  const [ops, setOps] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [sync, setSync] = useState(false)
  const [result, setResult] = useState<string | null>(null)

  async function precheck() {
    setBusy(true)
    setError(null)
    setResult(null)
    const out: Check[] = []
    try {
      const tx = parseTx(json)
      setOps((tx.operations ?? []).map((op, i) => "#" + i + " [" + op[0] + "] " + opName(op[0])))
      const dyn = (await db<{ head_block_number: number; head_block_id: string; time: string }[]>("get_objects", [["2.1.0"]]))[0]
      const headTime = Date.parse(dyn.time + "Z")
      if (tx.expiration) {
        const exp = Date.parse(tx.expiration.endsWith("Z") ? tx.expiration : tx.expiration + "Z")
        out.push({ label: "expiration", ok: exp > headTime, detail: tx.expiration + " UTC · head_block_time " + dyn.time + " UTC" })
      } else {
        out.push({ label: "expiration", ok: null, detail: t("Missing") })
      }
      if (typeof tx.ref_block_num === "number" && typeof tx.ref_block_prefix === "number") {
        const refNum = (dyn.head_block_number & 0xffff0000) | tx.ref_block_num
        const candidate = refNum > dyn.head_block_number ? refNum - 0x10000 : refNum
        const header = (await db<{ previous?: string } | null>("get_block_header", [candidate])) ?? null
        // ref_block_prefix is the second uint32 of the referenced block id, read as little-endian.
        const blockId = candidate === dyn.head_block_number ? dyn.head_block_id : ((await db<{ previous: string } | null>("get_block_header", [candidate + 1]))?.previous ?? "")
        let prefixOk: boolean | null = null
        let prefixHex = ""
        if (blockId.length >= 16) {
          const b = [0, 1, 2, 3].map((i) => parseInt(blockId.slice(8 + i * 2, 10 + i * 2), 16))
          const prefix = (b[0] | (b[1] << 8) | (b[2] << 16) | (b[3] << 24)) >>> 0
          prefixHex = String(prefix)
          prefixOk = prefix === (tx.ref_block_prefix >>> 0)
        }
        void header
        out.push({
          label: "ref_block_num / ref_block_prefix (TaPoS)",
          ok: prefixOk,
          detail: "ref_block_num " + tx.ref_block_num + " → block " + candidate + " (head " + dyn.head_block_number + "), prefix " + tx.ref_block_prefix + (prefixHex ? " vs " + prefixHex : ""),
        })
      }
      const sigs = tx.signatures ?? []
      out.push({ label: "signatures", ok: sigs.length > 0 ? true : false, detail: String(sigs.length) })
      try {
        const ok = await db<boolean>("verify_authority", [tx])
        out.push({ label: "verify_authority", ok: ok === true, detail: String(ok) })
      } catch (e) {
        out.push({ label: "verify_authority", ok: false, detail: cleanError(e) })
      }
      try {
        const res = await db<unknown>("validate_transaction", [tx])
        out.push({ label: "validate_transaction", ok: true, detail: JSON.stringify(res).slice(0, 400) })
      } catch (e) {
        out.push({ label: "validate_transaction", ok: false, detail: cleanError(e) })
      }
      setChecks(out)
    } catch (e) {
      setError(cleanError(e))
    } finally {
      setBusy(false)
    }
  }

  async function broadcast() {
    if (!confirm) return
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      const tx = parseTx(json)
      const method = sync ? "broadcast_transaction_synchronous" : "broadcast_transaction"
      const out = await sendRpc("network_broadcast", method, [tx])
      setResult(JSON.stringify(out.response, null, 2))
      if (!out.ok) setError(out.error ?? t("Error"))
    } catch (e) {
      setError(cleanError(e))
    } finally {
      setBusy(false)
    }
  }

  const txid = result?.match(/"id"\s*:\s*"([0-9a-f]{40})"/)?.[1]

  return (
    <div className={"p-4 " + CARD}>
      <p className="rounded-md border border-amber-300 bg-amber-50/60 p-2 text-xs text-amber-900">
        {t("Broadcasting sends the transaction to the live network and cannot be undone. Nothing is broadcast when you paste; only the broadcast button sends it.")}
      </p>
      <textarea value={json} onChange={(e) => { setJson(e.target.value); setConfirm(false) }} rows={14} spellCheck={false} className={"mt-3 " + AREA} aria-label={t("Signed transaction JSON")} placeholder='{"ref_block_num": ..., "signatures": [...]}' />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" className={BTN2} disabled={busy || !json.trim()} onClick={precheck}>{t("Precheck")}</button>
      </div>
      {ops.length ? (
        <ul className="mt-3 space-y-0.5 font-mono text-xs">{ops.map((o) => <li key={o}>{o}</li>)}</ul>
      ) : null}
      {checks.length ? (
        <ul className="mt-3 space-y-1 text-xs" data-testid="precheck">
          {checks.map((c) => (
            <li key={c.label} className="rounded-md border border-line px-2 py-1.5">
              <span className="font-mono font-medium">{c.label}</span>{" "}
              <span className={c.ok === true ? "text-success" : c.ok === false ? "text-danger" : "text-muted"}>{c.ok === true ? "OK" : c.ok === false ? "No" : "—"}</span>
              <div className="break-all text-muted">{c.detail}</div>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="mt-4 border-t border-line pt-3">
        <label className="flex items-start gap-2 text-xs">
          <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} className="mt-0.5" />
          <span>{t("I understand this broadcasts a real transaction to the network.")}</span>
        </label>
        <label className="mt-2 flex items-center gap-2 text-xs">
          <input type="checkbox" checked={sync} onChange={(e) => setSync(e.target.checked)} />
          <span>{t("Use broadcast_transaction_synchronous (wait until included in a block)")}</span>
        </label>
        <button type="button" className={"mt-3 " + BTN} disabled={!confirm || busy || !json.trim()} onClick={broadcast}>{t("Broadcast signed transaction")}</button>
      </div>
      {error ? <p className="mt-2 break-words text-sm text-danger">{error}</p> : null}
      {result ? (
        <div className="mt-3">
          <pre className="max-h-80 overflow-auto rounded-md bg-canvas p-3 font-mono text-xs">{result}</pre>
          {txid ? <Link className={linkClass + " text-sm"} to={"/tx/" + txid}>{txid}</Link> : null}
        </div>
      ) : null}
    </div>
  )
}

export function HexTab() {
  const { t } = useI18n()
  const [json, setJson] = useState(() => {
    try {
      const saved = sessionStorage.getItem("bitscan.hex-json") || ""
      sessionStorage.removeItem("bitscan.hex-json")
      return saved
    } catch {
      return ""
    }
  })
  const [hex, setHex] = useState("")
  const [withoutSig, setWithoutSig] = useState<string | null>(null)
  const [info, setInfo] = useState<TxHexInfo | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function toHex() {
    setError(null)
    setWithoutSig(null)
    try {
      const tx = parseTx(json)
      const full = await db<string>("get_transaction_hex", [tx])
      setHex(full)
      try {
        const stripped = await db<string>("get_transaction_hex_without_sig", [tx])
        setWithoutSig(stripped)
      } catch {
        setWithoutSig(null)
      }
      setInfo(parseTxHex(full))
    } catch (e) {
      setError(cleanError(e))
    }
  }

  function inspect() {
    setError(null)
    try {
      setInfo(parseTxHex(hex))
    } catch (e) {
      setInfo(null)
      setError(cleanError(e))
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className={"p-4 " + CARD}>
        <h2 className="text-sm font-semibold">{t("Transaction JSON → hex")}</h2>
        <textarea value={json} onChange={(e) => setJson(e.target.value)} rows={12} spellCheck={false} className={"mt-2 " + AREA} aria-label={t("Transaction JSON")} />
        <button type="button" className={"mt-2 " + BTN} disabled={!json.trim()} onClick={toHex}>{t("Serialize with get_transaction_hex")}</button>
        {withoutSig ? (
          <p className="mt-2 break-all font-mono text-xs"><span className="text-muted">get_transaction_hex_without_sig: </span>{withoutSig}</p>
        ) : null}
        <p className="mt-2 text-xs leading-relaxed text-muted">
          {t("get_transaction_hex serializes the signed transaction, including the signatures vector. With no signatures the vector is encoded as a single 00 byte at the end. get_transaction_hex_without_sig serializes the transaction without signatures.")}
        </p>
      </div>
      <div className={"p-4 " + CARD}>
        <h2 className="text-sm font-semibold">{t("Raw hex → header")}</h2>
        <textarea value={hex} onChange={(e) => setHex(e.target.value)} rows={6} spellCheck={false} className={"mt-2 " + AREA} aria-label="hex" data-testid="hex-input" />
        <div className="mt-2 flex items-center gap-2">
          <button type="button" className={BTN2} disabled={!hex.trim()} onClick={inspect}>{t("Parse hex")}</button>
          {hex ? <CopyButton value={hex} /> : null}
        </div>
        {info ? (
          <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs" data-testid="hex-info">
            <dt className="text-muted">{t("Bytes")}</dt><dd className="font-mono">{info.bytes}</dd>
            <dt className="text-muted">ref_block_num</dt><dd className="font-mono">{info.refBlockNum}</dd>
            <dt className="text-muted">ref_block_prefix</dt><dd className="font-mono">{info.refBlockPrefix} (0x{info.refBlockPrefix.toString(16)})</dd>
            <dt className="text-muted">expiration</dt><dd className="font-mono">{info.expiration} UTC ({info.expirationUnix})</dd>
            <dt className="text-muted">{t("Operations")}</dt><dd className="font-mono">{info.operationCount}</dd>
            <dt className="text-muted">{t("First operation")}</dt><dd className="font-mono">{info.firstOperationId == null ? "—" : info.firstOperationId + " " + opName(info.firstOperationId)}</dd>
            <dt className="text-muted">signatures</dt><dd className="font-mono">{info.signatures == null ? "—" : info.signatures}{info.signed == null ? "" : info.signed ? " · signed" : " · unsigned"}</dd>
            <dd className="col-span-2 mt-1 text-muted">{info.notes.join(" · ")}</dd>
          </dl>
        ) : null}
      </div>
      {error ? <p className="break-words text-sm text-danger lg:col-span-2">{error}</p> : null}
    </div>
  )
}
