import { Check, ChevronLeft, ChevronRight, CircleHelp, Copy } from "lucide-react"
import { useEffect, useId, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { Link } from "react-router-dom"
import { svgPointerX } from "../lib/svg.ts"
import { accountLabel, accountPath, assetSymbol, peekAsset } from "../lib/directory.ts"
import type { Amount } from "../lib/directory.ts"
import { formatInt, formatRaw, formatTime, formatUsdParen, shortHash, toFloat } from "../lib/format.ts"
import { opActionBits, transactionOpSummaryBits } from "../lib/actions.ts"
import { isVirtualType, opLabel, opSummaryBits } from "../lib/ops.ts"
import { fillKindOf, rememberFillOps, useFillKinds } from "../lib/fillKind.ts"
import type { SummaryBit } from "../lib/ops.ts"
import type { OpView } from "../lib/ops.ts"
import { useDeadline } from "../hooks/useQuery.ts"
import { useI18n } from "../lib/i18n.tsx"
import { localeTag } from "../lib/locale.ts"
import { networkHasEs } from "../lib/network.ts"
import { txPath } from "../lib/txid.ts"
import { opPath } from "../lib/oploc.ts"
import { cn, linkClass, routeForObject } from "../lib/utils.ts"
import { AccountTags } from "./AccountTags.tsx"
import { AddressBookPill } from "./AddressBookPill.tsx"
import { HoverLabel, TimeAgo, TimeHead, useTimeMode } from "./Now.tsx"
import { TableScroll } from "./ui/table-scroll.tsx"
import { groupOpsByTx, groupVirtualFees, sumGroupFees } from "../lib/txGroups.ts"

export function CopyButton({ value, label }: { value: string; label?: string }) {
  const { t } = useI18n()
  const [done, setDone] = useState(false)
  return (
    <button
      type="button"
      className="bx-tap inline-flex h-6 w-6 items-center justify-center rounded text-muted hover:bg-canvas hover:text-link"
      aria-label={label ?? t("Copy {value}", { value })}
      onClick={(event) => {
        event.preventDefault()
        event.stopPropagation()
        void navigator.clipboard.writeText(value).then(() => {
          setDone(true)
          window.setTimeout(() => setDone(false), 1200)
        })
      }}
    >
      {done ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
    </button>
  )
}

/** Truncate long account names with an ellipsis; the full name is in the title tooltip. */
export const accountNameClass = "inline-block min-w-0 max-w-[12rem] truncate align-bottom"
export const accountCellClass = "min-w-0 max-w-[12rem]"

export function AccountLink({ id, className, showTags = true }: { id?: string | null; className?: string; showTags?: boolean }) {
  if (!id) return <span className="text-muted">—</span>
  const label = accountLabel(id)
  return (
    <span className="inline-flex min-w-0 max-w-full items-center gap-1">
      <Link to={accountPath(id)} title={label} className={cn(linkClass, accountNameClass, className)}>
        {label}
      </Link>
      {showTags ? <AccountTags id={id} name={label} compact /> : null}
      <AddressBookPill id={id} name={label} />
    </span>
  )
}

export function AssetLink({ id, className }: { id?: string | null; className?: string }) {
  if (!id) return <span className="text-muted">—</span>
  const symbol = assetSymbol(id)
  return (
    <Link to={`/asset/${encodeURIComponent(symbol)}`} className={cn(linkClass, className)}>
      {symbol}
    </Link>
  )
}

export function AmountView({
  value,
  usd,
  usdHint,
  minUsd = 0,
}: {
  value?: Amount | null
  /** Dollars per 1 BTS; shown in parentheses when the amount is in BTS. */
  usd?: number | null
  usdHint?: string
  /** Hide the estimate when the USD figure is below this (useful for tiny fees). */
  minUsd?: number
}) {
  const { t } = useI18n()
  if (!value) return <>—</>
  const asset = peekAsset(value.asset_id)
  const estimate = usd != null && usd > 0 && asset?.symbol === "BTS" ? toFloat(value.amount, asset.precision) * usd : null
  const showUsd = estimate != null && Number.isFinite(estimate) && Math.abs(estimate) >= minUsd && estimate !== 0
  return (
    <span className="whitespace-nowrap">
      {asset ? formatRaw(value.amount, asset.precision) : String(value.amount)} <AssetLink id={value.asset_id} />
      {showUsd ? (
        <HoverLabel text={usdHint || t("Estimate at the current BTS price")}>
          <span className="ms-1 text-muted" data-usd-estimate="">
            {formatUsdParen(estimate)}
          </span>
        </HoverLabel>
      ) : null}
    </span>
  )
}

export function IdLink({ id, to }: { id?: string | null; to?: string }) {
  if (!id) return <span className="text-muted">—</span>
  if (/^\d+\.\d+\.\d+$/.test(id)) {
    return (
      <Link to={to ?? routeForObject(id)} className={`${linkClass} font-mono text-[13px]`}>
        {id}
      </Link>
    )
  }
  return <span className="font-mono text-[13px]">{id}</span>
}

export function TxLink({ id, to }: { id?: string; to?: string }) {
  const { t } = useI18n()
  if (!id) return <span className="text-xs text-muted">{t("Pending id")}</span>
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      <Link to={to ?? `/tx/${id}`} className={`${linkClass} font-mono text-[13px]`} title={id}>
        {shortHash(id)}
      </Link>
      <CopyButton value={id} />
    </span>
  )
}

export function TypeBadge({ type, virtual, orderId, op }: { type: number; virtual?: boolean; orderId?: unknown; /** The operation itself, so a 1.8.x fill can be told apart as a margin call or a force settlement. */ op?: OpView }) {
  const { t } = useI18n()
  useFillKinds()
  if (op) rememberFillOps([op])
  return (
    <span className="inline-flex max-w-[18rem] shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-chip px-2 py-0.5 text-xs font-medium text-link">
      {opLabel(type, orderId ?? op?.body.order_id, fillKindOf(op), op)}
      {virtual || isVirtualType(type) ? <span className="text-[10px] text-violet-600">{t("virtual")}</span> : null}
    </span>
  )
}

export function StatusBadge({
  irreversible,
  virtual,
  confirming,
}: {
  irreversible?: boolean
  virtual?: boolean
  confirming?: boolean
}) {
  const { t } = useI18n()
  if (virtual) return <span className="rounded-full bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-700">{t("Virtual")}</span>
  if (irreversible) {
    return <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-success">{t("Irreversible")}</span>
  }
  if (confirming) {
    return <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">{t("Confirming")}</span>
  }
  return <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-success">{t("In block")}</span>
}

export function Panel({
  title,
  extra,
  footer,
  children,
  className,
  bodyClassName,
}: {
  title?: ReactNode
  extra?: ReactNode
  footer?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
}) {
  const { t } = useI18n()
  const heading = typeof title === "string" ? t(title) : title
  return (
    <section className={cn("overflow-hidden rounded-xl border border-line bg-card shadow-[0_1px_2px_rgba(16,24,40,0.04)]", className)}>
      {title ? (
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-4 py-3">
          <h2 className="text-sm font-semibold text-ink">{heading}</h2>
          {extra}
        </header>
      ) : null}
      <div className={cn("min-h-0", bodyClassName)}>{children}</div>
      {footer ? <div className="mt-auto shrink-0 border-t border-line px-4 py-3 text-end text-sm">{footer}</div> : null}
    </section>
  )
}

export function Crumbs({ items }: { items: { label: string; to?: string }[] }) {
  const { t } = useI18n()
  return (
    <nav className="mb-3 flex flex-wrap items-center gap-1 text-sm text-muted" aria-label={t("Breadcrumb")}>
      {items.map((item, index) => {
        const label = t(item.label)
        return (
          <span key={`${item.label}-${index}`} className="inline-flex min-w-0 max-w-full items-center gap-1">
            {index > 0 ? <span className="text-line">/</span> : null}
            {item.to ? (
              <Link to={item.to} title={label} className="truncate hover:text-link">
                {label}
              </Link>
            ) : (
              <span title={label} className="truncate text-ink">{label}</span>
            )}
          </span>
        )
      })}
    </nav>
  )
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { t } = useI18n()
  const gap = message.includes("no public operation index")
  if (gap) {
    return <div className="rounded-xl border border-line bg-canvas px-4 py-3 text-sm text-muted">{t(message)}</div>
  }
  return (
    <div className="rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-800">
      <p>{t(message)}</p>
      {onRetry ? (
        <button type="button" className="mt-2 font-medium text-link hover:underline" onClick={onRetry}>
          {t("Try again")}
        </button>
      ) : null}
    </div>
  )
}

export function Empty({ title, body }: { title: string; body?: string }) {
  const { t } = useI18n()
  return (
    <div className="px-4 py-10 text-center">
      <p className="font-medium text-ink">{t(title)}</p>
      {body ? <p className="mt-1 text-sm text-muted">{t(body)}</p> : null}
    </div>
  )
}

export function LoadingBlock({ lines = 6, onRetry }: { lines?: number; onRetry?: () => void }) {
  const { t } = useI18n()
  const late = useDeadline(true)
  const widths = [100, 92, 100, 84, 96, 88]
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-card shadow-sm" aria-busy="true" aria-live="polite">
      <div className="border-b border-line px-4 py-3">
        <div className="h-5 w-40 max-w-[50%] animate-pulse rounded-md bg-canvas" />
      </div>
      <div className="space-y-3 p-4">
        {Array.from({ length: lines }, (_, index) => (
          <div
            key={index}
            className="h-8 animate-pulse rounded-md bg-canvas"
            style={{ width: `${widths[index % widths.length]}%` }}
          />
        ))}
      </div>
      {late ? (
        <p className="border-t border-line px-4 py-2.5 text-xs text-muted" role="status">
          {t("Still loading. The node or index is slow right now.")}
          {onRetry ? (
            <button type="button" className="ms-2 font-medium text-link hover:underline" onClick={onRetry}>
              {t("Try again")}
            </button>
          ) : null}
        </p>
      ) : null}
    </div>
  )
}

/**
 * Value of a summary card. While `loading` it shows a pulsing dash; if it is still pending after a few seconds the
 * dash becomes "No data" with a retry link, so a card never sits on "—" forever.
 */
export function CardValue({ value, loading, onRetry, className }: { value: ReactNode; loading?: boolean; onRetry?: () => void; className?: string }) {
  const { t } = useI18n()
  const late = useDeadline(Boolean(loading))
  if (!loading && value != null && value !== "") return <span className={className}>{value}</span>
  if (loading && !late) return <span className={cn("animate-pulse text-muted", className)} aria-busy="true">…</span>
  return (
    <span className={cn("text-muted", className)}>
      {t("No data")}
      {onRetry ? (
        <button type="button" className="ms-1.5 text-[11px] font-medium text-link hover:underline" onClick={onRetry}>
          {t("Try again")}
        </button>
      ) : null}
    </span>
  )
}

export function Pager({
  page,
  hasPrev,
  hasNext,
  onPage,
  totalLabel,
}: {
  page: number
  hasPrev: boolean
  hasNext: boolean
  onPage: (page: number) => void
  totalLabel?: string
}) {
  const { t } = useI18n()
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-sm">
      <button
        type="button"
        disabled={!hasPrev}
        onClick={() => onPage(page - 1)}
        className="inline-flex items-center gap-1 rounded-lg border border-line px-3 py-1.5 font-medium text-ink disabled:opacity-40"
      >
        <ChevronLeft className="h-4 w-4 rtl:rotate-180" /> {t("Previous")}
      </button>
      <span className="text-muted">
        {totalLabel ? t("Page {page} · {total}", { page, total: t(totalLabel) }) : t("Page {page}", { page })}
      </span>
      <button
        type="button"
        disabled={!hasNext}
        onClick={() => onPage(page + 1)}
        className="inline-flex items-center gap-1 rounded-lg border border-line px-3 py-1.5 font-medium text-ink disabled:opacity-40"
      >
        {t("Next")} <ChevronRight className="h-4 w-4 rtl:rotate-180" />
      </button>
    </div>
  )
}

export function OpSummary({ op, detailed = false }: { op: OpView; detailed?: boolean }) {
  return <SummaryBits bits={detailed ? transactionOpSummaryBits(op) : opSummaryBits(op)} />
}

/** Etherscan-style Transaction Action: a full sentence for one operation. */
export function OpAction({ op, btsUsd, usdHint, compact }: { op: OpView; btsUsd?: number | null; usdHint?: string; compact?: boolean }) {
  return <SummaryBits bits={opActionBits(op, btsUsd, { compact })} usdHint={usdHint} />
}

export function DirArrow({ className }: { className?: string } = {}) {
  return <span className={cn("inline-block rtl:rotate-180", className)} aria-hidden="true">→</span>
}

function ltrWrap(key: number, children: ReactNode) {
  return <span key={key} dir="ltr" className="ltr-isolate">{children}</span>
}

export function SummaryBits({ bits, usdHint }: { bits: SummaryBit[]; usdHint?: string }) {
  const { t } = useI18n()
  return (
    <>
      {bits.map((bit, index) => {
        if (typeof bit === "string" || !bit) return <span key={index}>{bit}</span>
        if (bit.kind === "arrow") return <span key={index}> <DirArrow /> </span>
        if (bit.kind === "account") return ltrWrap(index, <AccountLink id={bit.id} />)
        if (bit.kind === "asset") {
          const next = bits[index + 1]
          if (next && typeof next === "object" && next.kind === "usd-estimate") {
            return ltrWrap(index, (
              <span className="whitespace-nowrap">
                <AssetLink id={bit.id} />
                <HoverLabel text={usdHint || t("Estimate at the current BTS price")}>
                  <span className="ms-1 text-muted" data-usd-estimate="">
                    {formatUsdParen(next.usd)}
                  </span>
                </HoverLabel>
              </span>
            ))
          }
          return ltrWrap(index, <AssetLink id={bit.id} />)
        }
        if (bit.kind === "account-name") {
          return ltrWrap(index, <AccountLink id={bit.name} />)
        }
        if (bit.kind === "asset-symbol") {
          return ltrWrap(index, <Link to={`/asset/${encodeURIComponent(bit.symbol)}`} className={linkClass}>{bit.symbol}</Link>)
        }
        if (bit.kind === "usd-estimate") {
          const prev = bits[index - 1]
          if (prev && typeof prev === "object" && prev.kind === "asset") return null
          return (
            <HoverLabel key={index} text={usdHint || t("Estimate at the current BTS price")}>
              <span className="ms-1 whitespace-nowrap text-muted" data-usd-estimate="">
                {formatUsdParen(bit.usd)}
              </span>
            </HoverLabel>
          )
        }
        if (bit.kind === "mono") return ltrWrap(index, <span className="font-mono text-[13px]">{bit.text}</span>)
        return ltrWrap(index, <Link to={routeForObject(bit.id)} className={linkClass}>{bit.id}</Link>)
      })}
    </>
  )
}

export function OpTable({ rows, groupByTx = false }: { rows: OpView[]; /** History lists: fold the operations of one transaction into one expandable row. */ groupByTx?: boolean }) {
  const { t } = useI18n()
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const groups = useMemo(() => (groupByTx ? groupOpsByTx(rows) : rows.map((op) => ({ key: op.key, ops: [op] }))), [rows, groupByTx])
  // Pair call-order fills with settlement fills of the same block before the rows render their badges.
  rememberFillOps(rows)
  useFillKinds()
  if (!rows.length) {
    if (!networkHasEs()) {
      return (
        <div className="px-4 py-6 text-sm text-muted">
          {t("This network has no public operation index. Blocks and accounts still load from the node.")}
        </div>
      )
    }
    return <Empty title="No operations" body="Nothing matched this view yet." />
  }
  const toggle = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  return (
    <TableScroll>
      <table className="w-full min-w-[820px] text-start text-sm" data-op-table="" data-grouped={groupByTx ? "" : undefined}>
        <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
          <tr>
            <th className="px-3 py-2.5 font-medium">{t("Txn")}</th>
            <th className="px-3 py-2.5 font-medium">{t("Type")}</th>
            <th className="px-3 py-2.5 font-medium">{t("Block")}</th>
            <th className="px-3 py-2.5 font-medium"><TimeHead /></th>
            <th className="px-3 py-2.5 font-medium" title={t("Fee-paying account; for virtual operations, the account the chain acted for")}>{t("From")}</th>
            <th className="px-3 py-2.5 font-medium">{t("Summary")}</th>
            <th className="px-3 py-2.5 font-medium">{t("Fee")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {groups.map((group) => {
            if (group.ops.length < 2) return <OpRow key={group.ops[0]!.key} op={group.ops[0]!} />
            const open = expanded.has(group.key)
            return (
              <OpGroupRows
                key={group.key}
                groupKey={group.key}
                ops={group.ops}
                open={open}
                onToggle={() => toggle(group.key)}
              />
            )
          })}
        </tbody>
      </table>
    </TableScroll>
  )
}

function BlockCell({ blockNum }: { blockNum: number }) {
  return blockNum ? (
    <Link to={`/block/${blockNum}`} className={linkClass}>
      {formatInt(blockNum)}
    </Link>
  ) : (
    <>—</>
  )
}

function OpRow({ op, sub = false }: { op: OpView; sub?: boolean }) {
  const { t } = useI18n()
  rememberFillOps([op])
  return (
    <tr key={op.key} className={cn("align-top hover:bg-row", sub && "bg-canvas/60")} data-op-sub={sub ? "" : undefined}>
      <td className={cn("px-3 py-3", sub && "ps-8")}>
        {sub && op.opId ? (
          <IdLink id={op.opId} to={opPath(op.opId, op.blockNum, op.nodeTx)} />
        ) : op.trxId ? (
          <TxLink id={op.trxId} to={txPath(op.trxId, { blockNum: op.blockNum, trxInBlock: op.trxInBlock }, op.nodeTx)} />
        ) : op.opId ? (
          <IdLink id={op.opId} to={opPath(op.opId, op.blockNum, op.nodeTx)} />
        ) : (
          <span className="text-muted">—</span>
        )}
      </td>
      <td className="px-3 py-3">
        <TypeBadge type={op.type} virtual={op.virtual} orderId={op.body.order_id} op={op} />
        {!sub && op.trxOpCount && op.trxOpCount > 1 ? (
          <div className="mt-1 text-xs text-muted">{t("{n} operations in this transaction", { n: op.trxOpCount })}</div>
        ) : null}
      </td>
      <td className="px-3 py-3">
        <BlockCell blockNum={op.blockNum} />
      </td>
      <td className="whitespace-nowrap px-3 py-3 text-muted">
        <TimeAgo time={op.time} />
      </td>
      <td className={cn(accountCellClass, "px-3 py-3")}>
        <AccountLink id={op.feePayer} />
      </td>
      <td className="min-w-[14rem] max-w-[22rem] break-words px-3 py-3 text-ink"><OpSummary op={op} /></td>
      <td className="min-w-[8.5rem] whitespace-nowrap px-3 py-3">
        <AmountView value={op.trxFee ?? op.fee} />
        {op.trxFee ? <div className="text-xs text-muted">{t("total")}</div> : null}
      </td>
    </tr>
  )
}

/** Collapsed summary row of one transaction plus, when expanded, one sub-row per operation. */
function OpGroupRows({ groupKey, ops, open, onToggle }: { groupKey: string; ops: OpView[]; open: boolean; onToggle: () => void }) {
  const { t } = useI18n()
  const head = ops[0]!
  // Collapsed row: lead with a signed operation when the transaction also produced virtual ones
  // (fills, remainder cancels), so the summary describes what the account actually did.
  const lead = ops.find((op) => !(op.virtual || isVirtualType(op.type))) ?? head
  const detailId = `txops-${groupKey.replace(/[^a-zA-Z0-9_-]/g, "_")}`
  rememberFillOps(ops)
  const types: { type: number; virtual: boolean; orderId?: unknown; count: number; op: OpView; kind: string }[] = []
  for (const op of ops) {
    const virtual = op.virtual || isVirtualType(op.type)
    const kind = fillKindOf(op) ?? ""
    const hit = types.find((item) => item.type === op.type && item.virtual === virtual && item.kind === kind)
    if (hit) hit.count += 1
    else types.push({ type: op.type, virtual, orderId: op.body.order_id, count: 1, op, kind })
  }
  const payers = [...new Set(ops.map((op) => op.feePayer).filter(Boolean))]
  const fee = sumGroupFees(ops)
  const assetFees = groupVirtualFees(ops)
  const label = open ? t("Hide the operations of this transaction") : t("Show the operations of this transaction")
  function onRowClick(event: MouseEvent<HTMLTableRowElement>) {
    const target = event.target as HTMLElement
    if (target.closest("a, button, input, select, [role=button]")) return
    if (window.getSelection()?.toString()) return
    onToggle()
  }
  return (
    <>
      <tr
        className={cn("cursor-pointer align-top hover:bg-row", open && "bg-row")}
        onClick={onRowClick}
        data-tx-group={groupKey}
        data-tx-group-count={ops.length}
        data-tx-group-open={open ? "" : undefined}
      >
        <td className="px-3 py-3">
          <div className="flex items-start gap-1">
            <button
              type="button"
              onClick={onToggle}
              aria-expanded={open}
              aria-controls={open ? detailId : undefined}
              aria-label={label}
              title={label}
              className="bx-tap -ms-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted hover:bg-chip hover:text-link"
              data-tx-group-toggle=""
            >
              <ChevronRight className={cn("h-4 w-4 transition-transform rtl:rotate-180", open && "rotate-90 rtl:rotate-90")} aria-hidden="true" />
            </button>
            {head.trxId ? (
              <TxLink id={head.trxId} to={txPath(head.trxId, { blockNum: head.blockNum, trxInBlock: head.trxInBlock }, head.nodeTx)} />
            ) : (
              <Link to={`/block/${head.blockNum}`} className={cn(linkClass, "font-mono text-xs")} dir="ltr">
                {head.blockNum}:{head.trxInBlock}
              </Link>
            )}
          </div>
        </td>
        <td className="px-3 py-3">
          <div className="flex max-w-[20rem] flex-wrap gap-1">
            {types.map((item) => (
              <span key={`${item.type}-${item.virtual}-${item.kind}`} className="inline-flex items-center gap-1">
                <TypeBadge type={item.type} virtual={item.virtual} orderId={item.orderId} op={item.op} />
                {item.count > 1 ? <span className="text-xs text-muted">×{item.count}</span> : null}
              </span>
            ))}
          </div>
          <div className="mt-1 text-xs text-muted">{t(ops.length === 1 ? "{n} op" : "{n} ops", { n: ops.length })}</div>
        </td>
        <td className="px-3 py-3">
          <BlockCell blockNum={head.blockNum} />
        </td>
        <td className="whitespace-nowrap px-3 py-3 text-muted">
          <TimeAgo time={head.time} />
        </td>
        <td className={cn(accountCellClass, "px-3 py-3")}>
          {payers.length ? (
            <div className="flex flex-col gap-0.5">
              {payers.slice(0, 2).map((id) => <AccountLink key={id} id={id} />)}
              {payers.length > 2 ? <span className="text-xs text-muted">+{payers.length - 2}</span> : null}
            </div>
          ) : (
            <span className="text-muted">—</span>
          )}
        </td>
        <td className="min-w-[14rem] max-w-[22rem] break-words px-3 py-3 text-ink">
          <OpSummary op={lead} />
          {ops.length > 1 ? <span className="ms-1 whitespace-nowrap text-xs text-muted">{" "}{t("+{n} more", { n: ops.length - 1 })}</span> : null}
        </td>
        <td className="min-w-[8.5rem] whitespace-nowrap px-3 py-3">
          {fee ? (
            <>
              <AmountView value={fee} />
              <div className="text-xs text-muted">{t("total")}</div>
            </>
          ) : assetFees.length ? null : (
            <span className="text-muted">—</span>
          )}
          {assetFees.map((item) => (
            <div key={item.asset_id} className="text-xs text-muted" data-asset-fee="">
              +<AmountView value={item} />
            </div>
          ))}
        </td>
      </tr>
      {open
        ? ops.map((op, index) => (
            <OpRow key={`${detailId}-${op.key}-${index}`} op={op} sub />
          ))
        : null}
    </>
  )
}

export function LineChart({
  points,
  unit = "operations",
  compact = false,
  idleCaption,
}: {
  points: { date: string; value: number }[]
  unit?: string
  compact?: boolean
  /** Text shown while nothing is hovered; defaults to the daily-close / operations caption. */
  idleCaption?: string
}) {
  const { t } = useI18n()
  useTimeMode()
  const gid = `area-${useId().replace(/:/g, "")}`
  const [hover, setHover] = useState<number | null>(null)
  if (!points.length) return <Empty title="No chart data" />
  const width = compact ? 360 : 760
  const height = compact ? 92 : 220
  const padL = compact ? 2 : 12
  const padR = compact ? 2 : 12
  const padT = compact ? 16 : 28
  const padB = compact ? 16 : 26
  const innerW = width - padL - padR
  const innerH = height - padT - padB
  const peak = Math.max(...points.map((point) => point.value))
  const max = peak > 0 ? peak : 1
  const coords = points.map((point, index) => {
    const x = padL + (index / Math.max(points.length - 1, 1)) * innerW
    const y = padT + innerH - (point.value / max) * innerH
    return { x, y }
  })
  const line = coords.map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(2)},${point.y.toFixed(2)}`).join(" ")
  const baseY = padT + innerH
  const area = `${line} L${coords[coords.length - 1]!.x.toFixed(2)},${baseY} L${coords[0]!.x.toFixed(2)},${baseY} Z`
  const labelEvery = Math.ceil(points.length / (compact ? 2 : 7))
  const caption =
    hover == null
      ? compact
        ? ""
        : idleCaption
          ? idleCaption
          : unit === "operations"
          ? t("Unique operations per day")
          : t("Daily close ({unit})", { unit })
      : t("{date}: {value} {unit}", {
          date: /^\d{4}-\d{2}-\d{2}/.test(points[hover]!.date) ? formatTime(`${points[hover]!.date.slice(0, 10)}T00:00:00Z`) : points[hover]!.date,
          value: unit === "operations" ? formatInt(points[hover]!.value) : points[hover]!.value.toLocaleString(localeTag(), { maximumFractionDigits: 8 }),
          unit: unit === "operations" ? t("operations") : unit,
        })

  function nearest(event: MouseEvent<SVGSVGElement>) {
    const x = svgPointerX(event.currentTarget, event.clientX, event.clientY, width)
    let best = 0
    let bestDist = Number.POSITIVE_INFINITY
    coords.forEach((point, index) => {
      const dist = Math.abs(point.x - x)
      if (dist < bestDist) {
        best = index
        bestDist = dist
      }
    })
    setHover(best)
  }

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={compact ? "h-full w-full" : "h-52 w-full"}
      role="img"
      aria-label={unit === "operations" ? t("BitShares operation history") : t("Daily close ({unit})", { unit })}
      onMouseMove={nearest}
      onMouseLeave={() => setHover(null)}
    >
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--color-link)" stopOpacity="0.28" />
          <stop offset="100%" stopColor="var(--color-link)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <text x={padL} y={compact ? 11 : 16} fontSize={compact ? 10 : 12} fill={hover == null ? "var(--color-muted)" : "var(--color-ink)"}>
        {caption}
      </text>
      <path d={area} fill={`url(#${gid})`} />
      <path d={line} fill="none" stroke="var(--color-link)" strokeWidth={compact ? 1.6 : 2} strokeLinejoin="round" strokeLinecap="round" />
      {hover != null ? (
        <circle cx={coords[hover]!.x} cy={coords[hover]!.y} r={compact ? 2.4 : 3.2} fill="var(--color-card)" stroke="var(--color-link)" strokeWidth="1.5" />
      ) : null}
      {points.map((point, index) =>
        compact ? (
          index === 0 || index === points.length - 1 ? (
            <text
              key={point.date}
              x={index === 0 ? padL : width - padR}
              y={height - 3}
              textAnchor={index === 0 ? "start" : "end"}
              fontSize="10"
              fill="var(--color-muted)"
            >
              {point.date.slice(5)}
            </text>
          ) : null
        ) : index % labelEvery === 0 ? (
          <text key={point.date} x={coords[index]!.x} y={height - 6} textAnchor="middle" fontSize="11" fill="var(--color-muted)">
            {point.date.slice(5)}
          </text>
        ) : null,
      )}
    </svg>
  )
}

export function HelpTip({ text }: { text: string }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null)
  const ref = useRef<HTMLButtonElement>(null)
  const label = t(text)

  const place = () => {
    const el = ref.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const center = rect.left + rect.width / 2
    const left = Math.min(Math.max(center, 12), Math.max(12, window.innerWidth - 12))
    setCoords({ top: rect.bottom + 6, left })
  }
  const show = () => {
    place()
    setOpen(true)
  }
  const hide = () => setOpen(false)

  useEffect(() => {
    if (!open) return
    const onDismiss = () => setOpen(false)
    window.addEventListener("scroll", onDismiss, true)
    window.addEventListener("resize", onDismiss)
    return () => {
      window.removeEventListener("scroll", onDismiss, true)
      window.removeEventListener("resize", onDismiss)
    }
  }, [open])

  return (
    <>
      <button
        ref={ref}
        type="button"
        aria-label={label}
        aria-expanded={open}
        title={label}
        className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-muted hover:text-link focus:outline-none focus-visible:ring-2 focus-visible:ring-link"
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        onClick={(event) => {
          event.preventDefault()
          event.stopPropagation()
          if (open) hide()
          else show()
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") hide()
        }}
      >
        <CircleHelp className="h-3.5 w-3.5" />
      </button>
      {open && coords
        ? createPortal(
            <span
              role="tooltip"
              style={{
                position: "fixed",
                top: coords.top,
                left: coords.left,
                transform: "translateX(-50%)",
                maxWidth: "min(18rem, calc(100vw - 16px))",
                zIndex: 60,
              }}
              className="pointer-events-none rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs font-normal leading-relaxed text-ink shadow-lg"
            >
              {label}
            </span>,
            document.body,
          )
        : null}
    </>
  )
}

export function KeyValue({ rows }: { rows: { label: string; value: ReactNode; hint?: string; badge?: ReactNode; valueClassName?: string }[] }) {
  const { t } = useI18n()
  return (
    <dl className="divide-y divide-line">
      {rows.map((row) => (
        <div key={row.label} className="grid gap-1 px-4 py-3 sm:grid-cols-[220px_1fr] sm:items-start sm:gap-4">
          <dt className="flex flex-wrap items-center gap-1.5 text-sm text-muted">
            <span>{t(row.label)}</span>
            {row.hint ? <HelpTip text={row.hint} /> : null}
            {row.badge}
          </dt>
          <dd className={cn("min-w-0 break-all text-sm text-ink", row.valueClassName)}>{row.value}</dd>
        </div>
      ))}
    </dl>
  )
}

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g

function isControlChar(char: string): boolean {
  const code = char.codePointAt(0) ?? 0
  return code <= 0x08 || code === 0x0b || code === 0x0c || (code >= 0x0e && code <= 0x1f)
}

function formatByteSize(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`
  const value = bytes < 1_000_000 ? bytes / 1000 : bytes / 1_000_000
  const unit = bytes < 1_000_000 ? "KB" : "MB"
  return `${value.toFixed(1).replace(/\.0$/, "")} ${unit}`
}

function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length % 2 !== 0) return null
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i++) {
    const n = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16)
    if (Number.isNaN(n)) return null
    out[i] = n
  }
  return out
}

function isPrintableAscii(byte: number): boolean {
  return byte === 0x09 || byte === 0x0a || byte === 0x0d || (byte >= 0x20 && byte <= 0x7e)
}

function utf8SequenceLength(lead: number): number {
  if ((lead & 0xe0) === 0xc0) return 2
  if ((lead & 0xf0) === 0xe0) return 3
  if ((lead & 0xf8) === 0xf0) return 4
  return 0
}

function printableUtf8Ratio(bytes: Uint8Array): number {
  const decoder = new TextDecoder("utf-8", { fatal: false })
  let printable = 0
  let i = 0
  while (i < bytes.length) {
    const lead = bytes[i]!
    if (isPrintableAscii(lead)) {
      printable += 1
      i += 1
      continue
    }
    const length = utf8SequenceLength(lead)
    if (!length || i + length > bytes.length) {
      i += 1
      continue
    }
    let valid = true
    for (let j = 1; j < length; j++) {
      if ((bytes[i + j]! & 0xc0) !== 0x80) {
        valid = false
        break
      }
    }
    if (!valid) {
      i += 1
      continue
    }
    const char = decoder.decode(bytes.subarray(i, i + length))
    if (char && char !== "\uFFFD" && !isControlChar(char)) printable += length
    i += length
  }
  return printable / bytes.length
}

function extractJsonValue(text: string): string | null {
  let i = 0
  while (i < text.length && text[i] !== "{" && text[i] !== "[") i += 1
  if (i >= text.length) return null
  const open = text[i]!
  const close = open === "{" ? "}" : "]"
  let depth = 0
  let inString = false
  let escape = false
  for (let j = i; j < text.length; j++) {
    const char = text[j]!
    if (inString) {
      if (escape) escape = false
      else if (char === "\\") escape = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') {
      inString = true
      continue
    }
    if (char === open) depth += 1
    else if (char === close) {
      depth -= 1
      if (depth === 0) return text.slice(i, j + 1)
    }
  }
  return null
}

function decodeUtf8View(hex: string): string | null {
  const bytes = hexToBytes(hex)
  if (!bytes?.length || printableUtf8Ratio(bytes) < 0.5) return null
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes)
  const cleaned = text.replace(CONTROL_CHARS, "·")
  const jsonStart = ["{", "["]
    .map((char) => text.indexOf(char))
    .filter((index) => index >= 0)
    .sort((a, b) => a - b)[0]
  if (jsonStart != null) {
    const extracted = extractJsonValue(text.slice(jsonStart))
    if (extracted) {
      try {
        const pretty = JSON.stringify(JSON.parse(extracted), null, 2)
        const prefix = cleaned.slice(0, jsonStart).replace(/·+/g, "\n").trim()
        const suffix = cleaned.slice(jsonStart + extracted.length).replace(/·+/g, "\n").trim()
        return [prefix, pretty, suffix].filter(Boolean).join("\n")
      } catch {
        // Fall through to the cleaned UTF-8 view.
      }
    }
  }
  return cleaned
}

function HexString({ value }: { value: string }) {
  const { t } = useI18n()
  const [expanded, setExpanded] = useState(false)
  const [utf8, setUtf8] = useState(false)
  const decoded = useMemo(() => decodeUtf8View(value), [value])
  const sizeLabel = value.length % 2 === 0 ? formatByteSize(value.length / 2) : t("{n} chars", { n: value.length })
  const preview = `"${value.slice(0, 10)}…${value.slice(-6)}"`
  const showingUtf8 = Boolean(utf8 && decoded)
  const display = showingUtf8 ? decoded! : value
  return (
    <span className="inline-flex min-w-0 max-w-full flex-col align-top">
      <span className="inline-flex min-w-0 flex-wrap items-center gap-1">
        <span className="text-emerald-700">{preview}</span>
        <span className="text-[11px] text-muted">{sizeLabel}</span>
        <CopyButton value={display} label={showingUtf8 ? t("Copy text") : t("Copy hex")} />
        <button
          type="button"
          className="rounded px-1.5 py-0.5 text-[11px] font-medium text-muted hover:bg-canvas hover:text-link"
          onClick={(event) => {
            event.preventDefault()
            event.stopPropagation()
            setExpanded((open) => !open)
          }}
        >
          {expanded ? t("Collapse") : t("Expand")}
        </button>
        {decoded ? (
          <button
            type="button"
            className="rounded px-1.5 py-0.5 text-[11px] font-medium text-muted hover:bg-canvas hover:text-link"
            onClick={(event) => {
              event.preventDefault()
              event.stopPropagation()
              setUtf8((on) => !on)
              if (!utf8) setExpanded(true)
            }}
          >
            {showingUtf8 ? t("Hex") : t("UTF-8")}
          </button>
        ) : null}
      </span>
      {expanded ? (
        <pre className="mt-1.5 max-h-96 overflow-auto rounded border border-line bg-canvas p-2 font-mono text-xs break-all whitespace-pre-wrap text-ink">{display}</pre>
      ) : null}
    </span>
  )
}

export function JsonTree({ value, depth = 0, plainKeys }: { value: unknown; depth?: number; plainKeys?: ReadonlySet<string> }) {
  const tree = <JsonTreeInner value={value} depth={depth} plainKeys={plainKeys} />
  if (depth === 0) return <div className="font-mono" dir="ltr">{tree}</div>
  return tree
}

function JsonTreeInner({ value, depth = 0, plainKeys, plain = false }: { value: unknown; depth?: number; plainKeys?: ReadonlySet<string>; plain?: boolean }) {
  if (value == null) return <span className="text-muted">null</span>
  if (typeof value === "string") {
    if (/^\d+\.\d+\.\d+$/.test(value)) return plain ? <span className="font-mono text-[13px]">{value}</span> : <IdLink id={value} />
    if (value.length > 24 && /^[0-9a-fA-F]+$/.test(value)) {
      return <HexString value={value} />
    }
    return <span className="text-emerald-700">"{value}"</span>
  }
  if (typeof value === "number" || typeof value === "bigint") return <span className="text-link">{String(value)}</span>
  if (typeof value === "boolean") return <span className="text-violet-700">{String(value)}</span>
  if (Array.isArray(value)) {
    if (!value.length) return <span>[]</span>
    return (
      <div className={depth ? "border-l border-line pl-3" : ""}>
        {value.map((item, index) => (
          <div key={index} className="py-0.5">
            <span className="text-muted">{index}: </span>
            <JsonTreeInner value={item} depth={depth + 1} plainKeys={plainKeys} plain={plain} />
          </div>
        ))}
      </div>
    )
  }
  if (typeof value === "object") {
    const entries = Object.entries(value)
    if (!entries.length) return <span>{"{}"}</span>
    return (
      <div className={depth ? "border-l border-line pl-3" : ""}>
        {entries.map(([key, item]) => (
          <div key={key} className="py-0.5">
            <span className="text-muted">{key}: </span>
            <JsonTreeInner value={item} depth={depth + 1} plainKeys={plainKeys} plain={Boolean(plainKeys?.has(key))} />
          </div>
        ))}
      </div>
    )
  }
  return <span>{String(value)}</span>
}
