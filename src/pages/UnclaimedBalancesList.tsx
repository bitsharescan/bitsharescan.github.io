import { Link } from "react-router-dom"
import { FormatTime } from "../components/Now.tsx"
import { Crumbs, Empty, ErrorBox, LoadingBlock, Panel } from "../components/widgets.tsx"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { formatInt, formatRaw } from "../lib/format.ts"
import { useI18n } from "../lib/i18n.tsx"
import { currentNetwork } from "../lib/network.ts"
import { linkClass } from "../lib/utils.ts"
import { TableScroll } from "../components/ui/table-scroll.tsx"
import { Pagination, useUrlPaging } from "../components/Pagination.tsx"

/** Row: [id without "1.15.", owner address, raw amount, flags (1 vesting, 2 partly claimed), last claim time when flag 2]. */
type RankingRow = [number, string, number, number, string?]
type Ranking = { generatedAt: string; headBlock: number; asset: string; precision: number; count: number; rows: RankingRow[] }

const PAGE_SIZE = 100
let cached: Promise<Ranking> | null = null

/** Loaded only when this page opens: the full list is a few MB and the network page must not download it. */
function loadRanking(): Promise<Ranking> {
  if (!cached) {
    cached = fetch(`${import.meta.env.BASE_URL}data/unclaimed-bts-ranking.json`)
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        return response.json() as Promise<Ranking>
      })
      .catch((error) => {
        cached = null
        throw error
      })
  }
  return cached
}

export default function UnclaimedBalancesList() {
  const { t } = useI18n()
  useTitle("All unclaimed BTS balances")
  
  const mainnet = currentNetwork() === "mainnet"
  const query = useQuery(() => (mainnet ? loadRanking() : Promise.resolve(null)), [mainnet])
  const data = query.data
  const total = data?.rows.length ?? 0
  const { page: requestedPage, pageSize, setPage, setPageSize } = useUrlPaging(PAGE_SIZE)
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const page = Math.min(pages, requestedPage)
  const offset = (page - 1) * pageSize
  const rows = data ? data.rows.slice(offset, offset + pageSize) : []


  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Network", to: "/network" }, { label: "All unclaimed BTS balances" }]} />
      <h1 className="text-2xl font-semibold">{t("All unclaimed BTS balances")}</h1>
      <p className="mb-4 mt-1 max-w-3xl text-sm text-muted">
        {t("Every BTS balance object (1.15.x) in the snapshot, largest first; equal amounts are ordered by object id. Claims made after the snapshot time are not reflected. Open an object for its live state.")}
      </p>
      {!mainnet ? (
        <Panel><Empty title="The unclaimed balance list is only available on mainnet." /></Panel>
      ) : (
        <Panel>
          {query.loading ? <LoadingBlock lines={10} /> : null}
          {query.error ? <div className="p-4"><ErrorBox message={query.error} onRetry={query.reload} /></div> : null}
          {data ? (
            <>
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-4 py-3 text-xs text-muted">
                <span>{t("Snapshot time")} <FormatTime time={data.generatedAt.replace(/Z$/, "")} /></span>
                <span>{t("block {n}", { n: formatInt(data.headBlock) })}</span>
                <span>{t("{n} objects", { n: formatInt(total) })}</span>
              </p>
              <TableScroll data-unclaimed-ranking="">
                <table className="w-full min-w-[820px] text-start text-sm">
                  <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
                    <tr>
                      <th className="px-4 py-2.5 text-end font-medium">{t("Rank")}</th>
                      <th className="px-4 py-2.5 text-start font-medium">{t("Object")}</th>
                      <th className="px-4 py-2.5 text-start font-medium">{t("Owner address")}</th>
                      <th className="px-4 py-2.5 text-end font-medium">{t("Amount (BTS)")}</th>
                      <th className="px-4 py-2.5 text-start font-medium">{t("Status")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {rows.map((row, index) => {
                      const id = `1.15.${row[0]}`
                      return (
                        <tr key={row[0]}>
                          <td className="px-4 py-2 text-end font-mono text-xs text-muted">{formatInt(offset + index + 1)}</td>
                          <td className="px-4 py-2"><Link to={`/object/${id}`} className={`${linkClass} font-mono text-xs`}>{id}</Link></td>
                          <td className="px-4 py-2 font-mono text-xs text-muted">{row[1]}</td>
                          <td className="px-4 py-2 text-end font-mono text-xs">{formatRaw(row[2], data.precision)}</td>
                          <td className="px-4 py-2 text-xs">
                            <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              {row[3] & 1 ? <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">{t("With a vesting policy")}</span> : null}
                              {row[3] & 2 ? (
                                <span className="inline-flex items-center gap-1">
                                  <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-800">{t("Partly claimed")}</span>
                                  {row[4] ? <span className="text-muted">{t("Last claim")} <FormatTime time={row[4]} /></span> : null}
                                </span>
                              ) : null}
                            </span>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </TableScroll>
              <Pagination
                page={page}
                pageSize={pageSize}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
                total={total}
                unit={t("rows")}
              />
            </>
          ) : null}
        </Panel>
      )}
    </div>
  )
}
