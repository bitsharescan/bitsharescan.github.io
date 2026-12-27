import { useState, type FormEvent } from "react"
import { useSearchParams } from "react-router-dom"
import { Link } from "react-router-dom"
import { CopyButton, Crumbs, ErrorBox, LoadingBlock, Panel } from "../components/widgets.tsx"
import { useTitle } from "../hooks/useQuery.ts"
import { useI18n } from "../lib/i18n.tsx"
import { analyzeTransaction, estimateTransferFee, parseTxJson, type TxToolResult } from "../lib/txTools.ts"
import { cleanError, linkClass } from "../lib/utils.ts"
import { coreSymbol } from "../lib/network.ts"
import { TableScroll } from "../components/ui/table-scroll.tsx"
import { BroadcastTab, HexTab } from "../components/TxDevTabs.tsx"
import { BuilderTab, FeeCalcTab } from "../components/TxBuilderTabs.tsx"

/** One public key can be referenced by thousands of accounts; list a few and link the rest to the key lookup page. */
const KEY_ACCOUNT_LIMIT = 25

const SAMPLE = `{
  "ref_block_num": 0,
  "ref_block_prefix": 0,
  "expiration": "2100-01-01T00:00:00",
  "operations": [
    [0, {
      "fee": { "amount": 0, "asset_id": "1.3.0" },
      "from": "1.2.0",
      "to": "1.2.1",
      "amount": { "amount": "100000", "asset_id": "1.3.0" },
      "extensions": []
    }]
  ],
  "extensions": [],
  "signatures": []
}`

export default function TxTools() {
  const { t } = useI18n()
  useTitle("Fee & signature tools")
  const [search, setSearch] = useSearchParams()
  const tabParam = search.get("tab")
  const tab: "transfer" | "json" | "broadcast" | "hex" | "builder" | "fees" = tabParam === "json" || tabParam === "broadcast" || tabParam === "hex" || tabParam === "builder" || tabParam === "fees" ? tabParam : "transfer"
  function setTab(next: "transfer" | "json" | "broadcast" | "hex" | "builder" | "fees") {
    const copy = new URLSearchParams(search)
    if (next === "transfer") copy.delete("tab")
    else copy.set("tab", next)
    setSearch(copy, { replace: true })
  }
  const [from, setFrom] = useState("committee-account")
  const [to, setTo] = useState("bitshares")
  const [amount, setAmount] = useState("1")
  const [asset, setAsset] = useState(coreSymbol())
  const [feeAsset, setFeeAsset] = useState(coreSymbol())
  const [json, setJson] = useState(SAMPLE)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<TxToolResult | null>(null)

  async function runTransfer(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      const { result: next } = await estimateTransferFee({ from, to, amount, asset, feeAsset })
      setResult(next)
    } catch (err) {
      setError(t(cleanError(err)))
    } finally {
      setBusy(false)
    }
  }

  async function runJson(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      const tx = parseTxJson(json)
      setResult(await analyzeTransaction(tx))
    } catch (err) {
      setError(t(cleanError(err)))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Blockchain" }, { label: "Fee & signature tools" }]} />
      <h1 className="text-2xl font-semibold">{t("Fee & signature tools")}</h1>
      <p className="mb-4 mt-1 max-w-3xl text-sm text-muted">
        {t("Estimate required fees with get_required_fees, and see who can sign a transaction with get_potential_signatures / get_required_signatures / verify_authority / validate_transaction. Public keys only — never paste a WIF or private key.")}
      </p>

      <div className="mb-4 flex max-w-full flex-wrap rounded-lg border border-line p-0.5 text-sm w-fit">
        <button type="button" className={`rounded-md px-3 py-1.5 ${tab === "transfer" ? "bg-link text-white" : "text-muted"}`} onClick={() => setTab("transfer")}>
          {t("Transfer fee estimate")}
        </button>
        <button type="button" className={`rounded-md px-3 py-1.5 ${tab === "json" ? "bg-link text-white" : "text-muted"}`} onClick={() => setTab("json")}>
          {t("Paste transaction JSON")}
        </button>
        <button type="button" className={`rounded-md px-3 py-1.5 ${tab === "broadcast" ? "bg-link text-white" : "text-muted"}`} onClick={() => setTab("broadcast")}>
          {t("Broadcast signed transaction")}
        </button>
        <button type="button" className={`rounded-md px-3 py-1.5 ${tab === "hex" ? "bg-link text-white" : "text-muted"}`} onClick={() => setTab("hex")}>
          {t("Transaction hex inspector")}
        </button>
        <button type="button" className={`rounded-md px-3 py-1.5 ${tab === "builder" ? "bg-link text-white" : "text-muted"}`} onClick={() => setTab("builder")}>
          {t("Unsigned transaction builder")}
        </button>
        <button type="button" className={`rounded-md px-3 py-1.5 ${tab === "fees" ? "bg-link text-white" : "text-muted"}`} onClick={() => setTab("fees")}>
          {t("Precision fee calculator")}
        </button>
      </div>
      <p className="mb-3 flex flex-wrap gap-3 text-xs">
        <Link to="/dev-tools" className={linkClass}>{t("Developer tools")}</Link>
        <Link to="/docs" className={linkClass}>{t("BitShares technical docs")}</Link>
        <Link to="/dev-tools?tab=crypto" className={linkClass}>{t("Offline key & memo inspector")}</Link>
      </p>

      {tab === "builder" ? <BuilderTab onInspect={(json) => { try { sessionStorage.setItem("bitscan.hex-json", json) } catch { /* ignore */ } setTab("hex") }} /> : tab === "fees" ? <FeeCalcTab /> : tab === "broadcast" ? <BroadcastTab /> : tab === "hex" ? <HexTab /> : tab === "transfer" ? (
        <Panel title={t("Transfer fee estimate")} className="mb-4">
          <form onSubmit={runTransfer} className="grid gap-3 p-4 sm:grid-cols-2">
            <label className="text-sm">
              <span className="mb-1 block text-muted">{t("From")}</span>
              <input value={from} onChange={(e) => setFrom(e.target.value)} className="h-10 w-full rounded-md border border-line bg-card px-3 font-mono text-sm" autoCapitalize="off" spellCheck={false} />
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-muted">{t("To")}</span>
              <input value={to} onChange={(e) => setTo(e.target.value)} className="h-10 w-full rounded-md border border-line bg-card px-3 font-mono text-sm" autoCapitalize="off" spellCheck={false} />
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-muted">{t("Amount")}</span>
              <input value={amount} onChange={(e) => setAmount(e.target.value)} className="h-10 w-full rounded-md border border-line bg-card px-3 font-mono text-sm" inputMode="decimal" />
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-muted">{t("Asset")}</span>
              <input value={asset} onChange={(e) => setAsset(e.target.value)} className="h-10 w-full rounded-md border border-line bg-card px-3 font-mono text-sm" autoCapitalize="off" spellCheck={false} />
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-muted">{t("Fee asset")}</span>
              <input value={feeAsset} onChange={(e) => setFeeAsset(e.target.value)} className="h-10 w-full rounded-md border border-line bg-card px-3 font-mono text-sm" autoCapitalize="off" spellCheck={false} />
            </label>
            <div className="flex items-end">
              <button type="submit" disabled={busy} className="h-10 rounded-md bg-link px-4 text-sm font-medium text-white disabled:opacity-60">
                {busy ? t("Working…") : t("Estimate fee")}
              </button>
            </div>
          </form>
        </Panel>
      ) : (
        <Panel title={t("Paste transaction JSON")} className="mb-4">
          <form onSubmit={runJson} className="p-4">
            <textarea
              value={json}
              onChange={(e) => setJson(e.target.value)}
              rows={16}
              spellCheck={false}
              className="w-full rounded-md border border-line bg-card p-3 font-mono text-xs leading-relaxed"
              aria-label={t("Transaction JSON")}
            />
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="submit" disabled={busy} className="h-10 rounded-md bg-link px-4 text-sm font-medium text-white disabled:opacity-60">
                {busy ? t("Working…") : t("Check fees & signers")}
              </button>
              <button type="button" className="h-10 rounded-md border border-line px-4 text-sm" onClick={() => setJson(SAMPLE)}>
                {t("Load sample")}
              </button>
            </div>
            <p className="mt-2 text-xs text-muted">{t("You can paste a full transaction or just an operations array. Signatures are optional; unsigned txs show who would need to sign.")}</p>
          </form>
        </Panel>
      )}

      {tab === "transfer" || tab === "json" ? (
        <>
          {error ? <div className="mb-4"><ErrorBox message={error} /></div> : null}
          {busy && !result ? <LoadingBlock lines={4} /> : null}
          {result ? <ResultView result={result} /> : null}
        </>
      ) : null}
    </div>
  )
}

function ResultView({ result }: { result: TxToolResult }) {
  const { t } = useI18n()
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title={t("Required fees")}>
        <TableScroll>
          <table className="w-full min-w-[360px] text-start text-sm">
            <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">#</th>
                <th className="px-4 py-2.5 font-medium">{t("Operation")}</th>
                <th className="px-4 py-2.5 font-medium">{t("Fee")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {result.fees.map((row) => (
                <tr key={row.index} className="hover:bg-row">
                  <td className="px-4 py-2.5 text-muted">{row.index}</td>
                  <td className="px-4 py-2.5">{t(row.label)} <span className="font-mono text-xs text-muted">({row.type})</span></td>
                  <td className="px-4 py-2.5 font-mono tabular-nums">{row.text}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
        <p className="border-t border-line px-4 py-3 text-sm">
          <span className="text-muted">{t("Total")}: </span>
          <span className="font-mono tabular-nums font-medium">{result.feeTotalText}</span>
        </p>
      </Panel>

      <Panel title={t("Who can sign")}>
        <div className="space-y-4 p-4 text-sm">
          <div>
            <h3 className="mb-1 font-medium">{t("Potential signatures")}</h3>
            {result.potential.length ? (
              <ul className="space-y-2">
                {result.potentialAccounts.map((row) => (
                  <li key={row.key} className="rounded-md border border-line px-3 py-2">
                    <div className="flex min-w-0 items-center gap-2 font-mono text-xs">
                      <span className="truncate" title={row.key}>{row.key}</span>
                      <CopyButton value={row.key} />
                    </div>
                    <div className="mt-1 text-xs text-muted">
                      {row.accounts.length
                        ? (
                            <>
                              {row.accounts.slice(0, KEY_ACCOUNT_LIMIT).map((name, index) => (
                                <span key={`${row.key}-${name}`}>
                                  {index ? ", " : null}
                                  <Link className={linkClass} to={`/account/${name}`}>{name}</Link>
                                </span>
                              ))}
                              {row.accounts.length > KEY_ACCOUNT_LIMIT ? (
                                <>
                                  {" · "}
                                  <Link className={linkClass} to={`/key/${row.key}`}>{t("+{n} more accounts", { n: row.accounts.length - KEY_ACCOUNT_LIMIT })}</Link>
                                </>
                              ) : null}
                            </>
                          )
                        : t("No account references this key on-chain.")}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted">{t("No potential public keys returned.")}</p>
            )}
          </div>
          <div>
            <h3 className="mb-1 font-medium">{t("Required signatures")}</h3>
            {result.required.length ? (
              <ul className="space-y-1 font-mono text-xs">
                {result.required.map((key) => (
                  <li key={key} className="flex items-center gap-2">
                    <span className="truncate" title={key}>{key}</span>
                    <CopyButton value={key} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted">{t("No additional signatures required from the available set (or the node returned none).")}</p>
            )}
          </div>
          <StatusRow label={t("verify_authority")} ok={result.verifyAuthority.ok} detail={t(result.verifyAuthority.detail)} />
          <StatusRow label={t("validate_transaction")} ok={result.validateTransaction.ok} detail={t(result.validateTransaction.detail)} />
        </div>
      </Panel>
    </div>
  )
}

function StatusRow({ label, ok, detail }: { label: string; ok: boolean; detail: string }) {
  return (
    <div className={`rounded-md border px-3 py-2 ${ok ? "border-emerald-200 bg-emerald-50/60" : "border-amber-200 bg-amber-50/60"}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-xs font-medium">{label}</span>
        <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${ok ? "bg-emerald-100 text-success" : "bg-amber-100 text-amber-800"}`}>
          {ok ? "OK" : "No"}
        </span>
      </div>
      <p className="mt-1 break-words text-xs text-muted">{detail}</p>
    </div>
  )
}
