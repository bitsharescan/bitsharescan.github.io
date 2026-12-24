import { FormatTime } from "../components/Now.tsx"
import { AccountLink, AmountView, Crumbs, Empty, ErrorBox, IdLink, LoadingBlock, OpTable, Panel } from "../components/widgets.tsx"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { countOpsByType, fetchAllWithdrawPermissions, fetchRecentOps } from "../lib/defi.ts"
import { formatDuration, formatInt } from "../lib/format.ts"
import { useI18n } from "../lib/i18n.tsx"
import { networkHasEs } from "../lib/network.ts"
import { TableScroll } from "../components/ui/table-scroll.tsx"

/** withdraw_permission_create, _update, _claim, _delete. */
const WP_TYPES = [25, 26, 27, 28]

export default function WithdrawPermissions() {
  const { t } = useI18n()
  useTitle("Withdraw permissions")
  const live = useQuery(() => fetchAllWithdrawPermissions(), [])
  const counts = useQuery(() => countOpsByType(WP_TYPES), [])
  const recent = useQuery(() => (networkHasEs() ? fetchRecentOps(WP_TYPES, 30) : Promise.resolve([])), [])
  const rows = live.data ?? []
  const stat = (type: number) => (counts.data ? formatInt(counts.data[type] ?? 0) : "—")
  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "DeFi" }, { label: "Withdraw permissions" }]} />
      <h1 className="text-2xl font-semibold">{t("Withdraw permissions")}</h1>
      <p className="mb-4 mt-1 max-w-3xl text-sm text-muted">
        {t("Recurring pull permissions (1.12.x): the authorized account may withdraw up to the limit from the giver once per period until expiration. Expired or deleted permissions only appear in the history below.")}
      </p>
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Live now", value: live.data ? formatInt(rows.length) : "—" },
          { label: "Created (all time)", value: stat(25) },
          { label: "Claims (all time)", value: stat(27) },
          { label: "Deleted (all time)", value: stat(28) },
        ].map((item) => (
          <div key={item.label} className="rounded-xl border border-line bg-card px-4 py-3">
            <div className="text-xs text-muted">{t(item.label)}</div>
            <div className="mt-1 text-lg font-semibold tabular-nums">{item.value}</div>
          </div>
        ))}
      </div>
      <Panel title="Live withdraw permissions" className="mb-4">
        {live.loading ? <LoadingBlock lines={4} /> : null}
        {live.error ? <div className="p-4"><ErrorBox message={live.error} onRetry={live.reload} /></div> : null}
        {live.data && !rows.length ? <Empty title="No live withdraw permissions right now." /> : null}
        {rows.length ? (
          <TableScroll>
            <table className="w-full min-w-[900px] text-start text-sm">
              <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-4 py-2.5 font-medium">{t("Object")}</th>
                  <th className="px-4 py-2.5 font-medium">{t("Giver")}</th>
                  <th className="px-4 py-2.5 font-medium">{t("Authorized")}</th>
                  <th className="px-4 py-2.5 text-end font-medium">{t("Limit per period")}</th>
                  <th className="px-4 py-2.5 font-medium">{t("Period")}</th>
                  <th className="px-4 py-2.5 text-end font-medium">{t("Claimed this period")}</th>
                  <th className="px-4 py-2.5 font-medium">{t("Expires")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((row) => (
                  <tr key={row.id} className="hover:bg-row">
                    <td className="px-4 py-2.5"><IdLink id={row.id} /></td>
                    <td className="px-4 py-2.5"><AccountLink id={row.withdraw_from_account} /></td>
                    <td className="px-4 py-2.5"><AccountLink id={row.authorized_account} /></td>
                    <td className="px-4 py-2.5 text-end"><AmountView value={row.withdrawal_limit} /></td>
                    <td className="px-4 py-2.5">{row.withdrawal_period_sec ? formatDuration(row.withdrawal_period_sec) : "—"}</td>
                    <td className="px-4 py-2.5 text-end">
                      <AmountView value={row.withdrawal_limit ? { amount: row.claimed_this_period ?? 0, asset_id: row.withdrawal_limit.asset_id } : undefined} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-muted"><FormatTime time={row.expiration} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        ) : null}
      </Panel>
      <Panel title="Recent withdraw permission operations">
        {recent.loading ? <LoadingBlock lines={5} /> : null}
        {recent.error ? <div className="p-4"><ErrorBox message={recent.error} onRetry={recent.reload} /></div> : null}
        {recent.data ? <OpTable rows={recent.data} groupByTx /> : null}
      </Panel>
    </div>
  )
}
