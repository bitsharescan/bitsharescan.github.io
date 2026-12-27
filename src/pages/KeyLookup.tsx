import { useState, type FormEvent } from "react"
import { Link, useNavigate, useParams } from "react-router-dom"
import { AccountLink, CopyButton, Crumbs, Empty, ErrorBox, LoadingBlock, Panel } from "../components/widgets.tsx"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { resolveAccounts } from "../lib/directory.ts"
import { useI18n } from "../lib/i18n.tsx"
import { networkInfo } from "../lib/network.ts"
import { db } from "../lib/node.ts"
import { linkClass } from "../lib/utils.ts"
import { TableScroll } from "../components/ui/table-scroll.tsx"

type Auth = { weight_threshold?: number; key_auths?: Array<[string, number]>; account_auths?: Array<[string, number]> }
type RawAccount = { id: string; name: string; owner?: Auth; active?: Auth; options?: { memo_key?: string } }

type Role = { role: "Owner" | "Active" | "Memo"; weight?: number; threshold?: number }
type KeyRow = { id: string; name: string; roles: Role[]; alone: boolean }

function roleOf(auth: Auth | undefined, key: string, role: "Owner" | "Active"): Role | null {
  const hit = auth?.key_auths?.find(([k]) => k === key)
  if (!hit) return null
  return { role, weight: hit[1], threshold: auth?.weight_threshold }
}

/** Accounts referencing a public key, with the authority (owner/active/memo) and weight it holds in each. */
async function lookupKeyRoles(key: string): Promise<KeyRow[]> {
  const refs = (await db<string[][]>("get_key_references", [[key]]))?.[0] ?? []
  const ids = [...new Set(refs)]
  if (!ids.length) return []
  const accounts: RawAccount[] = []
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = (await db<Array<RawAccount | null>>("get_accounts", [ids.slice(i, i + 50)])) ?? []
    for (const row of chunk) if (row?.id) accounts.push(row)
  }
  await resolveAccounts(accounts.map((row) => row.id))
  return accounts.map((account) => {
    const roles: Role[] = []
    const owner = roleOf(account.owner, key, "Owner")
    const active = roleOf(account.active, key, "Active")
    if (owner) roles.push(owner)
    if (active) roles.push(active)
    if (account.options?.memo_key === key) roles.push({ role: "Memo" })
    // The key can act alone when its weight meets the threshold of an authority it is in.
    const alone = [owner, active].some((role) => role && role.weight != null && role.threshold != null && role.weight >= role.threshold)
    return { id: account.id, name: account.name, roles, alone }
  })
}

const ROLE_CLASS: Record<Role["role"], string> = {
  Owner: "bg-red-50 text-red-700",
  Active: "bg-chip text-link",
  Memo: "bg-canvas text-muted",
}

export default function KeyLookup() {
  const { key: rawKey = "" } = useParams()
  const key = decodeURIComponent(rawKey).trim()
  const { t } = useI18n()
  const navigate = useNavigate()
  const [input, setInput] = useState(key)
  useTitle(key ? `${t("Public key")} ${key.slice(0, 12)}…` : "Public key lookup")
  const prefix = networkInfo().addressPrefix
  const valid = key.startsWith(prefix) && key.length >= prefix.length + 45
  const query = useQuery(() => (valid ? lookupKeyRoles(key) : Promise.resolve(null)), [key, valid])
  const rows = query.data ?? []

  function submit(event: FormEvent) {
    event.preventDefault()
    const next = input.trim()
    if (next) navigate(`/key/${encodeURIComponent(next)}`)
  }

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Blockchain" }, { label: "Public key lookup" }]} />
      <h1 className="text-2xl font-semibold">{t("Public key lookup")}</h1>
      <p className="mb-4 mt-1 max-w-3xl text-sm text-muted">
        {t("Find every account that uses a public key, and whether it is an owner, active or memo key there. Uses get_key_references, so only keys listed directly in an authority are found.")}
      </p>
      <form onSubmit={submit} className="mb-4 flex flex-col gap-2 sm:flex-row">
        <input
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder={`${prefix}…`}
          spellCheck={false}
          autoCapitalize="off"
          className="h-10 min-w-0 flex-1 rounded-md border border-line bg-card px-3 font-mono text-sm"
          aria-label={t("Public key")}
        />
        <button type="submit" className="h-10 rounded-md bg-link px-4 text-sm font-medium text-white">{t("Look up")}</button>
      </form>
      {key && !valid ? <ErrorBox message={t("Enter a public key starting with the network address prefix.")} /> : null}
      {valid ? (
        <Panel
          title={
            <span className="inline-flex min-w-0 items-center gap-2">
              <span className="truncate font-mono text-xs sm:text-sm">{key}</span>
              <CopyButton value={key} />
            </span>
          }
        >
          {query.loading ? <LoadingBlock lines={4} /> : null}
          {query.error ? <div className="p-4"><ErrorBox message={query.error} onRetry={query.reload} /></div> : null}
          {query.data && !rows.length ? <Empty title="No account uses this key." /> : null}
          {rows.length ? (
            <TableScroll>
              <table className="w-full min-w-[560px] text-start text-sm">
                <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">{t("Account")}</th>
                    <th className="px-4 py-2.5 font-medium">{t("Roles")}</th>
                    <th className="px-4 py-2.5 font-medium">{t("Can sign alone")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line" data-key-roles="">
                  {rows.map((row) => (
                    <tr key={row.id} className="hover:bg-row">
                      <td className="px-4 py-2.5">
                        <AccountLink id={row.id} />
                        <span className="ms-2 font-mono text-xs text-muted">{row.id}</span>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex flex-wrap gap-1.5">
                          {row.roles.length ? (
                            row.roles.map((role) => (
                              <span key={role.role} className={`rounded-full px-2 py-0.5 text-xs font-medium ${ROLE_CLASS[role.role]}`}>
                                {t(role.role)}
                                {role.weight != null ? ` · ${t("weight {w}/{th}", { w: role.weight, th: role.threshold ?? "?" })}` : ""}
                              </span>
                            ))
                          ) : (
                            <span className="text-xs text-muted">{t("Referenced (not in owner, active or memo)")}</span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-2.5">{row.alone ? <span className="text-success">{t("Yes")}</span> : <span className="text-muted">{t("No")}</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          ) : null}
        </Panel>
      ) : null}
      {!key ? (
        <p className="text-sm text-muted">
          {t("Tip: an account page lists its keys; open one to look it up here.")} <Link to="/accounts" className={linkClass}>{t("Accounts")}</Link>{" · "}<Link to="/dev-tools?tab=crypto" className={linkClass}>{t("Offline key & memo inspector")}</Link>
        </p>
      ) : null}
    </div>
  )
}
