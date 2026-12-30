import { useEffect, useState, type FormEvent } from "react"
import { Link, useNavigate, useParams } from "react-router-dom"
import { AccountLink, Crumbs, ErrorBox, LoadingBlock, Panel } from "../components/widgets.tsx"
import { TableScroll } from "../components/ui/table-scroll.tsx"
import { useTitle } from "../hooks/useQuery.ts"
import { auditAccount, type AuthNode, type AuthorityReport, type RiskLevel } from "../lib/authorityAudit.ts"
import { useI18n } from "../lib/i18n.tsx"
import { cleanError, linkClass } from "../lib/utils.ts"

const INPUT = "h-10 w-full rounded-md border border-line bg-card px-3 font-mono text-sm"

const BADGE: Record<RiskLevel, string> = {
  green: "bg-emerald-100 text-success",
  amber: "bg-amber-100 text-amber-800",
  red: "bg-red-100 text-danger",
}

export default function AuthorityPage() {
  const { t } = useI18n()
  const { id } = useParams()
  const navigate = useNavigate()
  useTitle("Authority & proxy audit")
  const [input, setInput] = useState(id ?? "")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [report, setReport] = useState<AuthorityReport | null>(null)

  useEffect(() => {
    if (!id) return
    let cancel = false
    setBusy(true)
    setError(null)
    setInput(id)
    auditAccount(id).then(
      (value) => { if (!cancel) setReport(value) },
      (err: unknown) => { if (!cancel) { setReport(null); setError(t(cleanError(err))) } },
    ).finally(() => { if (!cancel) setBusy(false) })
    return () => { cancel = true }
  }, [id, t])

  function submit(event: FormEvent) {
    event.preventDefault()
    const value = input.trim()
    if (value) navigate(`/authority/${encodeURIComponent(value)}`)
  }

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Accounts", to: "/accounts" }, { label: "Authority & proxy audit" }]} />
      <h1 className="text-2xl font-semibold">{t("Authority & proxy audit")}</h1>
      <p className="mb-4 mt-1 max-w-3xl text-sm text-muted">{t("Expand owner and active authorities, follow the voting proxy chain, and check common authority risks from live chain data.")}</p>
      <form onSubmit={submit} className="mb-4 flex max-w-xl gap-2">
        <input className={INPUT} value={input} onChange={(e) => setInput(e.target.value)} placeholder={t("Account name or 1.2.x")} spellCheck={false} autoCapitalize="off" aria-label={t("Account name or 1.2.x")} />
        <button type="submit" className="h-10 shrink-0 rounded-md bg-link px-4 text-sm font-medium text-white">{t("Audit")}</button>
      </form>
      {error ? <ErrorBox message={error} /> : null}
      {busy ? <LoadingBlock lines={6} /> : null}
      {report && !busy ? <Report report={report} /> : null}
    </div>
  )
}

function Report({ report }: { report: AuthorityReport }) {
  const { t } = useI18n()
  const account = report.account
  return (
    <div className="grid gap-4">
      <Panel title={`${account.name} · ${account.id}`}>
        <div className="flex flex-wrap gap-3 px-4 py-3 text-sm">
          <AccountLink id={account.id} />
          <Link className={linkClass} to={`/trace/${encodeURIComponent(account.name)}`}>{t("Fund flow tracer")}</Link>
          <span className="text-muted">{t("{n} accounts in the authority tree", { n: report.accountsSeen })}</span>
        </div>
      </Panel>
      <Panel title={t("Security risk audit")}>
        <ul className="divide-y divide-line">
          {report.risks.map((risk, index) => (
            <li key={index} className="flex flex-wrap items-start gap-3 px-4 py-3 text-sm">
              <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${BADGE[risk.level]}`}>{risk.level === "green" ? t("OK") : risk.level === "amber" ? t("Warning") : t("Risk")}</span>
              <div className="min-w-0 flex-1">
                <div className="font-medium">{t(risk.title, risk.vars ? Object.fromEntries(Object.entries(risk.vars).map(([k, v]) => [k, typeof v === "string" ? t(v) : v])) : undefined)}</div>
                <p className="text-xs text-muted">{t(risk.detail)}</p>
              </div>
            </li>
          ))}
        </ul>
      </Panel>
      <div className="grid gap-4 lg:grid-cols-2">
        <AuthPanel title={t("Owner authority")} auth={account.owner} tree={report.ownerTree} role="owner" />
        <AuthPanel title={t("Active authority")} auth={account.active} tree={report.activeTree} role="active" />
      </div>
      <Panel title={t("Voting proxy chain")}>
        <TableScroll>
          <table className="w-full min-w-[560px] text-start text-sm">
            <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-2 font-medium">#</th>
                <th className="px-4 py-2 font-medium">{t("Account")}</th>
                <th className="px-4 py-2 text-end font-medium">{t("Votes")}</th>
                <th className="px-4 py-2 font-medium">{t("Proxy")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {report.proxies.map((hop, index) => (
                <tr key={hop.id + index}>
                  <td className="px-4 py-2 text-muted">{index + 1}</td>
                  <td className="px-4 py-2"><AccountLink id={hop.id} /></td>
                  <td className="px-4 py-2 text-end font-mono">{hop.votes}</td>
                  <td className="px-4 py-2">{hop.self ? <span className="text-muted">{t("Proxy to self")}</span> : <AccountLink id={hop.proxy} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
        {report.proxyCycle ? <p className="px-4 py-2 text-xs text-amber-700">{t("Voting proxy chain loops")}</p> : null}
      </Panel>
      {report.withdrawGiven.length ? (
        <Panel title={t("Withdraw permissions granted")}>
          <ul className="divide-y divide-line text-sm">
            {report.withdrawGiven.map((row) => (
              <li key={row.id} className="flex flex-wrap gap-3 px-4 py-2">
                <Link className={linkClass} to={`/object/${row.id}`}>{row.id}</Link>
                <AccountLink id={row.authorized_account} />
                <span className="text-muted">{row.expiration}</span>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
      {report.customAuthorities.length ? (
        <Panel title={t("Custom authorities")}>
          <ul className="divide-y divide-line text-sm">
            {report.customAuthorities.map((row) => (
              <li key={row.id} className="px-4 py-2"><Link className={linkClass} to="/custom-authorities">{row.id}</Link></li>
            ))}
          </ul>
        </Panel>
      ) : null}
    </div>
  )
}

function AuthPanel({ title, auth, tree, role }: { title: string; auth: { weight_threshold: number; key_auths: Array<[string, number]>; account_auths: Array<[string, number]> }; tree: AuthNode; role: "owner" | "active" }) {
  const { t } = useI18n()
  const children = (role === "owner" ? tree.owner : tree.active) ?? []
  const rows = flatten(children, role)
  return (
    <Panel title={title}>
      <p className="px-4 pt-3 text-sm"><span className="text-muted">{t("Weight threshold")}: </span><span className="font-mono">{auth.weight_threshold}</span></p>
      <div className="px-4 py-3">
        <Tree nodes={children} role={role} />
      </div>
      <TableScroll>
        <table className="w-full min-w-[420px] text-start text-sm">
          <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
            <tr>
              <th data-index-column="" className="px-4 py-2 font-medium">{t("Depth")}</th>
              <th className="px-4 py-2 font-medium">{t("Member")}</th>
              <th className="px-4 py-2 text-end font-medium">{t("Weight")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((row, index) => (
              <tr key={index}>
                <td className="px-4 py-2 text-muted">{row.depth}</td>
                <td className="px-4 py-2"><Member node={row} /></td>
                <td className="px-4 py-2 text-end font-mono">{row.weight}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
    </Panel>
  )
}

function flatten(nodes: AuthNode[], role: "owner" | "active"): AuthNode[] {
  const out: AuthNode[] = []
  for (const node of nodes) {
    out.push(node)
    const kids = role === "owner" ? node.owner : node.active
    if (kids?.length) out.push(...flatten(kids, role))
  }
  return out
}

function Tree({ nodes, role }: { nodes: AuthNode[]; role: "owner" | "active" }) {
  const { t } = useI18n()
  if (!nodes.length) return <p className="text-sm text-muted">{t("No members")}</p>
  return (
    <ul className="space-y-1 border-s border-line ps-3 text-sm">
      {nodes.map((node, index) => {
        const kids = role === "owner" ? node.owner : node.active
        return (
          <li key={index}>
            <div className="flex flex-wrap items-center gap-2">
              <Member node={node} />
              <span className="font-mono text-xs text-muted">w {node.weight}</span>
              {node.cycle ? <span className="rounded bg-amber-100 px-1 text-[10px] text-amber-800">{t("Cycle")}</span> : null}
              {node.truncated ? <span className="rounded bg-chip px-1 text-[10px] text-muted">{t("Depth limit")}</span> : null}
            </div>
            {kids?.length ? <Tree nodes={kids} role={role} /> : null}
          </li>
        )
      })}
    </ul>
  )
}

function Member({ node }: { node: AuthNode }) {
  if (node.kind === "key" || node.kind === "address") {
    return <Link className={`break-all font-mono text-xs ${linkClass}`} to={`/key/${encodeURIComponent(node.id)}`}>{node.id}</Link>
  }
  return <AccountLink id={node.id} />
}
