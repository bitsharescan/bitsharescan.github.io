import { CopyLinkButton } from "../components/PageTools.tsx"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { useCallback, useEffect } from "react"
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom"
import { TimeDetail, useFormatTime } from "../components/Now.tsx"
import { BetaBadge, BlockActions } from "../components/BlockActions.tsx"
import {
  AccountLink,
  AmountView,
  CopyButton,
  Crumbs,
  ErrorBox,
  KeyValue,
  LoadingBlock,
  OpAction,
  OpTable,
  Panel,
  StatusBadge,
  TxLink,
  TypeBadge,
} from "../components/widgets.tsx"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/tabs.tsx"
import { RawDataViewer } from "../components/RawDataViewer.tsx"
import { db } from "../lib/node.ts"
import { blockFeeText, blockParticipants, fetchBlock, fetchDynamic, signedOpsForBlock, type BlockParticipant, type BlockRow } from "../lib/chain.ts"
import { formatInt, shortHash } from "../lib/format.ts"
import { fetchBlockOps } from "../lib/history.ts"
import { computeTxId, rememberTxLocation, txPath } from "../lib/txid.ts"
import { cn, linkClass } from "../lib/utils.ts"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { useI18n } from "../lib/i18n.tsx"
import { TableScroll } from "../components/ui/table-scroll.tsx"

const BLOCK_TABS = ["overview", "transactions", "virtuals", "participants", "raw"] as const
type BlockTab = (typeof BLOCK_TABS)[number]

const PILL =
  "rounded-lg border-0 px-3 py-1.5 text-sm font-medium text-muted hover:bg-line/50 hover:text-ink data-[state=active]:bg-link data-[state=active]:text-white data-[state=active]:hover:bg-link"

const PARTICIPANT_LIMIT = 100
const MEDAL_COLORS = ["#E4B22A", "#9AA3B2", "#C67B3A"] as const

function parseTab(value: string | null): BlockTab {
  return BLOCK_TABS.includes(value as BlockTab) ? (value as BlockTab) : "overview"
}

function blockHref(num: number, search: URLSearchParams) {
  const qs = search.toString()
  return qs ? `/block/${num}?${qs}` : `/block/${num}`
}

export default function BlockDetail() {
  const { num = "" } = useParams()
  const blockNum = Number(num)
  const [search, setSearch] = useSearchParams()
  const tab = parseTab(search.get("tab"))
  const { t } = useI18n()
  const formatTime = useFormatTime()
  useTitle(Number.isFinite(blockNum) ? t("Block {n}", { n: formatInt(blockNum) }) : t("Block"))
  const query = useQuery(async () => {
    if (!Number.isFinite(blockNum) || blockNum <= 0) throw new Error(t("That block number is not valid."))
    const [block, dgp] = await Promise.all([fetchBlock(blockNum), fetchDynamic()])
    if (!block) throw new Error(t("Block {n} was not found.", { n: formatInt(blockNum) }))
    const blockOps = await fetchBlockOps(blockNum, block.time, block).catch(() => ({ rows: [] as Awaited<ReturnType<typeof fetchBlockOps>>["rows"], source: "node" as const }))
    const esOps = blockOps.rows
    const grouped = await signedOpsForBlock(block, esOps)
    // Without the operation index the signed transactions have no id yet: compute each one from the node
    // (get_transaction_hex_without_sig + SHA-256) and remember where it sits so its detail page opens.
    let nodeTx = blockOps.source === "node"
    if (grouped.transactions.some((tx) => !tx.trxId)) {
      nodeTx = true
      await Promise.all(
        grouped.transactions.map(async (tx) => {
          if (tx.trxId) return
          const id = await computeTxId(block.transactions[tx.index])
          if (!id) return
          rememberTxLocation(id, { blockNum: block.num, trxInBlock: tx.index })
          tx.trxId = id
          for (const op of tx.ops) {
            op.trxId = id
            op.nodeTx = true
          }
        }),
      )
    }
    if (nodeTx) {
      for (const tx of grouped.transactions) for (const op of tx.ops) op.nodeTx = true
      for (const op of grouped.virtuals) op.nodeTx = true
    }
    const participants = await blockParticipants(grouped.transactions, block.feeCore)
    return { block, dgp, esOps, grouped, participants, nodeTx }
  }, [blockNum])

  const data = query.data
  const block = data?.block
  const dgp = data?.dgp
  const confirmations = block && dgp ? Math.max(0, dgp.head_block_number - block.num) : 0
  const irreversible = Boolean(block && dgp && block.num <= dgp.last_irreversible_block_num)
  const navigate = useNavigate()
  const hasPrev = Boolean(block && block.num > 1)
  const hasNext = Boolean(block && dgp && block.num < dgp.head_block_number)

  function setTab(next: string) {
    const copy = new URLSearchParams(search)
    if (next === "overview") copy.delete("tab")
    else copy.set("tab", next)
    setSearch(copy, { replace: true })
  }

  // Left / Right arrow keys step through blocks, like the buttons next to the height.
  useEffect(() => {
    if (!block) return
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      const target = event.target as HTMLElement | null
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return
      if (event.key === "ArrowLeft" && hasPrev) navigate(blockHref(block.num - 1, search))
      else if (event.key === "ArrowRight" && hasNext) navigate(blockHref(block.num + 1, search))
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [block, hasPrev, hasNext, navigate, search])

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Blocks", to: "/blocks" }, { label: block ? `#${formatInt(block.num)}` : "Block" }]} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold text-ink">{block ? `${t("Block")} #${formatInt(block.num)}` : t("Block")}</h1>
          <CopyLinkButton iconOnly />
        </div>
        {block ? <StatusBadge irreversible={irreversible} confirming={!irreversible} /> : null}
      </div>
      {query.loading ? <LoadingBlock lines={8} /> : null}
      {query.error ? <ErrorBox message={query.error} onRetry={query.reload} /> : null}
      {block && dgp ? (
        <Panel>
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList className="flex-wrap gap-1.5 border-b border-line px-3 py-3">
              {([
                ["overview", t("Overview")],
                ["transactions", t("Transactions")],
                ["virtuals", t("Virtual operations")],
                ["participants", t("Participants")],
                ["raw", t("Raw / JSON")],
              ] as const).map(([value, label]) => (
                <TabsTrigger key={value} value={value} className={PILL}>{label}</TabsTrigger>
              ))}
            </TabsList>
            <TabsContent value="overview" className="pt-0">
              <KeyValue
                rows={[
                  {
                    label: "Block height",
                    value: (
                      <span className="inline-flex items-center gap-2">
                        <span>{formatInt(block.num)}</span>
                        <BlockStep to={hasPrev ? blockHref(block.num - 1, search) : undefined} label={t("Previous block")} disabledLabel={t("Genesis")} dir="prev" />
                        <BlockStep to={hasNext ? blockHref(block.num + 1, search) : undefined} label={t("Next block")} disabledLabel={t("This is the latest block")} dir="next" />
                      </span>
                    ),
                  },
                  { label: "Timestamp", value: <TimeDetail time={block.time} /> },
                  { label: "Confirmations", value: `${formatInt(confirmations)} · ${t("Head block")} ${formatInt(dgp.head_block_number)}` },
                  {
                    label: "Witness",
                    value: (
                      <span className="inline-flex flex-wrap items-center gap-2">
                        <span>{block.witnessName}</span>
                        <Link to={`/object/${block.witness}`} className={`${linkClass} font-mono text-xs`}>{block.witness}</Link>
                      </span>
                    ),
                  },
                  {
                    label: "Previous block",
                    value: block.num > 1 ? <Link to={blockHref(block.num - 1, search)} className={linkClass}>#{formatInt(block.num - 1)}</Link> : t("Genesis"),
                  },
                  { label: "Previous id", value: <MonoCopy value={block.previous} /> },
                  { label: "Merkle root", value: <MonoCopy value={block.merkle} /> },
                  { label: "Witness signature", value: <MonoCopy value={block.signature} /> },
                  { label: "Transactions", value: formatInt(block.txCount) },
                  { label: "Total fees", value: blockFeeText(block), hint: t("Sum of the fees of every operation in the block. An operation paid in another asset counts the standard BTS fee for its type (marked ≈).") },
                  { label: data.nodeTx ? "Operations" : "Indexed operations", value: formatInt(data.esOps.length) },
                  {
                    label: "Transaction Actions",
                    hint: "Visual overview of operations in this block",
                    badge: <BetaBadge />,
                    valueClassName: "break-normal",
                    value: <BlockActions transactions={data.grouped.transactions} />,
                  },
                ]}
              />
            </TabsContent>
            <TabsContent value="transactions" className="pt-0">
              {data.grouped.transactions.length ? (
                <div className="divide-y divide-line">
                  {data.grouped.transactions.map((tx) => (
                    <article key={tx.index} className="px-4 py-4">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-sm">
                          <span className="text-muted">#{tx.index}</span>
                          <TxLink id={tx.trxId} to={txPath(tx.trxId, { blockNum: block.num, trxInBlock: tx.index }, data.nodeTx)} />
                        </div>
                        <span className="text-xs text-muted">{t("Expires {time}", { time: formatTime(tx.expiration) })}</span>
                      </div>
                      <ul className="space-y-2">
                        {tx.ops.map((op) => (
                          <li key={op.key} className="flex flex-wrap items-start justify-between gap-2 rounded-lg bg-canvas px-3 py-2">
                            <div className="min-w-0">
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
                  ))}
                </div>
              ) : (
                <p className="px-4 py-8 text-center text-sm text-muted">{t("This block has no signed transactions.")}</p>
              )}
            </TabsContent>
            <TabsContent value="virtuals" className="pt-0">
              {data.grouped.virtuals.length ? (
                <OpTable rows={data.grouped.virtuals} />
              ) : (
                <p className="px-4 py-8 text-center text-sm text-muted">{t("This block has no virtual operations.")}</p>
              )}
            </TabsContent>
            <TabsContent value="participants" className="pt-0">
              <ParticipantsTable rows={data.participants} />
            </TabsContent>
            <TabsContent value="raw" className="pt-0">
              <BlockRaw block={block} />
            </TabsContent>
          </Tabs>
        </Panel>
      ) : null}
    </div>
  )
}

function BlockStep({ to, label, disabledLabel, dir }: { to?: string; label: string; disabledLabel: string; dir: "prev" | "next" }) {
  const Icon = dir === "prev" ? ChevronLeft : ChevronRight
  const base = "inline-flex h-6 w-6 items-center justify-center rounded border border-line"
  if (!to) {
    return (
      <span className={cn(base, "cursor-not-allowed text-muted opacity-40")} title={disabledLabel} aria-label={disabledLabel} aria-disabled="true">
        <Icon className="h-4 w-4 rtl:rotate-180" />
      </span>
    )
  }
  return (
    <Link to={to} className={cn(base, "bg-card text-ink hover:border-link hover:text-link")} title={label} aria-label={label}>
      <Icon className="h-4 w-4 rtl:rotate-180" />
    </Link>
  )
}

function formatFeeShare(share: number): string {
  if (!Number.isFinite(share) || share <= 0) return "0%"
  const pct = share * 100
  if (pct > 0 && pct < 0.001) return "<0.001%"
  return `${pct.toFixed(3)}%`
}

function RankCell({ rank }: { rank: number }) {
  if (rank > 3) return <span className="font-mono tabular-nums text-muted">{formatInt(rank)}</span>
  const fill = MEDAL_COLORS[rank - 1]
  return (
    <span className="inline-flex items-center gap-2" title={`#${rank}`}>
      <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" aria-hidden>
        <path d="M7.5 3.25h3.2l.95 5.1-2.55 1.55L7.5 3.25zm9 0h-3.2l-.95 5.1 2.55 1.55 1.6-6.65z" fill={fill} />
        <circle cx="12" cy="15.25" r="6.1" fill={fill} />
        <circle cx="12" cy="15.25" r="4.15" fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth="1.15" />
      </svg>
      <span className="font-mono tabular-nums text-ink">{formatInt(rank)}</span>
    </span>
  )
}

function ParticipantsTable({ rows }: { rows: BlockParticipant[] }) {
  const { t } = useI18n()
  if (!rows.length) {
    return <p className="px-4 py-8 text-center text-sm text-muted">{t("This block has no participants.")}</p>
  }
  const shown = rows.slice(0, PARTICIPANT_LIMIT)
  const title = rows.length > PARTICIPANT_LIMIT
    ? t("Top {shown} participants (from a total of {n} participants)", { shown: formatInt(PARTICIPANT_LIMIT), n: formatInt(rows.length) })
    : t(rows.length === 1 ? "{n} participant" : "{n} participants", { n: formatInt(rows.length) })
  return (
    <div>
      <div className="flex flex-col gap-1 border-b border-line px-4 py-3">
        <h2 className="text-sm font-medium text-ink">{title}</h2>
        <p className="text-xs text-muted">{t("Fee-paying accounts of the signed transactions in this block. Virtual operations are not included. An operation paid in another asset counts the standard BTS fee for its type (marked ≈).")}</p>
      </div>
      <TableScroll>
        <table className="w-full min-w-[640px] text-start text-sm">
          <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
            <tr>
              <th className="px-4 py-2.5 font-medium">{t("Rank")}</th>
              <th className="px-4 py-2.5 font-medium">{t("Participants")}</th>
              <th className="px-4 py-2.5 text-end font-medium">{t("Txn Count")}</th>
              <th className="px-4 py-2.5 text-end font-medium">{t("% Fees")}</th>
              <th className="px-4 py-2.5 text-end font-medium">{t("Fee")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {shown.map((row, index) => (
              <tr key={row.account} className="hover:bg-row">
                <td className="px-4 py-3"><RankCell rank={index + 1} /></td>
                <td className="px-4 py-3"><AccountLink id={row.account} /></td>
                <td className="px-4 py-3 text-end font-mono tabular-nums">{formatInt(row.txCount)}</td>
                <td className="px-4 py-3 text-end font-mono tabular-nums">{formatFeeShare(row.feeShare)}</td>
                <td className="px-4 py-3 text-end font-mono tabular-nums">{blockFeeText(row)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
    </div>
  )
}

/** Raw get_block payload. Mounted only while the Raw / JSON tab is active, and fetched then. */
function BlockRaw({ block }: { block: BlockRow }) {
  const { t } = useI18n()
  const raw = useQuery(() => db<Record<string, unknown> | null>("get_block", [block.num]), [block.num])
  const fallback = useCallback(
    () => ({
      previous: block.previous,
      timestamp: block.time,
      witness: block.witness,
      transaction_merkle_root: block.merkle,
      witness_signature: block.signature,
      transactions: block.transactions,
    }),
    [block],
  )
  if (raw.loading) return <LoadingBlock />
  const value = raw.data ?? fallback()
  return (
    <>
      {raw.error || !raw.data ? (
        <p className="border-b border-line px-4 py-2 text-xs text-muted">{t("The node did not return the raw block; showing the block data already loaded on this page.")}</p>
      ) : null}
      <RawDataViewer data={value} filename={`block-${block.num}.json`} label="get_block" />
    </>
  )
}

function MonoCopy({ value }: { value: string }) {
  if (!value) return <>—</>
  return (
    <span className="inline-flex items-center gap-1 font-mono text-xs">
      <span title={value}>{shortHash(value, 18, 10)}</span>
      <CopyButton value={value} />
    </span>
  )
}
