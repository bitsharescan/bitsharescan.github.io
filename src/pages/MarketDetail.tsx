import { CopyLinkButton } from "../components/PageTools.tsx"
import { Link, useParams } from "react-router-dom"
import { parseMarketPairSegment } from "../lib/marketPath.ts"
import { AccountLink, Crumbs, ErrorBox, LineChart, LoadingBlock, Panel } from "../components/widgets.tsx"
import { TimeAgo, TimeHead } from "../components/Now.tsx"
import { CANDLE_BUCKETS, fetchCandles, fetchFills, fetchMarketCandles, fetchOrderBook, fetchTicker, type CandleBucket } from "../lib/chain.ts"
import { CandleChart, Segmented, type Candle } from "../components/PriceCharts.tsx"
import { useEffect, useRef, useState } from "react"
import { peekAsset } from "../lib/directory.ts"
import { columnFractionDigits, formatFixed, priceFractionDigits, toFloat } from "../lib/format.ts"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { useI18n } from "../lib/i18n.tsx"
import { invertNumber, invertPercentChange, useMarketInvert } from "../lib/marketInvert.ts"
import type { NormalizedFill } from "../lib/history.ts"
import type { OrderLevel } from "../lib/chain.ts"
import { db } from "../lib/node.ts"
import { PoolVsBook } from "../components/PoolVsBook.tsx"
import { SettlementBadge, takeProfitOf, TakeProfitBadge, type TakeProfit } from "../components/OrderFlags.tsx"
import { fetchDepth } from "../lib/depth.ts"
import { DepthChart } from "../components/DepthChart.tsx"
import { LiveBadge } from "../components/LiveBadge.tsx"
import { TableScroll } from "../components/ui/table-scroll.tsx"
import { watchMarket, type LiveStatus } from "../lib/live.ts"

type BookRow = { price: number; amount: number; total: number; id?: string }

type OrderFlags = Map<string, { settled: boolean; takeProfit: TakeProfit | null }>

/** is_settled_debt and on_fill of the orders shown in the book; get_order_book does not return them. */
async function fetchOrderFlags(levels: OrderLevel[]): Promise<OrderFlags> {
  const ids = levels.map((level) => level.id).filter((id): id is string => typeof id === "string" && id.startsWith("1.7."))
  const map: OrderFlags = new Map()
  if (!ids.length) return map
  const rows = await db<Array<{ id?: string; is_settled_debt?: boolean; on_fill?: unknown } | null>>("get_objects", [ids])
  for (const row of rows ?? []) {
    if (row?.id) map.set(row.id, { settled: row.is_settled_debt === true, takeProfit: takeProfitOf(row.on_fill) })
  }
  return map
}

function bookRows(levels: OrderLevel[], flipped: boolean, ascending: boolean): BookRow[] {
  const rows = levels.flatMap((level) => {
    const raw = Number(level.price)
    const price = flipped ? invertNumber(raw) : raw
    const amount = Number(flipped ? level.base : level.quote)
    const total = Number(flipped ? level.quote : level.base)
    if (price == null || !(price > 0) || !Number.isFinite(amount) || !Number.isFinite(total)) return []
    return [{ price, amount, total, id: level.id }]
  })
  rows.sort((a, b) => (ascending ? a.price - b.price : b.price - a.price))
  return rows
}

function legAmount(fill: NormalizedFill, assetId: string): number {
  const leg = fill.pays.asset_id === assetId ? fill.pays : fill.receives.asset_id === assetId ? fill.receives : null
  if (!leg) return Number.NaN
  return toFloat(leg.amount, peekAsset(leg.asset_id)?.precision ?? 0)
}

export default function MarketDetail() {
  // Canonical URL is #/market/QUOTE_BASE (e.g. #/market/BTS_USD -> quote BTS priced in base USD).
  const { asset = "" } = useParams()
  const pair = parseMarketPairSegment(asset)
  const baseSymbol = pair?.base ?? ""
  const quoteSymbol = pair?.quote ?? ""
  const { t } = useI18n()
  useTitle(`${quoteSymbol}/${baseSymbol}`)
  const query = useQuery(async () => {
    const [ticker, book, fills, candles, depth] = await Promise.all([
      fetchTicker(baseSymbol, quoteSymbol),
      fetchOrderBook(baseSymbol, quoteSymbol, 18),
      fetchFills(baseSymbol, quoteSymbol, 20),
      fetchCandles(baseSymbol, quoteSymbol).catch(() => []),
      fetchDepth(baseSymbol, quoteSymbol, 100, 80).catch(() => null),
    ])
    const flags = await fetchOrderFlags([...book.bids, ...book.asks]).catch((): OrderFlags => new Map())
    return { ticker, book, fills, candles, flags, depth }
  }, [baseSymbol, quoteSymbol])
  const data = query.data
  const invert = useMarketInvert()
  const flipped = invert.inverted(baseSymbol, quoteSymbol)
  const left = flipped ? baseSymbol : quoteSymbol
  const right = flipped ? quoteSymbol : baseSymbol
  const shown = (value: string | number | null | undefined) => {
    const number = flipped ? invertNumber(value) : Number(value)
    return number == null || !Number.isFinite(number) ? null : number
  }
  const rawChange = Number(data?.ticker.percent_change)
  const change = flipped ? invertPercentChange(rawChange) : rawChange
  const asks = bookRows(flipped ? data?.book.bids ?? [] : data?.book.asks ?? [], flipped, true)
  const bids = bookRows(flipped ? data?.book.asks ?? [] : data?.book.bids ?? [], flipped, false)
  const bestAsk = asks[0]
  const bestBid = bids[0]
  const spread = bestAsk && bestBid ? bestAsk.price - bestBid.price : null
  const volume = flipped ? data?.ticker.quote_volume : data?.ticker.base_volume
  const volumeAsset = flipped ? quoteSymbol : baseSymbol
  const quoteId = peekAsset(quoteSymbol)?.id ?? ""
  const baseId = peekAsset(baseSymbol)?.id ?? ""
  const leftId = flipped ? baseId : quoteId
  const candles = (data?.candles ?? []).flatMap((point) => {
    const value = flipped ? invertNumber(point.price) : point.price
    return value != null && value > 0 ? [{ date: point.date, value }] : []
  })
  const book = [...asks, ...bids]
  const mid = (values: number[]) => {
    const sorted = values.filter((value) => value > 0).sort((a, b) => a - b)
    return sorted[Math.floor(sorted.length / 2)] ?? 0
  }
  const priceAnchor = shown(data?.ticker.latest) ?? bestBid?.price ?? bestAsk?.price ?? 0
  const priceDp = priceFractionDigits(priceAnchor, peekAsset(right)?.precision ?? 8)
  const amountDp = columnFractionDigits(peekAsset(left)?.precision ?? 4, mid(book.map((row) => row.amount)), "amount")
  const totalDp = columnFractionDigits(peekAsset(right)?.precision ?? 4, mid(book.map((row) => row.total)), "total")
  const volumeDp = columnFractionDigits(peekAsset(volumeAsset)?.precision ?? 4, Number(volume) || 0, "amount")
  const num = "px-2 py-1.5 text-end font-mono tabular-nums sm:px-4"
  const [liveStatus, setLiveStatus] = useState<LiveStatus>("connecting")
  const liveStatusRef = useRef(liveStatus)
  useEffect(() => {
    liveStatusRef.current = liveStatus
  }, [liveStatus])

  // Live order book + trades via subscribe_to_market; poll every 30s if the socket is down.
  useEffect(() => {
    if (!baseId || !quoteId) return
    const stop = watchMarket(baseId, quoteId, {
      onChange: () => query.reload(),
      onStatus: setLiveStatus,
    })
    const poll = window.setInterval(() => {
      if (liveStatusRef.current !== "live") query.reload()
    }, 30_000)
    return () => {
      stop()
      window.clearInterval(poll)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseId, quoteId])

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Markets", to: "/markets" }, { label: `${left}/${right}` }]} />
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold">{left}/{right}</h1>
            <CopyLinkButton iconOnly />
          </div>
          <p className="text-sm text-muted">
            <Link className="text-link" to={`/asset/${left}`}>{left}</Link>
            {` ${t("priced in")} `}
            <Link className="text-link" to={`/asset/${right}`}>{right}</Link>
          </p>
          <button type="button" onClick={() => invert.togglePair(baseSymbol, quoteSymbol)} className="mt-2 h-8 rounded-md border border-line px-2 text-xs font-medium text-ink">{flipped ? t("Showing inverted") : t("Invert")}</button>
        </div>
        {data ? (
          <div className="text-end">
            <div className="font-mono text-2xl font-semibold tabular-nums">{shown(data.ticker.latest) == null ? "—" : formatFixed(shown(data.ticker.latest), priceDp)} {right}</div>
            {Number(volume) > 0 ? (
              <div className={change >= 0 ? "text-sm text-success" : "text-sm text-danger"}>
                {Number.isFinite(change) ? `${change >= 0 ? "+" : ""}${change.toFixed(2)}%` : "—"} · {t("24h volume")} {volume == null ? "—" : formatFixed(Number(volume), volumeDp)} {volumeAsset}
              </div>
            ) : (
              <div className="text-sm text-muted">{t("No trades in the last 24 hours; the last price may be old.")}</div>
            )}
          </div>
        ) : null}
      </div>
      {query.loading ? <LoadingBlock lines={8} /> : null}
      {query.error ? <ErrorBox message={query.error} onRetry={query.reload} /> : null}
      {data ? (
        <div className="space-y-4">
          <MarketCandles base={baseSymbol} quote={quoteSymbol} flipped={flipped} unit={right} fallback={candles} />
          {data.depth ? (
            <Panel title={t("Depth")} extra={<LiveBadge status={liveStatus} />}>
              <DepthChart
                book={data.depth}
                marketBaseId={baseId}
                amountAssetId={leftId}
                priceUnit={right}
                amountUnit={left}
                flipped={flipped}
              />
            </Panel>
          ) : null}
          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title="Order book" extra={<LiveBadge status={liveStatus} />}>
              <TableScroll>
              <table className="w-full text-start text-sm">
                <thead className="text-[11px] uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-2 py-2 sm:px-4 text-end font-medium">{t("Price")} ({right})</th>
                    <th className="px-2 py-2 sm:px-4 text-end font-medium">{t("Amount")} ({left})</th>
                    <th className="px-2 py-2 sm:px-4 text-end font-medium">{t("Total")} ({right})</th>
                  </tr>
                </thead>
                <tbody>
                  {[...asks].reverse().map((level) => (
                    <tr key={`ask-${level.id ?? level.price}`}>
                      <td className={`${num} text-danger`}><BookFlags flag={level.id ? data.flags.get(level.id) : undefined} />{formatFixed(level.price, priceDp)}</td>
                      <td className={`${num} text-ink`}>{formatFixed(level.amount, amountDp)}</td>
                      <td className={`${num} text-ink`}>{formatFixed(level.total, totalDp)}</td>
                    </tr>
                  ))}
                  <tr className="bg-canvas text-xs text-muted">
                    <td className={num}>{spread == null ? "—" : formatFixed(spread, priceDp)}</td>
                    <td className="px-2 py-2 sm:px-4" colSpan={2}>{t("Spread")}</td>
                  </tr>
                  {bids.map((level) => (
                    <tr key={`bid-${level.id ?? level.price}`}>
                      <td className={`${num} text-success`}><BookFlags flag={level.id ? data.flags.get(level.id) : undefined} />{formatFixed(level.price, priceDp)}</td>
                      <td className={`${num} text-ink`}>{formatFixed(level.amount, amountDp)}</td>
                      <td className={`${num} text-ink`}>{formatFixed(level.total, totalDp)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </TableScroll>
            </Panel>
            <Panel title="Recent trades" extra={<LiveBadge status={liveStatus} />}>
              <TableScroll>
              <table className="w-full text-start text-sm">
                <thead className="text-[11px] uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-2 py-2 sm:px-4 text-end font-medium">{t("Price")} ({right})</th>
                    <th className="px-2 py-2 sm:px-4 text-end font-medium">{left}</th>
                    <th className="px-2 py-2 sm:px-4 font-medium">{t("Side")}</th>
                    <th className="px-2 py-2 sm:px-4 font-medium">{t("Account")}</th>
                    <th className="px-2 py-2 sm:px-4 font-medium"><TimeHead /></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.fills.map((fill) => {
                    const price = flipped ? invertNumber(fill.price) : fill.price
                    const qty = leftId ? legAmount(fill, leftId) : Number.NaN
                    const buy = fill.receives.asset_id === leftId
                    return (
                      <tr key={fill.id}>
                        <td className={`${num} ${buy ? "text-success" : "text-danger"}`}>{price == null || !Number.isFinite(price) ? "—" : formatFixed(price, priceDp)}</td>
                        <td className={`${num} text-ink`}>{Number.isFinite(qty) ? formatFixed(qty, amountDp) : "—"}</td>
                        <td className={`px-2 py-2 sm:px-4 ${buy ? "text-success" : "text-danger"}`}>{buy ? t("Buy") : t("Sell")}</td>
                        <td className="px-2 py-2 sm:px-4"><AccountLink id={fill.account} /></td>
                        <td className="px-2 py-2 sm:px-4 text-muted"><TimeAgo time={fill.time} /></td>
                      </tr>
                    )
                  })}
                  {!data.fills.length ? (
                    <tr><td colSpan={5} className="px-4 py-8 text-center text-muted">{t("No recent fills.")}</td></tr>
                  ) : null}
                </tbody>
              </table>
              </TableScroll>
            </Panel>
          </div>
          <PoolVsBook leftId={leftId} rightId={flipped ? quoteId : baseId} left={left} right={right} bids={bids} asks={asks} priceDp={priceDp} />
        </div>
      ) : null}
    </div>
  )
}

function BookFlags({ flag }: { flag?: { settled: boolean; takeProfit: TakeProfit | null } }) {
  if (!flag || (!flag.settled && !flag.takeProfit)) return null
  return (
    <span className="me-2 inline-flex gap-1 align-middle font-sans">
      {flag.settled ? <SettlementBadge /> : null}
      {flag.takeProfit ? <TakeProfitBadge value={flag.takeProfit} /> : null}
    </span>
  )
}

const BUCKET_LABELS: Record<CandleBucket, string> = { 60: "1m", 300: "5m", 900: "15m", 3600: "1h", 14400: "4h", 86400: "1d", 604800: "1w" }

function MarketCandles({ base, quote, flipped, unit, fallback }: { base: string; quote: string; flipped: boolean; unit: string; fallback: Array<{ date: string; value: number }> }) {
  const { t } = useI18n()
  const [bucket, setBucket] = useState<CandleBucket>(3600)
  const query = useQuery(() => fetchMarketCandles(base, quote, bucket), [base, quote, bucket])
  const candles: Candle[] = (query.data ?? []).flatMap((row) => {
    if (!flipped) return [{ time: row.time, open: row.open, high: row.high, low: row.low, close: row.close, volume: row.baseVolume }]
    const open = invertNumber(row.open)
    const close = invertNumber(row.close)
    const high = invertNumber(row.low)
    const low = invertNumber(row.high)
    if (open == null || close == null || high == null || low == null) return []
    return [{ time: row.time, open, high, low, close, volume: row.quoteVolume }]
  })
  return (
    <Panel
      title={t("Price · {interval} candles", { interval: BUCKET_LABELS[bucket] })}
      extra={<Segmented label={t("Candle interval")} value={bucket} options={CANDLE_BUCKETS.map((value) => ({ value, label: BUCKET_LABELS[value] }))} onChange={setBucket} />}
    >
      {query.loading && !query.data ? <div className="p-4"><LoadingBlock lines={4} /></div> : null}
      {query.error ? <div className="p-4"><ErrorBox message={query.error} onRetry={query.reload} /></div> : null}
      {query.data && candles.length ? <CandleChart candles={candles} unit={unit} volumeUnit={unit} /> : null}
      {query.data && !candles.length ? (
        fallback.length && bucket === 86400 ? (
          <LineChart unit={unit} points={fallback} />
        ) : (
          <p className="px-4 py-8 text-center text-sm text-muted">{t("No trades in this window. The order book below is still live.")}</p>
        )
      ) : null}
      <p className="border-t border-line px-4 py-2 text-xs text-muted">{t("Up to 200 candles from the node's market history. Volume is in {unit}.", { unit })}</p>
    </Panel>
  )
}
