import * as DialogPrimitive from "@radix-ui/react-dialog"
import { Braces, X } from "lucide-react"
import { useEffect, useState, type ReactNode } from "react"
import { useUrlFlag } from "../hooks/useUrlState.ts"
import { db } from "../lib/node.ts"
import { useI18n } from "../lib/i18n.tsx"
import { cn } from "../lib/utils.ts"
import { RawDataViewer } from "./RawDataViewer.tsx"

/*
 * Lightweight "JSON" header button for single-entity detail pages. It opens a modal with the shared
 * RawDataViewer (Tree / JSON, copy, download). Nothing is fetched or rendered until the modal is open, and the
 * open state is kept in the URL as `?raw=1` so the view can be linked directly.
 */

export type RawJsonResult = {
  data: unknown
  /** Short caption above the toolbar, e.g. the RPC call the data came from. */
  label?: ReactNode
  /** Optional note, e.g. when the node no longer has the object and a fallback source is shown. */
  note?: ReactNode
}

/** Exact `get_objects [[id]]` payload element for one object, or null when the node does not have it. */
export async function fetchRawObject(id: string): Promise<Record<string, unknown> | null> {
  const rows = await db<Array<Record<string, unknown> | null>>("get_objects", [[id]])
  return rows?.[0] ?? null
}

const HEADER_BTN =
  "inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-card px-2.5 text-xs font-medium text-ink hover:border-link hover:text-link"

export function RawJsonButton({
  filename,
  load,
  title,
  subtitle,
  className,
}: {
  /** Download file name, e.g. "account-clone.json". */
  filename: string
  /** Called once each time the modal opens. */
  load: () => Promise<RawJsonResult>
  title?: ReactNode
  subtitle?: ReactNode
  className?: string
}) {
  const { t } = useI18n()
  const [open, setOpen] = useUrlFlag("raw", false)
  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Trigger asChild>
        <button
          type="button"
          className={cn(HEADER_BTN, className)}
          aria-label={t("Show raw data / JSON")}
          title={t("Show raw data / JSON")}
          data-raw-json-button=""
        >
          <Braces className="h-3.5 w-3.5" aria-hidden="true" />
          JSON
        </button>
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-[#08131f]/40 black:bg-black/70" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          data-raw-json-dialog=""
          className="fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[min(100%-1.5rem,64rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-line bg-card shadow-xl outline-none"
        >
          <div className="flex items-start justify-between gap-4 border-b border-line px-4 py-3">
            <div className="min-w-0">
              <DialogPrimitive.Title className="text-base font-semibold text-ink">{t("Raw / JSON")}</DialogPrimitive.Title>
              {title || subtitle ? (
                <p className="mt-0.5 truncate font-mono text-xs text-muted">
                  {title}
                  {title && subtitle ? " · " : null}
                  {subtitle}
                </p>
              ) : null}
            </div>
            <DialogPrimitive.Close className="rounded-md p-1 text-muted hover:bg-canvas hover:text-ink" aria-label={t("Close")}>
              <X className="h-4 w-4" />
            </DialogPrimitive.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-auto bg-canvas p-3 sm:p-4">
            <RawJsonBody load={load} filename={filename} />
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

/** Mounted only while the dialog is open (Radix unmounts closed content), so loading happens on demand. */
function RawJsonBody({ load, filename }: { load: () => Promise<RawJsonResult>; filename: string }) {
  const { t } = useI18n()
  const [state, setState] = useState<{ loading: boolean; result: RawJsonResult | null; error: string | null }>({ loading: true, result: null, error: null })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let cancelled = false
    setState({ loading: true, result: null, error: null })
    load()
      .then((result) => {
        if (!cancelled) setState({ loading: false, result, error: null })
      })
      .catch((err: unknown) => {
        if (!cancelled) setState({ loading: false, result: null, error: err instanceof Error ? err.message : String(err) })
      })
    return () => {
      cancelled = true
    }
    // The loader is re-created on every render by the page; run it once per open (and per retry).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt])
  if (state.loading) return <p className="px-2 py-8 text-center text-sm text-muted">{t("Loading…")}</p>
  if (state.error || !state.result) {
    return (
      <div className="px-2 py-8 text-center text-sm text-danger" role="alert">
        <p>{state.error ?? t("The node did not return this object.")}</p>
        <button type="button" className={cn(HEADER_BTN, "mt-3")} onClick={() => setAttempt((n) => n + 1)}>{t("Retry")}</button>
      </div>
    )
  }
  const { data, label, note } = state.result
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-card">
      {note ? <p className="border-b border-line bg-amber-50 px-4 py-2 text-xs text-amber-900" role="status">{note}</p> : null}
      <RawDataViewer data={data} filename={filename} label={label} />
    </div>
  )
}
