import { assetOperationFeeRows } from "../components/AssetFees.tsx"
import { Link, useParams, useSearchParams } from "react-router-dom"
import { useMemo, type ReactNode } from "react"
import { RawDataViewer, RAW_TAB_PILL } from "../components/RawDataViewer.tsx"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/tabs.tsx"
import { useUrlState } from "../hooks/useUrlState.ts"
import { db } from "../lib/node.ts"
import type { OpView } from "../lib/ops.ts"
import { TimeDetail } from "../components/Now.tsx"
import { AccountLink, AmountView, Crumbs, ErrorBox, JsonTree, KeyValue, LoadingBlock, OpSummary, Panel, StatusBadge, TypeBadge } from "../components/widgets.tsx"
import { fetchDynamic } from "../lib/chain.ts"
import { feeRatePercent, formatInt } from "../lib/format.ts"
import { fetchOperation, OpLocationUnknown } from "../lib/history.ts"
import { txPath } from "../lib/txid.ts"
import { asAmount, asPositiveAmount, deletedObjectKeys, isZeroFeeVirtualOp } from "../lib/ops.ts"
import { linkClass } from "../lib/utils.ts"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { useI18n } from "../lib/i18n.tsx"
import { BLIND_FEE_HINT, BlindFeePayerValue, isBlindFeeOp } from "../components/BlindFeePayer.tsx"


/** op 74 credit_deal_expired: the parties, unpaid debt, seized collateral, offer and fee rate, as labeled rows. */
function creditDefaultRows(op: OpView) {
  if (op.type !== 74) return []
  const body = op.body
  const deal = typeof body.deal_id === "string" ? body.deal_id : ""
  const offer = typeof body.offer_id === "string" ? body.offer_id : ""
  const rows: { label: string; hint?: string; value: ReactNode }[] = []
  if (deal) {
    rows.push({
      label: "Credit deal",
      hint: "The credit deal was deleted by the chain when it expired, so it no longer exists as an object.",
      value: <span className="font-mono text-xs">{deal}</span>,
    })
  }
  if (offer) rows.push({ label: "Credit offer", value: <Link className={`${linkClass} font-mono text-xs`} to={`/credit-offer/${offer}`}>{offer}</Link> })
  if (typeof body.borrower === "string") rows.push({ label: "Borrower", value: <AccountLink id={body.borrower} /> })
  if (typeof body.offer_owner === "string") rows.push({ label: "Lender", hint: "Owner of the credit offer, who received the collateral.", value: <AccountLink id={body.offer_owner} /> })
  if (body.unpaid_amount) rows.push({ label: "Unpaid amount", value: <AmountView value={asAmount(body.unpaid_amount)} /> })
  if (body.collateral) rows.push({ label: "Collateral transferred to lender", value: <AmountView value={asAmount(body.collateral)} /> })
  if (body.fee_rate != null) rows.push({ label: "Fee rate", value: feeRatePercent(body.fee_rate as number) })
  return rows
}

function loanFeeRows(body: Record<string, unknown>) {
  const fundFee = asPositiveAmount(body.fund_fee)
  if (fundFee) {
    return [{ label: "Fund fee", hint: "The interest paid to the same-T fund when repaying this flash loan.", value: <AmountView value={fundFee} /> }]
  }
  const creditFee = asPositiveAmount(body.credit_fee)
  if (creditFee) {
    return [{ label: "Credit fee", hint: "The interest paid on this credit deal when repaying it.", value: <AmountView value={creditFee} /> }]
  }
  return []
}

const OP_TABS = ["overview", "raw"] as const

/** operation_history_object shape (1.11.x) built from the indexed operation, used when the node has no history record. */
function historyFromView(op: OpView) {
  return {
    id: op.opId || undefined,
    op: [op.type, op.body],
    result: op.result ? [op.result.which ?? 0, op.result.data ?? {}] : [0, {}],
    block_num: op.blockNum,
    trx_in_block: op.trxInBlock,
    op_in_trx: op.opInTrx,
    is_virtual: op.virtual,
  }
}

function OpRaw({ op }: { op: OpView }) {
  const { t } = useI18n()
  const historyId = op.opId && /^1\.11\.\d+$/.test(op.opId) ? op.opId : op.opNum ? `1.11.${op.opNum}` : ""
  const raw = useQuery(async () => {
    if (!historyId) return null
    const rows = await db<Array<Record<string, unknown> | null>>("get_objects", [[historyId]])
    return rows?.[0] ?? null
  }, [historyId])
  const fallback = useMemo(() => historyFromView(op), [op])
  if (raw.loading) return <LoadingBlock />
  const fromNode = Boolean(raw.data && typeof raw.data === "object")
  return (
    <Panel>
      {!fromNode ? (
        <p className="border-b border-line px-4 py-2 text-xs text-muted">{op.nodeTx
          ? t("The node has no history record for this operation (history may be disabled or pruned); showing the operation as read from the node.")
          : t("The node has no history record for this operation (history may be disabled or pruned); showing the operation as stored in the operation index.")}</p>
      ) : null}
      <RawDataViewer
        data={fromNode ? raw.data : fallback}
        filename={`op-${historyId || op.opNum || "unknown"}.json`}
        label={fromNode ? `get_objects ["${historyId}"]` : op.nodeTx ? t("Node") : t("Operation index")}
      />
    </Panel>
  )
}

export default function OpDetail() {
  const { id = "" } = useParams()
  const opId = decodeURIComponent(id)
  const [search] = useSearchParams()
  const blockHint = search.get("block")
  const [tab, setTab] = useUrlState<(typeof OP_TABS)[number]>("tab", "overview", OP_TABS)
  const { t } = useI18n()
  useTitle(opId)
  const query = useQuery(async () => {
    let ops
    try {
      ops = await fetchOperation(opId, { block: blockHint })
    } catch (error) {
      if (error instanceof OpLocationUnknown) {
        throw new Error(
          t("The operation index is not available, and the block of this operation is not known. Without the index, an operation can only be opened from a link that includes its block, such as the operation links in account history, recent operations or a block while the index is down."),
        )
      }
      throw error
    }
    const dgp = await fetchDynamic()
    if (!ops.length) throw new Error(t("Operation {id} was not found.", { id: opId }))
    return { op: ops[0]!, dgp }
  }, [opId, blockHint, t])
  const op = query.data?.op
  const irreversible = Boolean(op && query.data && op.blockNum <= query.data.dgp.last_irreversible_block_num)

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Transactions", to: "/txs?view=ops" }, { label: opId }]} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold text-ink">{t("Operation")}</h1>
        {op ? <TypeBadge type={op.type} virtual={op.virtual} orderId={op.body.order_id} op={op} /> : null}
        {op ? <StatusBadge irreversible={irreversible} confirming={!irreversible} /> : null}
      </div>
      {query.loading ? <LoadingBlock /> : null}
      {query.error ? <ErrorBox message={query.error} onRetry={query.reload} /> : null}
      {op ? (
        <Tabs value={tab} onValueChange={(next) => setTab(next as (typeof OP_TABS)[number])}>
          <TabsList className="mb-4 flex-wrap gap-1.5 px-0 py-1">
            <TabsTrigger value="overview" className={RAW_TAB_PILL}>{t("Overview")}</TabsTrigger>
            <TabsTrigger value="raw" className={RAW_TAB_PILL}>{t("Raw / JSON")}</TabsTrigger>
          </TabsList>
          <TabsContent value="raw" className="pt-0">
            <OpRaw op={op} />
          </TabsContent>
          <TabsContent value="overview" className="pt-0">
        <Panel>
          <KeyValue
            rows={[
              { label: "Operation id", value: <span className="font-mono text-xs">{op.opId || "—"}</span> },
              { label: "Summary", value: <OpSummary op={op} /> },
              {
                label: isZeroFeeVirtualOp(op) ? "Related account" : "Fee payer",
                hint: isBlindFeeOp(op) ? BLIND_FEE_HINT : undefined,
                value: <BlindFeePayerValue op={op} />,
              },
              { label: op.type === 4 ? "Market fee" : "Fee", value: <AmountView value={op.fee} /> },
              ...loanFeeRows(op.body),
              ...assetOperationFeeRows(op.type, op.body),
              ...creditDefaultRows(op),
              {
                label: "Block",
                value: <Link className={linkClass} to={`/block/${op.blockNum}`}>{formatInt(op.blockNum)}</Link>,
              },
              { label: "Time", value: <TimeDetail time={op.time} /> },
              {
                label: "Transaction",
                value: op.trxId ? <Link className={`${linkClass} font-mono text-xs`} to={txPath(op.trxId, { blockNum: op.blockNum, trxInBlock: op.trxInBlock }, op.nodeTx)}>{op.trxId}</Link> : t("Virtual operation"),
              },
            ]}
          />
          <div className="border-t border-line px-4 py-4 font-mono text-xs">
            <JsonTree value={op.body} plainKeys={deletedObjectKeys(op.type)} />
          </div>
        </Panel>
          </TabsContent>
        </Tabs>
      ) : null}
    </div>
  )
}
