import { ChevronRight } from "lucide-react"
import { Fragment, useId, useState, useSyncExternalStore, type MouseEvent } from "react"
import { useFormatTime } from "./Now.tsx"
import { Pagination, useLocalPaging } from "./Pagination.tsx"
import { TableScroll } from "./ui/table-scroll.tsx"
import { AccountLink, AmountView, AssetLink, DirArrow, IdLink, OpAction, TxLink, TypeBadge } from "./widgets.tsx"
import { blockTxAmounts, blockTxFees, blockTxTargets } from "../lib/blockTransactions.ts"
import { formatInt, shortHash } from "../lib/format.ts"
import { useI18n } from "../lib/i18n.tsx"
import { asAmount, type OpView } from "../lib/ops.ts"
import { txPath } from "../lib/txid.ts"
import { cn } from "../lib/utils.ts"

export type BlockTransaction = { trxId: string; index: number; expiration: string; signatures: string[]; ops: OpView[] }

const DESKTOP = "(min-width: 1024px)"
function subscribeDesktop(callback: () => void) {
  const media = window.matchMedia(DESKTOP)
  media.addEventListener("change", callback)
  return () => media.removeEventListener("change", callback)
}
function desktopSnapshot() {
  return window.matchMedia(DESKTOP).matches
}

const CONTROL =
  "inline-flex items-center justify-center rounded-md border border-line bg-card px-2.5 py-1 text-xs font-medium text-ink hover:border-link hover:text-link disabled:pointer-events-none disabled:opacity-40"
const TH = "whitespace-nowrap px-2 py-2.5 font-medium"
const TD = "px-2 py-2.5 align-middle"

export function BlockTransactions({ transactions, blockNum, nodeTx }: { transactions: BlockTransaction[]; blockNum: number; nodeTx: boolean }) {
  const { t } = useI18n()
  const formatTime = useFormatTime()
  const desktop = useSyncExternalStore(subscribeDesktop, desktopSnapshot, () => true)
  const paging = useLocalPaging(25)
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set())
  const uid = useId()
  const lastPage = Math.max(1, Math.ceil(transactions.length / paging.pageSize))
  const page = Math.min(paging.page, lastPage)
  const visible = transactions.slice((page - 1) * paging.pageSize, page * paging.pageSize)
  const allOpen = visible.length > 0 && visible.every((tx) => expanded.has(tx.index))
  const anyOpen = visible.some((tx) => expanded.has(tx.index))

  function toggle(index: number) {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(index)) next.delete(index)
      else next.add(index)
      return next
    })
  }

  return (
    <div data-block-transactions="">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2.5 sm:px-4">
        <span className="text-xs text-muted">
          {t("{n} transactions · {m} operations", {
            n: formatInt(transactions.length),
            m: formatInt(transactions.reduce((sum, tx) => sum + tx.ops.length, 0)),
          })}
        </span>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={CONTROL} disabled={allOpen} onClick={() => setExpanded(new Set(visible.map((tx) => tx.index)))} data-block-expand-all="">
            {t("Expand all")}
          </button>
          <button type="button" className={CONTROL} disabled={!anyOpen} onClick={() => setExpanded(new Set())} data-block-collapse-all="">
            {t("Collapse all")}
          </button>
        </div>
      </div>
      {desktop ? (
        <TableScroll>
          <table className="w-full text-start text-[13px]">
            <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
              <tr>
                <th scope="col" className={TH}>#</th>
                <th scope="col" className={TH}>{t("Transaction id")}</th>
                <th scope="col" className={TH}>{t("Type")}</th>
                <th scope="col" className={TH}>{t("From")}</th>
                <th scope="col" className={TH}>{t("To / counterparty")}</th>
                <th scope="col" className={TH}>{t("Amount")}</th>
                <th scope="col" className={TH}>{t("Fee")}</th>
                <th scope="col" className={cn(TH, "text-end")}>{t("Operations")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {visible.map((tx) => {
                const row = renderRow(tx)
                return (
                  <Fragment key={tx.index}>
                    <tr
                      className={cn("cursor-pointer hover:bg-row", row.open && "bg-row")}
                      onClick={row.onClick}
                      data-block-tx={tx.index}
                    >
                      <td className={cn(TD, "whitespace-nowrap text-muted")}>{row.index}</td>
                      <td className={cn(TD, "whitespace-nowrap")}>{row.link}</td>
                      <td className={TD}>{row.type}</td>
                      <td className={cn(TD, accountWidth)}>{row.from}</td>
                      <td className={cn(TD, accountWidth)}>
                        <span className="inline-flex max-w-full items-center gap-1.5">
                          {row.hasTarget ? <DirArrow className="text-muted" /> : null}
                          {row.to}
                        </span>
                      </td>
                      <td className={cn(TD, "text-ink")}>{row.amount}</td>
                      <td className={cn(TD, "text-ink")}>{row.fee}</td>
                      <td className={cn(TD, "text-end tabular-nums text-muted")}>{formatInt(tx.ops.length)}</td>
                    </tr>
                    {row.open ? (
                      <tr data-block-tx-details={tx.index}>
                        <td colSpan={8} className="bg-card p-0">
                          <div id={row.detailId}>{row.details}</div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </TableScroll>
      ) : (
        <ul className="divide-y divide-line">
          {visible.map((tx) => {
            const row = renderRow(tx)
            return (
              <li key={tx.index} className="min-w-0">
                <div
                  className={cn("cursor-pointer space-y-2 px-3 py-3 text-sm hover:bg-row", row.open && "bg-row")}
                  onClick={row.onClick}
                  data-block-tx={tx.index}
                >
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="text-xs text-muted">{row.index}</span>
                      {row.link}
                    </div>
                    {row.type}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 ps-8">
                    <span className="inline-flex min-w-0 max-w-full items-center gap-1">
                      <span className="text-xs text-muted">{t("From")}</span>
                      {row.from}
                    </span>
                    {row.hasTarget ? (
                      <span className="inline-flex min-w-0 max-w-full items-center gap-1">
                        <DirArrow className="text-muted" />
                        <span className="text-xs text-muted">{t("To")}</span>
                        {row.to}
                      </span>
                    ) : null}
                  </div>
                  <dl className="flex flex-wrap items-start gap-x-4 gap-y-1 ps-8 text-xs">
                    {row.hasAmount ? (
                      <div className="flex min-w-0 max-w-full flex-wrap items-baseline gap-1">
                        <dt className="text-muted">{t("Amount")}</dt>
                        <dd className="min-w-0 text-ink">{row.amount}</dd>
                      </div>
                    ) : null}
                    <div className="flex min-w-0 max-w-full flex-wrap items-baseline gap-1">
                      <dt className="text-muted">{t("Fee")}</dt>
                      <dd className="min-w-0 text-ink">{row.fee}</dd>
                    </div>
                    <div className="flex items-baseline gap-1">
                      <dt className="text-muted">{t("Operations")}</dt>
                      <dd className="tabular-nums text-ink">{formatInt(tx.ops.length)}</dd>
                    </div>
                  </dl>
                </div>
                {row.open ? <div id={row.detailId} data-block-tx-details={tx.index}>{row.details}</div> : null}
              </li>
            )
          })}
        </ul>
      )}
      {transactions.length > 25 || paging.pageSize < 25 ? (
        <Pagination
          page={page}
          pageSize={paging.pageSize}
          onPageChange={(next) => {
            paging.setPage(next)
            setExpanded(new Set())
          }}
          onPageSizeChange={(size) => {
            paging.setPageSize(size)
            setExpanded(new Set())
          }}
          total={transactions.length}
          unit={t("transactions")}
        />
      ) : null}
    </div>
  )

  function renderRow(tx: BlockTransaction) {
    const open = expanded.has(tx.index)
    const main = tx.ops[0]
    const detailId = `${uid}-block-${blockNum}-tx-${tx.index}`
    const href = txPath(tx.trxId, { blockNum, trxInBlock: tx.index }, nodeTx)
    const targets = blockTxTargets(main)
    const amounts = blockTxAmounts(main)
    const receive = main?.type === 1 ? asAmount(main.body.min_to_receive) : null
    const fees = blockTxFees(tx.ops)
    const payers = [...new Set(tx.ops.map((op) => op.feePayer).filter(Boolean))]
    const label = `${open ? t("Hide the operations of this transaction") : t("Show the operations of this transaction")} #${tx.index}`

    function onClick(event: MouseEvent<HTMLElement>) {
      const target = event.target
      if (!(target instanceof Element) || !event.currentTarget.contains(target)) return
      if (target.closest("a, button, input, select, textarea, [role=button]")) return
      if (window.getSelection()?.toString()) return
      toggle(tx.index)
    }

    const index = (
      <span className="inline-flex items-center gap-1">
        <button
          type="button"
          onClick={() => toggle(tx.index)}
          aria-expanded={open}
          aria-controls={open ? detailId : undefined}
          aria-label={label}
          title={label}
          className="inline-flex h-7 w-6 shrink-0 items-center justify-center rounded text-muted hover:bg-chip hover:text-link focus-visible:outline-2 focus-visible:outline-link"
          data-block-tx-toggle=""
        >
          <ChevronRight className={cn("h-4 w-4 transition-transform rtl:rotate-180", open && "rotate-90 rtl:rotate-90")} aria-hidden="true" />
        </button>
        <span className="tabular-nums">{desktop ? tx.index : `#${tx.index}`}</span>
      </span>
    )

    const type = main ? (
      <span className="inline-flex max-w-full flex-wrap items-center gap-1">
        <TypeBadge type={main.type} orderId={main.body.order_id} op={main} />
        {tx.ops.length > 1 ? (
          <span className="whitespace-nowrap text-xs text-muted" title={t("{n} operations in this transaction", { n: tx.ops.length })} dir="ltr">
            +{tx.ops.length - 1}
          </span>
        ) : null}
      </span>
    ) : <span className="text-muted">—</span>

    const from = (
      <span className="inline-flex min-w-0 max-w-full items-center gap-1">
        <AccountLink id={main?.feePayer || payers[0]} className="max-w-[9rem]" />
        {payers.length > 1 ? <span className="text-xs text-muted">+{payers.length - 1}</span> : null}
      </span>
    )

    const to = targets.length ? (
      <span className="inline-flex min-w-0 max-w-full flex-wrap items-center gap-1 [overflow-wrap:anywhere]">
        {targets.map((target, i) => (
          <Fragment key={`${target.kind}-${target.id}-${i}`}>
            {i > 0 ? <span className="text-muted">/</span> : null}
            {target.kind === "asset" ? (
              <AssetLink id={target.id} />
            ) : target.kind === "name" ? (
              <AccountLink id={target.id} className="max-w-[9rem]" />
            ) : target.id.startsWith("1.2.") ? (
              <AccountLink id={target.id} className="max-w-[9rem]" />
            ) : (
              <IdLink id={target.id} />
            )}
          </Fragment>
        ))}
      </span>
    ) : <span className="text-muted">—</span>

    const details = (
      <article className="px-3 py-4 sm:px-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm">
            <span className="text-muted">#{tx.index}</span>
            <TxLink id={tx.trxId} to={href} />
          </div>
          <span className="text-xs text-muted">{t("Expires {time}", { time: formatTime(tx.expiration) })}</span>
        </div>
        <ul className="space-y-2">
          {tx.ops.map((op) => (
            <li key={op.key} className="flex flex-wrap items-start justify-between gap-2 rounded-lg bg-canvas px-3 py-2">
              <div className="min-w-0 [overflow-wrap:anywhere]">
                <TypeBadge type={op.type} orderId={op.body.order_id} op={op} />
                <p className="mt-1 text-sm"><OpAction op={op} /></p>
                <p className="text-xs text-muted">
                  {t("From")} <AccountLink id={op.feePayer} />
                </p>
              </div>
              <div className="text-sm"><AmountView value={op.fee} /></div>
            </li>
          ))}
        </ul>
        {tx.signatures.length ? (
          <p className="mt-2 truncate font-mono text-xs text-muted" title={tx.signatures.join("\n")}>
            {t("Signature")} {shortHash(tx.signatures[0] ?? "", 16, 10)}
          </p>
        ) : null}
      </article>
    )

    return {
      open,
      detailId,
      onClick,
      index,
      link: <TxLink id={tx.trxId} to={href} />,
      type,
      from,
      to,
      hasTarget: targets.length > 0,
      hasAmount: amounts.length > 0,
      amount: amounts.length ? (
        <span className="flex flex-col items-start gap-0.5">
          {amounts.map((value, i) => (
            <span key={i} className="inline-flex flex-wrap items-center gap-1">
              <AmountView value={value} />
              {main?.type === 1 && receive ? (
                <>
                  <DirArrow className="text-muted" />
                  <AssetLink id={receive.asset_id} />
                </>
              ) : null}
            </span>
          ))}
        </span>
      ) : <span className="text-muted">—</span>,
      fee: fees.length ? (
        <span className="flex flex-col items-start gap-0.5">
          {fees.map((value) => <AmountView key={value.asset_id} value={value} />)}
        </span>
      ) : <span className="text-muted">—</span>,
      details,
    }
  }
}

const accountWidth = "max-w-[11rem]"
