import { useMemo, useRef, useState, useSyncExternalStore } from "react"
import { useSearchParams } from "react-router-dom"
import { Link } from "react-router-dom"
import { CopyButton, Crumbs, Empty, Panel } from "../components/widgets.tsx"
import { AlertSettingsPanel } from "../components/AlertSettings.tsx"
import { AddressBookPanel, AlertRulesPanel } from "../components/WatchlistExtras.tsx"
import { fetchAccountCoreBalances, type AccountCoreBalance } from "../lib/chain.ts"
import { formatRaw, shortHash } from "../lib/format.ts"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { useI18n } from "../lib/i18n.tsx"
import { coreSymbol } from "../lib/network.ts"
import { linkClass } from "../lib/utils.ts"
import {
  exportStore,
  getWatchStore,
  mergeStore,
  parseStore,
  removeNote,
  removeWatch,
  setNote,
  subscribeWatchlist,
  watchPath,
  type NoteItem,
  type WatchKind,
} from "../lib/watchlist.ts"

type Row = {
  kind: WatchKind
  id: string
  label: string
  watched: boolean
  note: NoteItem | null
  addedAt: number
}

function coreBalanceOf(map: Record<string, AccountCoreBalance> | null, id: string): AccountCoreBalance | undefined {
  if (!map) return undefined
  return map[id] ?? map[id.toLowerCase()]
}

function AccountCoreBalanceView({
  id,
  loading,
  error,
  data,
}: {
  id: string
  loading: boolean
  error: string | null
  data: Record<string, AccountCoreBalance> | null
}) {
  const { t } = useI18n()
  const sym = coreSymbol()
  const entry = coreBalanceOf(data, id)
  if (loading && !entry) {
    return (
      <div
        className="shrink-0 text-end font-mono text-sm tabular-nums text-muted"
        aria-busy="true"
        aria-live="polite"
        aria-label={t("Loading {sym} balance", { sym })}
      >
        <span className="inline-block h-4 w-28 animate-pulse rounded bg-canvas align-middle" />
      </div>
    )
  }
  if (error || !entry || !entry.ok) {
    return (
      <div className="max-w-[12rem] shrink-0 text-end text-xs text-danger" title={error ?? undefined}>
        {t("Could not load {sym} balance", { sym })}
      </div>
    )
  }
  return (
    <div className="shrink-0 whitespace-nowrap text-end font-mono text-sm tabular-nums text-ink" title={t("{sym} balance", { sym })}>
      {`${formatRaw(entry.raw, 5)} ${sym}`}
    </div>
  )
}

function WatchlistMain() {
  const { t } = useI18n()
  useTitle(t("Watchlist"))
  const store = useSyncExternalStore(subscribeWatchlist, getWatchStore, getWatchStore)
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState("")
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const rows = useMemo(() => {
    const map = new Map<string, Row>()
    for (const item of store.watchlist) {
      map.set(`${item.kind}:${item.id}`, {
        kind: item.kind,
        id: item.id,
        label: item.label,
        watched: true,
        note: null,
        addedAt: item.addedAt,
      })
    }
    for (const note of store.notes) {
      const key = `${note.kind}:${note.id}`
      const existing = map.get(key)
      if (existing) existing.note = note
      else {
        map.set(key, {
          kind: note.kind,
          id: note.id,
          label: note.id,
          watched: false,
          note,
          addedAt: note.updatedAt,
        })
      }
    }
    return [...map.values()].sort((a, b) => b.addedAt - a.addedAt)
  }, [store])

  const accountKey = useMemo(
    () => rows.filter((row) => row.kind === "account").map((row) => row.id).join("\0"),
    [rows],
  )
  const balances = useQuery(
    () => fetchAccountCoreBalances(accountKey ? accountKey.split("\0") : []),
    [accountKey],
  )

  function kindLabel(kind: WatchKind) {
    if (kind === "account") return t("Account")
    if (kind === "asset") return t("Asset")
    return t("Transaction")
  }

  function startEdit(row: Row) {
    setEditing(`${row.kind}:${row.id}`)
    setDraft(row.note?.text ?? "")
  }

  function saveEdit(row: Row) {
    setNote(row.kind, row.id, draft)
    setEditing(null)
  }

  function onExport() {
    const data = exportStore()
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = "bitsharescan-watchlist.json"
    link.click()
    URL.revokeObjectURL(url)
  }

  function onImport(file: File) {
    setError(null)
    setMessage(null)
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const parsed = parseStore(JSON.parse(String(reader.result)))
        if (!parsed) {
          setError(t("Import failed. Use a JSON file exported from this page."))
          return
        }
        mergeStore(parsed)
        setMessage(t("Import complete. Items were added to the watchlist stored only in this browser."))
      } catch {
        setError(t("Import failed. Use a JSON file exported from this page."))
      }
    }
    reader.readAsText(file)
  }

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Watchlist" }]} />
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-ink">{t("Watchlist")}</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            {t("Star accounts and assets to see them here. Private notes can also be added on transaction pages. Everything is stored only in this browser.")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={onExport} className="rounded-md border border-line bg-card px-3 py-1.5 text-sm text-ink hover:bg-canvas">
            {t("Export JSON")}
          </button>
          <button type="button" onClick={() => fileRef.current?.click()} className="rounded-md border border-line bg-card px-3 py-1.5 text-sm text-ink hover:bg-canvas">
            {t("Import JSON")}
          </button>
          <input
            ref={fileRef}
            type="file"
            aria-label={t("Import JSON")}
            accept="application/json,.json"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ""
              if (file) onImport(file)
            }}
          />
        </div>
      </div>
      {error ? <p className="mb-3 text-sm text-danger">{error}</p> : null}
      {message ? <p className="mb-3 text-sm text-success">{message}</p> : null}
      <AlertSettingsPanel />
      {!rows.length ? (
        <Panel>
          <Empty title={t("No watched items yet")} body={t("Star accounts and assets to see them here. Notes are stored only in this browser.")} />
        </Panel>
      ) : (
        <Panel>
          <ul className="divide-y divide-line">
            {rows.map((row) => {
              const key = `${row.kind}:${row.id}`
              const open = editing === key
              return (
                <li key={key} className="px-4 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-4 gap-y-1">
                      <div className="min-w-0">
                        <div className="text-[11px] font-medium uppercase tracking-wide text-muted">{kindLabel(row.kind)}</div>
                        {row.kind === "tx" ? (
                          <span className="inline-flex items-center gap-1">
                            <Link to={watchPath(row)} className={`${linkClass} font-mono text-[13px]`} title={row.id}>
                              {shortHash(row.id, 10, 6)}
                            </Link>
                            <CopyButton value={row.id} />
                          </span>
                        ) : (
                          <Link to={watchPath(row)} className={`${linkClass} break-all`}>
                            {row.label}
                          </Link>
                        )}
                        {row.kind !== "tx" && row.label !== row.id ? <div className="font-mono text-xs text-muted">{row.id}</div> : null}
                        {!row.watched ? <div className="mt-1 text-[11px] text-muted">{t("Note only")}</div> : null}
                      </div>
                      {row.kind === "account" ? (
                        <AccountCoreBalanceView
                          id={row.id}
                          loading={balances.loading}
                          error={balances.error}
                          data={balances.data}
                        />
                      ) : null}
                    </div>
                    <div className="-ms-2 flex basis-full flex-wrap gap-1.5 sm:ms-0 sm:basis-auto sm:gap-2">
                      <button type="button" className="rounded-md px-2.5 py-1.5 text-xs text-link hover:bg-canvas" onClick={() => (open ? setEditing(null) : startEdit(row))}>
                        {t("Edit note")}
                      </button>
                      {row.watched ? (
                        <button type="button" className="rounded-md px-2.5 py-1.5 text-xs text-muted hover:bg-canvas hover:text-ink" onClick={() => removeWatch(row.kind, row.id)}>
                          {t("Remove from watchlist")}
                        </button>
                      ) : null}
                      {row.note ? (
                        <button type="button" className="rounded-md px-2.5 py-1.5 text-xs text-muted hover:bg-canvas hover:text-ink" onClick={() => removeNote(row.kind, row.id)}>
                          {t("Delete note")}
                        </button>
                      ) : null}
                    </div>
                  </div>
                  {open ? (
                    <div className="mt-2">
                      <textarea
                        value={draft}
                        maxLength={2000}
                        rows={3}
                        aria-label={t("Private note")}
                        onChange={(event) => setDraft(event.target.value)}
                        className="w-full rounded-lg border border-line bg-page px-3 py-2 text-sm text-ink outline-none focus:border-link"
                      />
                      <div className="mt-2 flex gap-2">
                        <button type="button" className="rounded-md bg-link px-3 py-1.5 text-xs text-white hover:bg-link-dark" onClick={() => saveEdit(row)}>
                          {t("Save note")}
                        </button>
                        <button type="button" className="rounded-md px-3 py-1.5 text-xs text-muted hover:bg-canvas" onClick={() => setEditing(null)}>
                          {t("Cancel")}
                        </button>
                      </div>
                    </div>
                  ) : row.note ? (
                    <p className="mt-2 whitespace-pre-wrap break-words text-sm text-ink">{row.note.text}</p>
                  ) : null}
                </li>
              )
            })}
          </ul>
        </Panel>
      )}
    </div>
  )
}

export default function WatchlistPage() {
  const { t } = useI18n()
  const [params, setParams] = useSearchParams()
  const raw = params.get("tab")
  const tab = raw === "address-book" || raw === "alerts" ? raw : "watchlist"
  const tabs = [
    ["watchlist", t("Watchlist")],
    ["address-book", t("Address book")],
    ["alerts", t("Alerts")],
  ] as const
  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-2" role="tablist">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            data-watch-tab={id}
            onClick={() => {
              const copy = new URLSearchParams(params)
              if (id === "watchlist") copy.delete("tab")
              else copy.set("tab", id)
              setParams(copy, { replace: true })
            }}
            className={`rounded-md border px-3 py-1.5 text-sm ${tab === id ? "border-link bg-link text-white" : "border-line hover:border-link"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "watchlist" ? <WatchlistMain /> : tab === "address-book" ? <AddressBookPanel initialAccount={params.get("account") ?? ""} /> : <AlertRulesPanel />}
    </div>
  )
}
