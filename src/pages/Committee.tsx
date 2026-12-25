import { CopyLinkButton } from "../components/PageTools.tsx"
import { Link, useLocation, useNavigate } from "react-router-dom"
import { CommitteeVotes } from "../components/CommitteeVotes.tsx"
import { AccountLink, Crumbs, ErrorBox, LoadingBlock, Panel } from "../components/widgets.tsx"
import { fetchCommittee } from "../lib/chain.ts"
import { formatInt, formatStake } from "../lib/format.ts"
import { coreSymbol } from "../lib/network.ts"
import { linkClass, safeHttpUrl } from "../lib/utils.ts"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { useI18n } from "../lib/i18n.tsx"
import { TableScroll } from "../components/ui/table-scroll.tsx"
import { useUrlFlag } from "../hooks/useUrlState.ts"

export default function Committee() {
  const { t } = useI18n()
  const location = useLocation()
  const navigate = useNavigate()
  const votes = location.pathname.endsWith("/votes")
  useTitle(votes ? "Committee voting record" : "Committee")
  const query = useQuery(() => fetchCommittee(), [])
  const [activeOnly, setActiveOnly] = useUrlFlag("active", true)
  const rows = (query.data?.rows ?? []).filter((row) => (activeOnly ? row.active : true))
  const crumbs = votes
    ? [{ label: "Home", to: "/" }, { label: "Committee", to: "/committee" }, { label: "Voting record" }]
    : [{ label: "Home", to: "/" }, { label: "Committee" }]
  return (
    <div>
      <Crumbs items={crumbs} />
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold">{votes ? t("Committee voting record") : t("Committee")}</h1>
            <CopyLinkButton iconOnly />
          </div>
          <p className="mt-1 text-sm text-muted">
            {votes
              ? t("Approvals, removals and proposal updates over the past year, checked against the current committee.")
              : query.data
                ? t("{active} active members of {total}.", { active: query.data.activeCount, total: formatInt(query.data.total) })
                : t("Governance committee accounts.")}
          </p>
        </div>
        {!votes ? (
          <div className="flex rounded-lg border border-line p-0.5 text-sm">
            <button type="button" className={`rounded-md px-3 py-1.5 ${activeOnly ? "bg-link text-white" : "text-muted"}`} onClick={() => setActiveOnly(true)}>{t("Serving")}</button>
            <button type="button" className={`rounded-md px-3 py-1.5 ${!activeOnly ? "bg-link text-white" : "text-muted"}`} onClick={() => setActiveOnly(false)}>{t("All")}</button>
          </div>
        ) : null}
      </div>
      <div className="mb-4 flex gap-1 border-b border-line">
        <button type="button" onClick={() => navigate("/committee")} className={`border-b-2 px-3 py-2.5 text-sm font-medium ${!votes ? "border-link text-link" : "border-transparent text-muted"}`}>{t("Members")}</button>
        <button type="button" onClick={() => navigate("/committee/votes")} className={`border-b-2 px-3 py-2.5 text-sm font-medium ${votes ? "border-link text-link" : "border-transparent text-muted"}`}>{t("Voting record")}</button>
      </div>
      {votes ? (
        <Panel>
          <CommitteeVotes />
        </Panel>
      ) : (
        <Panel>
          {query.loading ? <LoadingBlock /> : null}
          {query.error ? <div className="p-4"><ErrorBox message={query.error} onRetry={query.reload} /></div> : null}
          <TableScroll>
            <table className="w-full text-start text-sm">
              <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-4 py-2.5 font-medium">#</th>
                  <th className="px-4 py-2.5 font-medium">{t("Member")}</th>
                  <th className="px-4 py-2.5 font-medium">{t("Vote tally")}</th>
                  <th className="px-4 py-2.5 font-medium">{t("URL")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((row, index) => {
                  const href = safeHttpUrl(row.url)
                  return (
                  <tr key={row.id} className="hover:bg-row">
                    <td className="px-4 py-3 text-muted">{index + 1}</td>
                    <td className="px-4 py-3">
                      <AccountLink id={row.account} />
                      <div className="text-xs">
                        <Link to={`/object/${row.id}`} className={linkClass}>{row.id}</Link>
                        {row.active ? <span className="ms-2 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-success">{t("Serving")}</span> : null}
                      </div>
                    </td>
                    <td className="px-4 py-3">{formatStake(row.votes)} {coreSymbol()}</td>
                    <td className="px-4 py-3">{href ? <a className="text-link" href={href} target="_blank" rel="noopener noreferrer">{row.url.replace(/^https?:\/\//, "")}</a> : row.url ? row.url : "—"}</td>
                  </tr>
                  )
                })}
              </tbody>
            </table>
          </TableScroll>
        </Panel>
      )}
    </div>
  )
}
