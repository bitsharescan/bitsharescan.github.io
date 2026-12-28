import { useEffect } from "react"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import { AccountLink, Crumbs, Empty, ErrorBox, LoadingBlock, Panel } from "../components/widgets.tsx"
import { accountLabel, peekAsset } from "../lib/directory.ts"
import { formatRaw } from "../lib/format.ts"
import { isPublicKey, quickRoute, searchDirectory } from "../lib/search.ts"
import { linkClass } from "../lib/utils.ts"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { useI18n } from "../lib/i18n.tsx"

export default function SearchPage() {
  const [params] = useSearchParams()
  const q = params.get("q") ?? ""
  const type = params.get("type") ?? "all"
  const { t } = useI18n()
  useTitle(q ? `${t("Search")} ${q}` : t("Search"))
  const navigate = useNavigate()
  // A shared /search?q= link with a block number, transaction id, or object id opens that page directly,
  // the same as the search bar does.
  useEffect(() => {
    const raw = q.trim()
    const pair = /^[A-Za-z][A-Za-z0-9.]*[_\/][A-Za-z][A-Za-z0-9.]*$/.test(raw)
    if (!pair && !/^\d+$|^(0x)?[0-9a-fA-F]{40}$|^\d+\.\d+\.\d+$/.test(raw) && !isPublicKey(raw)) return
    let stop = false
    void quickRoute(raw).then((route) => {
      if (!stop && route) navigate(route, { replace: true })
    }, () => undefined)
    return () => {
      stop = true
    }
  }, [q, navigate])
  const query = useQuery(() => searchDirectory(q), [q])
  const data = query.data
  const scoped = type === "account" || type === "asset" || type === "key"
  const showAccounts = !scoped || type === "account"
  const showAssets = !scoped || type === "asset"
  const showKeys = !scoped || type === "key"
  const showTxs = !scoped
  const empty = data && !data.address && !(
    (showAccounts && data.accounts.length) ||
    (showAssets && data.assets.length) ||
    (showKeys && data.keys.length) ||
    (showTxs && data.txs.length) ||
    data.balances.length
  )
  const emptyTitle = type === "account" ? "No matching accounts" : type === "asset" ? "No matching assets" : type === "key" ? "No matching public keys" : "No exact or prefix matches"
  const emptyBody = type === "account"
    ? "Try a full or prefix account name."
    : type === "asset"
      ? "Try a full or prefix asset symbol."
      : type === "key"
        ? "Enter a public key starting with the network address prefix."
        : "Try a block number, a 40-character transaction id, an account name, or an asset symbol."

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Search" }]} />
      <h1 className="text-2xl font-semibold">{t("Search results")}</h1>
      <p className="mb-4 mt-1 text-sm text-muted">
        {q ? <>{t("Matches for")} <span className="font-medium text-ink">{q}</span></> : t("Type a query in the search bar.")}
      </p>
      {query.loading ? <LoadingBlock /> : null}
      {query.error ? <ErrorBox message={query.error} onRetry={query.reload} /> : null}
      {empty ? <Panel><Empty title={emptyTitle} body={emptyBody} /></Panel> : null}
      {data?.balances.length ? (
        <Panel title={t("Unclaimed balances at this address")} className="mb-4">
          <p className="border-b border-line px-4 py-3 text-xs text-muted">{t("Balance objects (1.15.x) owned by this address, from get_balance_objects. They are mostly genesis allocations that have not been claimed with balance_claim yet.")}</p>
          <ul className="divide-y divide-line" data-balance-results="">
            {data.balances.map((row) => {
              const asset = peekAsset(row.balance.asset_id)
              return (
                <li key={row.id} className="flex min-w-0 items-center justify-between gap-3 px-4 py-3 text-sm">
                  <Link to={`/object/${row.id}`} className={`${linkClass} font-mono text-xs`}>{row.id}</Link>
                  <span className="font-mono text-xs">{formatRaw(row.balance.amount, asset?.precision ?? 5)} {asset?.symbol ?? row.balance.asset_id}</span>
                </li>
              )
            })}
          </ul>
        </Panel>
      ) : null}
      {data?.address && !data.balances.length ? (
        <Panel className="mb-4"><Empty title="No unclaimed balances" body="This address owns no balance objects (1.15.x) on chain now. Claimed or empty balances are removed." /></Panel>
      ) : null}
      {showTxs && data?.txs.length ? (
        <Panel title={t("Transactions")} className="mb-4">
          <ul className="divide-y divide-line">
            {data.txs.map((id) => (
              <li key={id} className="px-4 py-3 text-sm">
                <Link to={`/tx/${id}`} className={`${linkClass} break-all font-mono text-xs`}>{id}</Link>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
      {showKeys && data?.keys.length ? (
        <Panel
          title={t("Key references")}
          extra={<Link to={`/key/${encodeURIComponent(q.trim())}`} className={`${linkClass} text-xs`}>{t("Show key roles")}</Link>}
        >
          <ul className="divide-y divide-line">
            {data.keys.map((id) => (
              <li key={id} className="px-4 py-3 text-sm">
                <AccountLink id={id} />
                <span className="ms-2 font-mono text-xs text-muted">{accountLabel(id) === id ? "" : id}</span>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
      {showAccounts && data?.accounts.length ? (
        <Panel title={t("Accounts")} className="mb-4">
          <ul className="divide-y divide-line">
            {data.accounts.map(([name, id]) => (
              <li key={id} className="flex min-w-0 items-center justify-between gap-3 px-4 py-3 text-sm">
                <AccountLink id={name} />
                <span className="shrink-0 font-mono text-xs text-muted">{id}</span>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
      {showAssets && data?.assets.length ? (
        <Panel title={t("Assets")} className="mb-4">
          <ul className="divide-y divide-line">
            {data.assets.map((asset) => (
              <li key={asset.id} className="flex items-center justify-between px-4 py-3 text-sm">
                <Link to={`/asset/${asset.symbol}`} className={linkClass}>{asset.symbol}</Link>
                <span className="font-mono text-xs text-muted">{asset.id}</span>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
    </div>
  )
}
