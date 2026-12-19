import { useParams } from "react-router-dom"
import { AccountLink, Crumbs, Panel } from "../components/widgets.tsx"
import { TableScroll } from "../components/ui/table-scroll.tsx"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { fetchAccountCoreBalances, type AccountCoreBalance } from "../lib/chain.ts"
import { exchangeAccountsForLabel, exchangeLogoUrl, ROLE_LABEL } from "../lib/labels.ts"
import { formatRaw } from "../lib/format.ts"
import { coreSymbol } from "../lib/network.ts"
import { useI18n } from "../lib/i18n.tsx"

/** #/accounts/label/:label — every curated account carrying one exchange label (like Etherscan /accounts/label/<name>). */
export default function LabelAccounts() {
  const { t } = useI18n()
  const { label = "" } = useParams()
  const found = exchangeAccountsForLabel(label)
  const venue = found?.venue ?? label
  useTitle(found ? `${venue} ${t("Exchange")}` : "Label")
  const names = found?.accounts.map((row) => row.name) ?? []
  const balances = useQuery(() => (names.length ? fetchAccountCoreBalances(names) : Promise.resolve({} as Record<string, AccountCoreBalance>)), [names.join(",")])
  const logo = exchangeLogoUrl(found?.venue)
  const core = coreSymbol()

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Accounts", to: "/accounts" }, { label: venue }]} />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {logo ? <img src={logo} alt="" aria-hidden="true" className="h-7 w-7 rounded-full object-contain" /> : null}
        <h1 className="text-2xl font-semibold tracking-tight">{venue}</h1>
        {found ? (
          <span className="rounded-full border border-line bg-card px-2 py-0.5 text-xs font-medium text-ink">{t("Exchange")}</span>
        ) : null}
      </div>
      {!found ? (
        <Panel>
          <p className="px-4 py-6 text-sm text-muted">{t("No accounts carry this label.")}</p>
        </Panel>
      ) : (
        <Panel title={t("Accounts labelled {venue}", { venue })} extra={<span className="text-xs text-muted">{t("{n} labelled accounts", { n: String(found.accounts.length) })}</span>}>
          <TableScroll>
            <table className="w-full text-sm">
              <thead className="text-xs text-muted">
                <tr className="border-b border-line text-start">
                  <th className="px-4 py-2.5 text-start font-medium">#</th>
                  <th className="px-4 py-2.5 text-start font-medium">{t("Account")}</th>
                  <th className="px-4 py-2.5 text-start font-medium">{t("Account ID")}</th>
                  <th className="px-4 py-2.5 text-start font-medium">{t("Name tag")}</th>
                  <th className="px-4 py-2.5 text-end font-medium">{t("Balance")}</th>
                </tr>
              </thead>
              <tbody>
                {found.accounts.map((row, index) => {
                  const bal = balances.data?.[row.name] ?? balances.data?.[row.id]
                  const full = `${venue} ${t("Exchange")}${row.role ? ` ${t(ROLE_LABEL[row.role])}` : ""}`
                  return (
                    <tr key={row.id} className="border-b border-line last:border-0">
                      <td className="px-4 py-2.5 text-muted">{index + 1}</td>
                      <td className="px-4 py-2.5"><AccountLink id={row.name} showTags={false} /></td>
                      <td className="px-4 py-2.5 font-mono text-xs text-muted">{row.id}</td>
                      <td className="px-4 py-2.5">
                        <span className="inline-flex items-center gap-1 rounded-full border border-line bg-card px-2 py-0.5 text-xs font-medium text-ink">
                          {logo ? <img src={logo} alt="" aria-hidden="true" className="h-3.5 w-3.5 rounded-full object-contain" /> : null}
                          {full}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-end font-mono tabular-nums whitespace-nowrap">
                        {bal && bal.ok ? `${formatRaw(bal.raw, 5)} ${core}` : balances.loading ? "…" : "—"}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </TableScroll>
          <p className="px-4 py-3 text-xs text-muted">
            {t("Labels are a curated list of known exchange wallets; deposit addresses created per user are not visible.")}
          </p>
        </Panel>
      )}
    </div>
  )
}
