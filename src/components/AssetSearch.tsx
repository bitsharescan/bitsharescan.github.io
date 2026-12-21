import { useEffect, useState } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { FormatTime } from "./Now.tsx"
import { AccountLink, Empty, ErrorBox, LoadingBlock } from "./widgets.tsx"
import { useQuery } from "../hooks/useQuery.ts"
import { fetchCreationYears, FILTER_FLAGS, searchAssets, type AssetFilters, type AssetHit } from "../lib/assetSearch.ts"
import { resolveAccounts, flagNames } from "../lib/directory.ts"
import { compactNumber, formatInt, formatTrimmed, timeAgo } from "../lib/format.ts"
import { useI18n } from "../lib/i18n.tsx"
import { cn, linkClass } from "../lib/utils.ts"
import { TableScroll } from "./ui/table-scroll.tsx"
import { esWindowMaxPage, Pagination, useUrlPaging } from "../components/Pagination.tsx"

const PAGE_SIZE = 50

/** Search box, type/year/sort selects and flag chips; every control lives in the URL query string. */
export function AssetFilterBar({ filters, showSort = true }: { filters: AssetFilters; showSort?: boolean }) {
  const { t } = useI18n()
  const [params, setParams] = useSearchParams()
  const [text, setText] = useState(filters.q)
  const years = useQuery(() => fetchCreationYears(), [])

  useEffect(() => setText(filters.q), [filters.q])

  const update = (changes: Record<string, string | null>) => {
    const copy = new URLSearchParams(params)
    for (const [key, value] of Object.entries(changes)) {
      if (value) copy.set(key, value)
      else copy.delete(key)
    }
    copy.delete("page")
    copy.delete("asset")
    setParams(copy)
  }

  useEffect(() => {
    if (text.trim() === filters.q) return
    const timer = setTimeout(() => update({ q: text.trim() || null, sort: null }), 350)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text])

  const active = Boolean(filters.q || filters.type || filters.year || filters.flags || filters.issuer)
  const selectClass = "h-8 rounded-lg border border-line bg-card px-2 text-xs text-ink"
  return (
    <div className="space-y-2 border-b border-line px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={t("Search symbol, description or issuer")}
          aria-label={t("Search assets")}
          className="h-8 min-w-[14rem] flex-1 rounded-lg border border-line bg-card px-3 text-sm text-ink sm:max-w-sm"
        />
        <select value={filters.type} onChange={(event) => update({ type: event.target.value || null })} className={selectClass} aria-label={t("Asset type")}>
          <option value="">{t("All types")}</option>
          <option value="uia">{t("User-issued (UIA)")}</option>
          <option value="smart">{t("Smartcoin")}</option>
          <option value="pm">{t("Prediction market")}</option>
        </select>
        <select value={filters.year ?? ""} onChange={(event) => update({ year: event.target.value || null })} className={selectClass} aria-label={t("Created in")}>
          <option value="">{t("Any creation year")}</option>
          {(years.data ?? []).map((entry) => (
            <option key={entry.year} value={entry.year}>{entry.year} ({formatInt(entry.count)})</option>
          ))}
        </select>
        {showSort ? (
          <select value={filters.sort} onChange={(event) => update({ sort: event.target.value })} className={selectClass} aria-label={t("Sort by")}>
            {filters.q ? <option value="relevance">{t("Best match")}</option> : null}
            <option value="symbol">{t("Symbol A–Z")}</option>
            <option value="newest">{t("Newest first")}</option>
            <option value="oldest">{t("Oldest first")}</option>
          </select>
        ) : null}
        {active ? (
          <button
            type="button"
            onClick={() => update({ q: null, type: null, year: null, flags: null, issuer: null, sort: null })}
            className="h-8 rounded-lg border border-line px-3 text-xs font-medium text-ink hover:bg-row"
          >
            {t("Clear filters")}
          </button>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="me-1 text-xs text-muted">{t("Flags")}</span>
        {FILTER_FLAGS.map(([bit, label]) => {
          const on = (filters.flags & bit) === bit
          return (
            <button
              key={bit}
              type="button"
              aria-pressed={on}
              onClick={() => {
                const next = on ? filters.flags & ~bit : filters.flags | bit
                update({ flags: next ? String(next) : null })
              }}
              className={cn(
                "rounded-full border px-2.5 py-0.5 text-xs",
                on ? "border-link bg-link/10 font-medium text-link" : "border-line text-muted hover:text-ink",
              )}
            >
              {t(label)}
            </button>
          )
        })}
        {filters.issuer ? (
          <button
            type="button"
            onClick={() => update({ issuer: null })}
            className="ms-2 rounded-full border border-link bg-link/10 px-2.5 py-0.5 text-xs font-medium text-link"
          >
            {t("Issuer")}: {filters.issuer} ×
          </button>
        ) : null}
      </div>
    </div>
  )
}

function TypeBadge({ row }: { row: AssetHit }) {
  const { t } = useI18n()
  if (row.predictionMarket) return <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-700">{t("Prediction market")}</span>
  if (row.smart) return <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700">{t("Smartcoin")}</span>
  return <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">{t("UIA")}</span>
}

/** ES-backed result table (search, filters, or the newest-first feed). */
export function AssetSearchResults({ filters }: { filters: AssetFilters }) {
  const { t } = useI18n()
  const { page, pageSize, setPage, setPageSize } = useUrlPaging(PAGE_SIZE, { windowed: true })
  const key = JSON.stringify(filters)
  const query = useQuery(async () => {
    const result = await searchAssets(filters, page, pageSize)
    await resolveAccounts(result.rows.map((row) => row.issuer)).catch(() => undefined)
    return result
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, page, pageSize])
  const data = query.data
  return (
    <div>
      {query.loading && !data ? <LoadingBlock /> : null}
      {query.error ? <div className="p-4"><ErrorBox message={query.error} onRetry={query.reload} /></div> : null}
      {data ? (
        <p className="px-4 pt-3 text-xs text-muted">
          {t("{n} matching assets", { n: `${formatInt(data.total)}${data.totalExact ? "" : "+"}` })}
        </p>
      ) : null}
      {data && !data.rows.length ? <Empty title={t("No assets match these filters.")} /> : null}
      {data?.rows.length ? (
        <TableScroll>
          <table className="w-full min-w-[900px] text-start text-sm">
            <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">{t("Symbol")}</th>
                <th className="px-4 py-2.5 font-medium">{t("Description")}</th>
                <th className="px-4 py-2.5 font-medium">{t("Issuer")}</th>
                <th className="px-4 py-2.5 font-medium">{t("Created")}</th>
                <th className="px-4 py-2.5 font-medium">{t("Flags")}</th>
                <th className="px-4 py-2.5 text-end font-medium">{t("Supply")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {data.rows.map((row) => {
                const flags = flagNames(row.flags)
                return (
                  <tr key={row.id} className="hover:bg-row">
                    <td className="px-4 py-3">
                      <Link to={`/asset/${row.symbol}`} className={linkClass}>{row.symbol}</Link>
                      <div className="mt-0.5 flex items-center gap-1.5">
                        <span className="font-mono text-[11px] text-muted">{row.id}</span>
                        <TypeBadge row={row} />
                      </div>
                    </td>
                    <td className="max-w-xs truncate px-4 py-3 text-muted">{row.description || "—"}</td>
                    <td className="px-4 py-3 text-xs"><AccountLink id={row.issuer} showTags={false} /></td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-muted">
                      {row.creationTime ? <><FormatTime time={row.creationTime} /><div className="text-[11px]">{timeAgo(row.creationTime)}</div></> : "—"}
                    </td>
                    <td className="max-w-[14rem] px-4 py-3 text-xs text-muted" title={flags.join(", ")}>
                      {flags.length ? `${flags.slice(0, 2).join(", ")}${flags.length > 2 ? ` +${flags.length - 2}` : ""}` : "—"}
                    </td>
                    <td className="px-4 py-3 text-end font-mono tabular-nums">
                      {row.supply == null ? "—" : compactSupply(row.supply, row.precision)}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </TableScroll>
      ) : null}
      {data ? (
        <Pagination
          page={page}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          total={data.total}
          totalIsLowerBound={!data.totalExact}
          maxPage={esWindowMaxPage(pageSize)}
          unit={t("assets")}
        />
      ) : null}
    </div>
  )
}

function compactSupply(raw: number, precision: number) {
  const value = raw / 10 ** precision
  return value >= 1e7 ? compactNumber(value) : formatTrimmed(value, Math.min(precision, 4), 0)
}
