import { useMemo, useState } from "react"
import { Link } from "react-router-dom"
import { CHRONICLE_MILESTONES, chronicleEntry, chronicleHref } from "../lib/chronicle.ts"
import { useI18n } from "../lib/i18n.tsx"

export type MarkerBucket = "day" | "week" | "month"

export interface MarkerLayout {
  /** Dates of the points currently drawn, ascending. Day: YYYY-MM-DD. Week: Monday. Month: YYYY-MM-01. */
  dates: string[]
  bucket: MarkerBucket
  /** SVG coordinate width and the plot paddings, in the same units. */
  width: number
  padLeft: number
  padRight: number
  padTop: number
  plotHeight: number
  /** Extra CSS pixels between the positioned container and the SVG (chart card padding). */
  inset?: number
}

interface Placed {
  id: string
  date: string
  title: string
  summary: string
  x: number
}

const DAY_MS = 86_400_000

function dayNumber(iso: string) {
  return Math.round(Date.parse(iso.slice(0, 10) + "T00:00:00Z") / DAY_MS)
}

/** Index of the drawn point whose bucket contains the event date, or -1 when the event is outside the drawn range. */
export function markerIndex(dates: string[], bucket: MarkerBucket, eventDate: string): number {
  if (dates.length === 0) return -1
  const event = dayNumber(eventDate)
  const first = dayNumber(dates[0]!)
  const last = dayNumber(dates[dates.length - 1]!)
  const span = bucket === "month" ? 31 : bucket === "week" ? 7 : 1
  if (event < first || event >= last + span) return -1
  if (bucket === "month") {
    const key = eventDate.slice(0, 7)
    return dates.findIndex((date) => date.slice(0, 7) === key)
  }
  let found = -1
  for (let index = 0; index < dates.length; index += 1) {
    if (dayNumber(dates[index]!) <= event) found = index
    else break
  }
  if (found < 0) return -1
  if (bucket === "week" && event >= dayNumber(dates[found]!) + 7) return -1
  return found
}

export function useEventMarkers(layout: MarkerLayout, enabled: boolean): Placed[] {
  const { dates, bucket, width, padLeft, padRight } = layout
  return useMemo(() => {
    if (!enabled || dates.length === 0) return []
    const innerW = width - padLeft - padRight
    const xAt = (index: number) => padLeft + (dates.length <= 1 ? innerW / 2 : (index / (dates.length - 1)) * innerW)
    const placed: Placed[] = []
    for (const milestone of CHRONICLE_MILESTONES) {
      const index = markerIndex(dates, bucket, milestone.date)
      if (index < 0) continue
      const entry = chronicleEntry(milestone.id)
      if (!entry) continue
      placed.push({ id: milestone.id, date: milestone.date, title: entry.title, summary: milestone.summary, x: xAt(index) })
    }
    return placed
  }, [enabled, dates, bucket, width, padLeft, padRight])
}

/** Toggle shown above a historical chart. */
export function EventMarkerToggle({ checked, onChange, count }: { checked: boolean; onChange: (next: boolean) => void; count?: number }) {
  const { t } = useI18n()
  return (
    <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-line px-2.5 text-xs font-medium text-ink">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {t("Historical events")}
      {checked && count != null ? <span className="tabular-nums text-muted">{count}</span> : null}
    </label>
  )
}

/**
 * Event pins drawn over a chart. Render inside the chart's relatively positioned container.
 * Hover or focus shows the date, title and a one-line summary; clicking opens the chronicle entry.
 */
export function EventMarkerLayer({ markers, layout }: { markers: Placed[]; layout: MarkerLayout }) {
  const { t } = useI18n()
  const [open, setOpen] = useState<string | null>(null)
  if (!markers.length) return null
  const inset = layout.inset ?? 0
  // Group pins that would overlap on screen.
  const groups: Placed[][] = []
  for (const marker of markers) {
    const last = groups[groups.length - 1]
    if (last && marker.x - last[last.length - 1]!.x < 14) last.push(marker)
    else groups.push([marker])
  }
  return (
    <div className="pointer-events-none absolute inset-0" data-event-markers={markers.length}>
      {groups.map((group) => {
        const x = group.reduce((sum, item) => sum + item.x, 0) / group.length
        const left = "calc(" + inset + "px + (100% - " + inset * 2 + "px) * " + (x / layout.width).toFixed(5) + ")"
        const key = group.map((item) => item.id).join("+")
        const shown = open === key
        const anchor = x / layout.width
        const shift = anchor < 0.18 ? "0%" : anchor > 0.82 ? "-100%" : "-50%"
        return (
          <div key={key} className="absolute" style={{ left, top: inset + layout.padTop, height: layout.plotHeight }}>
            <div className="absolute bottom-0 top-0 w-px -translate-x-1/2 border-s border-dashed border-danger/70" />
            <button
              type="button"
              data-marker={key}
              aria-label={group.map((item) => item.date + " " + item.title).join("; ")}
              className="pointer-events-auto absolute -top-2 left-0 flex h-4 min-w-4 -translate-x-1/2 items-center justify-center rounded-full border border-card bg-danger px-0.5 text-[9px] font-semibold leading-none text-white shadow"
              onMouseEnter={() => setOpen(key)}
              onMouseLeave={() => setOpen((current) => (current === key ? null : current))}
              onFocus={() => setOpen(key)}
              onBlur={() => setOpen((current) => (current === key ? null : current))}
              onMouseDown={(event) => event.stopPropagation()}
              onMouseUp={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation()
                if (group.length === 1) window.location.hash = "#" + chronicleHref(group[0]!.id)
                else setOpen(key)
              }}
            >
              {group.length > 1 ? group.length : ""}
            </button>
            {shown ? (
              <div
                className="pointer-events-auto absolute z-10 rounded-md border border-line bg-card p-2 text-xs text-ink shadow-lg"
                style={{ top: 12, left: 0, width: 240, transform: "translateX(" + shift + ")" }}
                onMouseEnter={() => setOpen(key)}
                onMouseLeave={() => setOpen((current) => (current === key ? null : current))}
                onMouseDown={(event) => event.stopPropagation()}
                onMouseUp={(event) => event.stopPropagation()}
              >
                {group.map((item) => (
                  <Link key={item.id} to={chronicleHref(item.id)} className="block rounded px-1 py-1 hover:bg-canvas">
                    <div className="font-mono text-[11px] text-muted">{item.date}</div>
                    <div className="font-medium text-link">{item.title}</div>
                    <div className="text-muted">{t(item.summary)}</div>
                  </Link>
                ))}
                <div className="px-1 pt-1 text-[11px] text-muted">{t("Open in the chronicle")}</div>
              </div>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}
