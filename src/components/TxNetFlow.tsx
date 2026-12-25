import { AccountLink, AmountView, AssetLink, DirArrow, IdLink, KeyValue, Panel } from "./widgets.tsx"
import { computeNetFlows, totalsToAmounts, type AssetTotals, type NetFlowResult } from "../lib/netflow.ts"
import { useMemo } from "react"
import type { Amount } from "../lib/directory.ts"
import { opLabel } from "../lib/ops.ts"
import type { OpView } from "../lib/ops.ts"
import { asBig } from "../lib/format.ts"
import { useI18n } from "../lib/i18n.tsx"
import { TableScroll } from "./ui/table-scroll.tsx"

function AmountList({ rows, signed = false, empty = "—" }: { rows: Amount[]; signed?: boolean; empty?: string }) {
  if (!rows.length) return <span className="text-muted">{empty}</span>
  return (
    <span className="flex flex-col gap-0.5" dir="ltr">
      {rows.map((row) => {
        const value = asBig(row.amount)
        const tone = !signed ? "" : value > 0n ? "text-success" : value < 0n ? "text-danger" : ""
        return (
          <span key={row.asset_id} className={tone}>
            {signed && value > 0n ? "+" : null}
            <AmountView value={row} />
          </span>
        )
      })}
    </span>
  )
}

function list(map: AssetTotals): Amount[] {
  return totalsToAmounts(map)
}

export function TxNetFlow({ ops, result: given }: { ops: OpView[]; result?: NetFlowResult }) {
  const { t } = useI18n()
  // The transaction page computes the net flows once (for the tab badge) and passes them in.
  const computed = useMemo(() => given ?? computeNetFlows(ops), [given, ops])
  const result = computed
  if (!result.accounts.length) return null
  return (
    <>
      <Panel title="Net fund changes" className="mb-4">
        <TableScroll data-tx-net-flow="">
          <table className="w-full min-w-[720px] text-start text-sm">
            <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">{t("Account")}</th>
                <th className="px-4 py-2.5 font-medium">{t("Paid")}</th>
                <th className="px-4 py-2.5 font-medium">{t("Received")}</th>
                <th className="px-4 py-2.5 font-medium">{t("Fees")}</th>
                <th className="px-4 py-2.5 font-medium">{t("Net change")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {result.accounts.map((row) => (
                <tr key={row.account} className="align-top">
                  <td className="px-4 py-2.5"><AccountLink id={row.account} /></td>
                  <td className="px-4 py-2.5"><AmountList rows={list(row.paid)} /></td>
                  <td className="px-4 py-2.5"><AmountList rows={list(row.received)} /></td>
                  <td className="px-4 py-2.5"><AmountList rows={list(row.fees)} /></td>
                  <td className="px-4 py-2.5 font-medium"><AmountList rows={list(row.net)} signed empty="0" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
        <p className="border-t border-line px-4 py-3 text-xs text-muted">
          {t("Summed from this transaction's operations and their results, including virtual fills. Fees are network fees plus market and margin-call fees of fills. Funds moved into or out of an account's own open orders are not counted; their fills are. The public API has no balance history, so balances before and after are not shown.")}
          {result.uncounted.length ? (
            <> {t("Only the fee is counted for: {types}.", { types: result.uncounted.map((type) => opLabel(type)).join(", ") })}</>
          ) : null}
        </p>
      </Panel>
      {result.routes.map((route) => (
        <Panel
          key={route.account}
          title={<span className="inline-flex items-center gap-2">{t(route.borrowed.length ? "Flash loan route" : "Exchange route")} <AccountLink id={route.account} /></span>}
          className="mb-4"
        >
          <KeyValue
            rows={[
              ...(route.borrowed.length ? [{ label: "Borrowed", value: <AmountList rows={route.borrowed} /> }] : []),
              {
                label: "Path",
                value: route.path.length ? (
                  <span className="inline-flex flex-wrap items-center gap-1" dir="ltr">
                    {route.path.map((asset, index) => (
                      <span key={`${asset}-${index}`} className="inline-flex items-center gap-1">
                        {index ? <DirArrow className="text-muted" /> : null}
                        <AssetLink id={asset} />
                      </span>
                    ))}
                  </span>
                ) : "—",
              },
              {
                label: "Hops",
                value: route.hops.length ? (
                  <ol className="space-y-1">
                    {route.hops.map((hop, index) => (
                      <li key={`${hop.ref}-${index}`} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="text-xs text-muted">#{index + 1}</span>
                        <span className="inline-flex flex-wrap items-center gap-1" dir="ltr">
                          <AmountView value={hop.paid} /> <DirArrow className="text-muted" /> <AmountView value={hop.received} />
                        </span>
                        <span className="text-xs text-muted">{hop.kind === "pool" ? t("Pool") : t("Order")}</span>
                        <IdLink id={hop.ref} />
                      </li>
                    ))}
                  </ol>
                ) : "—",
              },
              ...(route.repaid.length ? [{ label: "Repaid", value: <AmountList rows={route.repaid} /> }] : []),
              ...(route.borrowed.length ? [{ label: "Loan fee", value: <AmountList rows={route.loanFees} empty="0" /> }] : []),
              {
                label: "Net after fees",
                hint: "This account's net change in this transaction, after network, market, and loan fees.",
                value: <span className="font-medium"><AmountList rows={totalsToAmounts(route.net)} signed empty="0" /></span>,
              },
            ]}
          />
        </Panel>
      ))}
    </>
  )
}
