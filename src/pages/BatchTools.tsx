import { useState } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { AccountLink, Crumbs, ErrorBox, Panel } from "../components/widgets.tsx"
import { TableScroll } from "../components/ui/table-scroll.tsx"
import { useTitle } from "../hooks/useQuery.ts"
import { batchLookup, holderSnapshot, type BatchRow, type HolderSnapshot } from "../lib/batchLookup.ts"
import { downloadCsv } from "../lib/csv.ts"
import { formatRaw } from "../lib/format.ts"
import { useI18n } from "../lib/i18n.tsx"
import { cleanError, linkClass } from "../lib/utils.ts"

const INPUT = "h-10 w-full rounded-md border border-line bg-card px-3 font-mono text-sm"
const BTN = "h-10 rounded-md bg-link px-4 text-sm font-medium text-white disabled:opacity-60"
const BTN2 = "h-9 rounded-md border border-line px-3 text-sm hover:border-link"

function downloadJson(name: string, value: unknown) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function BatchTools() {
  const { t } = useI18n()
  useTitle("Batch query & holder snapshot")
  const [params, setParams] = useSearchParams()
  const tab = params.get("tab") === "holders" ? "holders" : "accounts"
  function setTab(next: "accounts" | "holders") {
    const copy = new URLSearchParams(params)
    if (next === "accounts") copy.delete("tab")
    else copy.set("tab", next)
    setParams(copy, { replace: true })
  }
  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Tools" }, { label: "Batch query & holder snapshot" }]} />
      <h1 className="text-2xl font-semibold">{t("Batch query & holder snapshot")}</h1>
      <p className="mb-4 mt-1 max-w-3xl text-sm text-muted">{t("Look up many accounts or public keys at once, or export a live holder snapshot of an asset.")}</p>
      <div className="mb-4 flex w-fit max-w-full flex-wrap rounded-lg border border-line p-0.5 text-sm" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "accounts"} className={`rounded-md px-3 py-1.5 ${tab === "accounts" ? "bg-link text-white" : "text-muted"}`} onClick={() => setTab("accounts")}>{t("Batch account / key lookup")}</button>
        <button type="button" role="tab" aria-selected={tab === "holders"} className={`rounded-md px-3 py-1.5 ${tab === "holders" ? "bg-link text-white" : "text-muted"}`} onClick={() => setTab("holders")}>{t("Asset holder snapshot")}</button>
      </div>
      {tab === "accounts" ? <BatchTab /> : <HoldersTab />}
    </div>
  )
}

function BatchTab() {
  const { t } = useI18n()
  const [text, setText] = useState("committee-account\nbitshares\nclone")
  const [asset, setAsset] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [rows, setRows] = useState<BatchRow[] | null>(null)
  const [assetInfo, setAssetInfo] = useState<{ symbol: string; precision: number | null }>({ symbol: "", precision: null })
  const [sortKey, setSortKey] = useState<"input" | "bts" | "ops">("input")

  async function run() {
    setBusy(true)
    setError(null)
    try {
      const result = await batchLookup(text, asset)
      setRows(result.rows)
      setAssetInfo({ symbol: result.assetSymbol, precision: result.assetPrecision })
    } catch (err) {
      setError(t(cleanError(err)))
    } finally {
      setBusy(false)
    }
  }

  const sorted = [...(rows ?? [])].sort((a, b) => {
    if (sortKey === "bts") return Number(b.bts ?? -1) - Number(a.bts ?? -1)
    if (sortKey === "ops") return (b.totalOps ?? -1) - (a.totalOps ?? -1)
    return a.input.localeCompare(b.input)
  })

  function csv() {
    downloadCsv("batch-lookup.csv", [
      ["input", "kind", "id", "name", "ltm", "registrar", "proxy", "bts", "asset_balance", "total_ops", "key_accounts", "error"],
      ...sorted.map((row) => [row.input, row.kind, row.id, row.name, row.ltm == null ? "" : row.ltm ? "yes" : "no", row.registrarName, row.proxyName, row.bts == null ? "" : formatRaw(row.bts, 5), row.assetBalance == null ? "" : formatRaw(row.assetBalance, assetInfo.precision ?? 5), row.totalOps, (row.keyAccounts ?? []).join(" "), row.error ?? ""]),
    ])
  }

  return (
    <Panel title={t("Batch account / key lookup")}>
      <div className="grid gap-3 p-4">
        <textarea className="min-h-36 w-full rounded-md border border-line bg-card p-3 font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} aria-label={t("Accounts or public keys")} />
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm"><span className="mb-1 block text-muted">{t("Optional asset balance")}</span><input className={INPUT} value={asset} onChange={(e) => setAsset(e.target.value)} placeholder="CNY" /></label>
          <button type="button" className={BTN} disabled={busy} onClick={() => void run()}>{busy ? t("Working…") : t("Look up")}</button>
          {rows ? <button type="button" className={BTN2} onClick={csv}>{t("Export CSV")}</button> : null}
          {rows ? <button type="button" className={BTN2} onClick={() => downloadJson("batch-lookup.json", sorted)}>{t("Export JSON")}</button> : null}
        </div>
        <p className="text-xs text-muted">{t("Up to 100 account names, 1.2.x ids or BTS public keys, separated by lines, spaces or commas.")}</p>
      </div>
      {error ? <div className="px-4 pb-4"><ErrorBox message={error} /></div> : null}
      {rows ? (
        <TableScroll>
          <table className="w-full min-w-[860px] text-start text-sm">
            <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
              <tr>
                <th className="px-3 py-2 font-medium"><button type="button" onClick={() => setSortKey("input")}>{t("Input")}</button></th>
                <th className="px-3 py-2 font-medium">{t("Account")}</th>
                <th className="px-3 py-2 font-medium">LTM</th>
                <th className="px-3 py-2 font-medium">{t("Registrar")}</th>
                <th className="px-3 py-2 font-medium">{t("Proxy")}</th>
                <th className="px-3 py-2 text-end font-medium"><button type="button" onClick={() => setSortKey("bts")}>BTS</button></th>
                {assetInfo.symbol ? <th className="px-3 py-2 text-end font-medium">{assetInfo.symbol}</th> : null}
                <th className="px-3 py-2 text-end font-medium"><button type="button" onClick={() => setSortKey("ops")}>{t("Operations")}</button></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {sorted.map((row) => (
                <tr key={row.input}>
                  <td className="max-w-[16rem] truncate px-3 py-2 font-mono text-xs" title={row.input}>{row.kind === "key" ? <Link className={linkClass} to={`/key/${encodeURIComponent(row.input)}`}>{row.input}</Link> : row.input}</td>
                  <td className="px-3 py-2">{row.kind === "key" ? (row.keyAccounts?.length ? row.keyAccounts.slice(0, 4).map((id) => <span key={id} className="me-2"><AccountLink id={id} /></span>) : <span className="text-muted">{row.error ? t(row.error) : "—"}</span>) : row.ok ? <AccountLink id={row.id} /> : <span className="text-danger">{t(row.error ?? "Account not found")}</span>}</td>
                  <td className="px-3 py-2">{row.ltm == null ? "—" : row.ltm ? t("Yes") : t("No")}</td>
                  <td className="px-3 py-2">{row.registrar ? <AccountLink id={row.registrar} /> : "—"}</td>
                  <td className="px-3 py-2">{row.proxy ? (row.proxy === "1.2.5" ? t("Proxy to self") : <AccountLink id={row.proxy} />) : "—"}</td>
                  <td className="px-3 py-2 text-end font-mono tabular-nums">{row.bts == null ? "—" : formatRaw(row.bts, 5)}</td>
                  {assetInfo.symbol ? <td className="px-3 py-2 text-end font-mono tabular-nums">{row.assetBalance == null ? "—" : formatRaw(row.assetBalance, assetInfo.precision ?? 5)}</td> : null}
                  <td className="px-3 py-2 text-end font-mono tabular-nums">{row.totalOps ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      ) : null}
    </Panel>
  )
}

function HoldersTab() {
  const { t } = useI18n()
  const [asset, setAsset] = useState("BTS")
  const [top, setTop] = useState(100)
  const [min, setMin] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [snap, setSnap] = useState<HolderSnapshot | null>(null)

  async function run() {
    setBusy(true)
    setError(null)
    try {
      setSnap(await holderSnapshot(asset, top, min))
    } catch (err) {
      setSnap(null)
      setError(t(cleanError(err)))
    } finally {
      setBusy(false)
    }
  }

  function csv() {
    if (!snap) return
    downloadCsv(`holders-${snap.symbol}.csv`, [
      ["asset", snap.symbol, snap.assetId],
      ["head_block", snap.head],
      ["snapshot_time", snap.time],
      ["supply", formatRaw(snap.supply, snap.precision)],
      [],
      ["rank", "account_id", "account", "balance", "share_pct", "labels"],
      ...snap.rows.map((row) => [row.rank, row.id, row.name, formatRaw(row.balance, snap.precision), row.sharePct, row.labels.join("; ")]),
    ])
  }

  return (
    <Panel title={t("Asset holder snapshot")}>
      <div className="flex flex-wrap items-end gap-3 p-4">
        <label className="text-sm"><span className="mb-1 block text-muted">{t("Asset")}</span><input className={INPUT} value={asset} onChange={(e) => setAsset(e.target.value)} /></label>
        <label className="text-sm"><span className="mb-1 block text-muted">{t("Top N")}</span>
          <select className={INPUT} value={top} onChange={(e) => setTop(Number(e.target.value))}>{[50, 100, 500].map((n) => <option key={n} value={n}>{n}</option>)}</select>
        </label>
        <label className="text-sm"><span className="mb-1 block text-muted">{t("Minimum balance")}</span><input className={INPUT} value={min} onChange={(e) => setMin(e.target.value)} inputMode="decimal" /></label>
        <button type="button" className={BTN} disabled={busy} onClick={() => void run()}>{busy ? t("Working…") : t("Load snapshot")}</button>
        {snap ? <button type="button" className={BTN2} onClick={csv}>{t("Export CSV")}</button> : null}
        {snap ? <button type="button" className={BTN2} onClick={() => downloadJson(`holders-${snap.symbol}.json`, snap)}>{t("Export JSON")}</button> : null}
      </div>
      {error ? <div className="px-4 pb-4"><ErrorBox message={error} /></div> : null}
      {snap ? (
        <>
          <p className="px-4 pb-2 text-xs text-muted">{snap.symbol} · {snap.assetId} · {t("Head block")} {snap.head} · {snap.time} · {t("Holders")} {snap.totalHolders}</p>
          <TableScroll>
            <table className="w-full min-w-[640px] text-start text-sm">
              <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">#</th>
                  <th className="px-3 py-2 font-medium">{t("Account")}</th>
                  <th className="px-3 py-2 text-end font-medium">{t("Balance")}</th>
                  <th className="px-3 py-2 text-end font-medium">{t("Share of supply")}</th>
                  <th className="px-3 py-2 font-medium">{t("Labels")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {snap.rows.map((row) => (
                  <tr key={row.id}>
                    <td className="px-3 py-2 text-muted">{row.rank}</td>
                    <td className="px-3 py-2"><AccountLink id={row.id} /></td>
                    <td className="px-3 py-2 text-end font-mono tabular-nums">{formatRaw(row.balance, snap.precision)}</td>
                    <td className="px-3 py-2 text-end font-mono tabular-nums">{row.sharePct == null ? "—" : row.sharePct.toFixed(4) + "%"}</td>
                    <td className="px-3 py-2 text-xs text-muted">{row.labels.join(", ") || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </>
      ) : null}
    </Panel>
  )
}
