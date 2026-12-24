import { useState } from "react"
import { useSearchParams } from "react-router-dom"
import { Link } from "react-router-dom"
import { AccountLink, AmountView, Empty, ErrorBox, LoadingBlock, OpTable, TxLink } from "./widgets.tsx"
import { FormatTime } from "./Now.tsx"
import { fetchAssetOps, fetchSettlementHistory } from "../lib/history.ts"
import { priceText } from "../lib/assetPage.ts"
import type { Amount } from "../lib/directory.ts"
import { formatInt } from "../lib/format.ts"
import { asAmount, parseOpKind, type OpView } from "../lib/ops.ts"
import { OpKindToggle } from "./OpKindToggle.tsx"
import { linkClass } from "../lib/utils.ts"
import { useQuery } from "../hooks/useQuery.ts"
import { useI18n } from "../lib/i18n.tsx"
import { TableScroll } from "./ui/table-scroll.tsx"
import { Pagination } from "./Pagination.tsx"

const ASSET_OPS_PAGE = 25

/** Every indexed operation that touches the asset, paged with an operation-number cursor. */
export function AssetOps({ assetId }: { assetId: string }) {
  const { t } = useI18n()
  // cursors[i] is the `before` value for page i + 1 (null = newest).
  const [cursors, setCursors] = useState<Array<number | null>>([null])
  const [pageSize, setPageSize] = useState(ASSET_OPS_PAGE)
  const page = cursors.length
  const before = cursors[cursors.length - 1] ?? null
  const [search, setSearch] = useSearchParams()
  const kind = parseOpKind(search.get("kind"))
  const query = useQuery(() => fetchAssetOps(assetId, pageSize, before, kind), [assetId, before, pageSize, kind])
  const data = query.data
  return (
    <div data-asset-ops="">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <p className="min-w-0 flex-1 basis-64 text-xs text-muted">
          {t("All indexed operations that move or change this asset, newest first, {n} per page. Includes transfers, orders and fills, issue and reserve, feeds, force settlement, global settlement, collateral bids and their execution, fee claims, pool, flash-loan and credit operations.", { n: pageSize })}
        </p>
        <OpKindToggle
          value={kind}
          onChange={(next) => {
            const copy = new URLSearchParams(search)
            if (next === "all") copy.delete("kind")
            else copy.set("kind", next)
            setSearch(copy)
            setCursors([null])
          }}
        />
      </div>
      {query.loading && !data ? <LoadingBlock lines={6} /> : null}
      {query.error ? <div className="p-4"><ErrorBox message={query.error} onRetry={query.reload} /></div> : null}
      {data ? <OpTable rows={data.rows} groupByTx /> : null}
      {data && (page > 1 || data.next != null) ? (
        <Pagination
          page={page}
          pageSize={pageSize}
          onPageChange={(next) => {
            if (next <= 1) setCursors([null])
            else if (next < page) setCursors((list) => list.slice(0, Math.max(1, next)))
            else if (next === page + 1 && data.next != null) setCursors((list) => [...list, data.next])
          }}
          onPageSizeChange={(next) => {
            setPageSize(next)
            setCursors([null])
          }}
          hasNext={data.next != null}
          sequential
        />
      ) : null}
      {data && data.next == null && page > 1 ? <p className="border-t border-line px-4 py-3 text-xs text-muted">{t("This is the oldest indexed operation for this asset.")}</p> : null}
    </div>
  )
}

type TimelineEvent =
  | { kind: "global"; op: OpView }
  | { kind: "bid"; op: OpView }
  | { kind: "revival"; ops: OpView[]; debt: Amount | null; collateral: Amount | null }

function sumAmounts(values: Array<Amount | null | undefined>): Amount | null {
  let total = 0n
  let asset = ""
  for (const value of values) {
    if (!value) continue
    asset ||= value.asset_id
    if (value.asset_id !== asset) continue
    total += BigInt(String(value.amount))
  }
  return asset ? { amount: total.toString(), asset_id: asset } : null
}

/** Bid executions in one block are one revival; global settlements and bids stay single rows. */
function buildTimeline(ops: OpView[]): TimelineEvent[] {
  const events: TimelineEvent[] = []
  for (const op of [...ops].sort((a, b) => a.opNum - b.opNum)) {
    if (op.type === 18) events.push({ kind: "global", op })
    else if (op.type === 45) events.push({ kind: "bid", op })
    else if (op.type === 46) {
      const last = events[events.length - 1]
      if (last?.kind === "revival" && last.ops[0]!.blockNum === op.blockNum) last.ops.push(op)
      else events.push({ kind: "revival", ops: [op], debt: null, collateral: null })
    }
  }
  for (const event of events) {
    if (event.kind !== "revival") continue
    event.debt = sumAmounts(event.ops.map((op) => asAmount(op.body.debt)))
    event.collateral = sumAmounts(event.ops.map((op) => asAmount(op.body.collateral)))
  }
  return events.reverse()
}

function eventOp(event: TimelineEvent): OpView {
  return event.kind === "revival" ? event.ops[0]! : event.op
}

function EventCell({ event }: { event: TimelineEvent }) {
  const { t } = useI18n()
  if (event.kind === "global") {
    return <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-danger">{t("Global settlement by issuer")}</span>
  }
  if (event.kind === "revival") {
    return <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800">{t("Revived by bid execution")}</span>
  }
  const covered = asAmount(event.op.body.debt_covered)
  const cancel = covered != null && BigInt(String(covered.amount)) === 0n
  return <span className="rounded-full bg-chip px-2 py-0.5 text-xs font-medium text-link">{t(cancel ? "Collateral bid canceled" : "Collateral bid")}</span>
}

function DetailCell({ event }: { event: TimelineEvent }) {
  const { t } = useI18n()
  if (event.kind === "global") {
    const price = event.op.body.settle_price as { base?: unknown; quote?: unknown } | undefined
    const text = priceText(price as Parameters<typeof priceText>[0])
    const base = asAmount(price?.base)
    const quote = asAmount(price?.quote)
    return (
      <span className="inline-flex flex-wrap items-center gap-1 font-mono text-xs">
        {t("Settlement price")}:{" "}
        {text !== "—" || !base || !quote ? text : <><AmountView value={base} /> = <AmountView value={quote} /></>}
      </span>
    )
  }
  if (event.kind === "revival") {
    return (
      <div className="space-y-0.5 text-xs">
        <div>{t("{n} bids executed", { n: formatInt(event.ops.length) })}</div>
        <div className="flex flex-wrap items-center gap-1">{t("Debt taken")}: <AmountView value={event.debt ?? undefined} /></div>
        <div className="flex flex-wrap items-center gap-1">{t("Collateral paid")}: <AmountView value={event.collateral ?? undefined} /></div>
      </div>
    )
  }
  return (
    <div className="space-y-0.5 text-xs">
      <div className="flex flex-wrap items-center gap-1">{t("Debt covered")}: <AmountView value={asAmount(event.op.body.debt_covered) ?? undefined} /></div>
      <div className="flex flex-wrap items-center gap-1">{t("Additional collateral")}: <AmountView value={asAmount(event.op.body.additional_collateral) ?? undefined} /></div>
    </div>
  )
}

function WhoCell({ event }: { event: TimelineEvent }) {
  if (event.kind === "global") return <AccountLink id={String(event.op.body.issuer ?? "")} />
  if (event.kind === "bid") return <AccountLink id={String(event.op.body.bidder ?? "")} />
  const bidders = [...new Set(event.ops.map((op) => String(op.body.bidder ?? "")))].filter(Boolean)
  return (
    <div className="flex flex-col gap-0.5">
      {bidders.slice(0, 4).map((id) => <AccountLink key={id} id={id} />)}
      {bidders.length > 4 ? <span className="text-xs text-muted">+{bidders.length - 4}</span> : null}
    </div>
  )
}

/** History of issuer global settlements, collateral bids and revivals from the operation index. */
export function SettlementTimeline({ assetId }: { assetId: string }) {
  const { t } = useI18n()
  const query = useQuery(() => fetchSettlementHistory(assetId), [assetId])
  const [bidsShown, setBidsShown] = useState<boolean | null>(null)
  const ops = query.data ?? []
  const all = buildTimeline(ops)
  const major = all.filter((event) => event.kind !== "bid").length
  const bidCount = all.length - major
  // Bids can number in the hundreds; by default show them only when there is nothing else.
  const showBids = bidsShown ?? major === 0
  const events = showBids ? all : all.filter((event) => event.kind !== "bid")
  const counts = { 18: 0, 45: 0, 46: 0 } as Record<number, number>
  for (const op of ops) counts[op.type] = (counts[op.type] ?? 0) + 1
  const revivals = events.filter((event) => event.kind === "revival").length
  return (
    <div data-settlement-timeline="">
      <h3 className="border-t border-line px-4 py-3 text-sm font-semibold">{t("Settlement and revival history")}</h3>
      <p className="px-4 pb-3 text-xs text-muted">
        {t("From the operation index: issuer global settlements (op 18), collateral bids (op 45) and bid executions that revive the asset (op 46). A black swan triggered by the price feed has no operation of its own, so it does not appear here; a later revival is the only trace of it.")}
        {query.data ? ` ${t("{g} global settlements · {b} bids · {e} bid executions in {r} revivals.", { g: formatInt(counts[18] ?? 0), b: formatInt(counts[45] ?? 0), e: formatInt(counts[46] ?? 0), r: formatInt(revivals) })}` : ""}
      </p>
      {bidCount && major ? (
        <label className="flex items-center gap-2 px-4 pb-3 text-sm">
          <input type="checkbox" checked={showBids} onChange={(event) => setBidsShown(event.target.checked)} />
          {t("Show collateral bids ({n})", { n: formatInt(bidCount) })}
        </label>
      ) : null}
      {query.loading && !query.data ? <LoadingBlock lines={3} /> : null}
      {query.error ? <div className="p-4"><ErrorBox message={query.error} onRetry={query.reload} /></div> : null}
      {query.data && !all.length ? <Empty title="No settlement history" body="No global settlement, collateral bid or bid execution for this asset is in the operation index." /> : null}
      {events.length ? (
        <TableScroll>
          <table className="w-full min-w-[720px] text-start text-sm">
            <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">{t("Time")}</th>
                <th className="px-4 py-2.5 font-medium">{t("Event")}</th>
                <th className="px-4 py-2.5 font-medium">{t("Account")}</th>
                <th className="px-4 py-2.5 font-medium">{t("Details")}</th>
                <th className="px-4 py-2.5 font-medium">{t("Transaction")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line align-top">
              {events.map((event) => {
                const op = eventOp(event)
                return (
                  <tr key={op.opId || op.key}>
                    <td className="whitespace-nowrap px-4 py-2.5 text-xs">
                      <FormatTime time={op.time} />
                      <div><Link className={`${linkClass} font-mono`} to={`/block/${op.blockNum}`}>#{formatInt(op.blockNum)}</Link></div>
                    </td>
                    <td className="px-4 py-2.5"><EventCell event={event} /></td>
                    <td className="px-4 py-2.5"><WhoCell event={event} /></td>
                    <td className="px-4 py-2.5"><DetailCell event={event} /></td>
                    <td className="px-4 py-2.5 text-xs">
                      {op.trxId ? <TxLink id={op.trxId} /> : <Link className={`${linkClass} font-mono`} to={`/op/${op.opId}`}>{op.opId}</Link>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </TableScroll>
      ) : null}
    </div>
  )
}
