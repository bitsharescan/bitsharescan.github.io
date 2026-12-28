import { useId, useMemo, useState, type MouseEvent } from "react"
import { clampSvgX, svgPointerX } from "../lib/svg.ts"
import { useI18n } from "../lib/i18n.tsx"
import { localeTag } from "../lib/locale.ts"
import { formatFixed, priceFractionDigits } from "../lib/format.ts"
import { invertNumber } from "../lib/marketInvert.ts"
import type { DepthBook, DepthPoint } from "../lib/depth.ts"
import { cumulativeDepth } from "../lib/depth.ts"
import { peekAsset } from "../lib/directory.ts"

function formatAxis(value: number, dp: number): string {
  if (!Number.isFinite(value)) return "—"
  return value.toLocaleString(localeTag(), { maximumFractionDigits: dp, minimumFractionDigits: Math.min(2, dp) })
}

/** Cumulative bid/ask depth around mid, matching the site's SVG chart style. */
export function DepthChart({
  book,
  marketBaseId,
  amountAssetId,
  priceUnit,
  amountUnit,
  flipped,
}: {
  book: DepthBook
  marketBaseId: string
  amountAssetId: string
  priceUnit: string
  amountUnit: string
  flipped: boolean
}) {
  const { t } = useI18n()
  const gidBid = `depth-bid-${useId().replace(/:/g, "")}`
  const gidAsk = `depth-ask-${useId().replace(/:/g, "")}`
  const [hover, setHover] = useState<{ side: "bid" | "ask"; index: number } | null>(null)

  // Build in native market units, then invert/swap for the displayed pair (same as the order book table).
  const built = useMemo(() => cumulativeDepth(book, amountAssetId, marketBaseId), [book, amountAssetId, marketBaseId])
  const { bids, asks, mid } = useMemo(() => {
    const mapSide = (points: DepthPoint[]) =>
      points.flatMap((point) => {
        if (!flipped) return [point]
        const price = invertNumber(point.price)
        return price != null && price > 0 ? [{ price, cumulative: point.cumulative }] : []
      })
    const rawBids = mapSide(built.bids)
    const rawAsks = mapSide(built.asks)
    if (!flipped) {
      return {
        bids: rawBids.sort((a, b) => b.price - a.price),
        asks: rawAsks.sort((a, b) => a.price - b.price),
        mid: built.mid,
      }
    }
    // Inverted view: former asks become bids and vice versa.
    return {
      bids: rawAsks.sort((a, b) => b.price - a.price),
      asks: rawBids.sort((a, b) => a.price - b.price),
      mid: built.mid == null ? null : invertNumber(built.mid),
    }
  }, [built, flipped])

  if (!bids.length && !asks.length) {
    return <p className="px-4 py-8 text-center text-sm text-muted">{t("No resting orders to chart.")}</p>
  }

  const width = 760
  const height = 220
  const pad = { l: 12, r: 12, t: 28, b: 28 }
  const innerW = width - pad.l - pad.r
  const innerH = height - pad.t - pad.b

  // Window around mid so distant walls do not squash the spread.
  const spreadAnchor = mid ?? bids[0]?.price ?? asks[0]?.price ?? 1
  const near = Math.max(Math.abs(spreadAnchor) * 0.08, Math.abs(spreadAnchor) * 0.02, 1e-12)
  const bidWindow = bids.filter((p) => mid == null || p.price >= spreadAnchor - near * 3)
  const askWindow = asks.filter((p) => mid == null || p.price <= spreadAnchor + near * 3)
  const shownBids = bidWindow.length ? bidWindow : bids.slice(0, 24)
  const shownAsks = askWindow.length ? askWindow : asks.slice(0, 24)

  const prices = [...shownBids, ...shownAsks].map((p) => p.price)
  let minP = Math.min(...prices)
  let maxP = Math.max(...prices)
  if (!(maxP > minP)) {
    minP = spreadAnchor * 0.99
    maxP = spreadAnchor * 1.01
  }
  if (mid != null && mid > 0) {
    const span = Math.max(mid - minP, maxP - mid, near)
    minP = mid - span
    maxP = mid + span
  }
  const maxCum = Math.max(1, ...shownBids.map((p) => p.cumulative), ...shownAsks.map((p) => p.cumulative))
  const priceDp = priceFractionDigits(spreadAnchor, peekAsset(priceUnit)?.precision ?? 8)

  const xOf = (price: number) => pad.l + ((price - minP) / (maxP - minP)) * innerW
  const yOf = (cum: number) => pad.t + innerH - (cum / maxCum) * innerH

  const stepLine = (points: DepthPoint[], side: "bid" | "ask", close = false) => {
    if (!points.length) return ""
    // Bids sit left of mid (draw high→low); asks sit right (low→high). Start at mid when known.
    const ordered = side === "bid" ? [...points].sort((a, b) => b.price - a.price) : [...points].sort((a, b) => a.price - b.price)
    const edge = mid != null ? mid : ordered[0]!.price
    const parts = [`M${xOf(edge).toFixed(2)},${yOf(0).toFixed(2)}`]
    let last = 0
    for (const point of ordered) {
      const x = xOf(point.price)
      parts.push(`L${x.toFixed(2)},${yOf(last).toFixed(2)}`)
      parts.push(`L${x.toFixed(2)},${yOf(point.cumulative).toFixed(2)}`)
      last = point.cumulative
    }
    if (close) {
      const lastPoint = ordered[ordered.length - 1]!
      parts.push(`L${xOf(lastPoint.price).toFixed(2)},${yOf(0).toFixed(2)} Z`)
    }
    return parts.join(" ")
  }
  const stepArea = (points: DepthPoint[], side: "bid" | "ask") => stepLine(points, side, true)
  // The stroke follows the same stepped outline as the fill, without closing to the baseline.
  const bidLine = stepLine(shownBids, "bid")
  const askLine = stepLine(shownAsks, "ask")

  const hoverPoint =
    hover == null ? null : hover.side === "bid" ? shownBids[hover.index] ?? null : shownAsks[hover.index] ?? null

  function nearest(event: MouseEvent<SVGSVGElement>) {
    const pointerX = svgPointerX(event.currentTarget, event.clientX, event.clientY, width)
    const left = pad.l
    const right = width - pad.r
    // Ignore the padding and the letterboxed area outside the plot.
    if (pointerX < left - 0.5 || pointerX > right + 0.5) {
      setHover(null)
      return
    }
    const x = clampSvgX(pointerX, left, right)
    let sides: Array<"bid" | "ask"> = ["bid", "ask"]
    if (mid != null) {
      const preferred = x < xOf(mid) ? "bid" : "ask"
      const available = preferred === "bid" ? shownBids : shownAsks
      if (available.length) sides = [preferred]
    }
    let bestSide: "bid" | "ask" = "bid"
    let bestIndex = 0
    let bestDist = Number.POSITIVE_INFINITY
    for (const side of sides) {
      const points = side === "bid" ? shownBids : shownAsks
      points.forEach((point, index) => {
        const dist = Math.abs(xOf(point.price) - x)
        if (dist < bestDist) {
          bestSide = side
          bestIndex = index
          bestDist = dist
        }
      })
    }
    if (!Number.isFinite(bestDist)) {
      setHover(null)
      return
    }
    setHover((prev) => (prev && prev.side === bestSide && prev.index === bestIndex ? prev : { side: bestSide, index: bestIndex }))
  }

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => minP + (maxP - minP) * f)

  return (
    <div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-52 w-full"
        role="img"
        aria-label={t("Order book depth")}
        onMouseMove={nearest}
        onMouseLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id={gidBid} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-success)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--color-success)" stopOpacity="0.04" />
          </linearGradient>
          <linearGradient id={gidAsk} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-danger)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--color-danger)" stopOpacity="0.04" />
          </linearGradient>
        </defs>
        <text x={pad.l} y={16} fontSize={12} fill={hoverPoint ? "var(--color-ink)" : "var(--color-muted)"}>
          {hoverPoint
            ? t("{price} {unit} · cumulative {amount} {asset}", {
                price: formatFixed(hoverPoint.price, priceDp),
                unit: priceUnit,
                amount: formatAxis(hoverPoint.cumulative, 4),
                asset: amountUnit,
              })
            : mid != null
              ? t("Mid {price} {unit} · cumulative {asset}", {
                  price: formatFixed(mid, priceDp),
                  unit: priceUnit,
                  asset: amountUnit,
                })
              : t("Cumulative depth ({asset})", { asset: amountUnit })}
        </text>
        <path d={stepArea(shownBids, "bid")} fill={`url(#${gidBid})`} />
        <path d={stepArea(shownAsks, "ask")} fill={`url(#${gidAsk})`} />
        {bidLine ? <path d={bidLine} fill="none" stroke="var(--color-success)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" /> : null}
        {askLine ? <path d={askLine} fill="none" stroke="var(--color-danger)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" /> : null}
        {mid != null ? (
          <line x1={xOf(mid)} x2={xOf(mid)} y1={pad.t} y2={pad.t + innerH} stroke="var(--color-muted)" strokeDasharray="4 4" strokeWidth={1} />
        ) : null}
        {hoverPoint ? (
          <line
            data-depth-crosshair=""
            x1={xOf(hoverPoint.price)}
            x2={xOf(hoverPoint.price)}
            y1={pad.t}
            y2={pad.t + innerH}
            stroke={hover?.side === "bid" ? "var(--color-success)" : "var(--color-danger)"}
            strokeWidth={1}
            strokeDasharray="3 3"
            opacity={0.55}
            pointerEvents="none"
          />
        ) : null}
        {hoverPoint ? (
          <circle
            pointerEvents="none"
            cx={xOf(hoverPoint.price)}
            cy={yOf(hoverPoint.cumulative)}
            r={3.2}
            fill="var(--color-card)"
            stroke={hover?.side === "bid" ? "var(--color-success)" : "var(--color-danger)"}
            strokeWidth={1.5}
          />
        ) : null}
        {ticks.map((price) => (
          <text key={price} x={xOf(price)} y={height - 8} textAnchor="middle" fontSize={11} fill="var(--color-muted)">
            {formatAxis(price, Math.min(priceDp, 6))}
          </text>
        ))}
      </svg>
      <p className="border-t border-line px-4 py-2 text-xs text-muted">
        {t("Grouped limit orders from the node orders API. Bids in green, asks in red. Thin markets show the resting book as-is.")}
      </p>
    </div>
  )
}
