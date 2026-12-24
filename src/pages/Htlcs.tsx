import { FormatTime } from "../components/Now.tsx"
import { AccountLink, AmountView, Crumbs, Empty, ErrorBox, IdLink, LoadingBlock, OpTable, Panel } from "../components/widgets.tsx"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { countOpsByType, fetchAllHtlcs, fetchRecentOps } from "../lib/defi.ts"
import { formatInt, shortHash } from "../lib/format.ts"
import { useI18n } from "../lib/i18n.tsx"
import { networkHasEs } from "../lib/network.ts"
import { TableScroll } from "../components/ui/table-scroll.tsx"

/** htlc_create, htlc_redeem, htlc_redeemed (virtual), htlc_extend, htlc_refund (virtual). */
const HTLC_TYPES = [49, 50, 51, 52, 53]
const HASH_NAMES = ["RIPEMD160", "SHA1", "SHA256", "HASH160"]

export default function Htlcs() {
  const { t } = useI18n()
  useTitle("HTLCs")
  const live = useQuery(() => fetchAllHtlcs(), [])
  const counts = useQuery(() => countOpsByType(HTLC_TYPES), [])
  const recent = useQuery(() => (networkHasEs() ? fetchRecentOps(HTLC_TYPES, 30) : Promise.resolve([])), [])
  const rows = live.data ?? []
  const stat = (type: number) => (counts.data ? formatInt(counts.data[type] ?? 0) : "—")
  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "DeFi" }, { label: "HTLCs" }]} />
      <h1 className="text-2xl font-semibold">{t("HTLCs")}</h1>
      <p className="mb-4 mt-1 max-w-3xl text-sm text-muted">
        {t("Hashed time-lock contracts (1.16.x) still open on chain. Redeemed or refunded contracts are removed from state and only appear in the history below.")}
      </p>
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Open now", value: live.data ? formatInt(rows.length) : "—" },
          { label: "Created (all time)", value: stat(49) },
          { label: "Redeemed (all time)", value: stat(50) },
          { label: "Refunded (all time)", value: stat(53) },
        ].map((item) => (
          <div key={item.label} className="rounded-xl border border-line bg-card px-4 py-3">
            <div className="text-xs text-muted">{t(item.label)}</div>
            <div className="mt-1 text-lg font-semibold tabular-nums">{item.value}</div>
          </div>
        ))}
      </div>
      <Panel title="Open HTLCs" className="mb-4">
        {live.loading ? <LoadingBlock lines={4} /> : null}
        {live.error ? <div className="p-4"><ErrorBox message={live.error} onRetry={live.reload} /></div> : null}
        {live.data && !rows.length ? <Empty title="No open HTLCs right now." /> : null}
        {rows.length ? (
          <TableScroll>
            <table className="w-full min-w-[820px] text-start text-sm">
              <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-4 py-2.5 font-medium">{t("Object")}</th>
                  <th className="px-4 py-2.5 font-medium">{t("From")}</th>
                  <th className="px-4 py-2.5 font-medium">{t("To")}</th>
                  <th className="px-4 py-2.5 text-end font-medium">{t("Amount")}</th>
                  <th className="px-4 py-2.5 font-medium">{t("Hash lock")}</th>
                  <th className="px-4 py-2.5 font-medium">{t("Expires")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((row) => {
                  const hash = row.conditions?.hash_lock?.preimage_hash
                  return (
                    <tr key={row.id} className="hover:bg-row">
                      <td className="px-4 py-2.5"><IdLink id={row.id} /></td>
                      <td className="px-4 py-2.5"><AccountLink id={row.transfer?.from} /></td>
                      <td className="px-4 py-2.5"><AccountLink id={row.transfer?.to} /></td>
                      <td className="px-4 py-2.5 text-end">
                        <AmountView value={row.transfer?.asset_id ? { amount: row.transfer.amount ?? 0, asset_id: row.transfer.asset_id } : undefined} />
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs" title={hash?.[1]}>
                        {hash ? `${HASH_NAMES[hash[0]] ?? hash[0]} ${shortHash(hash[1], 8, 6)}` : "—"}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-muted">
                        <FormatTime time={row.conditions?.time_lock?.expiration} />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </TableScroll>
        ) : null}
      </Panel>
      <Panel title="Recent HTLC operations">
        {recent.loading ? <LoadingBlock lines={5} /> : null}
        {recent.error ? <div className="p-4"><ErrorBox message={recent.error} onRetry={recent.reload} /></div> : null}
        {recent.data ? <OpTable rows={recent.data} groupByTx /> : null}
      </Panel>
    </div>
  )
}
