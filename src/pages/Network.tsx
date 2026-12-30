import { Crumbs, ErrorBox, KeyValue, LoadingBlock, Panel } from "../components/widgets.tsx"
import { fetchDynamic, fetchGlobal } from "../lib/chain.ts"
import type { ReactNode } from "react"
import { FormatTime } from "../components/Now.tsx"
import { asBig, formatDuration, formatInt, formatRaw, percentFromScale } from "../lib/format.ts"
import { opLabel } from "../lib/ops.ts"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { translate, useI18n } from "../lib/i18n.tsx"
import { ChainParameterHistory } from "../components/ChangeHistory.tsx"
import { chainPropertyRows, useChainProperties } from "../components/ChainIdentity.tsx"
import { UnclaimedBalances } from "../components/UnclaimedBalances.tsx"
import { currentNetwork, coreSymbol, withCoreSymbol } from "../lib/network.ts"
import { TableScroll } from "../components/ui/table-scroll.tsx"

const CORE_KEYS = new Set(["witness_pay_per_block", "worker_budget_per_day", "cashback_vesting_threshold", "fee_liquidation_threshold"])
const TIME_KEYS = new Set([
  "block_interval",
  "maintenance_interval",
  "maintenance_skip_slots",
  "committee_proposal_review_period",
  "maximum_time_until_expiration",
  "maximum_proposal_lifetime",
  "cashback_vesting_period_seconds",
])
const PERCENT_KEYS = new Set(["reserve_percent_of_fee", "network_percent_of_fee", "lifetime_referrer_percent_of_fee"])

export default function Network() {
  const { t } = useI18n()
  useTitle("Network")
  const query = useQuery(async () => {
    const [global, dynamic] = await Promise.all([fetchGlobal(), fetchDynamic()])
    return { global, dynamic }
  }, [])
  const chainProps = useChainProperties()
  const params = query.data?.global.parameters
  const fees = params?.current_fees

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Network" }]} />
      <h1 className="mb-1 text-2xl font-semibold">{t("Chain parameters")}</h1>
      <p className="mb-4 text-sm text-muted">{t("Global properties, the live fee schedule, and the current maintenance window.")}</p>
      {query.loading ? <LoadingBlock /> : null}
      {query.error ? <ErrorBox message={query.error} onRetry={query.reload} /> : null}
      {params && query.data ? (
        <div className="space-y-4">
          <Panel title="Chain">
            <KeyValue
              rows={[
                { label: "Head block", value: formatInt(query.data.dynamic.head_block_number) },
                { label: "Head time", value: <FormatTime time={query.data.dynamic.time} /> },
                { label: "Last irreversible", value: formatInt(query.data.dynamic.last_irreversible_block_num) },
                { label: "Next maintenance", value: <FormatTime time={query.data.dynamic.next_maintenance_time} /> },
                { label: "Active witnesses", value: query.data.global.active_witnesses.length },
                { label: "Active committee", value: query.data.global.active_committee_members.length },
                { label: "Witness budget left", value: `${formatRaw(query.data.dynamic.witness_budget ?? 0, 5)} ${coreSymbol()}` },
                { label: "Last budget time", hint: "When the chain last refilled the witness and worker budgets from the reserve (once per maintenance interval).", value: timeOrDash(query.data.dynamic.last_budget_time) },
                { label: "Last vote tally time", hint: "When votes were last counted at maintenance.", value: timeOrDash(query.data.dynamic.last_vote_tally_time) },
                { label: "Accounts registered this interval", value: formatInt(query.data.dynamic.accounts_registered_this_interval ?? 0) },
                { label: "Recently missed blocks", hint: "The chain's running count of recently missed blocks; it rises on a miss and falls as blocks are produced.", value: formatInt(query.data.dynamic.recently_missed_count ?? 0) },
                { label: "Current absolute slot", hint: "Slots since genesis, counting slots with and without a block.", value: formatInt(query.data.dynamic.current_aslot ?? 0) },
                { label: "Recent slots filled", hint: "How many of the last 128 block slots produced a block.", value: slotsFilled(query.data.dynamic.recent_slots_filled) },
                { label: "Total PoB", hint: withCoreSymbol(translate("Chain-wide total of BTS in proof-of-burn (permanent lock) tickets.")), value: `${formatRaw(query.data.dynamic.total_pob ?? 0, 5)} ${coreSymbol()}` },
                { label: "Total inactive", hint: withCoreSymbol(translate("Chain-wide total of inactive BTS in voting tickets (total_inactive).")), value: `${formatRaw(query.data.dynamic.total_inactive ?? 0, 5)} ${coreSymbol()}` },
              ]}
            />
          </Panel>
          <Panel title="Chain identity">
            {chainProps.error ? <div className="p-4"><ErrorBox message={chainProps.error} onRetry={chainProps.reload} /></div> : null}
            <KeyValue rows={chainPropertyRows(chainProps.data)} />
          </Panel>
          <Panel title="Parameters">
            <KeyValue rows={Object.entries(params).filter(([key]) => key !== "current_fees" && key !== "extensions").map(([key, value]) => ({
              label: key.replaceAll("_", " "),
              value: formatParam(key, value),
            }))} />
          </Panel>
          {extensionRows(params.extensions).length ? (
            <Panel title="Parameter extensions">
              <KeyValue rows={extensionRows(params.extensions)} />
            </Panel>
          ) : null}
          <Panel title="Parameter change history">
            <ChainParameterHistory />
          </Panel>
          {currentNetwork() === "mainnet" ? (
            <Panel title="Unclaimed balances">
              <UnclaimedBalances />
            </Panel>
          ) : null}
          <Panel title={t("Fee schedule · scale {scale}", { scale: String(fees?.scale ?? "—") })}>
            <TableScroll>
              <table className="w-full min-w-[760px] text-start text-sm">
                <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
                  <tr>
                    <th data-index-column="" className="w-px px-4 py-2.5 text-start font-medium whitespace-nowrap">{t("Op")}</th>
                    <th className="px-4 py-2.5 text-start font-medium">{t("Operation")}</th>
                    <th className="px-4 py-2.5 text-start font-medium">{t("Component")}</th>
                    <th className="px-4 py-2.5 text-end font-medium whitespace-nowrap">{t("Amount")}</th>
                    <th className="px-4 py-2.5 text-end font-medium whitespace-nowrap">{t("Lifetime member")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {(fees?.parameters ?? []).flatMap(([index, fields]) => {
                    const scale = Number(fees?.scale ?? 10000)
                    const networkPercent = Number(params.network_percent_of_fee ?? 0)
                    const entries = Object.entries(fields)
                    return entries.map(([field, amount], offset) => (
                      <tr key={`${index}-${field}`}>
                        {offset === 0 ? (
                          <>
                            <td rowSpan={entries.length} className="w-px px-4 py-2.5 align-top text-start whitespace-nowrap text-muted"><span className="font-mono text-xs tabular-nums">{index}</span></td>
                            <td rowSpan={entries.length} className="px-4 py-2.5 align-top text-start">{opLabel(index)}</td>
                          </>
                        ) : null}
                        <td className="px-4 py-2.5 text-start text-muted">{field.replaceAll("_", " ")}</td>
                        <td className="px-4 py-2.5 text-end whitespace-nowrap"><span className="font-mono tabular-nums">{formatFee(amount, scale)}</span></td>
                        <td className="px-4 py-2.5 text-end whitespace-nowrap"><span className="font-mono tabular-nums">{formatLtmFee(amount, scale, networkPercent, index)}</span></td>
                      </tr>
                    ))
                  })}
                </tbody>
              </table>
            </TableScroll>
            <p className="border-t border-line px-4 py-3 text-xs text-muted">
              {t("Lifetime member fees are the residual after cashback of {pct}. Asset creation (op 10) also keeps 50% in the new asset's fee pool.", { pct: percentFromScale(Number(params.network_percent_of_fee ?? 0)) })}
            </p>
          </Panel>
        </div>
      ) : null}
    </div>
  )
}

function formatParam(key: string, value: unknown): string {
  if (typeof value === "number" && TIME_KEYS.has(key) && key !== "maintenance_skip_slots") return formatDuration(value)
  if (typeof value === "number" && PERCENT_KEYS.has(key)) return percentFromScale(value)
  if ((typeof value === "number" || typeof value === "string") && CORE_KEYS.has(key)) return `${formatRaw(value, 5)} ${coreSymbol()}`
  if (typeof value === "number" || typeof value === "string" || typeof value === "boolean") return String(value)
  return JSON.stringify(value)
}

function scaledFee(amount: unknown, scale: number): bigint | null {
  if (typeof amount === "number" || (typeof amount === "string" && /^-?\d+$/.test(amount))) {
    return (asBig(amount) * asBig(scale)) / 10000n
  }
  return null
}

function formatFee(amount: unknown, scale: number): string {
  const scaled = scaledFee(amount, scale)
  return scaled == null ? JSON.stringify(amount) : `${formatRaw(scaled, 5)} ${coreSymbol()}`
}

/** Residual after lifetime-member cashback, matching bitshares-ui Fees.jsx. */
function formatLtmFee(amount: unknown, scale: number, networkPercent: number, opId: number): string {
  const scaled = scaledFee(amount, scale)
  if (scaled == null) return JSON.stringify(amount)
  const share = asBig(networkPercent)
  // Usual ops: standard * network_percent_of_fee. Asset create (op 10) also leaves 50% in the fee pool.
  const residual = opId === 10
    ? (scaled * (10000n + share)) / (20000n)
    : (scaled * share) / 10000n
  return `${formatRaw(residual, 5)} ${coreSymbol()}`
}

function timeOrDash(time: string | undefined): ReactNode {
  return time && Date.parse(`${time}Z`) > 0 ? <FormatTime time={time} /> : "—"
}

function slotsFilled(value: string | number | undefined): string {
  if (value == null || value === "") return "—"
  let bits: bigint
  try {
    bits = BigInt(String(value))
  } catch {
    return String(value)
  }
  let count = 0
  for (let i = 0; i < 128; i += 1) if ((bits >> BigInt(i)) & 1n) count += 1
  return `${count} / 128 (${((count / 128) * 100).toFixed(2)}%)`
}

const EXTENSION_LABELS: Record<string, string> = {
  "updatable_htlc_options.max_timeout_secs": "HTLC maximum timeout",
  "updatable_htlc_options.max_preimage_size": "HTLC maximum preimage size",
  maker_fee_discount_percent: "Maker fee discount",
  market_fee_network_percent: "Market fee network share",
}

function extensionValue(key: string, value: unknown): string {
  if (typeof value === "number" && /(_secs|_seconds|_lifetime|_period)$/.test(key)) return formatDuration(value)
  if (typeof value === "number" && /_size$/.test(key)) return `${formatInt(value)} B`
  if (typeof value === "number" && /_percent$/.test(key)) return percentFromScale(value)
  if (typeof value === "number" || typeof value === "string" || typeof value === "boolean") return String(value)
  return JSON.stringify(value)
}

/** Flatten the optional global-parameter extensions (HTLC limits, maker fee discount, ...). */
function extensionRows(extensions: unknown): Array<{ label: string; value: ReactNode; hint?: string }> {
  if (!extensions || typeof extensions !== "object" || Array.isArray(extensions)) return []
  const rows: Array<{ label: string; value: ReactNode; hint?: string }> = []
  const walk = (prefix: string, value: unknown) => {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      for (const [key, inner] of Object.entries(value)) walk(prefix ? `${prefix}.${key}` : key, inner)
      return
    }
    const leaf = prefix.split(".").pop() ?? prefix
    rows.push({
      label: EXTENSION_LABELS[prefix] ?? prefix.replaceAll("_", " "),
      hint: prefix,
      value: <span className="font-mono tabular-nums" dir="ltr">{extensionValue(leaf, value)}</span>,
    })
  }
  walk("", extensions)
  return rows
}
