import { useEffect, useMemo, useState } from "react"
import { Link } from "react-router-dom"
import { CopyButton, ErrorBox, Panel } from "./widgets.tsx"
import { useI18n } from "../lib/i18n.tsx"
import { OPERATIONS } from "../lib/ops.ts"
import { coreSymbol } from "../lib/network.ts"
import { fetchBtsUsd } from "../lib/usd.ts"
import { formatRaw } from "../lib/format.ts"
import {
  BUILDER_OPS,
  buildOperation,
  calculateFee,
  expirationFrom,
  fetchFeeSchedule,
  fetchRefBlock,
  requiredFee,
  type BuilderFields,
  type BuilderOp,
  type FeeSchedule,
  type UnsignedTx,
} from "../lib/txBuilder.ts"
import { cleanError, linkClass } from "../lib/utils.ts"

const INPUT = "h-10 w-full rounded-md border border-line bg-card px-3 font-mono text-sm"
const BTN = "h-10 rounded-md bg-link px-4 text-sm font-medium text-white disabled:opacity-60"
const BTN2 = "h-9 rounded-md border border-line px-3 text-sm hover:border-link"

function downloadText(name: string, text: string) {
  const blob = new Blob([text], { type: "application/json" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function BuilderTab({ onInspect }: { onInspect: (json: string) => void }) {
  const { t } = useI18n()
  const [op, setOp] = useState<BuilderOp>("transfer")
  const [fields, setFields] = useState<BuilderFields>({ from: "committee-account", to: "bitshares", amount: "1", asset: coreSymbol(), seller: "committee-account", sellAsset: coreSymbol(), receiveAsset: "CNY", amountToSell: "1", minToReceive: "1", fillOrKill: false, feePayingAccount: "committee-account", account: "committee-account", votingAccount: "1.2.5", expirationMinutes: "60" })
  const [minutes, setMinutes] = useState(15)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [tx, setTx] = useState<UnsignedTx | null>(null)
  const [feeText, setFeeText] = useState("")
  const [refInfo, setRefInfo] = useState("")

  const set = (key: string, value: string | boolean) => setFields((prev) => ({ ...prev, [key]: value }))
  const text = (key: string) => String(fields[key] ?? "")

  async function build() {
    setBusy(true)
    setError(null)
    try {
      const ref = await fetchRefBlock()
      const operation = await buildOperation(op, fields)
      const fee = await requiredFee(operation)
      operation[1].fee = fee
      const unsigned: UnsignedTx = {
        ref_block_num: ref.ref_block_num,
        ref_block_prefix: ref.ref_block_prefix,
        expiration: expirationFrom(ref.time, minutes),
        operations: [operation],
        extensions: [],
        signatures: [],
      }
      setTx(unsigned)
      setFeeText(`${formatRaw(fee.amount, 5)} ${coreSymbol()}`)
      setRefInfo(`${t("Head block")} ${ref.head}`)
    } catch (err) {
      setTx(null)
      setError(t(cleanError(err)))
    } finally {
      setBusy(false)
    }
  }

  const json = tx ? JSON.stringify(tx, null, 2) : ""

  return (
    <div className="grid gap-4">
      <Panel title={t("Unsigned transaction builder")}>
        <div className="grid gap-3 p-4 sm:grid-cols-2">
          <label className="text-sm"><span className="mb-1 block text-muted">{t("Operation")}</span>
            <select className={INPUT} value={op} onChange={(e) => { setOp(e.target.value as BuilderOp); setTx(null) }}>
              {BUILDER_OPS.map((item) => <option key={item.id} value={item.id}>{t(item.label)}</option>)}
            </select>
          </label>
          <label className="text-sm"><span className="mb-1 block text-muted">{t("Expiration")}</span>
            <select className={INPUT} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
              <option value={5}>{t("+5 minutes")}</option>
              <option value={15}>{t("+15 minutes")}</option>
              <option value={60}>{t("+1 hour")}</option>
            </select>
          </label>
          {op === "transfer" ? <>
            <Field label={t("From")} value={text("from")} onChange={(v) => set("from", v)} />
            <Field label={t("To")} value={text("to")} onChange={(v) => set("to", v)} />
            <Field label={t("Amount")} value={text("amount")} onChange={(v) => set("amount", v)} />
            <Field label={t("Asset")} value={text("asset")} onChange={(v) => set("asset", v)} />
            <label className="text-sm sm:col-span-2"><span className="mb-1 block text-muted">{t("Optional encrypted memo JSON")}</span><textarea className="min-h-16 w-full rounded-md border border-line bg-card p-2 font-mono text-xs" value={text("memo")} onChange={(e) => set("memo", e.target.value)} spellCheck={false} /></label>
          </> : null}
          {op === "limit_order_create" ? <>
            <Field label={t("Seller")} value={text("seller")} onChange={(v) => set("seller", v)} />
            <Field label={t("Amount to sell")} value={text("amountToSell")} onChange={(v) => set("amountToSell", v)} />
            <Field label={t("Sell asset")} value={text("sellAsset")} onChange={(v) => set("sellAsset", v)} />
            <Field label={t("Minimum to receive")} value={text("minToReceive")} onChange={(v) => set("minToReceive", v)} />
            <Field label={t("Receive asset")} value={text("receiveAsset")} onChange={(v) => set("receiveAsset", v)} />
            <Field label={t("Order expiration (UTC)")} value={text("orderExpiration")} onChange={(v) => set("orderExpiration", v)} placeholder="2027-12-31T00:00:00" />
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(fields.fillOrKill)} onChange={(e) => set("fillOrKill", e.target.checked)} />{t("Fill or kill")}</label>
          </> : null}
          {op === "limit_order_cancel" ? <>
            <Field label={t("Fee paying account")} value={text("feePayingAccount")} onChange={(v) => set("feePayingAccount", v)} />
            <Field label={t("Order id")} value={text("order")} onChange={(v) => set("order", v)} placeholder="1.7.x" />
          </> : null}
          {op === "account_update" ? <>
            <Field label={t("Account")} value={text("account")} onChange={(v) => set("account", v)} />
            <Field label={t("Voting account / proxy")} value={text("votingAccount")} onChange={(v) => set("votingAccount", v)} />
            <p className="text-xs text-muted sm:col-span-2">{t("The current memo key, vote counts and votes are kept; only the voting proxy changes. Use 1.2.5 to vote directly.")}</p>
          </> : null}
          {op === "proposal_update" ? <>
            <Field label={t("Fee paying account")} value={text("feePayingAccount")} onChange={(v) => set("feePayingAccount", v)} />
            <Field label={t("Proposal")} value={text("proposal")} onChange={(v) => set("proposal", v)} placeholder="1.10.x" />
            <Field label={t("Active approvals to add")} value={text("add")} onChange={(v) => set("add", v)} />
            <Field label={t("Active approvals to remove")} value={text("remove")} onChange={(v) => set("remove", v)} />
          </> : null}
          {op === "liquidity_pool_exchange" ? <>
            <Field label={t("Account")} value={text("account")} onChange={(v) => set("account", v)} />
            <Field label={t("Pool")} value={text("pool")} onChange={(v) => set("pool", v)} placeholder="1.19.x" />
            <Field label={t("Amount to sell")} value={text("amountToSell")} onChange={(v) => set("amountToSell", v)} />
            <Field label={t("Sell asset")} value={text("sellAsset")} onChange={(v) => set("sellAsset", v)} />
            <Field label={t("Minimum to receive")} value={text("minToReceive")} onChange={(v) => set("minToReceive", v)} />
            <Field label={t("Receive asset")} value={text("receiveAsset")} onChange={(v) => set("receiveAsset", v)} />
          </> : null}
          <div className="flex items-end"><button type="button" className={BTN} disabled={busy} onClick={() => void build()}>{busy ? t("Working…") : t("Build unsigned transaction")}</button></div>
        </div>
        <p className="px-4 pb-3 text-xs text-muted">{t("Reference block fields and the fee come from the live node. This tool never asks for or uses a private key.")} <Link className={linkClass} to="/dev-tools?tab=crypto">{t("Offline key & memo inspector")}</Link></p>
      </Panel>
      {error ? <ErrorBox message={error} /> : null}
      {tx ? (
        <Panel title={t("Unsigned transaction JSON")}>
          <div className="flex flex-wrap items-center gap-2 px-4 pt-3 text-sm">
            <span className="text-muted">{t("Fee")}: <span className="font-mono text-ink">{feeText}</span></span>
            <span className="text-xs text-muted">{refInfo}</span>
            <CopyButton value={json} />
            <button type="button" className={BTN2} onClick={() => downloadText("unsigned-transaction.json", json)}>{t("Download")}</button>
            <button type="button" className={BTN2} onClick={() => onInspect(json)}>{t("Open in hex inspector")}</button>
          </div>
          <pre className="m-4 overflow-x-auto rounded-md border border-line bg-canvas p-3 font-mono text-xs">{json}</pre>
          <div className="px-4 pb-3">
            <div className="mb-1 text-xs text-muted">cli_wallet</div>
            <pre className="overflow-x-auto rounded-md border border-line bg-canvas p-3 font-mono text-xs">{cliSnippet(tx)}</pre>
          </div>
        </Panel>
      ) : null}
    </div>
  )
}

function cliSnippet(tx: UnsignedTx): string {
  const [type, body] = tx.operations[0]!
  const name = OPERATIONS[type]?.slug ?? String(type)
  return "# " + name + " is operation " + type + ". Sign offline; this JSON is unsigned.\n" + JSON.stringify({ expiration: tx.expiration, operations: [[name, body]] })
}

function Field({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (value: string) => void; placeholder?: string }) {
  return (
    <label className="text-sm">
      <span className="mb-1 block text-muted">{label}</span>
      <input className={INPUT} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} spellCheck={false} autoCapitalize="off" />
    </label>
  )
}

export function FeeCalcTab() {
  const { t } = useI18n()
  const [schedule, setSchedule] = useState<FeeSchedule | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [opType, setOpType] = useState(0)
  const [bytes, setBytes] = useState(100)
  const [memoBytes, setMemoBytes] = useState(0)
  const [count, setCount] = useState(1)
  const [ltm, setLtm] = useState(false)
  const [usd, setUsd] = useState<number | null>(null)

  useEffect(() => {
    fetchFeeSchedule().then(setSchedule, (err: unknown) => setError(cleanError(err)))
    fetchBtsUsd().then((value) => setUsd(value.price)).catch(() => setUsd(null))
  }, [])

  const calc = useMemo(() => {
    if (!schedule) return null
    const one = calculateFee(schedule, opType, bytes + memoBytes, ltm)
    const n = BigInt(Math.max(1, Math.floor(count) || 1))
    return { base: one.base * n, kbyte: one.kbyte * n, extra: one.extra * n, total: one.total * n, rebate: one.rebate * n, net: one.net * n, notes: one.notes }
  }, [schedule, opType, bytes, memoBytes, count, ltm])

  const ops = OPERATIONS.map((op, index) => ({ ...op, index })).filter((op) => !op.virtual)
  const bts = (raw: bigint) => `${formatRaw(raw, 5)} ${coreSymbol()}`
  const usdText = (raw: bigint) => usd == null ? "" : ` ≈ $${(Number(raw) / 1e5 * usd).toFixed(4)}`

  return (
    <Panel title={t("Precision fee calculator")}>
      {error ? <div className="p-4"><ErrorBox message={t(error)} /></div> : null}
      <div className="grid gap-3 p-4 sm:grid-cols-3">
        <label className="text-sm sm:col-span-2"><span className="mb-1 block text-muted">{t("Operation")}</span>
          <select className={INPUT} value={opType} onChange={(e) => setOpType(Number(e.target.value))}>
            {ops.map((op) => <option key={op.index} value={op.index}>{op.index} · {op.slug}</option>)}
          </select>
        </label>
        <label className="text-sm"><span className="mb-1 block text-muted">{t("Operation count")}</span><input className={INPUT} type="number" min={1} value={count} onChange={(e) => setCount(Number(e.target.value))} /></label>
        <label className="text-sm"><span className="mb-1 block text-muted">{t("Serialized size (bytes)")}</span><input className={INPUT} type="number" min={0} value={bytes} onChange={(e) => setBytes(Number(e.target.value))} /></label>
        <label className="text-sm"><span className="mb-1 block text-muted">{t("Memo bytes")}</span><input className={INPUT} type="number" min={0} value={memoBytes} onChange={(e) => setMemoBytes(Number(e.target.value))} /></label>
        <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" checked={ltm} onChange={(e) => setLtm(e.target.checked)} />{t("Lifetime member")}</label>
      </div>
      {calc ? (
        <dl className="grid gap-2 border-t border-line px-4 py-3 text-sm sm:grid-cols-2">
          <div><dt className="text-muted">{t("Base fee")}</dt><dd className="font-mono">{bts(calc.base)}</dd></div>
          <div><dt className="text-muted">{t("Byte fee (price_per_kbyte)")}</dt><dd className="font-mono">{bts(calc.kbyte)}</dd></div>
          <div><dt className="text-muted">{t("Other fee parameters")}</dt><dd className="font-mono">{bts(calc.extra)}</dd></div>
          <div><dt className="text-muted">{t("Total fee")}</dt><dd className="font-mono">{bts(calc.total)}{usdText(calc.total)}</dd></div>
          <div><dt className="text-muted">{t("Lifetime member cashback")}</dt><dd className="font-mono">{bts(calc.rebate)}</dd></div>
          <div><dt className="text-muted">{t("Net cost")}</dt><dd className="font-mono font-semibold">{bts(calc.net)}{usdText(calc.net)}</dd></div>
        </dl>
      ) : !error ? <p className="px-4 pb-4 text-sm text-muted">{t("Loading…")}</p> : null}
      <p className="border-t border-line px-4 py-3 text-xs text-muted">
        {t("Fee = (base + price_per_kbyte × bytes ÷ 1024) × scale ÷ 10000, from the live current_fees of 2.0.0. Lifetime members pay only the network share.")}
        {calc?.notes.length ? " " + t("Parameters that depend on operation details are not included") + ": " + calc.notes.join(", ") : ""}
        {schedule ? ` · scale ${schedule.scale}` : ""}
      </p>
    </Panel>
  )
}
