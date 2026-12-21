import { Check, ChevronDown, ChevronRight, Copy, Download } from "lucide-react"
import { useEffect, useMemo, useState, type ReactNode } from "react"
import { Link } from "react-router-dom"
import { useI18n } from "../lib/i18n.tsx"
import { cn, routeForObject } from "../lib/utils.ts"

/*
 * Raw / JSON viewer for detail pages: a Tree view (collapsible, with clickable 1.x.x ids and long-hex
 * UTF-8 decoding), a plain JSON view (pretty or compact, copy, download) and an optional Raw view for
 * serialized data such as a transaction's unsigned hex. Mount it only while its tab is active so the
 * page's initial load and RPC calls are not affected.
 */

export type RawSource = {
  /** Serialized hex, if already known. */
  hex?: string | null
  /** Lazy loader for the hex; called once, the first time the Raw view is shown. */
  load?: () => Promise<string | null>
  title?: string
  note?: ReactNode
  /** Extra content under the hex, e.g. the signatures array. */
  extra?: ReactNode
  unavailable?: string
}

type View = "tree" | "json" | "raw"

const BTN =
  "inline-flex h-7 items-center gap-1 rounded-md border border-line bg-card px-2 text-xs font-medium text-muted hover:border-link hover:text-link disabled:cursor-not-allowed disabled:opacity-50"

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length
}

export function formatBytes(bytes: number): string {
  if (bytes < 1000) return bytes + " B"
  const value = bytes < 1_000_000 ? bytes / 1000 : bytes / 1_000_000
  return value.toFixed(1).replace(/\.0$/, "") + (bytes < 1_000_000 ? " KB" : " MB")
}

function downloadText(name: string, text: string, type: string) {
  const blob = new Blob([text], { type })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function useCopy() {
  const [done, setDone] = useState(false)
  const copy = (text: string) => {
    void navigator.clipboard.writeText(text).then(() => {
      setDone(true)
      window.setTimeout(() => setDone(false), 1200)
    }).catch(() => undefined)
  }
  return { done, copy }
}

function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: Array<[T, string]>; onChange: (next: T) => void; label: string }) {
  return (
    <div className="inline-flex rounded-lg border border-line bg-canvas p-0.5" role="tablist" aria-label={label}>
      {options.map(([id, text]) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={value === id}
          data-raw-view={id}
          onClick={() => onChange(id)}
          className={cn(
            "rounded-md px-2.5 py-1 text-xs font-medium",
            value === id ? "bg-link text-white" : "text-muted hover:text-ink",
          )}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

export function RawDataViewer({
  data,
  filename,
  raw,
  label,
}: {
  data: unknown
  /** Download file name, e.g. "tx-<id>.json". */
  filename: string
  raw?: RawSource
  /** Short caption above the toolbar, e.g. the RPC call the data came from. */
  label?: ReactNode
}) {
  const { t } = useI18n()
  const [view, setView] = useState<View>("tree")
  const [compact, setCompact] = useState(false)
  const [fold, setFold] = useState<{ epoch: number; open: boolean }>({ epoch: 0, open: true })
  const jsonCopy = useCopy()
  const pretty = useMemo(() => {
    try {
      return JSON.stringify(data, null, 2) ?? "undefined"
    } catch {
      return String(data)
    }
  }, [data])
  const dense = useMemo(() => {
    try {
      return JSON.stringify(data) ?? "undefined"
    } catch {
      return String(data)
    }
  }, [data])
  const shown = compact ? dense : pretty
  const size = useMemo(() => byteLength(dense), [dense])
  const views: Array<[View, string]> = [["tree", t("Tree")], ["json", "JSON"]]
  if (raw) views.push(["raw", t("Raw")])

  return (
    <div data-raw-viewer="">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
        <Segmented value={view} options={views} onChange={setView} label={t("Raw / JSON")} />
        {label ? <span className="text-xs text-muted">{label}</span> : null}
        <div className="ms-auto flex flex-wrap items-center gap-1.5">
          {view === "tree" ? (
            <>
              <button type="button" className={BTN} onClick={() => setFold((f) => ({ epoch: f.epoch + 1, open: true }))}>{t("Expand all")}</button>
              <button type="button" className={BTN} onClick={() => setFold((f) => ({ epoch: f.epoch + 1, open: false }))}>{t("Collapse all")}</button>
            </>
          ) : null}
          {view !== "raw" ? (
            <>
              {view === "json" ? (
                <Segmented
                  value={compact ? "compact" : "pretty"}
                  options={[["pretty", t("Pretty")], ["compact", t("Compact")]]}
                  onChange={(next) => setCompact(next === "compact")}
                  label="JSON"
                />
              ) : null}
              <span className="px-1 text-xs tabular-nums text-muted" title={t("{n} bytes", { n: size })} data-raw-size="">
                {formatBytes(size)}
              </span>
              <button type="button" className={BTN} onClick={() => jsonCopy.copy(shown)} data-raw-copy-json="">
                {jsonCopy.done ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
                {jsonCopy.done ? t("Copied!") : t("Copy JSON")}
              </button>
              <button type="button" className={BTN} onClick={() => downloadText(filename, pretty + "\n", "application/json;charset=utf-8")} data-raw-download="">
                <Download className="h-3.5 w-3.5" />
                {t("Download .json")}
              </button>
            </>
          ) : null}
        </div>
      </div>
      {view === "tree" ? (
        <div className="overflow-x-auto px-4 py-3 font-mono text-xs" dir="ltr" data-raw-tree="">
          <TreeNode value={data} depth={0} fold={fold} />
        </div>
      ) : null}
      {view === "json" ? (
        <pre
          className={cn("max-h-[70vh] overflow-auto bg-canvas px-4 py-3 font-mono text-xs text-ink", compact ? "break-all whitespace-pre-wrap" : "whitespace-pre")}
          dir="ltr"
          data-raw-json={compact ? "compact" : "pretty"}
        >
          {shown}
        </pre>
      ) : null}
      {view === "raw" && raw ? <RawHex raw={raw} filename={filename} /> : null}
    </div>
  )
}

function RawHex({ raw, filename }: { raw: RawSource; filename: string }) {
  const { t } = useI18n()
  const [hex, setHex] = useState<string | null>(raw.hex ?? null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const copy = useCopy()
  const load = raw.load
  useEffect(() => {
    if (raw.hex || !load) return
    let cancelled = false
    setLoading(true)
    setError(null)
    load()
      .then((value) => {
        if (cancelled) return
        if (typeof value === "string" && value) setHex(value)
        else setError(raw.unavailable ?? t("The node did not return serialized data."))
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, raw.hex, attempt])
  const bytes = hex ? Math.floor(hex.length / 2) : 0
  return (
    <div className="px-4 py-3" data-raw-hex="">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-medium text-ink">{raw.title ?? t("Serialized data")}</h3>
        {hex ? <span className="text-xs tabular-nums text-muted">{t("{n} bytes", { n: bytes })} · {hex.length} {t("hex chars")}</span> : null}
        <div className="ms-auto flex items-center gap-1.5">
          {hex ? (
            <>
              <button type="button" className={BTN} onClick={() => copy.copy(hex)} data-raw-copy-hex="">
                {copy.done ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
                {copy.done ? t("Copied!") : t("Copy hex")}
              </button>
              <button type="button" className={BTN} onClick={() => downloadText(filename.replace(/\.json$/, "") + ".hex.txt", hex + "\n", "text/plain;charset=utf-8")}>
                <Download className="h-3.5 w-3.5" />
                {t("Download hex")}
              </button>
            </>
          ) : null}
        </div>
      </div>
      {loading ? <p className="py-4 text-sm text-muted">{t("Loading…")}</p> : null}
      {!loading && error ? (
        <p className="rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-muted">
          {error}{" "}
          {load ? (
            <button type="button" className="font-medium text-link" onClick={() => setAttempt((n) => n + 1)}>{t("Retry")}</button>
          ) : null}
        </p>
      ) : null}
      {!loading && !error && !hex && !load ? <p className="text-sm text-muted">{raw.unavailable ?? "—"}</p> : null}
      {hex ? (
        <pre className="max-h-[50vh] overflow-auto rounded-lg border border-line bg-canvas p-3 font-mono text-xs break-all whitespace-pre-wrap text-ink" dir="ltr" data-raw-hex-value="">
          {hex}
        </pre>
      ) : null}
      {raw.note ? <p className="mt-2 text-xs text-muted">{raw.note}</p> : null}
      {raw.extra ? <div className="mt-3">{raw.extra}</div> : null}
    </div>
  )
}

/* ---------- Collapsible tree ---------- */

type Fold = { epoch: number; open: boolean }

const COLLAPSE_ENTRIES = 8

function isContainer(value: unknown): value is unknown[] | Record<string, unknown> {
  return value != null && typeof value === "object"
}

function TreeNode({ value, depth, fold }: { value: unknown; depth: number; fold: Fold }) {
  if (!isContainer(value)) return <Leaf value={value} />
  const entries: Array<[string, unknown]> = Array.isArray(value)
    ? value.map((item, index) => [String(index), item])
    : Object.entries(value)
  if (!entries.length) return <span>{Array.isArray(value) ? "[]" : "{}"}</span>
  return <Branch entries={entries} array={Array.isArray(value)} depth={depth} fold={fold} />
}

function Branch({ entries, array, depth, fold }: { entries: Array<[string, unknown]>; array: boolean; depth: number; fold: Fold }) {
  // Containers with more than 8 entries, and every container nested two or more levels deep, start collapsed.
  const initial = !(depth >= 1 && (entries.length > COLLAPSE_ENTRIES || depth >= 2))
  const [open, setOpen] = useState(initial)
  useEffect(() => {
    if (fold.epoch === 0) return
    setOpen(fold.open ? true : depth === 0)
  }, [fold, depth])
  const [ob, cb] = array ? ["[", "]"] : ["{", "}"]
  const { t } = useI18n()
  const count = array
    ? t(entries.length === 1 ? "{n} item" : "{n} items", { n: entries.length })
    : t(entries.length === 1 ? "{n} key" : "{n} keys", { n: entries.length })
  return (
    <div className={depth ? "border-l border-line pl-3" : ""}>
      <div className="flex items-center gap-1">
        <button
          type="button"
          className="inline-flex h-4 w-4 items-center justify-center rounded text-muted hover:text-link"
          aria-expanded={open}
          aria-label={open ? t("Collapse") : t("Expand")}
          onClick={() => setOpen((o) => !o)}
          data-tree-toggle=""
        >
          {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5 rtl:rotate-180" />}
        </button>
        <span className="text-muted">{ob}</span>
        {!open ? (
          <button type="button" className="text-muted hover:text-link" onClick={() => setOpen(true)}>
            … <span className="text-[11px]">{count}</span> {cb}
          </button>
        ) : null}
      </div>
      {open ? (
        <>
          <div className="pl-2">
            {entries.map(([key, item]) => (
              <div key={key} className="py-0.5">
                <span className="text-muted">{array ? key : JSON.stringify(key)}: </span>
                {isContainer(item) && (Array.isArray(item) ? item.length > 0 : Object.keys(item).length > 0) ? (
                  <div className="pl-1">
                    <TreeNode value={item} depth={depth + 1} fold={fold} />
                  </div>
                ) : (
                  <TreeNode value={item} depth={depth + 1} fold={fold} />
                )}
              </div>
            ))}
          </div>
          <div className="text-muted">{cb}</div>
        </>
      ) : null}
    </div>
  )
}

function Leaf({ value }: { value: unknown }) {
  if (value == null) return <span className="text-muted">null</span>
  if (typeof value === "string") {
    if (/^\d+\.\d+\.\d+$/.test(value)) {
      return (
        <Link to={routeForObject(value)} className="text-link hover:underline">
          "{value}"
        </Link>
      )
    }
    if (value.length > 24 && /^[0-9a-fA-F]+$/.test(value)) return <HexLeaf value={value} />
    return <span className="break-all text-emerald-700">"{value}"</span>
  }
  if (typeof value === "number" || typeof value === "bigint") return <span className="text-link">{String(value)}</span>
  if (typeof value === "boolean") return <span className="text-violet-700">{String(value)}</span>
  return <span>{String(value)}</span>
}

function decodeUtf8(hex: string): string | null {
  if (hex.length % 2 !== 0) return null
  try {
    const bytes = new Uint8Array(hex.match(/../g)!.map((pair) => parseInt(pair, 16)))
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
    // Only offer the text view when it is mostly printable.
    // eslint-disable-next-line no-control-regex
    if (!text || /[\u0000-\u0008\u000e-\u001f]/.test(text)) return null
    return text
  } catch {
    return null
  }
}

function HexLeaf({ value }: { value: string }) {
  const { t } = useI18n()
  const [expanded, setExpanded] = useState(false)
  const [utf8, setUtf8] = useState(false)
  const decoded = useMemo(() => decodeUtf8(value), [value])
  const size = value.length % 2 === 0 ? formatBytes(value.length / 2) : t("{n} chars", { n: value.length })
  const showingUtf8 = Boolean(utf8 && decoded)
  return (
    <span className="inline-flex min-w-0 max-w-full flex-col align-top">
      <span className="inline-flex min-w-0 flex-wrap items-center gap-1">
        <span className="text-emerald-700">"{value.slice(0, 10)}…{value.slice(-6)}"</span>
        <span className="text-[11px] text-muted">{size}</span>
        <button type="button" className="rounded px-1.5 py-0.5 text-[11px] font-medium text-muted hover:bg-canvas hover:text-link" onClick={() => setExpanded((o) => !o)}>
          {expanded ? t("Collapse") : t("Expand")}
        </button>
        {decoded ? (
          <button
            type="button"
            className="rounded px-1.5 py-0.5 text-[11px] font-medium text-muted hover:bg-canvas hover:text-link"
            onClick={() => {
              setUtf8((on) => !on)
              if (!utf8) setExpanded(true)
            }}
          >
            {showingUtf8 ? t("Hex") : t("UTF-8")}
          </button>
        ) : null}
      </span>
      {expanded ? (
        <pre className="mt-1.5 max-h-96 overflow-auto rounded border border-line bg-canvas p-2 font-mono text-xs break-all whitespace-pre-wrap text-ink">{showingUtf8 ? decoded : value}</pre>
      ) : null}
    </span>
  )
}

/** Small pill tab bar used by detail pages that had no tabs before. */
export const RAW_TAB_PILL =
  "rounded-lg border-0 px-3 py-1.5 text-sm font-medium text-muted hover:bg-line/50 hover:text-ink data-[state=active]:bg-link data-[state=active]:text-white data-[state=active]:hover:bg-link"
