import { type ReactNode } from "react"
import { Link } from "react-router-dom"
import { AccountLink, AssetLink, CopyButton, Empty, ErrorBox, LoadingBlock } from "./widgets.tsx"
import { ChangeHead, ChangeRows, DiffLine } from "./ChangeHistory.tsx"
import { fetchAccountChanges, fetchControlledAccounts, fetchIssuedAssets, type AccountChange } from "../lib/changes.ts"
import type { AuthorityDiff } from "../lib/diff.ts"
import { fetchVoteMap, type VoteInfo } from "../lib/chain.ts"
import { formatInt, formatRaw, shortHash } from "../lib/format.ts"
import { linkClass } from "../lib/utils.ts"
import { useQuery } from "../hooks/useQuery.ts"
import { useI18n } from "../lib/i18n.tsx"
import { TableScroll } from "./ui/table-scroll.tsx"
import { Pagination, useLocalPaging } from "./Pagination.tsx"

/** GRAPHENE_PROXY_TO_SELF_ACCOUNT */
const PROXY_TO_SELF = "1.2.5"

function KeyText({ value }: { value: string }) {
  return (
    <span className="inline-flex items-center gap-1" title={value}>
      <span dir="ltr">{shortHash(value, 10, 6)}</span>
      <CopyButton value={value} />
    </span>
  )
}

function VoteName({ id, map }: { id: string; map: Map<string, VoteInfo> | null }) {
  const { t } = useI18n()
  const info = map?.get(id)
  const kind = id.split(":")[0]
  const kindLabel = t(kind === "1" ? "Witness" : kind === "0" ? "Committee member" : kind === "2" ? "Worker" : "Vote")
  if (!info) return <span><span className="me-1 font-sans text-xs text-muted">{kindLabel}</span>{id}</span>
  return (
    <span className="inline-flex flex-wrap items-baseline gap-1 font-sans">
      <span className="text-xs text-muted">{kindLabel}</span>
      {info.kind === "Worker" ? <Link className={linkClass} to={`/worker/${info.objectId}`}>{info.name}</Link> : <AccountLink id={info.account} />}
    </span>
  )
}

function proxyNode(id: string | undefined, t: (text: string) => string): ReactNode {
  if (!id || id === PROXY_TO_SELF) return <span className="font-sans">{t("None · votes with its own list")}</span>
  return <AccountLink id={id} />
}

function authorityRows(title: string, diff: AuthorityDiff | null | undefined, first: boolean, t: (text: string, vars?: Record<string, string | number>) => string): ReactNode[] {
  if (!diff) return []
  const label = (kind: "account" | "key" | "address") => `${title} · ${t(kind === "account" ? "account" : kind === "key" ? "key" : "address")}`
  const who = (kind: "account" | "key" | "address", id: string) => (kind === "account" ? <AccountLink id={id} /> : <KeyText value={id} />)
  const rows: ReactNode[] = []
  if (diff.threshold) {
    rows.push(<DiffLine key={`${title}-th`} label={`${title} · ${t("threshold")}`} kind={first || diff.threshold.before == null ? "added" : "changed"} before={String(diff.threshold.before ?? "—")} after={String(diff.threshold.after ?? "—")} />)
  }
  for (const entry of diff.added) rows.push(<DiffLine key={`${title}+${entry.id}`} label={label(entry.kind)} kind="added" after={<span className="inline-flex flex-wrap items-baseline gap-1">{who(entry.kind, entry.id)}<span className="font-sans text-xs text-muted">{t("weight {n}", { n: entry.weight })}</span></span>} />)
  for (const entry of diff.removed) rows.push(<DiffLine key={`${title}-${entry.id}`} label={label(entry.kind)} kind="removed" before={<span className="inline-flex flex-wrap items-baseline gap-1">{who(entry.kind, entry.id)}<span className="font-sans text-xs text-muted">{t("weight {n}", { n: entry.weight })}</span></span>} />)
  for (const entry of diff.reweighted) rows.push(<DiffLine key={`${title}~${entry.id}`} label={<span className="inline-flex flex-wrap items-baseline gap-1">{label(entry.kind)} {who(entry.kind, entry.id)} · {t("weight")}</span>} kind="changed" before={String(entry.before)} after={String(entry.after)} />)
  return rows
}

function changeRows(change: AccountChange, map: Map<string, VoteInfo> | null, t: (text: string, vars?: Record<string, string | number>) => string): ReactNode[] {
  const rows: ReactNode[] = []
  if (change.proxy) rows.push(<DiffLine key="proxy" label={t("Voting proxy")} kind={change.first ? "added" : "changed"} before={proxyNode(change.proxy.before, t)} after={proxyNode(change.proxy.after, t)} />)
  // Witnesses, then committee members, then workers.
  const order = (id: string) => (id.startsWith("1:") ? 0 : id.startsWith("0:") ? 1 : 2)
  const sorted = (ids: string[]) => [...ids].sort((a, b) => order(a) - order(b) || Number(a.split(":")[1]) - Number(b.split(":")[1]))
  for (const id of sorted(change.votesAdded)) rows.push(<DiffLine key={`+${id}`} label={t("Vote")} kind="added" after={<VoteName id={id} map={map} />} />)
  for (const id of sorted(change.votesRemoved)) rows.push(<DiffLine key={`-${id}`} label={t("Vote")} kind="removed" before={<VoteName id={id} map={map} />} />)
  if (change.numWitness) rows.push(<DiffLine key="nw" label={t("Desired witness count")} kind={change.first ? "added" : "changed"} before={String(change.numWitness.before ?? "—")} after={String(change.numWitness.after ?? "—")} />)
  if (change.numCommittee) rows.push(<DiffLine key="nc" label={t("Desired committee count")} kind={change.first ? "added" : "changed"} before={String(change.numCommittee.before ?? "—")} after={String(change.numCommittee.after ?? "—")} />)
  if (change.memoKey) rows.push(<DiffLine key="memo" label={t("Memo key")} kind={change.first || !change.memoKey.before ? "added" : "changed"} before={change.memoKey.before ? <KeyText value={change.memoKey.before} /> : "—"} after={change.memoKey.after ? <KeyText value={change.memoKey.after} /> : "—"} />)
  rows.push(...authorityRows(t("Owner"), change.owner, change.first, t))
  rows.push(...authorityRows(t("Active"), change.active, change.first, t))
  for (const key of change.extensions) rows.push(<DiffLine key={`ext-${key}`} label={t("Extension")} kind="added" after={key.replaceAll("_", " ")} />)
  return rows
}

export function AccountChangeHistory({ accountId }: { accountId: string }) {
  const { t } = useI18n()
  const query = useQuery(() => fetchAccountChanges(accountId), [accountId])
  const votes = useQuery(() => fetchVoteMap().catch(() => null), [])
  const { page, pageSize: PAGE, setPage, setPageSize } = useLocalPaging(20)
  const changes = query.data?.changes ?? []
  const shown = changes.slice((page - 1) * PAGE, page * PAGE)
  return (
    <div data-account-changes="">
      <div className="border-b border-line px-4 py-3 text-xs text-muted">
        <p>{t("Each account update (operation 6) compared with the one before it: votes added and removed, voting proxy, desired counts, memo key, and owner and active authorities.")}</p>
        {query.data ? (
          <p className="mt-1">
            {t("{n} updates of this account.", { n: formatInt(query.data.total) })}
            {query.data.inHistory > query.data.total ? ` ${t("Its history holds {m} account updates in all; the other {k} are updates of accounts that list this one in their owner or active authority.", { m: formatInt(query.data.inHistory), k: formatInt(query.data.inHistory - query.data.total) })}` : ""}
            {query.data.capped ? ` ${t("Only the first {n} updates are compared.", { n: formatInt(query.data.total) })}` : ""}
          </p>
        ) : null}
      </div>
      {query.loading && !query.data ? <LoadingBlock lines={4} /> : null}
      {query.error ? <div className="p-4"><ErrorBox message={query.error} onRetry={query.reload} /></div> : null}
      {query.data && !changes.length ? <Empty title="No account updates" body="This account has never changed its votes, proxy, or authorities." /> : null}
      <ul className="divide-y divide-line">
        {shown.map((change) => {
          const rows = changeRows(change, votes.data ?? null, t)
          return (
            <li key={change.opId} className="px-4 py-3">
              <ChangeHead op={change}>
                {change.first ? <span className="text-xs text-muted">{t("First recorded update · values as set")}</span> : null}
              </ChangeHead>
              {change.noop || !rows.length ? <p className="mt-2 text-sm text-muted">{t("No effective change: the values were already in force.")}</p> : null}
              <ChangeRows rows={rows} />
            </li>
          )
        })}
      </ul>
      {changes.length > PAGE ? <Pagination page={page} pageSize={PAGE} onPageChange={setPage} onPageSizeChange={setPageSize} total={changes.length} unit={t("updates")} /> : null}
    </div>
  )
}

function WeightCell({ entry }: { entry?: { weight: number; threshold: number } }) {
  const { t } = useI18n()
  if (!entry) return <span className="text-muted">—</span>
  const alone = entry.weight >= entry.threshold
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span className="font-mono tabular-nums">{formatInt(entry.weight)} / {formatInt(entry.threshold)}</span>
      {alone ? <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">{t("Can sign alone")}</span> : null}
    </span>
  )
}

export function ControlledAccounts({ accountId }: { accountId: string }) {
  const { t } = useI18n()
  const query = useQuery(() => fetchControlledAccounts(accountId), [accountId])
  const rows = query.data ?? []
  return (
    <div data-controlled-accounts="">
      <p className="border-b border-line px-4 py-3 text-xs text-muted">
        {t("Accounts whose owner or active authority lists this account (get_account_references). Weight / threshold is this account's weight against the authority's threshold.")}
        {query.data ? ` ${t("{n} accounts", { n: formatInt(rows.length) })}.` : ""}
      </p>
      {query.loading && !query.data ? <LoadingBlock lines={4} /> : null}
      {query.error ? <div className="p-4"><ErrorBox message={query.error} onRetry={query.reload} /></div> : null}
      {query.data && !rows.length ? <Empty title="No controlled accounts" body="No other account lists this account in its owner or active authority." /> : null}
      {rows.length ? (
        <TableScroll>
          <table className="w-full min-w-[640px] text-start text-sm">
            <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">#</th>
                <th className="px-4 py-2.5 font-medium">{t("Account")}</th>
                <th className="px-4 py-2.5 font-medium">{t("Owner")} · {t("weight / threshold")}</th>
                <th className="px-4 py-2.5 font-medium">{t("Active")} · {t("weight / threshold")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((row, index) => (
                <tr key={row.id}>
                  <td className="px-4 py-2.5 text-muted">{index + 1}</td>
                  <td className="px-4 py-2.5"><AccountLink id={row.name || row.id} /><div className="font-mono text-xs text-muted">{row.id}</div></td>
                  <td className="px-4 py-2.5"><WeightCell entry={row.owner} /></td>
                  <td className="px-4 py-2.5"><WeightCell entry={row.active} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      ) : null}
    </div>
  )
}

export function IssuedAssets({ accountId }: { accountId: string }) {
  const { t } = useI18n()
  const query = useQuery(() => fetchIssuedAssets(accountId), [accountId])
  const rows = query.data?.rows ?? []
  return (
    <div data-issued-assets="">
      <p className="border-b border-line px-4 py-3 text-xs text-muted">
        {t("Assets this account issues (get_assets_by_issuer).")}
        {query.data ? ` ${t("{n} assets", { n: formatInt(rows.length) })}.` : ""}
        {query.data?.capped ? ` ${t("Only the first {n} are listed.", { n: formatInt(rows.length) })}` : ""}
      </p>
      {query.loading && !query.data ? <LoadingBlock lines={4} /> : null}
      {query.error ? <div className="p-4"><ErrorBox message={query.error} onRetry={query.reload} /></div> : null}
      {query.data && !rows.length ? <Empty title="No issued assets" body="This account is not the issuer of any asset." /> : null}
      {rows.length ? (
        <TableScroll>
          <table className="w-full min-w-[640px] text-start text-sm">
            <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">{t("Asset")}</th>
                <th className="px-4 py-2.5 font-medium">{t("Type")}</th>
                <th className="px-4 py-2.5 text-end font-medium">{t("Current supply")}</th>
                <th className="px-4 py-2.5 text-end font-medium">{t("Max supply")}</th>
                <th className="px-4 py-2.5 text-end font-medium">{t("Precision")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="px-4 py-2.5"><AssetLink id={row.id} /><div className="font-mono text-xs text-muted">{row.id}</div></td>
                  <td className="px-4 py-2.5"><span className="rounded-full bg-chip px-2 py-0.5 text-xs font-medium text-link">{t(row.kind)}</span></td>
                  <td className="px-4 py-2.5 text-end font-mono tabular-nums">{row.supply == null ? "—" : formatRaw(row.supply, row.precision)}</td>
                  <td className="px-4 py-2.5 text-end font-mono tabular-nums">{formatRaw(row.maxSupply, row.precision)}</td>
                  <td className="px-4 py-2.5 text-end font-mono tabular-nums">{row.precision}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      ) : null}
    </div>
  )
}
