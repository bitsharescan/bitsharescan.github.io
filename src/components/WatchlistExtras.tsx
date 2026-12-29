import { useRef, useState } from "react"
import { Link } from "react-router-dom"
import { AccountLink, Empty, Panel } from "./widgets.tsx"
import { TableScroll } from "./ui/table-scroll.tsx"
import { useAddressBook } from "./AddressBookPill.tsx"
import { useRuleStore } from "./AlertBell.tsx"
import {
  ADDRESS_BOOK_COLORS,
  exportAddressBook,
  findAddressBookEntry,
  importAddressBook,
  removeAddressBookEntry,
  saveAddressBookEntry,
  type AddressBookColor,
} from "../lib/addressBook.ts"
import {
  addRule,
  checkRulesNow,
  clearEvents,
  exportRules,
  importRules,
  removeRule,
  setRuleNotify,
  updateRule,
  type RuleKind,
} from "../lib/alertRules.ts"
import { db } from "../lib/node.ts"
import { notificationPermission, notificationsSupported } from "../lib/alerts.ts"
import { useI18n } from "../lib/i18n.tsx"
import { coreSymbol } from "../lib/network.ts"
import { linkClass } from "../lib/utils.ts"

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

const INPUT = "h-9 rounded-md border border-line bg-card px-2 text-sm"
const BTN = "h-9 rounded-md bg-link px-3 text-sm font-medium text-white disabled:opacity-60"
const BTN2 = "h-9 rounded-md border border-line px-3 text-sm hover:border-link"

export function BackupBar() {
  const { t } = useI18n()
  const fileRef = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState<string | null>(null)
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <button
        type="button"
        className={BTN2}
        onClick={() => downloadJson("bitsharescan-address-book.json", { version: 1, addressBook: exportAddressBook().entries, alertRules: exportRules().rules })}
      >
        {t("Export address book & alert rules")}
      </button>
      <button type="button" className={BTN2} onClick={() => fileRef.current?.click()}>
        {t("Import address book & alert rules")}
      </button>
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        aria-label={t("Import address book & alert rules")}
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ""
          if (!file) return
          const reader = new FileReader()
          reader.onload = () => {
            try {
              const parsed = JSON.parse(String(reader.result)) as { addressBook?: unknown; alertRules?: unknown }
              const a = importAddressBook(parsed.addressBook ?? [])
              const r = importRules(parsed.alertRules ?? [])
              setMessage(t("Imported {a} address book entries and {r} alert rules.", { a, r }))
            } catch {
              setMessage(t("Import failed. Use a JSON file exported from this page."))
            }
          }
          reader.readAsText(file)
        }}
      />
      {message ? <span className="text-xs text-muted">{message}</span> : null}
    </div>
  )
}

export function AddressBookPanel({ initialAccount = "" }: { initialAccount?: string }) {
  const { t } = useI18n()
  const entries = useAddressBook()
  const [account, setAccount] = useState(initialAccount)
  const [label, setLabel] = useState("")
  const [color, setColor] = useState<AddressBookColor>("slate")
  const [editing, setEditing] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function save() {
    setError(null)
    const ref = account.trim().replace(/^@/, "")
    if (!ref || !label.trim()) {
      setError(t("Enter an account and a label."))
      return
    }
    setBusy(true)
    try {
      const rows = await db<Array<{ id: string; name: string } | null>>("get_accounts", [[ref]])
      const found = rows?.[0]
      if (!found?.id) throw new Error(t("Account {id} was not found.", { id: ref }))
      saveAddressBookEntry({ ref: found.id, id: found.id, name: found.name, label, color })
      setAccount("")
      setLabel("")
      setEditing(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <BackupBar />
      <Panel title={editing ? t("Edit address book label") : t("Add address book label")}>
        <form
          className="flex flex-wrap items-end gap-2 px-4 py-3"
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          <label className="text-sm">
            <div className="mb-1 text-xs text-muted">{t("Account")}</div>
            <input value={account} onChange={(e) => setAccount(e.target.value)} className={`${INPUT} w-52 font-mono`} placeholder={t("Name or 1.2.x")} data-ab-account="" />
          </label>
          <label className="text-sm">
            <div className="mb-1 text-xs text-muted">{t("Private label")}</div>
            <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} className={`${INPUT} w-56`} data-ab-label="" />
          </label>
          <label className="text-sm">
            <div className="mb-1 text-xs text-muted">{t("Color")}</div>
            <select value={color} onChange={(e) => setColor(e.target.value as AddressBookColor)} className={INPUT}>
              {ADDRESS_BOOK_COLORS.map((c) => <option key={c} value={c}>{t(c)}</option>)}
            </select>
          </label>
          <button type="submit" className={BTN} disabled={busy} data-ab-save="">{t("Save")}</button>
          {editing ? (
            <button type="button" className={BTN2} onClick={() => { setEditing(null); setAccount(""); setLabel("") }}>{t("Cancel")}</button>
          ) : null}
        </form>
        {error ? <p className="px-4 pb-3 text-sm text-danger">{error}</p> : null}
        <p className="border-t border-line px-4 py-2 text-xs text-muted">{t("Stored only in this browser. Labels appear next to the account across the site.")}</p>
      </Panel>
      <Panel title={t("Address book")} extra={<span className="text-xs text-muted">{entries.length}</span>}>
        {!entries.length ? <Empty title={t("No address book labels yet")} /> : (
          <TableScroll>
            <table className="w-full min-w-[560px] text-start text-sm" data-ab-table="">
              <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-4 py-2 font-medium">{t("Account")}</th>
                  <th className="px-4 py-2 font-medium">{t("Private label")}</th>
                  <th className="px-4 py-2 font-medium" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {entries.map((entry) => (
                  <tr key={entry.key}>
                    <td className="px-4 py-2"><AccountLink id={entry.id ?? entry.name ?? entry.key} /></td>
                    <td className="px-4 py-2">{entry.label}</td>
                    <td className="px-4 py-2 text-end text-xs">
                      <button
                        type="button"
                        className={linkClass}
                        onClick={() => {
                          setEditing(entry.key)
                          setAccount(entry.name ?? entry.id ?? entry.key)
                          setLabel(entry.label)
                          setColor(entry.color)
                        }}
                      >
                        {t("Edit")}
                      </button>
                      {" · "}
                      <button type="button" className="text-danger hover:underline" onClick={() => removeAddressBookEntry(entry.key)}>{t("Delete")}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        )}
      </Panel>
    </div>
  )
}

const RULE_LABELS: Record<RuleKind, string> = {
  balance: "Account BTS balance change",
  witness: "Witness missed blocks increase",
  cr: "Debt position CR below threshold",
  proposal: "Proposal expiring soon",
}

export function AlertRulesPanel() {
  const { t } = useI18n()
  const store = useRuleStore()
  const [kind, setKind] = useState<RuleKind>("balance")
  const [target, setTarget] = useState("")
  const [threshold, setThreshold] = useState("1000")
  const [checking, setChecking] = useState(false)
  const [result, setResult] = useState<string | null>(null)
  const [permission, setPermission] = useState(notificationPermission())

  const thresholdLabel =
    kind === "balance" ? t("Minimum change ({sym})", { sym: coreSymbol() }) : kind === "witness" ? t("New missed blocks") : kind === "cr" ? t("CR threshold (%)") : t("Hours before expiry")

  return (
    <div className="space-y-4">
      <BackupBar />
      <Panel title={t("New alert rule")}>
        <form
          className="flex flex-wrap items-end gap-2 px-4 py-3"
          onSubmit={(event) => {
            event.preventDefault()
            if (addRule(kind, target, Number(threshold))) setTarget("")
          }}
        >
          <label className="text-sm">
            <div className="mb-1 text-xs text-muted">{t("Rule type")}</div>
            <select
              value={kind}
              onChange={(e) => {
                const next = e.target.value as RuleKind
                setKind(next)
                setThreshold(next === "balance" ? "1000" : next === "witness" ? "1" : next === "cr" ? "180" : "24")
              }}
              className={INPUT}
              data-rule-kind=""
            >
              {(Object.keys(RULE_LABELS) as RuleKind[]).map((k) => <option key={k} value={k}>{t(RULE_LABELS[k])}</option>)}
            </select>
          </label>
          <label className="text-sm">
            <div className="mb-1 text-xs text-muted">{kind === "proposal" ? t("Proposal id (1.10.x)") : kind === "witness" ? t("Witness account") : t("Account")}</div>
            <input value={target} onChange={(e) => setTarget(e.target.value)} className={`${INPUT} w-52 font-mono`} data-rule-target="" />
          </label>
          <label className="text-sm">
            <div className="mb-1 text-xs text-muted">{thresholdLabel}</div>
            <input type="number" min={0} step="any" value={threshold} onChange={(e) => setThreshold(e.target.value)} className={`${INPUT} w-36 font-mono`} data-rule-threshold="" />
          </label>
          <button type="submit" className={BTN} data-rule-add="">{t("Add rule")}</button>
        </form>
        <div className="flex flex-wrap items-center gap-3 border-t border-line px-4 py-2 text-xs text-muted">
          <span>{t("Enabled rules are checked about every 60 seconds while this site is open.")}</span>
          <label className="inline-flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={store.notify}
              disabled={!notificationsSupported()}
              onChange={async (event) => {
                if (!event.target.checked) return setRuleNotify(false)
                if (!notificationsSupported()) return
                const res = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission
                setPermission(res)
                setRuleNotify(res === "granted")
              }}
            />
            {t("Also show browser notifications")}
            {permission === "denied" ? <span className="text-danger">{t("Notifications are blocked for this site in the browser settings.")}</span> : null}
          </label>
        </div>
      </Panel>

      <Panel
        title={t("Alert rules")}
        extra={
          <button
            type="button"
            className="text-xs text-link hover:underline"
            data-rule-check=""
            disabled={checking}
            onClick={async () => {
              setChecking(true)
              try {
                const n = await checkRulesNow()
                setResult(t("Checked {time}: {n} new alerts.", { time: new Date().toLocaleTimeString(), n }))
              } catch (err) {
                setResult(err instanceof Error ? err.message : String(err))
              } finally {
                setChecking(false)
              }
            }}
          >
            {checking ? t("Checking…") : t("Check now")}
          </button>
        }
      >
        {result ? <p className="border-b border-line px-4 py-2 text-xs text-muted" data-rule-result="">{result}</p> : null}
        {!store.rules.length ? <Empty title={t("No alert rules yet")} /> : (
          <TableScroll>
            <table className="w-full min-w-[640px] text-start text-sm" data-rule-table="">
              <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-4 py-2 font-medium">{t("Enabled")}</th>
                  <th className="px-4 py-2 font-medium">{t("Rule type")}</th>
                  <th className="px-4 py-2 font-medium">{t("Target")}</th>
                  <th className="px-4 py-2 text-end font-medium">{t("Threshold")}</th>
                  <th className="px-4 py-2 font-medium">{t("Last checked")}</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {store.rules.map((rule) => (
                  <tr key={rule.id}>
                    <td className="px-4 py-2"><input type="checkbox" checked={rule.enabled} onChange={(e) => updateRule(rule.id, { enabled: e.target.checked })} aria-label={t("Enabled")} /></td>
                    <td className="px-4 py-2">{t(RULE_LABELS[rule.kind])}</td>
                    <td className="px-4 py-2 font-mono text-xs">
                      {rule.kind === "proposal" ? <Link to={`/proposal/${rule.target.startsWith("1.10.") ? rule.target : `1.10.${rule.target}`}`} className={linkClass}>{rule.target}</Link> : <AccountLink id={rule.target} />}
                    </td>
                    <td className="px-4 py-2 text-end font-mono">{rule.threshold}</td>
                    <td className="px-4 py-2 text-xs text-muted">
                      {rule.lastChecked ? new Date(rule.lastChecked).toLocaleTimeString() : "—"}
                      {rule.lastError ? <span className="ms-1 text-danger" title={rule.lastError}>{t("Error")}</span> : null}
                      {rule.baseline != null && rule.kind === "balance" ? <span className="ms-1">· {(Number(rule.baseline) / 1e5).toLocaleString("en-US", { maximumFractionDigits: 5 })} {coreSymbol()}</span> : null}
                    </td>
                    <td className="px-4 py-2 text-end text-xs"><button type="button" className="text-danger hover:underline" onClick={() => removeRule(rule.id)}>{t("Delete")}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        )}
      </Panel>

      <Panel
        title={t("Triggered alerts")}
        extra={store.events.length ? <button type="button" className="text-xs text-link hover:underline" onClick={() => clearEvents()}>{t("Clear")}</button> : null}
      >
        {!store.events.length ? <Empty title={t("No alerts triggered yet.")} /> : (
          <ul className="divide-y divide-line" data-alert-history="">
            {store.events.map((event) => (
              <li key={event.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
                <Link to={event.path} className={linkClass}>{event.message}</Link>
                <span className="text-xs text-muted">{new Date(event.at).toLocaleString()}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  )
}

export { findAddressBookEntry }
