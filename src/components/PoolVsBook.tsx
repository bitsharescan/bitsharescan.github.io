import { useState, type MouseEvent } from "react"
import { Link } from "react-router-dom"
import { ErrorBox, LoadingBlock, Panel } from "./widgets.tsx"
import { useQuery } from "../hooks/useQuery.ts"
import { clampSvgX, svgPointerX } from "../lib/svg.ts"
import type { Pool } from "../lib/defi.ts"
import { peekAsset, resolveAssets } from "../lib/directory.ts"
import { formatFixed, toFloat } from "../lib/format.ts"
import { useI18n } from "../lib/i18n.tsx"
import { db } from "../lib/node.ts"
import { linkClass } from "../lib/utils.ts"
import { TableScroll } from "./ui/table-scroll.tsx"

/** One side of the displayed order book: price in `right` per `left`, amount in `left`. */
export type DepthRow = { price: number; amount: number }

type PoolView = {
  id: string
  left: number
  right: number
  fee: number
  spot: number
  buy: number
  sell: number
}

const COLORS = ["#7c3aed", "#ea580c", "#0891b2", "#be185d", "#4d7c0f"]

async function fetchPairPools(leftId: string, rightId: string): Promise<Pool[]> {
  const [a, b] = [leftId, rightId].sort((x, y) => Number(x.split(".")[2]) - Number(y.split(".")[2]))
  const rows = (await db<Pool[]>("get_liquidity_pools_by_both_assets", [a, b, 20, null])) ?? []
  await resolveAssets([leftId, rightId])
  return rows.filter((row) => Number(row.balance_a) > 0 && Number(row.balance_b) > 0)
}

function poolView(pool: Pool, leftId: string): PoolView | null {
  const precA = peekAsset(pool.asset_a)?.precision
  const precB = peekAsset(pool.asset_b)?.precision
  if (precA == null || precB == null) return null
  const a = toFloat(pool.balance_a, precA)
  const b = toFloat(pool.balance_b, precB)
  const [left, right] = pool.asset_a === leftId ? [a, b] : [b, a]
  if (!(left > 0) || !(right > 0)) return null
  const fee = (pool.taker_fee_percent ?? 0) / 10000
  const spot = right / left
  // The pool takes its fee from what it pays out: buying `left` costs spot/(1-fee), selling it gets spot*(1-fee).
  return { id: pool.id, left, right, fee, spot, buy: spot / (1 - fee), sell: spot * (1 - fee) }
}

/** `left` the constant-product pool can sell (side "ask") or buy (side "bid") at an effective price of `p` or better. */
function poolDepth(pool: PoolView, side: "ask" | "bid", p: number): number {
  if (side === "ask") return p <= pool.buy ? 0 : pool.left * (1 - Math.sqrt(pool.spot / (p * (1 - pool.fee))))
  return p >= pool.sell ? 0 : pool.left * (Math.sqrt((pool.spot * (1 - pool.fee)) / p) - 1)
}

function cumulative(rows: DepthRow[]): Array<{ price: number; total: number }> {
  let total = 0
  return rows.map((row) => {
    total += row.amount
    return { price: row.price, total }
  })
}

export function PoolVsBook({
  leftId,
  rightId,
  left,
  right,
  bids,
  asks,
  priceDp,
}: {
  leftId: string
  rightId: string
  left: string
  right: string
  bids: DepthRow[]
  asks: DepthRow[]
  priceDp: number
}) {
  const { t } = useI18n()
  const query = useQuery(() => (leftId && rightId ? fetchPairPools(leftId, rightId) : Promise.resolve([])), [leftId, rightId])
  const pools = (query.data ?? []).map((pool) => poolView(pool, leftId)).filter((pool): pool is PoolView => !!pool)
  const bestBid = bids[0]?.price
  const bestAsk = asks[0]?.price
  const mid = bestBid && bestAsk ? (bestBid + bestAsk) / 2 : bestBid ?? bestAsk ?? pools[0]?.spot ?? 0

  if (query.loading && !query.data) return <Panel title="Order book vs liquidity pools"><div className="p-4"><LoadingBlock lines={3} /></div></Panel>
  if (query.error) return <Panel title="Order book vs liquidity pools"><div className="p-4"><ErrorBox message={query.error} onRetry={query.reload} /></div></Panel>
  if (!pools.length) return null

  const gap = (value: number) => (mid > 0 ? ((value - mid) / mid) * 100 : 0)
  return (
    <Panel title="Order book vs liquidity pools">
      <DepthChart bids={bids} asks={asks} pools={pools} mid={mid} right={right} left={left} priceDp={priceDp} />
      <TableScroll className="border-t border-line">
        <table className="w-full min-w-[720px] text-start text-sm" data-pool-vs-book="">
          <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
            <tr>
              <th className="px-4 py-2 font-medium">{t("Source")}</th>
              <th className="px-4 py-2 text-end font-medium">{t("Buy {asset} at", { asset: left })}</th>
              <th className="px-4 py-2 text-end font-medium">{t("Sell {asset} at", { asset: left })}</th>
              <th className="px-4 py-2 text-end font-medium">{t("vs book mid")}</th>
              <th className="px-4 py-2 font-medium">{t("Opportunity")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            <tr>
              <td className="px-4 py-2 font-medium">{t("Order book")}</td>
              <td className="px-4 py-2 text-end font-mono tabular-nums text-danger">{bestAsk ? formatFixed(bestAsk, priceDp) : "—"}</td>
              <td className="px-4 py-2 text-end font-mono tabular-nums text-success">{bestBid ? formatFixed(bestBid, priceDp) : "—"}</td>
              <td className="px-4 py-2 text-end text-muted">{t("mid {price}", { price: mid ? formatFixed(mid, priceDp) : "—" })}</td>
              <td className="px-4 py-2 text-muted">—</td>
            </tr>
            {pools.map((pool, index) => {
              const buyFromPool = bestBid && pool.buy < bestBid ? ((bestBid - pool.buy) / pool.buy) * 100 : null
              const sellToPool = bestAsk && pool.sell > bestAsk ? ((pool.sell - bestAsk) / bestAsk) * 100 : null
              return (
                <tr key={pool.id}>
                  <td className="px-4 py-2">
                    <span className="me-2 inline-block h-2.5 w-2.5 rounded-full align-middle" style={{ background: COLORS[index % COLORS.length] }} />
                    <Link to={`/pool/${pool.id}`} className={linkClass}>{t("Pool {id}", { id: pool.id })}</Link>
                    <div className="text-xs text-muted">
                      {t("spot {price} · fee {fee}%", { price: formatFixed(pool.spot, priceDp), fee: (pool.fee * 100).toFixed(2) })}
                    </div>
                  </td>
                  <td className="px-4 py-2 text-end font-mono tabular-nums">{formatFixed(pool.buy, priceDp)}</td>
                  <td className="px-4 py-2 text-end font-mono tabular-nums">{formatFixed(pool.sell, priceDp)}</td>
                  <td className={`px-4 py-2 text-end tabular-nums ${Math.abs(gap(pool.spot)) >= 1 ? "font-medium text-ink" : "text-muted"}`}>
                    {`${gap(pool.spot) >= 0 ? "+" : ""}${gap(pool.spot).toFixed(2)}%`}
                  </td>
                  <td className="px-4 py-2 text-xs">
                    {buyFromPool != null ? (
                      <span className="text-success">{t("Buy in pool, sell to book bids: +{pct}% at the margin", { pct: buyFromPool.toFixed(2) })}</span>
                    ) : sellToPool != null ? (
                      <span className="text-success">{t("Buy book asks, sell to pool: +{pct}% at the margin", { pct: sellToPool.toFixed(2) })}</span>
                    ) : (
                      <span className="text-muted">{t("None after fees")}</span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableScroll>
      <p className="border-t border-line px-4 py-2 text-xs text-muted">
        {t("Pool prices include the pool taker fee; market fees and transaction fees are not included. Curves show how much {asset} each pool fills before its effective price reaches that level, next to the cumulative order book.", { asset: left })}
      </p>
    </Panel>
  )
}

function DepthChart({ bids, asks, pools, mid, left, right, priceDp }: { bids: DepthRow[]; asks: DepthRow[]; pools: PoolView[]; mid: number; left: string; right: string; priceDp: number }) {
  const { t } = useI18n()
  const [hoverX, setHoverX] = useState<number | null>(null)
  const width = 760
  const height = 260
  const padL = 8
  const padR = 8
  const padT = 30
  const padB = 26
  const innerW = width - padL - padR
  const innerH = height - padT - padB
  const bidCum = cumulative(bids)
  const askCum = cumulative(asks)
  const prices = [...bids.map((row) => row.price), ...asks.map((row) => row.price), ...pools.flatMap((pool) => [pool.buy, pool.sell])].filter((value) => value > 0)
  let lo = Math.min(...prices, mid * 0.98)
  let hi = Math.max(...prices, mid * 1.02)
  // Keep a far-off pool or stray order from squashing the view.
  lo = Math.max(lo, mid * 0.7)
  hi = Math.min(hi, mid * 1.4)
  const xOf = (price: number) => padL + ((price - lo) / (hi - lo)) * innerW
  const priceAt = (x: number) => lo + ((x - padL) / innerW) * (hi - lo)
  const bookMax = Math.max(bidCum[bidCum.length - 1]?.total ?? 0, askCum[askCum.length - 1]?.total ?? 0)
  const poolMax = Math.max(0, ...pools.flatMap((pool) => [poolDepth(pool, "ask", hi), poolDepth(pool, "bid", lo)]))
  const yMax = Math.max(bookMax, Math.min(poolMax, Math.max(bookMax, 1e-12) * 3), 1e-12)
  const yOf = (value: number) => padT + innerH - Math.min(1, value / yMax) * innerH

  const step = (rows: Array<{ price: number; total: number }>, side: "bid" | "ask") => {
    if (!rows.length) return ""
    const pts: string[] = [`M${xOf(rows[0]!.price).toFixed(1)},${yOf(0).toFixed(1)}`]
    let prev = 0
    for (const row of rows) {
      const x = Math.min(Math.max(xOf(row.price), padL), width - padR)
      pts.push(`L${x.toFixed(1)},${yOf(prev).toFixed(1)}`, `L${x.toFixed(1)},${yOf(row.total).toFixed(1)}`)
      prev = row.total
    }
    pts.push(`L${(side === "bid" ? padL : width - padR).toFixed(1)},${yOf(prev).toFixed(1)}`)
    return pts.join(" ")
  }
  const curve = (pool: PoolView, side: "bid" | "ask") => {
    const from = side === "ask" ? Math.max(pool.buy, lo) : lo
    const to = side === "ask" ? hi : Math.min(pool.sell, hi)
    if (!(to > from)) return ""
    const pts: string[] = []
    for (let i = 0; i <= 60; i += 1) {
      const p = from + ((to - from) * i) / 60
      pts.push(`${i ? "L" : "M"}${xOf(p).toFixed(1)},${yOf(poolDepth(pool, side, p)).toFixed(1)}`)
    }
    return pts.join(" ")
  }

  function move(event: MouseEvent<SVGSVGElement>) {
    const x = svgPointerX(event.currentTarget, event.clientX, event.clientY, width)
    setHoverX(clampSvgX(x, padL, width - padR))
  }

  const hoverPrice = hoverX != null ? priceAt(hoverX) : null
  const bookAt = (price: number) =>
    price >= mid ? askCum.filter((row) => row.price <= price).at(-1)?.total ?? 0 : bidCum.filter((row) => row.price >= price).at(-1)?.total ?? 0
  const caption =
    hoverPrice == null
      ? t("Cumulative depth in {left} by price ({right})", { left, right })
      : `${formatFixed(hoverPrice, priceDp)} ${right} · ${t("book")} ${formatFixed(bookAt(hoverPrice), 4)} · ${pools
          .map((pool) => `${pool.id} ${formatFixed(poolDepth(pool, hoverPrice >= mid ? "ask" : "bid", hoverPrice), 4)}`)
          .join(" · ")} ${left}`
  const ticks = [lo, (lo + mid) / 2, mid, (mid + hi) / 2, hi]

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-64 w-full" role="img" aria-label={t("Order book vs liquidity pools")} onMouseMove={move} onMouseLeave={() => setHoverX(null)}>
      <text x={padL} y={16} fontSize="12" fill={hoverPrice == null ? "var(--color-muted)" : "var(--color-ink)"}>{caption}</text>
      <path d={step(bidCum, "bid")} fill="none" stroke="var(--color-success)" strokeWidth="2" />
      <path d={step(askCum, "ask")} fill="none" stroke="var(--color-danger)" strokeWidth="2" />
      {pools.map((pool, index) => (
        <g key={pool.id}>
          <path d={curve(pool, "bid")} fill="none" stroke={COLORS[index % COLORS.length]} strokeWidth="1.6" strokeDasharray="5 3" />
          <path d={curve(pool, "ask")} fill="none" stroke={COLORS[index % COLORS.length]} strokeWidth="1.6" strokeDasharray="5 3" />
          {pool.spot >= lo && pool.spot <= hi ? (
            <line x1={xOf(pool.spot)} x2={xOf(pool.spot)} y1={padT} y2={padT + innerH} stroke={COLORS[index % COLORS.length]} strokeWidth="1" opacity="0.7" />
          ) : null}
        </g>
      ))}
      <line x1={xOf(mid)} x2={xOf(mid)} y1={padT} y2={padT + innerH} stroke="var(--color-muted)" strokeDasharray="2 3" />
      <line x1={padL} x2={width - padR} y1={padT + innerH} y2={padT + innerH} stroke="var(--color-line)" />
      {hoverX != null ? <line x1={hoverX} x2={hoverX} y1={padT} y2={padT + innerH} stroke="var(--color-ink)" opacity="0.25" /> : null}
      {ticks.map((price, index) => (
        <text key={index} x={xOf(price)} y={height - 8} fontSize="11" textAnchor={index === 0 ? "start" : index === ticks.length - 1 ? "end" : "middle"} fill="var(--color-muted)">
          {formatFixed(price, priceDp)}
        </text>
      ))}
    </svg>
  )
}
