import { useState, type ReactNode } from "react"
import { AssetFeeValue } from "../components/AssetFees.tsx"
import { assetFees } from "../lib/assetFees.ts"
import { Link, useSearchParams } from "react-router-dom"
import { AccountLink, AssetLink, Crumbs, ErrorBox, LoadingBlock, Panel } from "../components/widgets.tsx"
import { TableScroll } from "../components/ui/table-scroll.tsx"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { fetchAssetBundle, fetchFullAccount, fetchTicker, type FullAccount } from "../lib/chain.ts"
import { fetchAllPools, fetchPool, poolPrice, type Pool } from "../lib/defi.ts"
import { peekAsset, resolveAssets } from "../lib/directory.ts"
import { db } from "../lib/node.ts"
import { formatInt, formatRaw, membershipOf, protocolPercent } from "../lib/format.ts"
import { useI18n } from "../lib/i18n.tsx"
import { AUDIT_FLAGS } from "../lib/issuerAudit.ts"
import { marketAssetPath } from "../lib/marketPath.ts"
import { coreSymbol } from "../lib/network.ts"
import { linkClass } from "../lib/utils.ts"

type Kind = "account" | "asset" | "pool"

function num(value: unknown): number {
  const n = Number(value ?? 0)
  return Number.isFinite(n) ? n : 0
}

function fmt(value: number | null | undefined, digits = 4): string {
  if (value == null || !Number.isFinite(value)) return "—"
  return value.toLocaleString("en-US", { maximumFractionDigits: digits })
}

export default function Compare() {
  const { t } = useI18n()
  useTitle(t("Side-by-side compare"))
  const [params, setParams] = useSearchParams()
  const rawType = params.get("type")
  const type: Kind = rawType === "asset" || rawType === "pool" ? rawType : "account"
  const defaults: Record<Kind, [string, string]> = { account: ["clone", "committee-account"], asset: ["BTS", "USD"], pool: ["1.19.0", "1.19.1"] }
  const a = params.get("a") ?? defaults[type][0]
  const b = params.get("b") ?? defaults[type][1]
  const [draftA, setDraftA] = useState(a)
  const [draftB, setDraftB] = useState(b)

  function go(nextType: Kind, nextA: string, nextB: string) {
    setParams({ type: nextType, a: nextA.trim(), b: nextB.trim() })
  }

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Side-by-side compare" }]} />
      <h1 className="text-2xl font-semibold">{t("Side-by-side compare")}</h1>
      <p className="mb-4 mt-1 max-w-3xl text-sm text-muted">{t("Compare two accounts, two assets or two liquidity pools side by side. The comparison is stored in the URL so it can be shared.")}</p>
      <div className="mb-4 flex flex-wrap gap-2" role="tablist">
        {([["account", t("Accounts")], ["asset", t("Assets")], ["pool", t("Liquidity pools")]] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={type === id}
            data-compare-tab={id}
            onClick={() => {
              setDraftA(defaults[id][0])
              setDraftB(defaults[id][1])
              go(id, defaults[id][0], defaults[id][1])
            }}
            className={`rounded-md border px-3 py-1.5 text-sm ${type === id ? "border-link bg-link text-white" : "border-line hover:border-link"}`}
          >
            {label}
          </button>
        ))}
      </div>
      <form
        className="mb-4 flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          go(type, draftA, draftB)
        }}
      >
        <label className="text-sm">
          <div className="mb-1 text-xs text-muted">A</div>
          <input value={draftA} onChange={(e) => setDraftA(e.target.value)} className="h-9 w-52 rounded-md border border-line bg-card px-2 font-mono text-sm" aria-label={t("First item")} data-compare-a="" />
        </label>
        <label className="text-sm">
          <div className="mb-1 text-xs text-muted">B</div>
          <input value={draftB} onChange={(e) => setDraftB(e.target.value)} className="h-9 w-52 rounded-md border border-line bg-card px-2 font-mono text-sm" aria-label={t("Second item")} data-compare-b="" />
        </label>
        <button type="submit" className="h-9 rounded-md bg-link px-3 text-sm font-medium text-white">{t("Compare")}</button>
      </form>
      {type === "account" ? <AccountCompare a={a} b={b} /> : type === "asset" ? <AssetCompare a={a} b={b} /> : <PoolCompare a={a} b={b} />}
    </div>
  )
}

type Row = { label: string; a: ReactNode; b: ReactNode; bar?: [number, number]; differs?: boolean }

function CompareTable({ titleA, titleB, rows }: { titleA: ReactNode; titleB: ReactNode; rows: Row[] }) {
  const { t } = useI18n()
  return (
    <Panel title={t("Comparison")}>
      <TableScroll>
        <table className="w-full min-w-[640px] text-start text-sm" data-compare-table="">
          <thead className="bg-canvas text-xs text-muted">
            <tr>
              <th className="px-4 py-2 font-medium">{t("Field")}</th>
              <th className="px-4 py-2 font-medium">{titleA}</th>
              <th className="px-4 py-2 font-medium">{titleB}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((row) => (
              <tr key={row.label} className={row.differs ? "bg-amber-500/5" : undefined}>
                <td className="px-4 py-2 text-muted">{row.label}</td>
                <td className="px-4 py-2">
                  <div>{row.a}</div>
                  {row.bar ? <Bar value={row.bar[0]} max={Math.max(row.bar[0], row.bar[1])} color="bg-sky-500" /> : null}
                </td>
                <td className="px-4 py-2">
                  <div>{row.b}</div>
                  {row.bar ? <Bar value={row.bar[1]} max={Math.max(row.bar[0], row.bar[1])} color="bg-violet-500" /> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
    </Panel>
  )
}

function Bar({ value, max, color }: { value: number; max: number; color: string }) {
  const pct = max > 0 && Number.isFinite(value) ? Math.max(0, Math.min(100, (value / max) * 100)) : 0
  return (
    <div className="mt-1 h-1.5 w-full max-w-xs overflow-hidden rounded bg-canvas">
      <div className={`h-full ${color}`} style={{ width: `${pct}%` }} />
    </div>
  )
}

function usePair<T>(a: string, b: string, load: (id: string) => Promise<T>) {
  return useQuery(async () => {
    const [ra, rb] = await Promise.allSettled([load(a), load(b)])
    return {
      a: ra.status === "fulfilled" ? ra.value : null,
      b: rb.status === "fulfilled" ? rb.value : null,
      errorA: ra.status === "rejected" ? String(ra.reason instanceof Error ? ra.reason.message : ra.reason) : null,
      errorB: rb.status === "rejected" ? String(rb.reason instanceof Error ? rb.reason.message : rb.reason) : null,
    }
  }, [a, b])
}

function PairState({ loading, error, errorA, errorB }: { loading: boolean; error: string | null; errorA: string | null; errorB: string | null }) {
  return (
    <>
      {loading ? <LoadingBlock lines={6} /> : null}
      {error ? <ErrorBox message={error} /> : null}
      {errorA ? <p className="mb-2 text-sm text-danger">A: {errorA}</p> : null}
      {errorB ? <p className="mb-2 text-sm text-danger">B: {errorB}</p> : null}
    </>
  )
}

function accountStats(full: FullAccount) {
  const core = full.balances.find((row) => row.asset_type === "1.3.0")
  const holdings = full.balances
    .filter((row) => row.asset_type !== "1.3.0" && num(row.balance) > 0)
    .map((row) => {
      const asset = peekAsset(row.asset_type)
      return { id: row.asset_type, symbol: asset?.symbol ?? row.asset_type, value: num(row.balance) / 10 ** (asset?.precision ?? 0) }
    })
    .sort((x, y) => y.value - x.value)
    .slice(0, 5)
  return {
    bts: num(core?.balance) / 1e5,
    holdings,
    orders: full.limit_orders?.length ?? 0,
    calls: full.call_orders?.length ?? 0,
    ops: num(full.statistics?.total_ops),
  }
}

function AccountCompare({ a, b }: { a: string; b: string }) {
  const { t } = useI18n()
  const query = usePair(a, b, fetchFullAccount)
  const data = query.data
  const fa = data?.a
  const fb = data?.b
  const sa = fa ? accountStats(fa) : null
  const sb = fb ? accountStats(fb) : null
  const rows: Row[] = fa && fb && sa && sb ? [
    { label: t("Account"), a: <AccountLink id={fa.account.id} />, b: <AccountLink id={fb.account.id} /> },
    { label: "ID", a: <span className="font-mono text-xs">{fa.account.id}</span>, b: <span className="font-mono text-xs">{fb.account.id}</span> },
    { label: t("Membership"), a: t(membershipOf(fa.account.membership_expiration_date).label), b: t(membershipOf(fb.account.membership_expiration_date).label), differs: membershipOf(fa.account.membership_expiration_date).label !== membershipOf(fb.account.membership_expiration_date).label },
    { label: t("Registrar"), a: <AccountLink id={fa.account.registrar} />, b: <AccountLink id={fb.account.registrar} /> },
    { label: t("Referrer"), a: <AccountLink id={fa.account.referrer} />, b: <AccountLink id={fb.account.referrer} /> },
    { label: t("Voting proxy"), a: fa.account.options.voting_account === "1.2.5" ? t("None") : <AccountLink id={fa.account.options.voting_account} />, b: fb.account.options.voting_account === "1.2.5" ? t("None") : <AccountLink id={fb.account.options.voting_account} /> },
    { label: t("Total operations"), a: formatInt(sa.ops), b: formatInt(sb.ops), bar: [sa.ops, sb.ops] },
    { label: t("{sym} balance", { sym: coreSymbol() }), a: fmt(sa.bts, 5), b: fmt(sb.bts, 5), bar: [sa.bts, sb.bts] },
    { label: t("Assets held (non-zero)"), a: formatInt(fa.balances.filter((r) => r.asset_type !== "1.3.0" && num(r.balance) > 0).length), b: formatInt(fb.balances.filter((r) => r.asset_type !== "1.3.0" && num(r.balance) > 0).length) },
    {
      label: t("Top holdings"),
      a: sa.holdings.length ? <ul>{sa.holdings.map((h) => <li key={h.id}><AssetLink id={h.id} /> <span className="font-mono text-xs">{fmt(h.value)}</span></li>)}</ul> : "—",
      b: sb.holdings.length ? <ul>{sb.holdings.map((h) => <li key={h.id}><AssetLink id={h.id} /> <span className="font-mono text-xs">{fmt(h.value)}</span></li>)}</ul> : "—",
    },
    { label: t("Open orders"), a: formatInt(sa.orders), b: formatInt(sb.orders), bar: [sa.orders, sb.orders] },
    { label: t("Debt positions"), a: formatInt(sa.calls), b: formatInt(sb.calls), bar: [sa.calls, sb.calls] },
  ] : []
  return (
    <div>
      <PairState loading={query.loading} error={query.error} errorA={data?.errorA ?? null} errorB={data?.errorB ?? null} />
      {fa && fb ? <CompareTable titleA={fa.account.name} titleB={fb.account.name} rows={rows} /> : null}
    </div>
  )
}

type Bundle = Awaited<ReturnType<typeof fetchAssetBundle>>

async function loadAsset(id: string) {
  const bundle = await fetchAssetBundle(id)
  const symbol = bundle.asset.symbol
  let volume: string | null = null
  let price: string | null = null
  if (symbol !== coreSymbol()) {
    try {
      const ticker = await fetchTicker(coreSymbol(), symbol)
      volume = ticker.base_volume ?? null
      price = ticker.latest ?? null
    } catch {
      volume = null
    }
  }
  let feePool: unknown = 0
  try {
    const rows = await db<Array<{ fee_pool?: string | number } | null>>("get_objects", [[bundle.asset.dynamic_asset_data_id]])
    feePool = rows?.[0]?.fee_pool ?? 0
  } catch {
    feePool = 0
  }
  return { bundle, volume, price, feePool }
}

function AssetCompare({ a, b }: { a: string; b: string }) {
  const { t } = useI18n()
  const query = usePair(a.toUpperCase(), b.toUpperCase(), loadAsset)
  const data = query.data
  const A = data?.a
  const B = data?.b
  const rows: Row[] = []
  if (A && B) {
    const aa = A.bundle.asset
    const bb = B.bundle.asset
    const supply = (x: { bundle: Bundle }) => num(x.bundle.supply) / 10 ** x.bundle.asset.precision
    const pool = (x: { bundle: Bundle; feePool: unknown }) => num(x.feePool) / 1e5
    rows.push(
      { label: t("Asset"), a: <AssetLink id={aa.id} />, b: <AssetLink id={bb.id} /> },
      { label: "ID", a: <span className="font-mono text-xs">{aa.id}</span>, b: <span className="font-mono text-xs">{bb.id}</span> },
      { label: t("Issuer"), a: <AccountLink id={aa.issuer} />, b: <AccountLink id={bb.issuer} />, differs: aa.issuer !== bb.issuer },
      { label: t("Precision"), a: aa.precision, b: bb.precision, differs: aa.precision !== bb.precision },
      { label: t("Current supply"), a: fmt(supply(A), 5), b: fmt(supply(B), 5) },
      { label: t("Max supply"), a: fmt(num(aa.options.max_supply) / 10 ** aa.precision, 2), b: fmt(num(bb.options.max_supply) / 10 ** bb.precision, 2) },
      { label: t("Maker fee"), a: <AssetFeeValue options={aa.options} role="maker" />, b: <AssetFeeValue options={bb.options} role="maker" />, differs: assetFees(aa.options).enabled !== assetFees(bb.options).enabled || (assetFees(aa.options).enabled && assetFees(aa.options).maker !== assetFees(bb.options).maker) },
      { label: t("Taker fee"), a: <AssetFeeValue options={aa.options} role="taker" />, b: <AssetFeeValue options={bb.options} role="taker" />, differs: assetFees(aa.options).enabled !== assetFees(bb.options).enabled || (assetFees(aa.options).enabled && assetFees(aa.options).taker !== assetFees(bb.options).taker) },
      { label: t("Max market fee"), a: formatRaw(assetFees(aa.options).max, aa.precision) + " " + aa.symbol, b: formatRaw(assetFees(bb.options).max, bb.precision) + " " + bb.symbol, differs: formatRaw(assetFees(aa.options).max, aa.precision) !== formatRaw(assetFees(bb.options).max, bb.precision) },
      { label: t("Referral reward"), a: protocolPercent(assetFees(aa.options).reward), b: protocolPercent(assetFees(bb.options).reward), differs: assetFees(aa.options).reward !== assetFees(bb.options).reward },
      { label: t("Fee pool ({sym})", { sym: coreSymbol() }), a: fmt(pool(A), 5), b: fmt(pool(B), 5), bar: [pool(A), pool(B)] },
      { label: t("Latest price ({sym})", { sym: coreSymbol() }), a: A.price ?? "—", b: B.price ?? "—" },
      { label: t("24h volume ({sym})", { sym: coreSymbol() }), a: A.volume ?? "—", b: B.volume ?? "—" },
    )
    for (const flag of AUDIT_FLAGS) {
      const ea = Boolean(num(aa.options.flags) & flag.bit)
      const eb = Boolean(num(bb.options.flags) & flag.bit)
      rows.push({ label: t(flag.label), a: ea ? t("Yes") : t("No"), b: eb ? t("Yes") : t("No"), differs: ea !== eb })
    }
    rows.push({ label: t("Markets"), a: <Link to={marketAssetPath(aa.symbol)} className={linkClass}>{aa.symbol}</Link>, b: <Link to={marketAssetPath(bb.symbol)} className={linkClass}>{bb.symbol}</Link> })
  }
  return (
    <div>
      <PairState loading={query.loading} error={query.error} errorA={data?.errorA ?? null} errorB={data?.errorB ?? null} />
      {A && B ? <CompareTable titleA={A.bundle.asset.symbol} titleB={B.bundle.asset.symbol} rows={rows} /> : null}
      <p className="mt-2 text-xs text-muted">{t("Highlighted rows differ between the two assets.")}</p>
    </div>
  )
}

async function loadPool(ref: string) {
  const clean = ref.trim()
  const id = /^\d+$/.test(clean) ? `1.19.${clean}` : clean
  let pool: Pool | null = null
  if (/^1\.19\.\d+$/.test(id)) pool = await fetchPool(id)
  else {
    const all = await fetchAllPools()
    const want = clean.toUpperCase().replace("/", "_")
    pool = all.find((p) => {
      const sa = peekAsset(p.asset_a)?.symbol
      const sb = peekAsset(p.asset_b)?.symbol
      return `${sa}_${sb}` === want || `${sb}_${sa}` === want
    }) ?? null
    if (pool) await resolveAssets([pool.asset_a, pool.asset_b, pool.share_asset])
  }
  if (!pool) throw new Error(`Liquidity pool ${ref} was not found`)
  return pool
}

function PoolCompare({ a, b }: { a: string; b: string }) {
  const { t } = useI18n()
  const query = usePair(a, b, loadPool)
  const data = query.data
  const pa = data?.a
  const pb = data?.b
  const rows: Row[] = []
  const describe = (p: Pool) => {
    const A = peekAsset(p.asset_a)
    const B = peekAsset(p.asset_b)
    const share = peekAsset(p.share_asset)
    const ra = num(p.balance_a) / 10 ** (A?.precision ?? 0)
    const rb = num(p.balance_b) / 10 ** (B?.precision ?? 0)
    return { A, B, share, ra, rb, price: poolPrice(p, A?.precision ?? 0, B?.precision ?? 0), }
  }
  if (pa && pb) {
    const da = describe(pa)
    const db = describe(pb)
    const pair = (d: ReturnType<typeof describe>) => <span><AssetLink id={d.A?.id} /> / <AssetLink id={d.B?.id} /></span>
    rows.push(
      { label: t("Pool"), a: <Link to={`/pool/${pa.id}`} className={linkClass}>{pa.id}</Link>, b: <Link to={`/pool/${pb.id}`} className={linkClass}>{pb.id}</Link> },
      { label: t("Pair"), a: pair(da), b: pair(db) },
      { label: t("Reserve A"), a: `${fmt(da.ra)} ${da.A?.symbol ?? ""}`, b: `${fmt(db.ra)} ${db.A?.symbol ?? ""}` },
      { label: t("Reserve B"), a: `${fmt(da.rb)} ${da.B?.symbol ?? ""}`, b: `${fmt(db.rb)} ${db.B?.symbol ?? ""}` },
      { label: t("Share asset"), a: <AssetLink id={pa.share_asset} />, b: <AssetLink id={pb.share_asset} /> },
      { label: t("Taker fee"), a: `${(pa.taker_fee_percent / 100).toFixed(2)}%`, b: `${(pb.taker_fee_percent / 100).toFixed(2)}%`, differs: pa.taker_fee_percent !== pb.taker_fee_percent },
      { label: t("Withdrawal fee"), a: `${(pa.withdrawal_fee_percent / 100).toFixed(2)}%`, b: `${(pb.withdrawal_fee_percent / 100).toFixed(2)}%`, differs: pa.withdrawal_fee_percent !== pb.withdrawal_fee_percent },
      { label: t("Pool price (B per A)"), a: fmt(da.price, 8), b: fmt(db.price, 8) },
    )
  }
  return (
    <div>
      <PairState loading={query.loading} error={query.error} errorA={data?.errorA ?? null} errorB={data?.errorB ?? null} />
      {pa && pb ? <CompareTable titleA={pa.id} titleB={pb.id} rows={rows} /> : null}
    </div>
  )
}
