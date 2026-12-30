import { useEffect, useMemo, useState } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { CopyButton, Crumbs } from "../components/widgets.tsx"
import { TableScroll } from "../components/ui/table-scroll.tsx"
import { CryptoTab } from "../components/CryptoTab.tsx"
import { useTitle } from "../hooks/useQuery.ts"
import { useI18n } from "../lib/i18n.tsx"
import { db } from "../lib/node.ts"
import { coreSymbol } from "../lib/network.ts"
import { API_METHODS } from "../lib/docsData.ts"
import { DOC_OPERATIONS } from "../lib/docsOperations.ts"
import { RPC_API_GROUPS, WRITE_METHODS, apiGroupLabel, curlSnippet, fetchSnippet, normalizeApiName, sendRpc, type RpcOutcome } from "../lib/devRpc.ts"

type Tab = "rpc" | "fees" | "params" | "crypto"

const CARD = "rounded-xl border border-line bg-card"
const INPUT = "h-9 w-full rounded-md border border-line bg-card px-3 font-mono text-sm text-ink outline-none focus:border-link"
const BTN = "inline-flex h-9 items-center rounded-md bg-link px-4 text-sm font-medium text-white disabled:opacity-60"
const BTN2 = "inline-flex h-9 items-center rounded-md border border-line px-3 text-sm text-ink hover:border-link"

/** Sensible default params for the "try it" links and the method picker. */
export const DEFAULT_PARAMS: Record<string, string> = {
  get_objects: '[["2.1.0"]]',
  get_chain_id: "[]",
  get_dynamic_global_properties: "[]",
  get_global_properties: "[]",
  get_accounts: '[["committee-account"]]',
  get_full_accounts: '[["1.2.0"], false]',
  lookup_accounts: '["a", 10]',
  get_account_balances: '["1.2.0", []]',
  lookup_asset_symbols: '[["BTS"]]',
  list_assets: '["A", 10]',
  get_order_book: '["BTS", "CNY", 10]',
  get_ticker: '["BTS", "CNY"]',
  get_block: "[1]",
  list_liquidity_pools: "[10]",
  get_account_history: '["1.2.0", "1.11.0", 10, "1.11.0"]',
}

function CopyBlock({ title, code }: { title: string; code: string }) {
  return (
    <div className={"overflow-hidden " + CARD}>
      <div className="flex items-center justify-between gap-2 border-b border-line bg-canvas px-3 py-1.5">
        <span className="truncate font-mono text-xs text-muted">{title}</span>
        <CopyButton value={code} />
      </div>
      <pre className="max-h-80 overflow-auto px-3 py-2 font-mono text-[12px] leading-relaxed text-ink"><code>{code}</code></pre>
    </div>
  )
}

function RpcTab() {
  const { t } = useI18n()
  const [params] = useSearchParams()
  const initialApi = normalizeApiName(params.get("api") || "database_api")
  const [api, setApi] = useState(initialApi)
  const [method, setMethod] = useState(params.get("method") || "get_dynamic_global_properties")
  const [args, setArgs] = useState(params.get("params") || DEFAULT_PARAMS[params.get("method") || "get_dynamic_global_properties"] || "[]")
  const [outcome, setOutcome] = useState<RpcOutcome | null>(null)
  const [busy, setBusy] = useState(false)
  const [inputError, setInputError] = useState<string | null>(null)
  const [confirmWrite, setConfirmWrite] = useState(false)

  const known = API_METHODS.filter((m) => normalizeApiName(m.api) === api)
  const isWrite = WRITE_METHODS.has(method.trim())

  let parsed: unknown[] | null = null
  try {
    const v = JSON.parse(args || "[]")
    if (Array.isArray(v)) parsed = v
  } catch {
    parsed = null
  }

  async function send() {
    if (!parsed) {
      setInputError(t("Parameters must be a JSON array."))
      return
    }
    if (isWrite && !confirmWrite) {
      setInputError(t("This method can change state. Tick the confirmation box before sending."))
      return
    }
    setInputError(null)
    setBusy(true)
    try {
      setOutcome(await sendRpc(api, method.trim(), parsed))
    } finally {
      setBusy(false)
    }
  }

  const resultText = outcome ? JSON.stringify(outcome.response, null, 2) : ""

  return (
    <div className="grid min-w-0 gap-4 [&>*]:min-w-0">
      <div className={"p-4 " + CARD}>
        <div className="grid gap-3 md:grid-cols-[220px_minmax(0,1fr)]">
          <label className="text-sm">
            <span className="mb-1 block text-muted">{t("API group")}</span>
            <select value={api} onChange={(e) => setApi(e.target.value)} className={INPUT}>
              {RPC_API_GROUPS.map((g) => <option key={g.login} value={g.login}>{g.api}</option>)}
            </select>
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-muted">{t("Method")}</span>
            <input
              list="rpc-methods"
              value={method}
              onChange={(e) => {
                setMethod(e.target.value)
                setConfirmWrite(false)
                if (DEFAULT_PARAMS[e.target.value] && (args === "[]" || args === "")) setArgs(DEFAULT_PARAMS[e.target.value])
              }}
              className={INPUT}
              spellCheck={false}
              autoCapitalize="off"
            />
            <datalist id="rpc-methods">
              {known.map((m) => <option key={m.signature} value={m.signature.split("(")[0].split(" ").pop()} />)}
            </datalist>
          </label>
        </div>
        {known.length ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {known.map((m) => {
              const name = m.signature.split("(")[0].split(" ").pop() || ""
              return (
                <button key={m.signature} type="button" className="rounded-full border border-line px-2 py-0.5 font-mono text-[11px] text-ink hover:border-link" onClick={() => { setMethod(name); setArgs(DEFAULT_PARAMS[name] || "[]"); setConfirmWrite(false) }}>
                  {name}
                </button>
              )
            })}
          </div>
        ) : null}
        <label className="mt-3 block text-sm">
          <span className="mb-1 block text-muted">{t("Parameters (JSON array)")}</span>
          <textarea value={args} onChange={(e) => setArgs(e.target.value)} rows={4} spellCheck={false} className="w-full rounded-md border border-line bg-card p-3 font-mono text-xs text-ink" />
        </label>
        {isWrite ? (
          <label className="mt-2 flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50/60 p-2 text-xs text-amber-900">
            <input type="checkbox" checked={confirmWrite} onChange={(e) => setConfirmWrite(e.target.checked)} className="mt-0.5" />
            <span>{t("This method can broadcast transactions or change node state. It is only sent when you click Send and confirm here.")}</span>
          </label>
        ) : null}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" className={BTN} disabled={busy} onClick={send}>{busy ? t("Working…") : t("Send request")}</button>
          <span className="text-xs text-muted">{t("Requests are only sent when you click the button.")}</span>
        </div>
        {inputError ? <p className="mt-2 text-sm text-danger">{inputError}</p> : null}
      </div>

      {outcome ? (
        <div className="grid min-w-0 gap-3 [&>*]:min-w-0">
          <div className={"flex flex-wrap gap-x-6 gap-y-1 p-3 text-sm " + CARD}>
            <span><span className="text-muted">{t("Status")}: </span><span className={outcome.ok ? "text-success" : "text-danger"}>{outcome.ok ? t("Success") : t("Error")}</span></span>
            <span><span className="text-muted">{t("Duration")}: </span><span className="font-mono">{outcome.ms} ms</span></span>
            <span><span className="text-muted">{t("Transport")}: </span><span className="font-mono">{outcome.transport}</span></span>
            <span className="min-w-0 break-all"><span className="text-muted">{t("Node")}: </span><span className="font-mono">{outcome.node}</span></span>
          </div>
          {outcome.error ? <p className="break-words text-sm text-danger">{outcome.error}</p> : null}
          <details open className={"overflow-hidden " + CARD}>
            <summary className="flex cursor-pointer items-center justify-between gap-2 border-b border-line bg-canvas px-3 py-1.5 text-xs text-muted">
              <span>{t("Response")}</span>
              <CopyButton value={resultText} />
            </summary>
            <pre className="max-h-[520px] overflow-auto px-3 py-2 font-mono text-[12px] leading-relaxed text-ink"><code>{resultText}</code></pre>
          </details>
        </div>
      ) : null}

      <div className="grid gap-3 lg:grid-cols-2">
        <CopyBlock title="curl" code={curlSnippet(api, method.trim(), parsed ?? [])} />
        <CopyBlock title="JavaScript fetch" code={fetchSnippet(api, method.trim(), parsed ?? [])} />
      </div>
      <p className="text-xs text-muted">{apiGroupLabel(api)} · <Link to="/docs?section=api" className="text-link hover:underline">{t("BitShares technical docs")}</Link></p>
    </div>
  )
}

type FeeEntry = [number, Record<string, unknown>]
type GlobalProps = { parameters: { current_fees: { parameters: FeeEntry[]; scale: number }; block_interval?: number; maximum_block_size?: number; maximum_transaction_size?: number; maintenance_interval?: number; network_percent_of_fee?: number; [k: string]: unknown }; active_witnesses: string[]; active_committee_members: string[] }

const CORE_PRECISION = 100000
const GRAPHENE_100_PERCENT = 10000

function scaled(value: unknown, scale: number): string {
  if (typeof value !== "number" && typeof value !== "string") return String(value)
  const n = Number(value)
  if (!Number.isFinite(n)) return String(value)
  const v = Math.floor((n * scale) / GRAPHENE_100_PERCENT)
  return (v / CORE_PRECISION).toLocaleString("en-US", { maximumFractionDigits: 5 })
}

function FeesTab() {
  const { t } = useI18n()
  const [gpo, setGpo] = useState<GlobalProps | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState("")
  const [onlyNonZero, setOnlyNonZero] = useState(false)
  const [loadedAt, setLoadedAt] = useState("")

  async function load() {
    setError(null)
    try {
      const rows = await db<(GlobalProps | null)[]>("get_objects", [["2.0.0"]])
      if (!rows[0]) throw new Error("2.0.0 not returned")
      setGpo(rows[0])
      setLoadedAt(new Date().toLocaleTimeString())
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  useEffect(() => { void load() }, [])

  const fees = gpo?.parameters.current_fees
  const byId = useMemo(() => new Map((fees?.parameters ?? []).map((e) => [e[0], e[1]])), [fees])
  const scale = fees?.scale ?? GRAPHENE_100_PERCENT
  const needle = q.trim().toLowerCase()
  const rows = DOC_OPERATIONS.filter((op) => {
    const p = byId.get(op.id)
    if (onlyNonZero) {
      if (!p) return false
      const nums = Object.values(p).filter((v) => typeof v === "number" || typeof v === "string").map(Number)
      if (!nums.some((n) => n > 0)) return false
    }
    if (!needle) return true
    if (/^\d+$/.test(needle)) return String(op.id) === needle
    return (op.name + " " + op.zh).toLowerCase().includes(needle)
  })
  const networkPct = Number(gpo?.parameters.network_percent_of_fee ?? 0)

  return (
    <div className="grid min-w-0 gap-3 [&>*]:min-w-0">
      <div className={"flex flex-wrap items-center gap-3 p-3 text-sm " + CARD}>
        <span><span className="text-muted">scale: </span><span className="font-mono">{fees ? scale : "…"}</span></span>
        <span><span className="text-muted">{t("Fee entries on chain")}: </span><span className="font-mono">{fees ? fees.parameters.length : "…"}</span></span>
        {loadedAt ? <span className="text-xs text-muted">{t("Loaded at")} {loadedAt}</span> : null}
        <button type="button" className={BTN2} onClick={load}>{t("Refresh")}</button>
      </div>
      <p className="text-xs leading-relaxed text-muted">
        {t("Fee = parameter × scale ÷ 10000 (GRAPHENE_100_PERCENT), shown in core asset units with precision 5. Source: get_objects([\"2.0.0\"]).parameters.current_fees.")}
      </p>
      <p className="text-xs leading-relaxed text-muted">
        {t("Lifetime members are their own lifetime referrer, referrer and registrar, so they receive back every part of the fee except the network share (network_percent_of_fee).")}
        {gpo ? " " + t("Current network_percent_of_fee") + ": " + networkPct + " / 10000 → " + t("lifetime member cashback") + " " + ((GRAPHENE_100_PERCENT - networkPct) / 100).toFixed(2) + "%" : null}
      </p>
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search operation ID, English or Chinese name")} className={INPUT + " max-w-sm"} />
        <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={onlyNonZero} onChange={(e) => setOnlyNonZero(e.target.checked)} />{t("Only non-zero fees")}</label>
        <span className="text-xs text-muted">{rows.length} / {DOC_OPERATIONS.length}</span>
      </div>
      <div className={CARD} data-testid="fee-table">
        <TableScroll>
          <table className="w-full text-sm">
            <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
              <tr>
                <th data-index-column="" className="px-3 py-2 text-start font-medium">ID</th>
                <th className="px-3 py-2 text-start font-medium">Operation</th>
                <th className="px-3 py-2 text-start font-medium">{t("Chinese name")}</th>
                <th className="px-3 py-2 text-start font-medium">{t("Fee parameters (raw → core)")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((op) => {
                const p = byId.get(op.id)
                return (
                  <tr key={op.id} className="border-t border-line align-top" data-op={op.id}>
                    <td className="px-3 py-2 font-mono text-xs">{op.id}</td>
                    <td className="break-all px-3 py-2 font-mono text-xs">{op.name}{op.virtual ? <span className="ms-1 rounded bg-chip px-1 text-[10px] text-danger">{t("Virtual")}</span> : null}</td>
                    <td className="px-3 py-2">{op.zh}</td>
                    <td className="px-3 py-2 text-xs">
                      {!p ? <span className="text-muted">{t("Not listed in current_fees")}</span> : Object.keys(p).length === 0 ? <span className="text-muted">{t("No fee parameters")}</span> : (
                        <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                          {Object.entries(p).map(([k, v]) => (
                            <span key={k} className="font-mono"><span className="text-muted">{k}</span> {String(v)} → {scaled(v, scale)} {coreSymbol()}</span>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </TableScroll>
      </div>
    </div>
  )
}

const FLAGS: { name: string; bit: number; zh: string; kind: "enable" | "disable" }[] = [
  { name: "charge_market_fee", bit: 0x01, zh: "该资产的市场成交可收取市场手续费", kind: "enable" },
  { name: "white_list", bit: 0x02, zh: "账户必须在白名单中才能持有或交易该资产", kind: "enable" },
  { name: "override_authority", bit: 0x04, zh: "发行人可以强制转走该资产", kind: "enable" },
  { name: "transfer_restricted", bit: 0x08, zh: "每次转账都必须有发行人参与", kind: "enable" },
  { name: "disable_force_settle", bit: 0x10, zh: "禁止强制清算", kind: "enable" },
  { name: "global_settle", bit: 0x20, zh: "允许智能币所有者执行全局清算（仅权限）", kind: "enable" },
  { name: "disable_confidential", bit: 0x40, zh: "禁止该资产用于隐身交易", kind: "enable" },
  { name: "witness_fed_asset", bit: 0x80, zh: "智能币由见证人喂价", kind: "enable" },
  { name: "committee_fed_asset", bit: 0x100, zh: "智能币由理事会喂价", kind: "enable" },
  { name: "lock_max_supply", bit: 0x200, zh: "不能再修改最大供应量", kind: "disable" },
  { name: "disable_new_supply", bit: 0x400, zh: "不能再增发", kind: "disable" },
  { name: "disable_mcr_update", bit: 0x800, zh: "智能币所有者不能修改 MCR（仅权限）", kind: "disable" },
  { name: "disable_icr_update", bit: 0x1000, zh: "智能币所有者不能修改 ICR（仅权限）", kind: "disable" },
  { name: "disable_mssr_update", bit: 0x2000, zh: "智能币所有者不能修改 MSSR（仅权限）", kind: "disable" },
  { name: "disable_bsrm_update", bit: 0x4000, zh: "不能修改 BSRM（仅权限）", kind: "disable" },
  { name: "disable_collateral_bidding", bit: 0x8000, zh: "全局清算后不能竞拍抵押物", kind: "disable" },
]

function parseMask(text: string): number | null {
  const s = text.trim()
  if (!s) return 0
  if (/^0x[0-9a-f]+$/i.test(s)) return parseInt(s, 16)
  if (/^\d+$/.test(s)) return parseInt(s, 10)
  if (/^[0-9a-f]+$/i.test(s) && /[a-f]/i.test(s)) return parseInt(s, 16)
  return null
}

function MaskTool() {
  const { t } = useI18n()
  const [text, setText] = useState("0x01")
  const [mask, setMask] = useState(1)
  const parsed = parseMask(text)
  function applyText(v: string) {
    setText(v)
    const n = parseMask(v)
    if (n !== null) setMask(n & 0xffff)
  }
  function toggle(bit: number) {
    const next = mask ^ bit
    setMask(next)
    setText(String(next))
  }
  const known = FLAGS.reduce((a, f) => a | f.bit, 0)
  const unknown = mask & ~known & 0xffff
  return (
    <div className={"p-4 " + CARD}>
      <h2 className="text-base font-semibold">{t("Asset permission mask decoder / encoder")}</h2>
      <p className="mt-1 text-xs text-muted">{t("Bit values from asset_issuer_permission_flags in bitshares-core types.hpp. Bits 0x200 and above are permission-disabling bits.")}</p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="text-sm">
          <span className="mb-1 block text-muted">{t("Mask (decimal or 0x hex)")}</span>
          <input value={text} onChange={(e) => applyText(e.target.value)} className={INPUT + " w-48"} spellCheck={false} data-testid="mask-input" />
        </label>
        <div className="text-sm" data-testid="mask-output">
          <span className="text-muted">{t("Decimal")}: </span><span className="font-mono">{mask}</span>
          <span className="ms-3 text-muted">{t("Hex")}: </span><span className="font-mono">0x{mask.toString(16).toUpperCase().padStart(4, "0")}</span>
          <span className="ms-3 text-muted">{t("Binary")}: </span><span className="font-mono">{mask.toString(2).padStart(16, "0")}</span>
        </div>
      </div>
      {parsed === null ? <p className="mt-1 text-xs text-danger">{t("Enter a decimal number or a 0x-prefixed hex number.")}</p> : null}
      <div className="mt-3 grid gap-1.5 sm:grid-cols-2">
        {FLAGS.map((f) => {
          const on = (mask & f.bit) !== 0
          return (
            <label key={f.name} className={"flex items-start gap-2 rounded-md border px-2 py-1.5 text-xs " + (on ? "border-link bg-tint" : "border-line")}>
              <input type="checkbox" checked={on} onChange={() => toggle(f.bit)} className="mt-0.5" data-flag={f.name} />
              <span className="min-w-0">
                <span className="font-mono">{f.name}</span> <span className="font-mono text-muted">0x{f.bit.toString(16).toUpperCase().padStart(2, "0")}</span>
                <span className="block text-muted">{f.zh}</span>
              </span>
            </label>
          )
        })}
      </div>
      {unknown ? <p className="mt-2 text-xs text-danger">{t("Unknown bits")}: 0x{unknown.toString(16).toUpperCase()}</p> : null}
    </div>
  )
}

function pow10(p: number): bigint {
  return 10n ** BigInt(p)
}

function AmountTool() {
  const { t } = useI18n()
  const [human, setHuman] = useState("1.23456")
  const [raw, setRaw] = useState("123456")
  const [prec, setPrec] = useState("5")
  const p = Math.max(0, Math.min(12, parseInt(prec, 10) || 0))

  function fromHuman(v: string, precision = p) {
    setHuman(v)
    const m = v.trim().match(/^(-?)(\d*)(?:\.(\d*))?$/)
    if (!m) return
    const frac = (m[3] ?? "").slice(0, precision).padEnd(precision, "0")
    const n = BigInt((m[2] || "0") + frac)
    setRaw((m[1] === "-" ? "-" : "") + n.toString())
  }
  function fromRaw(v: string, precision = p) {
    setRaw(v)
    if (!/^-?\d+$/.test(v.trim())) return
    const neg = v.trim().startsWith("-")
    const digits = v.trim().replace("-", "").padStart(precision + 1, "0")
    const whole = digits.slice(0, digits.length - precision)
    const frac = precision ? "." + digits.slice(digits.length - precision) : ""
    setHuman((neg ? "-" : "") + whole + frac)
  }
  return (
    <div className={"p-4 " + CARD}>
      <h2 className="text-base font-semibold">{t("Amount ↔ integer conversion")}</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <label className="text-sm"><span className="mb-1 block text-muted">{t("Human-readable amount")}</span><input value={human} onChange={(e) => fromHuman(e.target.value)} className={INPUT} data-testid="amount-human" /></label>
        <label className="text-sm"><span className="mb-1 block text-muted">{t("Precision")}</span><input value={prec} onChange={(e) => { setPrec(e.target.value); const np = Math.max(0, Math.min(12, parseInt(e.target.value, 10) || 0)); fromHuman(human, np) }} className={INPUT} inputMode="numeric" /></label>
        <label className="text-sm"><span className="mb-1 block text-muted">{t("On-chain integer amount")}</span><input value={raw} onChange={(e) => fromRaw(e.target.value)} className={INPUT} data-testid="amount-raw" /></label>
      </div>
      <p className="mt-2 text-xs text-muted">amount = 数量 × 10^precision · 10^{p} = {pow10(p).toString()}</p>
    </div>
  )
}

function PriceTool() {
  const { t } = useI18n()
  const [base, setBase] = useState("100000")
  const [quote, setQuote] = useState("2500000")
  const [bp, setBp] = useState("5")
  const [qp, setQp] = useState("4")
  const [price, setPrice] = useState("")
  const bpi = Math.max(0, Math.min(12, parseInt(bp, 10) || 0))
  const qpi = Math.max(0, Math.min(12, parseInt(qp, 10) || 0))
  const ratio = useMemo(() => {
    if (!/^\d+$/.test(base) || !/^\d+$/.test(quote) || base === "0") return ""
    // price (quote per base) = (quote / 10^qp) / (base / 10^bp)
    const num = Number(quote) / 10 ** qpi
    const den = Number(base) / 10 ** bpi
    void bpi
    return den ? String(num / den) : ""
  }, [base, quote, bp, qp, bpi, qpi])
  return (
    <div className={"p-4 " + CARD}>
      <h2 className="text-base font-semibold">{t("Price fraction conversion")}</h2>
      <p className="mt-1 text-xs text-muted">{t("A price is stored as base / quote integer amounts. Real price in quote per base = (quote ÷ 10^quote_precision) ÷ (base ÷ 10^base_precision).")}</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-4">
        <label className="text-sm"><span className="mb-1 block text-muted">base.amount</span><input value={base} onChange={(e) => setBase(e.target.value)} className={INPUT} /></label>
        <label className="text-sm"><span className="mb-1 block text-muted">{t("Base precision")}</span><input value={bp} onChange={(e) => setBp(e.target.value)} className={INPUT} /></label>
        <label className="text-sm"><span className="mb-1 block text-muted">quote.amount</span><input value={quote} onChange={(e) => setQuote(e.target.value)} className={INPUT} /></label>
        <label className="text-sm"><span className="mb-1 block text-muted">{t("Quote precision")}</span><input value={qp} onChange={(e) => setQp(e.target.value)} className={INPUT} /></label>
      </div>
      <p className="mt-2 text-sm"><span className="text-muted">{t("Price (quote per base)")}: </span><span className="font-mono" data-testid="price-out">{ratio || "—"}</span></p>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="text-sm"><span className="mb-1 block text-muted">{t("Target price (quote per base)")}</span><input value={price} onChange={(e) => setPrice(e.target.value)} className={INPUT + " w-48"} placeholder="25" /></label>
        <button type="button" className={BTN2} onClick={() => {
          const pr = Number(price)
          if (!Number.isFinite(pr) || pr <= 0) return
          const b = 10 ** bpi
          setBase(String(b))
          setQuote(String(Math.round(pr * 10 ** qpi)))
        }}>{t("Fill base = 1 unit")}</button>
      </div>
    </div>
  )
}

type Dyn = { head_block_number: number; last_irreversible_block_num: number; next_maintenance_time: string; time: string; witness_budget: number | string }
type CoreDyn = { accumulated_fees: number | string; fee_pool: number | string }

function countdown(target: string, now: number): string {
  const ts = Date.parse(target.endsWith("Z") ? target : target + "Z")
  if (!Number.isFinite(ts)) return "—"
  let s = Math.max(0, Math.floor((ts - now) / 1000))
  const h = Math.floor(s / 3600); s -= h * 3600
  const m = Math.floor(s / 60); s -= m * 60
  return h + "h " + m + "m " + s + "s"
}

function fmtCore(v: unknown): string {
  const n = Number(v)
  return Number.isFinite(n) ? (n / CORE_PRECISION).toLocaleString("en-US", { maximumFractionDigits: 5 }) : String(v)
}

function ParamsTab() {
  const { t } = useI18n()
  const [chainId, setChainId] = useState("")
  const [gpo, setGpo] = useState<GlobalProps | null>(null)
  const [dyn, setDyn] = useState<Dyn | null>(null)
  const [core, setCore] = useState<CoreDyn | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [now, setNow] = useState(Date.now())

  async function load() {
    setError(null)
    try {
      const [cid, objs] = await Promise.all([
        db<string>("get_chain_id", []),
        db<[GlobalProps | null, Dyn | null, CoreDyn | null]>("get_objects", [["2.0.0", "2.1.0", "2.3.0"]]),
      ])
      setChainId(cid)
      setGpo(objs[0])
      setDyn(objs[1])
      setCore(objs[2])
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  useEffect(() => {
    void load()
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const p: GlobalProps["parameters"] = gpo?.parameters ?? { current_fees: { parameters: [], scale: 0 } }
  const cards: { label: string; value: string; copy?: string }[] = [
    { label: "chain_id", value: chainId || "…", copy: chainId },
    { label: t("Block interval") + " (block_interval)", value: p.block_interval != null ? p.block_interval + " s" : "…" },
    { label: t("Maximum block size") + " (maximum_block_size)", value: p.maximum_block_size != null ? String(p.maximum_block_size) : "…" },
    { label: t("Maximum transaction size") + " (maximum_transaction_size)", value: p.maximum_transaction_size != null ? String(p.maximum_transaction_size) : "…" },
    { label: t("Maintenance interval") + " (maintenance_interval)", value: p.maintenance_interval != null ? p.maintenance_interval + " s" : "…" },
    { label: t("Next maintenance") + " (next_maintenance_time)", value: dyn ? dyn.next_maintenance_time + " UTC · " + countdown(dyn.next_maintenance_time, now) : "…" },
    { label: t("Active witnesses"), value: gpo ? String(gpo.active_witnesses.length) : "…" },
    { label: t("Active committee members"), value: gpo ? String(gpo.active_committee_members.length) : "…" },
    { label: t("Core asset fee pool") + " (2.3.0 fee_pool)", value: core ? fmtCore(core.fee_pool) + " " + coreSymbol() : "…" },
    { label: t("Accumulated fees") + " (2.3.0 accumulated_fees)", value: core ? fmtCore(core.accumulated_fees) + " " + coreSymbol() : "…" },
    { label: t("Witness budget") + " (2.1.0 witness_budget)", value: dyn ? fmtCore(dyn.witness_budget) + " " + coreSymbol() : "…" },
    { label: t("Head block"), value: dyn ? String(dyn.head_block_number) : "…" },
    { label: t("Last irreversible block"), value: dyn ? String(dyn.last_irreversible_block_num) : "…" },
  ]

  return (
    <div className="grid min-w-0 gap-4 [&>*]:min-w-0">
      <div className="flex items-center gap-2">
        <button type="button" className={BTN2} onClick={load}>{t("Refresh")}</button>
        {error ? <span className="text-sm text-danger">{error}</span> : null}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="chain-cards">
        {cards.map((c) => (
          <div key={c.label} className={"min-w-0 p-3 " + CARD}>
            <div className="text-xs text-muted">{c.label}</div>
            <div className="mt-1 flex items-center gap-1">
              <span className="break-all font-mono text-sm text-ink">{c.value}</span>
              {c.copy ? <CopyButton value={c.copy} /> : null}
            </div>
          </div>
        ))}
      </div>
      <MaskTool />
      <AmountTool />
      <PriceTool />
    </div>
  )
}

export default function DevTools() {
  const { t } = useI18n()
  useTitle("Developer tools")
  const [params, setParams] = useSearchParams()
  const tabParam = params.get("tab")
  const tab: Tab = tabParam === "fees" || tabParam === "params" || tabParam === "crypto" ? tabParam : "rpc"
  function setTab(next: Tab) {
    const copy = new URLSearchParams(params)
    if (next === "rpc") copy.delete("tab")
    else copy.set("tab", next)
    setParams(copy, { replace: true })
  }
  const tabs: { id: Tab; label: string }[] = [
    { id: "rpc", label: "RPC console" },
    { id: "fees", label: "Live fee schedule" },
    { id: "params", label: "Chain parameters & converters" },
    { id: "crypto", label: "Offline key & memo inspector" },
  ]
  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Developer tools" }]} />
      <h1 className="text-2xl font-semibold tracking-tight">{t("Developer tools")}</h1>
      <p className="mt-1 max-w-3xl text-sm text-muted">{t("Send read-only RPC calls to the current node, inspect the live fee schedule and chain parameters, and convert asset permission masks, amounts and prices.")}</p>
      <p className="mt-1 flex flex-wrap gap-3 text-xs">
        <Link to="/docs" className="text-link hover:underline">{t("BitShares technical docs")}</Link>
        <Link to="/tx-tools" className="text-link hover:underline">{t("Fee & signature tools")}</Link>
        <Link to="/tx-tools?tab=builder" className="text-link hover:underline">{t("Unsigned transaction builder")}</Link>
      </p>
      <div className="mt-4 flex gap-2 overflow-x-auto pb-1" role="tablist">
        {tabs.map((x) => (
          <button key={x.id} type="button" role="tab" aria-selected={tab === x.id} onClick={() => setTab(x.id)} className={"inline-flex h-8 shrink-0 items-center rounded-full border px-3 text-xs font-medium " + (tab === x.id ? "border-link bg-tint text-link" : "border-line text-ink hover:border-link")}>
            {t(x.label)}
          </button>
        ))}
      </div>
      <div className="mt-4">
        {tab === "rpc" ? <RpcTab key={params.toString()} /> : null}
        {tab === "fees" ? <FeesTab /> : null}
        {tab === "params" ? <ParamsTab /> : null}
        {tab === "crypto" ? <CryptoTab /> : null}
      </div>
    </div>
  )
}
