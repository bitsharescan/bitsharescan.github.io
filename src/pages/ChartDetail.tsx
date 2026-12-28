import { CopyLinkButton } from "../components/PageTools.tsx"
import { useEffect, useMemo, useRef, useState } from "react"
import { Link, useParams } from "react-router-dom"
import { AccountLink, Crumbs, ErrorBox, LoadingBlock } from "../components/widgets.tsx"
import { svgPointerX } from "../lib/svg.ts"
import { RANGES, chartById, loadChart, type ChartNotice, type LineSeries, type Point, type RangeId, type RankRow } from "../lib/charts.ts"
import { compactNumber, formatDecimal, formatInt, formatTime } from "../lib/format.ts"
import { useFormatTime, useTimeMode } from "../components/Now.tsx"
import { timeZoneSuffix } from "../lib/timePref.ts"
import { coreSymbol, displayUnit } from "../lib/network.ts"
import { fetchBtsUsd, priceHint, type BtsUsd } from "../lib/usd.ts"
import { useTitle } from "../hooks/useQuery.ts"
import { useI18n } from "../lib/i18n.tsx"
import { useUrlState } from "../hooks/useUrlState.ts"
import { EventMarkerLayer, EventMarkerToggle, useEventMarkers, type MarkerLayout } from "../components/ChartEventMarkers.tsx"

const COLORS = ["#0784c3", "#00a186", "#d97706", "#7c3aed", "#e11d48", "#0f766e", "#ca8a04", "#64748b"]
const OTHER_COLOR = "#64748b"

function seriesColor(row: { id: string }, index: number) {
  return row.id === "other" ? OTHER_COLOR : COLORS[index % COLORS.length]
}


export default function ChartDetail() {
  const { id = "" } = useParams()
  const chart = chartById(id)
  const { t } = useI18n()
  const formatTime = useFormatTime()
  useTimeMode()
  const isPrice = chart?.id === "bts-price"
  useTitle(isPrice ? "BitShares (BTS) Price Chart" : (chart?.title ?? "Chart"))
  const [range, setRange] = useUrlState<RangeId>("range", "1y", RANGES)
  const [points, setPoints] = useState<Point[] | null>(null)
  const [rows, setRows] = useState<RankRow[] | null>(null)
  const [rowsTitle, setRowsTitle] = useState<string | null>(null)
  const [rowsAllTime, setRowsAllTime] = useState(false)
  const [grid, setGrid] = useState<number[][] | null>(null)
  const [series, setSeries] = useState<LineSeries[] | null>(null)
  const [shown, setShown] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  // Bucket and the monthly-unique flag come from the loaded data (they depend on the range), so they are not kept in the URL.
  const [bucket, setBucket] = useState<"day" | "month">("day")
  const [monthlyUnique, setMonthlyUnique] = useState(false)
  const [zoom, setZoom] = useState<[number, number] | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [quote, setQuote] = useState<BtsUsd | null>(null)
  const [updatedAt, setUpdatedAt] = useState<string | null>(null)
  const [notice, setNotice] = useState<ChartNotice | null>(null)
  const [showEvents, setShowEvents] = useState(true)

  useEffect(() => {
    if (!isPrice) {
      setQuote(null)
      return
    }
    let stop = false
    void fetchBtsUsd().then((value) => {
      if (!stop) setQuote(value)
    })
    return () => {
      stop = true
    }
  }, [isPrice])

  useEffect(() => {
    if (!chart) return
    let stop = false
    setError(null)
    // Clear everything from the previous range so stale bars or lines never sit under the new range button while it loads.
    setPoints(null)
    setRows(null)
    setRowsTitle(null)
    setGrid(null)
    setSeries(null)
    setNotice(null)
    setZoom(null)
    setUpdatedAt(null)
    loadChart(chart.id, range).then(
      (data) => {
        if (stop) return
        setPoints(data.points)
        setRows(data.rows ?? null)
        setRowsTitle(data.rowsTitle ?? null)
        setRowsAllTime(Boolean(data.rowsAllTime))
        setGrid(data.grid ?? null)
        setSeries(data.series ?? null)
        setBucket(data.bucket)
        setMonthlyUnique(data.monthlyUnique)
        setShown(data.series?.map((row) => row.id) ?? [])
        setUpdatedAt(data.updatedAt ?? null)
        setNotice(data.notice ?? null)
      },
      (err: unknown) => {
        if (!stop) setError(err instanceof Error ? err.message : "Failed")
      },
    )
    return () => {
      stop = true
    }
  }, [chart, range, attempt])

  const view = chart?.view ?? "line"
  const ranges = view === "heatmap"
    ? []
    : view === "line" || chart?.id === "registrars" || chart?.id === "top-accounts" || chart?.id === "fees-by-type"
      ? RANGES
      : RANGES.filter((item) => item !== "all")

  const visible = useMemo(() => {
    if (!series) return points ? [{ id: "value", label: chart?.unit ?? "", points }] : []
    return series.filter((row) => shown.includes(row.id))
  }, [series, shown, points, chart])

  const sliced = useMemo(() => {
    return visible.map((row) => {
      if (!zoom) return row
      return { ...row, points: row.points.slice(zoom[0], zoom[1] + 1) }
    })
  }, [visible, zoom])

  if (!chart) {
    return (
      <div>
        <Crumbs items={[{ label: "Home", to: "/" }, { label: "Charts", to: "/charts" }, { label: "Not found" }]} />
        <ErrorBox message="That chart does not exist." />
      </div>
    )
  }

  function download() {
    if (view !== "line" && rows?.length) {
      const lines = ["label,value", ...rows.map((row) => `${row.label},${row.value}`)]
      const blob = new Blob([lines.join("\n")], { type: "text/csv" })
      const url = URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.href = url
      link.download = `${chart!.id}.csv`
      link.click()
      URL.revokeObjectURL(url)
      return
    }
    const rowsCsv = sliced
    const header = ["date", ...rowsCsv.map((row) => row.label || chart!.unit)]
    const dates = rowsCsv[0]?.points.map((point) => point.date) ?? []
    const lines = [header.join(",")]
    dates.forEach((date, index) => {
      lines.push([date, ...rowsCsv.map((row) => row.points[index]?.value ?? "")].join(","))
    })
    const blob = new Blob([lines.join("\n")], { type: "text/csv" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = `${chart!.id}-${range}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Charts", to: "/charts" }, { label: isPrice ? "BitShares (BTS) Price Chart" : chart.title }]} />
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold">{t(isPrice ? "BitShares (BTS) Price Chart" : chart.title)}</h1>
            <CopyLinkButton iconOnly />
          </div>
          <p className="mt-1 max-w-3xl text-sm text-muted">{t(chart.description)}</p>
          {notice ? <p className="mt-1 max-w-3xl text-sm text-muted">{t(notice.text, notice.vars)}</p> : null}
          {monthlyUnique ? <p className="mt-1 text-sm text-muted">{t("All range shows monthly unique accounts, not a daily average.")}</p> : null}
          {isPrice ? (
            <div className="mt-3">
              <div className="text-[11px] font-medium uppercase tracking-wide text-muted">{t("Current BTS price")}</div>
              <div className="mt-0.5 text-2xl font-semibold text-ink">{quote?.price == null ? "—" : `$${formatDecimal(quote.price, 6)}`}</div>
              {priceHint(quote, t) ? <div className="mt-0.5 text-xs text-muted" title={quote?.source || undefined}>{priceHint(quote, t)}</div> : null}
              {updatedAt && quote?.kind !== "cmc" ? <p className="mt-1 text-xs text-muted">{t("History via CoinMarketCap, updated {time}", { time: formatTime(updatedAt) })}</p> : null}
            </div>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {ranges.map((item) => (
            <button key={item} type="button" onClick={() => setRange(item)} className={`h-8 rounded-md border px-2.5 text-xs font-medium ${range === item ? "border-link bg-tint text-link" : "border-line text-ink"}`}>
              {item === "all" ? t("All") : t(item.toUpperCase())}
            </button>
          ))}
          <button type="button" onClick={download} className="h-8 rounded-md border border-line px-2.5 text-xs font-medium text-ink">{t("Download CSV")}</button>
          {zoom ? <button type="button" onClick={() => setZoom(null)} className="h-8 text-xs text-link">{t("Reset zoom")}</button> : null}
        </div>
      </div>
      {series ? (
        <div className="mb-3 flex flex-wrap gap-2">
          {series.map((row, index) => (
            <label key={row.id} className="inline-flex items-center gap-1.5 text-xs text-ink">
              <input
                type="checkbox"
                checked={shown.includes(row.id)}
                onChange={() => setShown((current) => current.includes(row.id) ? current.filter((item) => item !== row.id) : [...current, row.id])}
              />
              <span className="h-2 w-2 rounded-full" style={{ background: seriesColor(row, index) }} />
              {t(row.label)}
            </label>
          ))}
        </div>
      ) : null}
      {error ? <ErrorBox message={error} onRetry={() => setAttempt((value) => value + 1)} /> : null}
      {!points && !rows && !grid && !error ? <LoadingBlock lines={6} /> : null}
      {view !== "line" && (rows || grid) ? <RankView chartId={chart.id} view={view} rows={rows ?? []} grid={grid} digits={chart.digits} unit={chart.unit === "core" ? coreSymbol() : chart.unit} /> : null}
      {view === "line" && points ? (
        <>
          <ChartSummary series={sliced} digits={chart.digits} bucket={bucket} stack={Boolean(chart.stack)} />
          <div className="mb-2 flex justify-end">
            <EventMarkerToggle checked={showEvents} onChange={setShowEvents} />
          </div>
          <AreaChart series={sliced} digits={chart.digits} bucket={bucket} stack={Boolean(chart.stack)} markers={showEvents} onZoom={(start, end) => setZoom([start, end])} />
        </>
      ) : null}
      {view === "line" && rows?.length ? (
        <div className="mt-6">
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">{t(rowsTitle || "Breakdown")}</h2>
          {range === "all" && !rowsAllTime ? <p className="mb-3 text-sm text-muted">{t("All uses the past year.")}</p> : null}
          <RankView chartId={chart.id} view="rank" rows={rows} digits={chart.digits} unit={chart.unit === "core" ? coreSymbol() : chart.unit} />
        </div>
      ) : null}
      {isPrice && (sliced[0]?.points.length || points?.length) ? (
        <PriceTable points={sliced[0]?.points ?? points ?? []} digits={chart.digits} />
      ) : null}
      <p className="mt-3 text-xs text-muted">
        <Link to="/charts" className="text-link">{t("All charts")}</Link>
      </p>
    </div>
  )
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]

function RankView({ chartId, view, rows, grid, digits, unit }: { chartId: string; view: string; rows: RankRow[]; grid?: number[][] | null; digits: number; unit: string }) {
  useTimeMode()
  const { t } = useI18n()
  const total = rows.reduce((sum, row) => sum + row.value, 0) || 1
  const max = Math.max(1, ...rows.map((row) => row.value))
  const text = (value: number) => `${digits ? formatDecimal(value, digits) : formatInt(Math.round(value))}${unit && unit !== "operations" && unit !== "accounts" && unit !== "fills" && unit !== "amount" ? ` ${unit}` : ""}`
  if (view === "heatmap" && grid) {
    const peak = Math.max(1, ...grid.flat())
    return (
      <div className="overflow-x-auto rounded-xl border border-line bg-card p-4">
        <div className="min-w-[720px]">
          {grid.map((day, index) => (
            <div key={WEEKDAYS[index]} className="mb-1 grid items-center gap-2" style={{ gridTemplateColumns: "88px 1fr" }}>
              <span className="text-xs text-muted">{t(WEEKDAYS[index]!)}</span>
              <div className="grid gap-px" style={{ gridTemplateColumns: "repeat(24, minmax(0, 1fr))" }}>
                {day.map((value, hour) => (
                  <span key={hour} title={`${t(WEEKDAYS[index]!)} ${hourLabel(hour)} · ${formatInt(Math.round(value))}`} className="h-6 rounded-[2px]" style={{ background: `rgba(7, 132, 195, ${0.08 + 0.92 * (value / peak)})` }} />
                ))}
              </div>
            </div>
          ))}
          <div className="mt-2 grid text-[11px] text-muted" style={{ gridTemplateColumns: "88px 1fr" }}>
            <span />
            <div className="flex justify-between"><span>{hourLabel(0, false)}</span><span>{hourLabel(6, false)}</span><span>{hourLabel(12, false)}</span><span>{hourLabel(18, false)}</span><span>{hourLabel(23)}</span></div>
          </div>
        </div>
      </div>
    )
  }
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-card">
      <table className="w-full text-start text-sm">
        <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
          <tr>
            <th className="px-4 py-2 font-medium">{t("Name")}</th>
            <th className="px-4 py-2 font-medium">{view === "share" ? t("Share") : ""}</th>
            <th className="px-4 py-2 text-end font-medium">{t("Amount")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((row) => (
            <tr key={row.key}>
              <td className="px-4 py-2">
                <div className="mb-1 flex items-center justify-between gap-3">
                  <span className="min-w-0 truncate">{rowLink(chartId, row, t)}</span>
                  <span className="font-mono text-xs tabular-nums text-muted sm:hidden">{text(row.value)}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded bg-canvas">
                  <div className="h-full bg-link" style={{ width: `${Math.max(2, (row.value / (view === "share" ? total : max)) * 100)}%` }} />
                </div>
              </td>
              <td className="px-4 py-2 font-mono text-xs tabular-nums text-muted">{view === "share" ? `${((row.value / total) * 100).toFixed(1)}%` : ""}</td>
              <td className="px-4 py-2 text-end font-mono tabular-nums">{text(row.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length ? <p className="px-4 py-6 text-sm text-muted">{t("No chart data")}</p> : null}
    </div>
  )
}

function rowLink(chartId: string, row: RankRow, t: (text: string) => string) {
  if (chartId === "top-accounts" || chartId === "registrars") return <AccountLink id={row.label} />
  if (chartId === "top-pools") return <Link to={"/pool/" + row.key} className="text-link">{row.label}</Link>
  if (chartId === "top-assets" || chartId === "daily-margin-call-fees" || chartId === "flash-loans" || chartId === "flash-loan-fees") return <Link to={`/asset/${row.label}`} className="text-link">{row.label}</Link>
  return t(row.label)
}

function formatTick(value: number, digits: number) {
  const abs = Math.abs(value)
  if (digits > 0 && abs < 1000) return formatDecimal(value, digits)
  if (abs >= 1000) return compactNumber(value)
  return digits ? formatDecimal(value, digits) : formatInt(Math.round(value))
}

function dateLabel(date: string, bucket: "day" | "month", long: boolean) {
  if (bucket === "month" || long) return date.slice(0, 7)
  return date
}

function dated(date: string, bucket: "day" | "month") {
  const day = bucket === "month" || date.length === 7 ? `${date.slice(0, 7)}-01` : date
  return formatTime(`${day}T00:00:00Z`)
}

function hourLabel(utcHour: number, withZone = true) {
  const stamp = new Date(Date.UTC(2026, 0, 4, utcHour, 0, 0)).toISOString()
  const clock = formatTime(stamp)
  const match = clock.match(/(\d{2}:\d{2}:\d{2})/)
  const hhmm = (match?.[1] ?? `${String(utcHour).padStart(2, "0")}:00:00`).slice(0, 5)
  return withZone ? `${hhmm} ${timeZoneSuffix(new Date(stamp))}` : hhmm
}

function spansYears(points: Point[]) {
  if (points.length < 2) return false
  return points.at(-1)!.date.slice(0, 4) !== points[0]!.date.slice(0, 4)
}

function PriceTable({ points, digits }: { points: Point[]; digits: number }) {
  const { t } = useI18n()
  const rows = [...points].reverse()
  return (
    <div className="mt-6 overflow-hidden rounded-xl border border-line bg-card">
      <div className="max-h-[28rem] overflow-auto">
        <table className="w-full text-start text-sm">
          <thead className="sticky top-0 bg-canvas text-[11px] uppercase tracking-wide text-muted">
            <tr>
              <th className="px-4 py-2 font-medium">{t("Date")}</th>
              <th className="px-4 py-2 text-end font-medium">{t("Close price")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((row) => (
              <tr key={row.date}>
                <td className="px-4 py-2">{row.date}</td>
                <td className="px-4 py-2 text-end font-mono tabular-nums">${formatDecimal(row.value, digits)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function seriesDigits(row: LineSeries, fallback: number) {
  return row.digits ?? fallback
}

function formatSeriesValue(row: LineSeries, value: number, fallback: number) {
  const digits = seriesDigits(row, fallback)
  const text = digits ? formatDecimal(value, digits) : formatInt(Math.round(value))
  return row.unit ? `${text} ${displayUnit(row.unit)}` : text
}

function summaryStats(row: LineSeries) {
  const points = row.points
  if (points.length < 2) return null
  const latest = points.at(-1)!
  let high = points[0]!
  let low = points[0]!
  for (const point of points) {
    if (point.value > high.value) high = point
    if (point.value < low.value) low = point
  }
  return { row, latest, high, low }
}

function ChartSummary({ series, digits, bucket, stack = false }: { series: LineSeries[]; digits: number; bucket: "day" | "month"; stack?: boolean }) {
  useTimeMode()
  const { t } = useI18n()
  const rows = series
  const totalRow: LineSeries | null = stack && rows.length
    ? {
        id: "total",
        label: "Total",
        unit: rows[0]?.unit,
        digits: rows[0]?.digits ?? digits,
        points: (rows[0]?.points ?? []).map((point, index) => ({
          date: point.date,
          value: rows.reduce((sum, row) => sum + (row.points[index]?.value ?? 0), 0),
        })),
      }
    : null
  const stats = [totalRow, ...rows].flatMap((row) => {
    if (!row) return []
    const item = summaryStats(row)
    return item ? [item] : []
  })
  if (!stats.length) return null
  return (
    <div className="mb-3 flex flex-col gap-1 text-sm text-muted">
      {stats.map(({ row, latest, high, low }) => (
        <div key={row.id} className="flex flex-wrap gap-x-6 gap-y-1">
          {rows.length > 1 || totalRow ? <span className="font-medium text-ink">{t(row.label)}</span> : null}
          <span>{t("Latest {value}", { value: formatSeriesValue(row, latest.value, digits) })}</span>
          <span>{t("Highest {value} on {date}", { value: formatSeriesValue(row, high.value, digits), date: dated(high.date, bucket) })}</span>
          <span>{t("Lowest {value} on {date}", { value: formatSeriesValue(row, low.value, digits), date: dated(low.date, bucket) })}</span>
        </div>
      ))}
    </div>
  )
}


/** Build an SVG line that keeps each pixel column's min and max, so long ranges stay sharp without hiding peaks. */
function linePath(points: Point[], xAt: (index: number) => number, yAt: (value: number) => number, innerW: number): string {
  const n = points.length
  if (n === 0) return ""
  const emitAll = n <= innerW * 2
  const cmds: string[] = []
  const emit = (index: number) => {
    const point = points[index]
    if (!point) return
    cmds.push(`${cmds.length ? "L" : "M"}${xAt(index).toFixed(1)},${yAt(point.value).toFixed(1)}`)
  }
  if (emitAll) {
    for (let index = 0; index < n; index += 1) emit(index)
    return cmds.join(" ")
  }
  const cols = Math.max(1, Math.floor(innerW))
  for (let col = 0; col < cols; col += 1) {
    const start = Math.round((col * (n - 1)) / cols)
    const end = Math.round(((col + 1) * (n - 1)) / cols)
    let minI = start
    let maxI = start
    for (let index = start; index <= end; index += 1) {
      const value = points[index]?.value ?? 0
      if (value < (points[minI]?.value ?? 0)) minI = index
      if (value > (points[maxI]?.value ?? 0)) maxI = index
    }
    const order = start <= end
      ? [...new Set([start, minI, maxI, end])].sort((a, b) => a - b)
      : [start]
    for (const index of order) emit(index)
  }
  return cmds.join(" ")
}

function stackedTotals(series: LineSeries[]) {
  const n = series[0]?.points.length ?? 0
  const totals = new Array<number>(n).fill(0)
  for (const row of series) {
    for (let index = 0; index < n; index += 1) totals[index] = (totals[index] ?? 0) + (row.points[index]?.value ?? 0)
  }
  return totals
}

function stackAreaPaths(series: LineSeries[], xAt: (index: number) => number, yAt: (value: number) => number) {
  const n = series[0]?.points.length ?? 0
  const cum: number[][] = []
  let prev = new Array<number>(n).fill(0)
  for (const row of series) {
    const next = prev.map((value, index) => value + (row.points[index]?.value ?? 0))
    cum.push(next)
    prev = next
  }
  return series.map((row, index) => {
    const top = cum[index] ?? []
    const bottom = index === 0 ? new Array<number>(n).fill(0) : (cum[index - 1] ?? [])
    const cmds: string[] = []
    for (let i = 0; i < n; i += 1) cmds.push(`${i ? "L" : "M"}${xAt(i).toFixed(1)},${yAt(top[i] ?? 0).toFixed(1)}`)
    for (let i = n - 1; i >= 0; i -= 1) cmds.push(`L${xAt(i).toFixed(1)},${yAt(bottom[i] ?? 0).toFixed(1)}`)
    cmds.push("Z")
    const line = top.map((value, i) => `${i ? "L" : "M"}${xAt(i).toFixed(1)},${yAt(value).toFixed(1)}`).join(" ")
    return { id: row.id, area: cmds.join(" "), line }
  })
}

function AreaChart({ series, digits, bucket, stack = false, markers = false, onZoom }: { series: LineSeries[]; digits: number; bucket: "day" | "month"; stack?: boolean; markers?: boolean; onZoom: (start: number, end: number) => void }) {
  useTimeMode()
  const { t } = useI18n()
  const host = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(960)
  const [hover, setHover] = useState<number | null>(null)
  const [drag, setDrag] = useState<number | null>(null)
  useEffect(() => {
    const node = host.current
    if (!node) return
    const measure = () => setWidth(Math.max(320, Math.round(node.clientWidth)))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  const base = series[0]?.points ?? []
  const markerDates = useMemo(() => base.map((point) => point.date), [base])
  const height = 340
  const leftRows = stack ? series : series.filter((row) => row.axis !== "right")
  const rightRows = stack ? [] : series.filter((row) => row.axis === "right")
  const dual = leftRows.length > 0 && rightRows.length > 0
  const pad = { l: 56, r: dual ? 52 : 16, t: 16, b: 32 }
  const innerW = width - pad.l - pad.r
  const innerH = height - pad.t - pad.b
  const markerLayout: MarkerLayout = { dates: markerDates, bucket, width, padLeft: pad.l, padRight: pad.r, padTop: pad.t, plotHeight: innerH, inset: 8 }
  const eventMarkers = useEventMarkers(markerLayout, markers)
  if (base.length < 2) return <p className="text-sm text-muted">{t("No chart data")}</p>
  function axisScale(rows: LineSeries[], totals?: number[]) {
    const values = totals ?? rows.flatMap((row) => row.points.map((point) => point.value))
    if (!values.length) return { min: 0, span: 1, digits, yAt: (_value: number) => pad.t + innerH }
    const hi = Math.max(...values)
    const lo = stack ? 0 : Math.min(...values)
    const cushion = hi === lo ? Math.abs(hi) * 0.08 || 1 : (hi - lo) * 0.08
    const min = stack || !(lo < 0 || (lo > 0 && lo > hi * 0.35)) ? 0 : lo < 0 ? lo - cushion : lo - cushion
    const max = hi + cushion
    const span = Math.max(max - min, 1e-9)
    return {
      min,
      span,
      digits: rows[0] ? seriesDigits(rows[0], digits) : digits,
      yAt: (value: number) => pad.t + innerH - ((value - min) / span) * innerH,
    }
  }
  const left = axisScale(dual ? leftRows : series, stack ? stackedTotals(series) : undefined)
  const right = dual ? axisScale(rightRows) : left
  const xAt = (index: number) => pad.l + (index / (base.length - 1)) * innerW
  const yFor = (row: LineSeries) => (dual && row.axis === "right" ? right.yAt : left.yAt)
  const paths = stack ? [] : series.map((row) => linePath(row.points, xAt, yFor(row), innerW))
  const stacks = stack ? stackAreaPaths(series, xAt, left.yAt) : []
  const area = paths[0] ? `${paths[0]} L${xAt(base.length - 1).toFixed(1)},${(pad.t + innerH).toFixed(1)} L${xAt(0).toFixed(1)},${(pad.t + innerH).toFixed(1)} Z` : ""
  const strokeWidth = base.length > 500 ? 1.25 : 2
  const yTicks = (scale: { min: number; span: number }) => Array.from({ length: 5 }, (_, index) => scale.min + (scale.span * index) / 4)
  const xTicks = [0, 0.25, 0.5, 0.75, 1].map((fraction) => Math.round(fraction * (base.length - 1)))

  function indexAt(clientX: number, clientY: number, svg: SVGSVGElement) {
    const x = svgPointerX(svg, clientX, clientY, width)
    return Math.max(0, Math.min(base.length - 1, Math.round(((x - pad.l) / innerW) * (base.length - 1))))
  }

  return (
    <div ref={host} dir="ltr" className="relative w-full rounded-xl border border-line bg-card p-2">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        height={height}
        preserveAspectRatio="none"
        onMouseMove={(event) => setHover(indexAt(event.clientX, event.clientY, event.currentTarget))}
        onMouseLeave={() => setHover(null)}
        onMouseDown={(event) => setDrag(indexAt(event.clientX, event.clientY, event.currentTarget))}
        onMouseUp={(event) => {
          if (drag == null) return
          const end = indexAt(event.clientX, event.clientY, event.currentTarget)
          if (Math.abs(end - drag) > 2) onZoom(Math.min(drag, end), Math.max(drag, end))
          setDrag(null)
        }}
      >
        {yTicks(left).map((tick) => (
          <g key={`l-${tick}`}>
            <line x1={pad.l} x2={width - pad.r} y1={left.yAt(tick)} y2={left.yAt(tick)} stroke="var(--color-line)" />
            <text x={pad.l - 8} y={left.yAt(tick) + 4} fontSize="11" fill={dual ? COLORS[0] : "var(--color-muted)"} textAnchor="end">{formatTick(tick, left.digits)}</text>
          </g>
        ))}
        {dual ? yTicks(right).map((tick) => (
          <g key={`r-${tick}`}>
            <text x={width - pad.r + 8} y={right.yAt(tick) + 4} fontSize="11" fill={COLORS[1]} textAnchor="start">{formatTick(tick, right.digits)}</text>
          </g>
        )) : null}
        {stack ? (
          stacks.map((row, index) => (
            <g key={row.id}>
              <path d={row.area} fill={seriesColor(series[index] ?? { id: row.id }, index)} opacity="0.72" />
              <path d={row.line} fill="none" stroke={seriesColor(series[index] ?? { id: row.id }, index)} strokeWidth="1.25" />
            </g>
          ))
        ) : (
          <>
            {area ? <path d={area} fill="var(--color-link)" opacity="0.12" /> : null}
            {paths.map((path, index) => (
              <path key={series[index]?.id ?? index} d={path} fill="none" stroke={seriesColor(series[index] ?? { id: String(index) }, index)} strokeWidth={strokeWidth} />
            ))}
          </>
        )}
        {hover != null ? <line x1={xAt(hover)} x2={xAt(hover)} y1={pad.t} y2={pad.t + innerH} stroke="var(--color-muted)" strokeDasharray="3 3" /> : null}
        {xTicks.map((index) => (
          <text key={index} x={xAt(index)} y={height - 8} fontSize="11" fill="var(--color-muted)" textAnchor={index === 0 ? "start" : index === base.length - 1 ? "end" : "middle"}>{dateLabel(base[index]?.date ?? "", bucket, bucket === "month" || spansYears(base)).slice(bucket === "day" && !spansYears(base) ? 5 : 0)}</text>
        ))}
      </svg>
      <EventMarkerLayer markers={eventMarkers} layout={markerLayout} />
      {hover != null ? (
        <div className="pointer-events-none absolute right-4 top-3 rounded-md border border-line bg-card px-2 py-1 text-xs text-ink shadow">
          <div className="text-muted">{dated(base[hover]?.date ?? "", bucket)}</div>
          {stack ? (
            <div className="font-medium">
              {t("Total")}: {formatSeriesValue(series[0] ?? { id: "total", label: "Total", points: [], unit: "BTS", digits }, series.reduce((sum, row) => sum + (row.points[hover]?.value ?? 0), 0), digits)}
            </div>
          ) : null}
          {series.map((row) => (
            <div key={row.id}>{t(row.label || "Value")}: {formatSeriesValue(row, row.points[hover]?.value ?? 0, digits)}</div>
          ))}
        </div>
      ) : null}
    </div>
  )
}
