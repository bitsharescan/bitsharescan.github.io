import { assetOperationFeeRows } from "../components/AssetFees.tsx"
import { CopyLinkButton } from "../components/PageTools.tsx"
import { RawDataViewer, RAW_TAB_PILL, type RawSource } from "../components/RawDataViewer.tsx"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/tabs.tsx"
import { useUrlState } from "../hooks/useUrlState.ts"
import { useParams, useSearchParams } from "react-router-dom"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { FormatTime, HoverLabel, TimeDetail } from "../components/Now.tsx"
import {
  AccountLink,
  AmountView,
  CopyButton,
  Crumbs,
  ErrorBox,
  JsonTree,
  KeyValue,
  LoadingBlock,
  OpAction,
  OpSummary,
  Panel,
  StatusBadge,
  TypeBadge,
} from "../components/widgets.tsx"
import { NoteButton, PrivateNote, WatchStar } from "../components/WatchControls.tsx"
import { TxNetFlow } from "../components/TxNetFlow.tsx"
import { BLIND_FEE_HINT, BlindFeePayerValue, isBlindFeeOp } from "../components/BlindFeePayer.tsx"
import { blockFeeText, feeTotalsForOps, fetchDynamic } from "../lib/chain.ts"
import { computeNetFlows, totalsToAmounts, type NetFlowResult } from "../lib/netflow.ts"
import { db } from "../lib/node.ts"
import { resolveTxSigners, type SignerRole, type TxSigners } from "../lib/signatures.ts"
import { formatInt, formatUsdParen, shortHash, toFloat } from "../lib/format.ts"
import { fetchTransaction, TxLocationUnknown } from "../lib/history.ts"
import { opPath } from "../lib/oploc.ts"
import { rawTransactionWithResults, transactionFeePayers } from "../lib/txDetails.ts"
import { asAmount, asPositiveAmount, deletedObjectKeys, isZeroFeeVirtualOp, type OpView } from "../lib/ops.ts"
import { peekAsset } from "../lib/directory.ts"
import { fetchBtsUsd, priceHint, type BtsUsd } from "../lib/usd.ts"
import { cn, linkClass } from "../lib/utils.ts"
import { Link } from "react-router-dom"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { useI18n } from "../lib/i18n.tsx"
import type { ReactNode } from "react"

const TRANSFER_OP = 0

type SignedTx = {
  ref_block_num?: number
  ref_block_prefix?: number
  expiration?: string
  operations?: unknown[]
  extensions?: unknown[]
  signatures?: string[]
  operation_results?: unknown[]
  [key: string]: unknown
}

const TX_TABS = ["overview", "flows", "ops", "raw"] as const

export default function TxDetail() {
  const { id = "" } = useParams()
  const trxId = decodeURIComponent(id).replace(/^0x/i, "").toLowerCase()
  const { t, lang } = useI18n()
  const shortId = shortHash(trxId, 8, 4)
  const [tab, setTab] = useUrlState<(typeof TX_TABS)[number]>("tab", "overview", TX_TABS)
  useTitle(`${t("Transaction")} ${shortId}`)
  const [search] = useSearchParams()
  const blockHint = search.get("block")
  const trxHint = search.get("trx")
  const query = useQuery(async () => {
    let lookup
    try {
      lookup = await fetchTransaction(trxId, { block: blockHint, trx: trxHint })
    } catch (error) {
      if (error instanceof TxLocationUnknown) {
        throw new Error(
          t("The operation index is not available, and the block of this transaction is not known. Without the index, a transaction can only be opened from a link that includes its block, such as the transaction links in account history or recent transactions while the index is down."),
        )
      }
      throw error
    }
    const ops = lookup.rows
    if (!ops.length) throw new Error(t("No transaction with that id was found in the operation index."))
    const dgp = await fetchDynamic()
    const first = ops[0]!
    let signed: SignedTx | null = (lookup.signed as SignedTx | null | undefined) ?? null
    if (!signed && !first.virtual) {
      try {
        signed = await db("get_transaction", [first.blockNum, first.trxInBlock])
      } catch {
        signed = null
      }
    }
    const [fees, quote] = await Promise.all([
      feeTotalsForOps(ops),
      fetchBtsUsd().catch((): BtsUsd => ({ price: null, source: "", anchor: null })),
    ])
    return { ops, dgp, signed, first, fees, quote }
  }, [trxId, blockHint, trxHint])

  const data = query.data
  const first = data?.first
  const irreversible = Boolean(first && data && first.blockNum <= data.dgp.last_irreversible_block_num)
  const confirmations = first && data ? Math.max(0, data.dgp.head_block_number - first.blockNum) : 0
  const allTransfers = Boolean(data?.ops.length && data.ops.every((op) => op.type === TRANSFER_OP && !op.virtual))
  const multiOp = (data?.ops.length ?? 0) > 1
  const btsUsd = data?.quote.price ?? null
  // Full raw transaction as the node returned it (ref_block_num, ref_block_prefix, expiration, operations,
  // extensions, signatures, operation_results). Falls back to the indexed operations when the node cannot
  // return the transaction (e.g. a pruned node or a virtual-only transaction).
  const rawTx = useMemo(() => {
    if (!data) return null
    if (data.signed) return rawTransactionWithResults(data.signed, data.ops)
    return {
      transaction_id: trxId,
      block_num: data.first.blockNum,
      trx_in_block: data.first.trxInBlock,
      operations: data.ops.map((op) => [op.type, op.body]),
      operation_ids: data.ops.map((op) => op.opId).filter(Boolean),
    }
  }, [data, trxId])
  const signed = data?.signed ?? null
  const loadHex = useCallback(async () => {
    if (!signed) return null
    // operation_results is node metadata, not part of the transaction serialization.
    const { signatures: _signatures, operation_results: _results, ...unsigned } = signed
    return db<string>("get_transaction_hex_without_sig", [unsigned])
  }, [signed])
  const rawSource: RawSource | undefined = data
    ? signed
      ? {
          load: loadHex,
          title: t("Unsigned transaction hex"),
          note: t("get_transaction_hex_without_sig returns the canonical serialization of the transaction without its signatures. This is the byte string that is signed, and the transaction id is the first 20 bytes of its SHA-256 hash."),
          extra: (
            <div>
              <h3 className="mb-1 text-sm font-medium text-ink">{t("Signatures")} <span className="text-xs font-normal text-muted">({signed.signatures?.length ?? 0})</span></h3>
              {signed.signatures?.length ? (
                <ul className="space-y-1">
                  {signed.signatures.map((sig, index) => (
                    <li key={sig} className="flex items-start gap-1 font-mono text-xs">
                      <span className="text-muted">{index}:</span>
                      <span className="min-w-0 break-all">{sig}</span>
                      <CopyButton value={sig} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-muted">{t("No signatures")}</p>
              )}
            </div>
          ),
        }
      : { unavailable: t("The raw transaction is not available from the node, so its serialized hex cannot be requested.") }
    : undefined
  // Net fund changes are computed once here: the count feeds the "Fund changes" tab badge and the result is
  // handed to TxNetFlow, so the flows tab does not recompute it.
  const netFlow = useMemo(() => (data ? computeNetFlows(data.ops) : null), [data])
  const feePayers = useMemo(() => (data ? transactionFeePayers(data.ops) : []), [data])
  // Preserve the original single-payer view, unless the first indexed operation was an unpaid virtual operation.
  const singleFeeOp = first && feePayers.length === 1 && feePayers[0]!.account !== first.feePayer ? feePayers[0]!.first : first
  const showFlows = Boolean(
    data && netFlow && !(allTransfers && data.ops.length === 1) && netFlow.accounts.length > 0,
  )
  // "Fund changes" already names the flash-loan fund operations elsewhere (translated as pool fund changes),
  // so the tab uses its own key for Chinese and the plain English label otherwise.
  const flowsLabel = lang === "zh" || lang === "zh-TW" ? t("Transaction fund changes") : "Fund changes"
  // A link to ?tab=flows on a transaction without fund changes falls back to Overview.
  const activeTab = tab === "flows" && !showFlows ? "overview" : tab
  const [actionView, setActionView] = useState<"all" | "net">("all")
  const usdHint = data
    ? [t("Estimate at the current BTS price"), priceHint(data.quote, t) || data.quote.source].filter(Boolean).join(" · ")
    : t("Estimate at the current BTS price")

  // The "Transaction Action" row. Transfer transactions show it in its own card above the overview card,
  // like Etherscan's action summary; every other transaction keeps it in the middle section, under the fee payer.
  const actionRow = data ? (
    <div
      className={`grid gap-1 px-4 py-3 sm:grid-cols-[220px_1fr] sm:items-start sm:gap-4${allTransfers ? "" : " border-t border-line"}`}
      data-tx-actions-inline=""
      data-tx-actions-placement={allTransfers ? "above" : "middle"}
    >
      <div className="flex flex-wrap items-center gap-1.5 text-sm text-muted sm:pt-0.5">
        <span>{t("Transaction Action")}</span>
        <span className="rounded-full border border-line bg-chip px-2 py-0.5 text-xs font-medium text-ink" data-op-count="">{data.ops.length}</span>
      </div>
      <div className="min-w-0">
        {showFlows && netFlow ? (
          <div className="mb-2 inline-flex max-w-full flex-wrap items-center gap-0.5 rounded-lg border border-line bg-canvas p-0.5" role="group" aria-label={t("Transaction Action")} data-tx-action-toggle="">
            <ActionToggle active={actionView === "all"} onClick={() => setActionView("all")} data-action-view="all">
              {t("All Actions")}
            </ActionToggle>
            <ActionToggle active={actionView === "net"} onClick={() => setActionView("net")} data-action-view="net">
              {t("Net Fund Changes")}
            </ActionToggle>
          </div>
        ) : null}
        {showFlows && netFlow && actionView === "net" ? (
          <div data-tx-net-inline="">
            <OpScrollBox label={t("Net Fund Changes")}>
              <NetChangeList result={netFlow} />
            </OpScrollBox>
            <button
              type="button"
              onClick={() => setTab("flows")}
              className="mt-1.5 text-xs font-medium text-link hover:underline"
              data-tx-net-full=""
            >
              {t("View full fund changes")} →
            </button>
          </div>
        ) : multiOp ? (
          <OpScrollBox label={t("Transaction Action")}>
            <ActionList ops={data.ops} allTransfers={allTransfers} btsUsd={btsUsd} usdHint={usdHint} boxed />
          </OpScrollBox>
        ) : (
          <div
            className={allTransfers ? "min-w-0" : "min-w-0 rounded-lg border border-line bg-card"}
            data-tx-action-single=""
          >
            <ActionList ops={data.ops} allTransfers={allTransfers} btsUsd={btsUsd} usdHint={usdHint} boxed={!allTransfers} flush={allTransfers} />
          </div>
        )}
      </div>
    </div>
  ) : null

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Transactions", to: "/txs" }, { label: shortId }]} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold text-ink" title={trxId}>
          {t("Transaction")} <span className="font-mono text-xl font-medium text-muted">{shortId}</span>
        </h1>
        <CopyLinkButton iconOnly />
        {first ? <StatusBadge irreversible={irreversible} confirming={!irreversible} virtual={first.virtual && !first.trxId} /> : null}
        <WatchStar kind="tx" id={trxId} label={trxId} />
        <NoteButton kind="tx" id={trxId} />
      </div>
      <PrivateNote kind="tx" id={trxId} />
      {query.loading ? <LoadingBlock lines={8} /> : null}
      {query.error ? <ErrorBox message={query.error} onRetry={query.reload} /> : null}
      {data && first ? (
        <Tabs value={activeTab} onValueChange={(next) => setTab(next as (typeof TX_TABS)[number])}>
          <TabsList className="mb-4 flex-wrap gap-1.5 px-0 py-1">
            <TabsTrigger value="overview" className={RAW_TAB_PILL}>{t("Overview")}</TabsTrigger>
            {showFlows && netFlow ? (
              <TabsTrigger value="flows" className={`${RAW_TAB_PILL} group`} data-tx-tab="flows">
                <span className="inline-flex items-center gap-1.5">
                  {flowsLabel}
                  <TabCount n={netFlow.accounts.length} />
                </span>
              </TabsTrigger>
            ) : null}
            <TabsTrigger value="ops" className={`${RAW_TAB_PILL} group`} data-tx-tab="ops">
              <span className="inline-flex items-center gap-1.5">
                {t("Operations")}
                <TabCount n={data.ops.length} />
              </span>
            </TabsTrigger>
            <TabsTrigger value="raw" className={RAW_TAB_PILL}>{t("Raw / JSON")}</TabsTrigger>
          </TabsList>
          <TabsContent value="raw" className="pt-0">
            <Panel>
              <RawDataViewer
                data={rawTx}
                filename={`tx-${trxId}.json`}
                label={signed ? "get_transaction" : undefined}
                raw={rawSource}
              />
              {signed && rawTx !== signed ? (
                <p className="border-t border-line px-4 py-2 text-xs text-muted" data-raw-results-note="">
                  {t("operation_results were filled in from the operation index because the node did not return them.")}
                </p>
              ) : null}
            </Panel>
          </TabsContent>
          <TabsContent value="overview" className="pt-0">
          {/* Transfer transactions lead with what moved, in a separate card above the overview card. */}
          {allTransfers ? (
            <Panel className="mb-1">
              <div data-tx-section="transfer-action">{actionRow}</div>
            </Panel>
          ) : null}
          <Panel className="mb-4">
            {/* Section 1: transaction identity and inclusion. */}
            <div data-tx-section="identity">
              <KeyValue
                rows={[
                  {
                    label: "Transaction id",
                    hint: "The unique hash that identifies this transaction on the BitShares blockchain.",
                    value: (
                      <span className="inline-flex items-center gap-1 break-all font-mono text-xs">
                        {trxId} <CopyButton value={trxId} />
                      </span>
                    ),
                  },
                  {
                    label: "Block",
                    hint: "The block that includes this transaction. Click to open the block.",
                    value: (
                      <span className="inline-flex flex-wrap items-center gap-2">
                        <Link to={`/block/${first.blockNum}`} className={linkClass}>
                          {formatInt(first.blockNum)}
                        </Link>
                        {/* Etherscan-style muted pill: the confirmation count sits right after the block number. */}
                        <HoverLabel text={t("How many blocks have been produced after this transaction\u2019s block. More confirmations make it harder to reverse; once past the last irreversible block it is final.")}>
                          <span
                            className="inline-flex items-center whitespace-nowrap rounded-md border border-line bg-chip px-2 py-0.5 text-xs font-medium text-ink"
                            data-tx-confirmations=""
                          >
                            {t("{n} Block Confirmations", { n: formatInt(confirmations) })}
                          </span>
                        </HoverLabel>
                      </span>
                    ),
                  },
                  { label: "Timestamp", hint: "The date and time when the block containing this transaction was produced.", value: <TimeDetail time={first.time} /> },
                  { label: "Operations", hint: "The number of operations bundled in this transaction. A BitShares transaction can carry several operations that all succeed or fail together.", value: data.ops.length },
                ]}
              />
            </div>
            {/* Section 2: who paid and, except for transfers (shown at the top), what the transaction did. */}
            <div className="border-t border-line" data-tx-section="actions">
              <KeyValue
                rows={[
                  feePayers.length > 1
                    ? {
                        label: "Fee payers",
                        hint: "Each account that paid network fees in this transaction. The number in parentheses is how many operations that account paid for.",
                        value: <FeePayers key={trxId} payers={feePayers} ops={data!.ops} />,
                      }
                    : { label: "Fee payer", hint: isBlindFeeOp(singleFeeOp ?? first) ? BLIND_FEE_HINT : "The account that paid the fee for this transaction.", value: <BlindFeePayerValue op={singleFeeOp ?? first} /> },
                ]}
              />
              {allTransfers ? null : actionRow}
            </div>
            {/* Section 3: value, fees and signatures, anchoring the bottom of the card. */}
            <div className="border-t border-line" data-tx-section="fees">
              <KeyValue
                rows={[
                  ...(allTransfers && data.ops.length === 1
                    ? [
                        {
                          label: "Amount transferred",
                          hint: "The amount moved by this transfer.",
                          valueClassName: "break-normal",
                          value: <AmountView value={asAmount(data.ops[0]!.body.amount)} usd={btsUsd} usdHint={usdHint} />,
                        },
                      ]
                    : []),
                  {
                    label: "Total fees",
                    hint: "Sum of the fees of every operation in the transaction. An operation paid in another asset counts the standard BTS fee for its type (marked ≈).",
                    valueClassName: "break-normal",
                    value: (
                      <span className="inline-flex flex-wrap items-baseline gap-x-1.5 gap-y-1">
                        <span>
                          {blockFeeText(data.fees)}
                          {allTransfers && !data.fees.feeConverted && btsUsd != null && btsUsd > 0 ? (
                            <FeeUsd amount={toFloat(data.fees.feeCore, peekAsset("1.3.0")?.precision ?? 5)} usd={btsUsd} hint={usdHint} />
                          ) : null}
                        </span>
                        {data.fees.paid.some((fee) => fee.asset_id !== "1.3.0") ? (
                          <span className="text-muted">
                            ({data.fees.paid.map((fee, index) => (
                              <span key={fee.asset_id}>
                                {index ? ", " : null}
                                <AmountView value={fee} />
                              </span>
                            ))})
                          </span>
                        ) : null}
                      </span>
                    ),
                  },
                  {
                    label: "Signatures",
                    hint: "Public keys are recovered cryptographically from the transaction and its signatures, so they always identify the key that signed. Account names are matched against the current on-chain authorities; if an account rotated its key later, it may not match.",
                    value: data.signed?.signatures?.length ? <SignaturesValue trxId={trxId} signed={data.signed} /> : "—",
                  },
                ]}
              />
            </div>
          </Panel>
          <MoreDetails
            rows={[
              { label: "Position in block", hint: "The index of this transaction within its block (the first transaction is 0).", value: first.trxInBlock },
              {
                label: "Expiration",
                hint: "The time after which this transaction is no longer valid if it has not been included in a block.",
                value: data.signed?.expiration ? <FormatTime time={data.signed.expiration} /> : "—",
              },
              ...(data.signed?.ref_block_num != null
                ? [{ label: "Ref block num", hint: "The lower 16 bits of the reference block number used to anchor this transaction (TaPoS).", value: formatInt(data.signed.ref_block_num) }]
                : []),
              ...(data.signed?.ref_block_prefix != null
                ? [{ label: "Ref block prefix", hint: "A prefix of the reference block id used to anchor this transaction (TaPoS).", value: <span className="font-mono text-xs">{data.signed.ref_block_prefix}</span> }]
                : []),
              ...(data.signed
                ? [
                    {
                      label: "Extensions",
                      hint: "Optional extension fields of the transaction.",
                      value: data.signed.extensions?.length ? (
                        <div className="font-mono text-xs"><JsonTree value={data.signed.extensions} /></div>
                      ) : (
                        <span className="text-muted">{t("None")}</span>
                      ),
                    },
                  ]
                : []),
            ]}
          />
          <p className="mb-4 flex items-start gap-1.5 px-1 text-xs text-muted" data-tx-info-note="">
            <span aria-hidden="true" className="mt-px inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border border-line text-[9px] font-semibold leading-none">i</span>
            <span>{t("A transaction is a cryptographically signed instruction that changes the state of the BitShares blockchain.")}</span>
          </p>
          </TabsContent>
          {showFlows && netFlow ? (
            <TabsContent value="flows" className="pt-0">
              <TxNetFlow ops={data.ops} result={netFlow} />
            </TabsContent>
          ) : null}
          <TabsContent value="ops" className="pt-0">
            <OperationList key={trxId} ops={data.ops} allTransfers={allTransfers} btsUsd={btsUsd} usdHint={usdHint} />
          </TabsContent>
        </Tabs>
      ) : null}
    </div>
  )
}


const FEE_PAYERS_SHOWN = 8

function FeePayers({ payers, ops }: { payers: ReturnType<typeof transactionFeePayers>; ops: OpView[] }) {
  const { t } = useI18n()
  const [expanded, setExpanded] = useState(false)
  const visible = expanded ? payers : payers.slice(0, FEE_PAYERS_SHOWN)
  return (
    <div className="min-w-0 break-normal" data-tx-fee-payers="">
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
        {visible.map((payer, index) => (
          <span key={payer.account} className="inline-flex min-w-0 max-w-full items-center" data-tx-fee-payer={payer.account}>
            <AccountLink id={payer.account} className="min-w-0 break-all" />
            <span className="ms-1 text-muted tabular-nums">({formatInt(payer.count)})</span>
            {index < visible.length - 1 ? <span className="text-muted">,</span> : null}
          </span>
        ))}
      </div>
      {payers.length > FEE_PAYERS_SHOWN ? (
        <button type="button" className={cn("mt-1 text-xs", linkClass)} aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>
          {expanded ? t("Show less") : t("Show all {n}", { n: formatInt(payers.length) })}
        </button>
      ) : null}
      {ops.some((op) => isBlindFeeOp(op)) ? <p className="mt-1 text-xs text-muted">{t(BLIND_FEE_HINT)}</p> : null}
    </div>
  )
}

const ROLE_CLASS: Record<SignerRole, string> = {
  owner: "bg-red-50 text-red-700",
  active: "bg-chip text-link",
  memo: "bg-canvas text-muted",
}

/**
 * Each signature with the public key recovered from it in the browser and the accounts that currently use that key.
 * The raw signatures show immediately; the recovered keys and accounts fill in asynchronously.
 */
function SignaturesValue({ trxId, signed }: { trxId: string; signed: SignedTx }) {
  const { t } = useI18n()
  const [result, setResult] = useState<{ key: string; signers: TxSigners | null } | null>(null)
  const signatures = signed.signatures ?? []
  const cacheKey = trxId + ":" + signatures.join(",")
  useEffect(() => {
    let alive = true
    resolveTxSigners(trxId, signed)
      .then((signers) => {
        if (alive) setResult({ key: cacheKey, signers })
      })
      .catch(() => {
        if (alive) setResult({ key: cacheKey, signers: null })
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheKey])
  const done = result?.key === cacheKey
  const signers = done ? result.signers : null
  const multi = signatures.length > 1
  return (
    <ul className="space-y-2" data-tx-signers="">
      {signatures.map((sig, index) => {
        const row = signers?.signatures[index]
        return (
          <li
            key={`${index}:${sig}`}
            className={multi ? "rounded-lg border border-line px-3 py-2" : ""}
            data-tx-signer={index + 1}
          >
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {multi ? <span className="text-xs font-medium text-muted">#{index + 1}</span> : null}
              {row?.publicKey ? (
                row.accounts.length ? (
                  row.accounts.map((account) => (
                    <span key={account.id} className="inline-flex flex-wrap items-center gap-1" data-signer-account={account.name}>
                      <AccountLink id={account.id} />
                      {account.roles.filter((role) => role === "owner" || role === "active").map((role) => (
                        <span key={role} className={`rounded px-1.5 py-0.5 text-[11px] leading-none ${ROLE_CLASS[role]}`} data-signer-role={role}>
                          {role}
                        </span>
                      ))}
                    </span>
                  ))
                ) : signers?.accountsLookedUp ? (
                  <span className="text-xs text-muted" data-signer-nomatch="">
                    {t("No current account (key may have been rotated)")}
                  </span>
                ) : (
                  <span className="text-xs text-muted">{t("Account lookup unavailable on this node")}</span>
                )
              ) : done ? (
                <span className="text-xs text-muted">{t("Could not recover the public key from this signature")}</span>
              ) : (
                <span className="text-xs text-muted">{t("Recovering signer\u2026")}</span>
              )}
            </div>
            {row?.publicKey ? (
              <div className="mt-0.5 flex min-w-0 items-center gap-1 text-xs">
                <span className="text-muted">{t("Public key")}</span>
                <Link
                  to={`/key/${encodeURIComponent(row.publicKey)}`}
                  className={`${linkClass} min-w-0 break-all font-mono`}
                  title={t("Look up accounts that use this public key")}
                  data-signer-key=""
                >
                  {row.publicKey}
                </Link>
                <CopyButton value={row.publicKey} />
              </div>
            ) : null}
            <details className="mt-0.5 text-xs">
              <summary className="inline-flex cursor-pointer items-center gap-1 text-muted hover:text-link">
                <span>
                  {t("Signature")} <span className="font-mono">{shortHash(sig, 10, 6)}</span>
                </span>
                <CopyButton value={sig} />
              </summary>
              <div className="mt-1 flex items-start gap-1 font-mono">
                <span className="min-w-0 break-all">{sig}</span>
                <CopyButton value={sig} />
              </div>
            </details>
          </li>
        )
      })}
      {signers && signers.signatures.some((row) => row.accounts.some((account) => account.roles.includes("memo"))) ? (
        <li className="text-xs text-muted" data-signer-memo-note="">
          {t("Some listed accounts also use a signing key as their memo key. Memo keys do not authorize transactions.")}
        </li>
      ) : null}
      {signers && signers.signatures.some((row) => row.publicKey) ? (
        <li className="text-xs text-muted" data-signer-note="">
          {t("Account names reflect the current on-chain key bindings and may differ if a key was changed later.")}
        </li>
      ) : null}
    </ul>
  )
}


/** Etherscan-style small pill toggle ("All Transfers" | "Net Transfers") above the action list. */
function ActionToggle({
  active,
  onClick,
  children,
  ...rest
}: {
  active: boolean
  onClick: () => void
  children: ReactNode
  "data-action-view"?: string
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
        active ? "bg-card text-ink shadow-[0_1px_2px_rgba(16,24,40,0.08)] ring-1 ring-line" : "text-muted hover:text-link"
      }`}
      {...rest}
    >
      {children}
    </button>
  )
}

/** Compact per-account net change list shown inside the Overview action box. */
function NetChangeList({ result }: { result: NetFlowResult }) {
  return (
    <ul className="divide-y divide-line" data-tx-net-list="">
      {result.accounts.map((row) => {
        const amounts = totalsToAmounts(row.net)
        return (
          <li key={row.account} className="flex flex-wrap items-start gap-x-3 gap-y-1 px-3 py-2 text-sm">
            <span className="min-w-0 shrink-0">
              <AccountLink id={row.account} />
            </span>
            <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-0.5" dir="ltr">
              {amounts.length ? (
                amounts.map((amount) => {
                  const value = BigInt(String(amount.amount))
                  return (
                    <span key={amount.asset_id} className={value > 0n ? "text-success" : value < 0n ? "text-danger" : ""}>
                      {value > 0n ? "+" : null}
                      <AmountView value={amount} />
                    </span>
                  )
                })
              ) : (
                <span className="text-muted">0</span>
              )}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

/** Etherscan-style "More Details" card: one clickable header row, technical fields when expanded. */
function MoreDetails({ rows }: { rows: { label: string; value: ReactNode; hint?: string }[] }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  return (
    <Panel className="mb-4">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="grid w-full cursor-pointer gap-1 px-4 py-3 text-start hover:bg-canvas/60 sm:grid-cols-[220px_1fr] sm:items-center sm:gap-4"
        data-tx-more-toggle=""
      >
        <span className="text-sm text-muted">{t("More Details:")}</span>
        <span className="text-sm font-medium text-link">{open ? t("- Click to show less") : t("+ Click to show more")}</span>
      </button>
      {open ? (
        <div className="border-t border-line" data-tx-more-details="">
          <KeyValue rows={rows} />
        </div>
      ) : null}
    </Panel>
  )
}

const TAB_COUNT_PILL =
  "rounded-full border border-line bg-chip px-1.5 py-0.5 text-[11px] font-medium leading-none text-ink group-data-[state=active]:border-white/40 group-data-[state=active]:bg-white/20 group-data-[state=active]:text-white"

/** Small count badge inside a tab pill. */
function TabCount({ n }: { n: number }) {
  return (
    <span className={TAB_COUNT_PILL} data-tab-count="">
      {formatInt(n)}
    </span>
  )
}

/** The "Transaction Action" rows shown inside the main transaction card. */
function ActionList({
  ops,
  allTransfers,
  btsUsd,
  usdHint,
  boxed = false,
  flush = false,
}: {
  ops: OpView[]
  allTransfers: boolean
  btsUsd: number | null
  usdHint: string
  boxed?: boolean
  /** Drop the row padding so the action lines up with the overview values when it sits in its own card. */
  flush?: boolean
}) {
  return (
    <ul className="divide-y divide-line">
      {ops.map((op, index) => (
        <li
          key={op.key}
          className={`flex flex-wrap items-start gap-x-3 gap-y-1 text-sm ${flush ? "py-0.5" : boxed ? "px-3 py-2.5" : "px-4 py-3"}`}
        >
          <TypeBadge type={op.type} virtual={op.virtual} orderId={op.body.order_id} op={op} />
          <span className="min-w-0 flex-1 break-words">
            {allTransfers ? <OpAction op={op} btsUsd={btsUsd} usdHint={usdHint} /> : <OpAction op={op} compact />}
          </span>
          {ops.length > 1 ? <span className="text-xs text-muted">#{index}</span> : null}
        </li>
      ))}
    </ul>
  )
}

const OPS_PAGE = 50

/**
 * Operation detail cards of the Operations tab. Transactions can bundle hundreds of operations, so only the
 * first 50 are rendered at first; "Show more" adds 50 at a time and "Show all" renders the rest at once.
 */
function OperationList({
  ops,
  allTransfers,
  btsUsd,
  usdHint,
}: {
  ops: OpView[]
  allTransfers: boolean
  btsUsd: number | null
  usdHint: string
}) {
  const { t } = useI18n()
  const [shown, setShown] = useState(OPS_PAGE)
  const visible = ops.length > OPS_PAGE ? ops.slice(0, shown) : ops
  const remaining = ops.length - visible.length
  return (
    <div>
      {ops.length > 1 ? (
        <div className="mb-3 flex items-center gap-2 text-sm font-medium text-ink">
          {t("Operations")}
          <span className="rounded-full border border-line bg-chip px-2 py-0.5 text-xs font-medium text-ink">{formatInt(ops.length)}</span>
        </div>
      ) : null}
      <div className="space-y-4" data-op-details="">
        {visible.map((op, index) => (
          <OperationPanel key={op.key} op={op} index={index} allTransfers={allTransfers} btsUsd={btsUsd} usdHint={usdHint} />
        ))}
      </div>
      {remaining > 0 ? (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2" data-ops-more="">
          <span className="text-xs text-muted">
            {t("Showing {shown} of {total}", { shown: formatInt(visible.length), total: formatInt(ops.length) })}
          </span>
          <button
            type="button"
            onClick={() => setShown((n) => Math.min(ops.length, n + OPS_PAGE))}
            className="rounded-lg border border-line bg-card px-3 py-1.5 text-sm font-medium text-link hover:bg-line/40"
          >
            {t("Show more")}
          </button>
          {remaining > OPS_PAGE ? (
            <button
              type="button"
              onClick={() => setShown(ops.length)}
              className="rounded-lg border border-line bg-card px-3 py-1.5 text-sm font-medium text-link hover:bg-line/40"
            >
              {t("Show all {n}", { n: formatInt(ops.length) })}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/**
 * Etherscan keeps a long list of token transfers inside the transaction details card, in a column that
 * scrolls once it passes 300px, with a "Scroll for more" hint under it. Used for transactions with several operations.
 */
function OpScrollBox({ children, label }: { children: ReactNode; label: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState(false)
  const { t } = useI18n()
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => setMore(el.scrollHeight - el.clientHeight - el.scrollTop > 4)
    update()
    el.addEventListener("scroll", update, { passive: true })
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null
    observer?.observe(el)
    return () => {
      el.removeEventListener("scroll", update)
      observer?.disconnect()
    }
  }, [])
  return (
    <div className="min-w-0">
      <div
        ref={ref}
        role="region"
        aria-label={label}
        tabIndex={0}
        data-op-scroll=""
        className="max-h-[300px] overflow-y-auto overscroll-contain rounded-lg border border-line bg-card focus:outline-none focus-visible:ring-2 focus-visible:ring-link/40"
      >
        {children}
      </div>
      {more ? (
        <p className="mt-1.5 flex items-center gap-1 text-xs text-muted" data-scroll-more="">
          <span aria-hidden="true">⌄</span> {t("Scroll for more")}
        </p>
      ) : null}
    </div>
  )
}

function OperationPanel({
  op,
  index,
  allTransfers,
  btsUsd,
  usdHint,
}: {
  op: OpView
  index: number
  allTransfers: boolean
  btsUsd: number | null
  usdHint: string
}) {
  const { t } = useI18n()
  return (
    <Panel
                title={
                  <span className="inline-flex items-center gap-2">
                    {t("Operation {n}", { n: index })}
                    <TypeBadge type={op.type} virtual={op.virtual} orderId={op.body.order_id} op={op} />
                  </span>
                }
                extra={op.opId ? <Link to={opPath(op.opId, op.blockNum, op.nodeTx)} className={linkClass}>{op.opId}</Link> : null}
              >
                <KeyValue
                  rows={[
                    { label: "Summary", hint: "A human-readable summary of what this operation does.", value: <OpSummary op={op} detailed /> },
                    { label: isZeroFeeVirtualOp(op) ? "Related account" : "Fee payer", hint: isBlindFeeOp(op) ? BLIND_FEE_HINT : isZeroFeeVirtualOp(op) ? "The account this virtual operation is recorded for. Virtual operations with no fee have no fee payer." : "The account charged the fee for this operation.", value: <BlindFeePayerValue op={op} /> },
                    {
                      label: op.type === 4 ? "Market fee" : "Fee",
                      hint: op.type === 4 ? "The market fee taken from the amount received by this fill." : "The fee charged for this operation.",
                      value: (
                        <AmountView
                          value={op.fee}
                          usd={allTransfers ? btsUsd : null}
                          usdHint={usdHint}
                          minUsd={0.01}
                        />
                      ),
                    },
                    ...loanFeeRows(op.body),
                    ...assetOperationFeeRows(op.type, op.body),
                  ]}
                />
                <details className="border-t border-line px-4 py-3 text-sm">
                  <summary className="cursor-pointer font-medium text-link">{t("Decoded operation")}</summary>
                  <div className="mt-3 font-mono text-xs">
                    <JsonTree value={op.body} plainKeys={deletedObjectKeys(op.type)} />
                  </div>
                </details>
              </Panel>
  )
}

function loanFeeRows(body: Record<string, unknown>) {
  const fundFee = asPositiveAmount(body.fund_fee)
  if (fundFee) {
    return [
      {
        label: "Fund fee",
        hint: "The interest paid to the same-T fund when repaying this flash loan.",
        value: <AmountView value={fundFee} />,
      },
    ]
  }
  const creditFee = asPositiveAmount(body.credit_fee)
  if (creditFee) {
    return [
      {
        label: "Credit fee",
        hint: "The interest paid on this credit deal when repaying it.",
        value: <AmountView value={creditFee} />,
      },
    ]
  }
  return []
}

function FeeUsd({ amount, usd, hint }: { amount: number; usd: number; hint: string }) {
  const { t } = useI18n()
  const value = amount * usd
  if (!Number.isFinite(value) || Math.abs(value) < 0.01) return null
  return (
    <HoverLabel text={hint || t("Estimate at the current BTS price")}>
      <span className="ms-1 text-muted" data-usd-estimate="">
        {formatUsdParen(value)}
      </span>
    </HoverLabel>
  )
}
