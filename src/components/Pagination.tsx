import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react"
import { useEffect, useId, useState, type FormEvent, type ReactNode } from "react"
import { useSearchParams } from "react-router-dom"
import { formatInt } from "../lib/format.ts"
import { useI18n } from "../lib/i18n.tsx"
import { cn } from "../lib/utils.ts"

/** Rows-per-page choices, as on TronScan / Etherscan. */
export const PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const

/** Elasticsearch refuses "from + size" beyond this many hits. */
export const ES_RESULT_WINDOW = 10_000

/** Largest page reachable with plain ES "from" paging for this page size. */
export function esWindowMaxPage(pageSize: number, window = ES_RESULT_WINDOW) {
  return Math.max(1, Math.floor(window / Math.max(1, pageSize)))
}

/** Page number from the URL ("page", 1-based). */
export function readPage(params: URLSearchParams, key = "page") {
  const value = Math.floor(Number(params.get(key) || "1"))
  return Number.isFinite(value) && value >= 1 ? value : 1
}

/** Rows per page from the URL ("ps"); anything outside the options falls back to the list's default. */
export function readPageSize(params: URLSearchParams, fallback: number, options: readonly number[] = PAGE_SIZE_OPTIONS, key = "ps") {
  const value = Number(params.get(key))
  return options.includes(value) ? value : fallback
}

/**
 * Page and page size for a URL-paged list. Changing the page keeps every other query parameter
 * (tab, type, view, filters...); changing the page size also returns to page 1.
 * Defaults are left out of the URL, and page 1 is left out too.
 */
export function useUrlPaging(
  defaultPageSize: number,
  options?: { pageKey?: string; sizeKey?: string; choices?: readonly number[]; /** Clamp the page (ES window lists). */ windowed?: boolean },
) {
  const [params, setParams] = useSearchParams()
  const pageKey = options?.pageKey ?? "page"
  const sizeKey = options?.sizeKey ?? "ps"
  const pageSize = readPageSize(params, defaultPageSize, options?.choices ?? PAGE_SIZE_OPTIONS, sizeKey)
  const requested = readPage(params, pageKey)
  const page = options?.windowed ? Math.min(requested, esWindowMaxPage(pageSize)) : requested

  function write(next: { page?: number; pageSize?: number }) {
    setParams((prev) => {
      const copy = new URLSearchParams(prev)
      if (next.pageSize != null) {
        if (next.pageSize === defaultPageSize) copy.delete(sizeKey)
        else copy.set(sizeKey, String(next.pageSize))
        copy.delete(pageKey)
      }
      if (next.page != null) {
        if (next.page <= 1) copy.delete(pageKey)
        else copy.set(pageKey, String(next.page))
      }
      return copy
    })
  }

  return {
    page,
    pageSize,
    setPage: (next: number) => write({ page: next }),
    setPageSize: (next: number) => write({ pageSize: next }),
  }
}

/** Page and page size kept in component state, for lists that do not use the URL. */
export function useLocalPaging(defaultPageSize: number) {
  const [page, setPage] = useState(1)
  const [pageSize, setSize] = useState(defaultPageSize)
  return {
    page,
    pageSize,
    setPage,
    setPageSize: (next: number) => {
      setSize(next)
      setPage(1)
    },
    reset: () => setPage(1),
  }
}

export type PaginationProps = {
  page: number
  pageSize: number
  onPageChange: (page: number) => void
  /** Omit to hide the rows-per-page selector. */
  onPageSizeChange?: (size: number) => void
  pageSizeOptions?: readonly number[]
  /** Total rows, when known. */
  total?: number | null
  /** The total is a lower bound ("1,234+"): the real last page may be further on, so Last is hidden. */
  totalIsLowerBound?: boolean
  /** Whether a next page exists. Defaults to "page < last page" when the total is known. */
  hasNext?: boolean
  /**
   * Largest page that can be opened (for example the ES 10,000-hit window). Last and the jump box stop here,
   * and a note says how many rows can be browsed.
   */
  maxPage?: number
  /** Rows behind maxPage, for the note. Defaults to maxPage * pageSize. */
  windowRows?: number
  /**
   * Cursor paging that can only step forward one page or back to pages already visited
   * (asset operations, the node asset list). Last and jump are hidden; First still works.
   */
  sequential?: boolean
  /** Already translated unit for the summary, for example "operations". */
  unit?: string
  /** Replaces the computed summary on the left. */
  summary?: ReactNode
  /** Hide the bar when everything fits on one page at the smallest choice (default true). */
  hideWhenSinglePage?: boolean
  className?: string
}

const buttonClass =
  "inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-md border border-line bg-card px-2 text-xs font-medium text-ink transition-colors hover:border-link hover:text-link disabled:pointer-events-none disabled:opacity-40"

export function Pagination({
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = PAGE_SIZE_OPTIONS,
  total,
  totalIsLowerBound = false,
  hasNext,
  maxPage,
  windowRows,
  sequential = false,
  unit,
  summary,
  hideWhenSinglePage = true,
  className,
}: PaginationProps) {
  const { t, lang } = useI18n()
  const inputId = useId()
  const [jump, setJump] = useState("")
  const knownTotal = typeof total === "number" && Number.isFinite(total) && total >= 0 ? total : null
  const totalPages = knownTotal != null ? Math.max(1, Math.ceil(knownTotal / pageSize)) : undefined
  const windowCap = maxPage != null && Number.isFinite(maxPage) ? Math.max(1, Math.floor(maxPage)) : undefined
  const capped = windowCap != null && (totalPages == null || totalPages > windowCap)
  // Last page that can be opened: the total's last page, limited by the window.
  const lastPage = totalPages != null ? (windowCap != null ? Math.min(totalPages, windowCap) : totalPages) : undefined
  const jumpLimit = sequential ? undefined : lastPage ?? windowCap
  const canLast = !sequential && lastPage != null && (!totalIsLowerBound || (capped && totalPages != null && totalPages > (windowCap ?? 0)))
  const nextAvailable = hasNext ?? (lastPage != null ? page < lastPage || (totalIsLowerBound && capped && page < (windowCap ?? 0)) : false)
  const atWindowEnd = windowCap != null && page >= windowCap
  const nextEnabled = nextAvailable && !atWindowEnd
  const choices = pageSizeOptions.includes(pageSize) ? [...pageSizeOptions] : [...pageSizeOptions, pageSize].sort((a, b) => a - b)

  useEffect(() => {
    setJump("")
  }, [page, pageSize])

  if (
    hideWhenSinglePage &&
    page <= 1 &&
    !nextEnabled &&
    (knownTotal == null ? !onPageSizeChange : knownTotal <= Math.min(...choices))
  ) {
    return null
  }

  function go(next: number) {
    let target = Math.floor(next)
    if (!Number.isFinite(target)) return
    target = Math.max(1, target)
    if (jumpLimit != null) target = Math.min(target, jumpLimit)
    else if (windowCap != null) target = Math.min(target, windowCap)
    if (target !== page) onPageChange(target)
  }

  function submitJump(event: FormEvent) {
    event.preventDefault()
    const target = Number(jump)
    if (!jump.trim() || !Number.isFinite(target)) return
    go(target)
    setJump("")
  }

  const from = (page - 1) * pageSize + 1
  const to = knownTotal != null ? Math.min(page * pageSize, Math.max(knownTotal, (page - 1) * pageSize)) : page * pageSize
  let summaryNode: ReactNode = summary
  if (summaryNode === undefined) {
    if (knownTotal != null) {
      const count = (totalIsLowerBound ? "≥ " : "") + formatInt(knownTotal)
      summaryNode = (
        <>
          {to >= from && from <= knownTotal ? t("Showing {from}–{to} of {total}", { from: formatInt(from), to: formatInt(to), total: count }) : t("{n} rows", { n: count })}
          {unit && lang === "en" ? " " + unit : ""}
        </>
      )
    } else summaryNode = null
  }
  const browsable = windowRows ?? (windowCap ?? 1) * pageSize
  const windowNote = capped && knownTotal != null && knownTotal > browsable ? t("Only the first {n} rows can be browsed.", { n: formatInt(browsable) }) : null

  const pagesLabel = totalPages != null ? (totalIsLowerBound && !capped ? totalPages : (lastPage ?? totalPages)) : undefined

  return (
    <nav
      className={cn("flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line px-4 py-2.5 text-xs text-muted", className)}
      aria-label={t("Pagination")}
      data-pagination=""
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1" data-pagination-summary="">
        {summaryNode ? <span>{summaryNode}</span> : null}
        {windowNote ? <span className="text-amber-700 dark:text-amber-400" title={windowNote} data-pagination-window="">{windowNote}</span> : null}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {onPageSizeChange ? (
          <label className="me-1 inline-flex items-center gap-1.5">
            <span className="whitespace-nowrap">{t("Show rows")}</span>
            <select
              value={pageSize}
              onChange={(event) => onPageSizeChange(Number(event.target.value))}
              aria-label={t("Rows per page")}
              data-pagination-size=""
              className="h-8 rounded-md border border-line bg-card px-1.5 text-xs text-ink"
            >
              {choices.map((choice) => (
                <option key={choice} value={choice}>{choice}</option>
              ))}
            </select>
          </label>
        ) : null}
        <button type="button" className={buttonClass} disabled={page <= 1} onClick={() => go(1)} aria-label={t("First page")} title={t("First page")} data-pagination-first="">
          <ChevronsLeft className="h-3.5 w-3.5 rtl:rotate-180" />
          <span className="hidden sm:inline">{t("First")}</span>
        </button>
        <button type="button" className={buttonClass} disabled={page <= 1} onClick={() => go(page - 1)} aria-label={t("Previous")} title={t("Previous")} data-pagination-prev="">
          <ChevronLeft className="h-3.5 w-3.5 rtl:rotate-180" />
          <span className="hidden sm:inline">{t("Previous")}</span>
        </button>
        <span className="whitespace-nowrap px-1.5 tabular-nums text-ink" aria-live="polite" data-pagination-page="">
          {pagesLabel != null && !sequential
            ? t("Page {page} of {pages}", { page: formatInt(page), pages: (totalIsLowerBound && !capped ? "≥ " : "") + formatInt(pagesLabel) })
            : t("Page {page}", { page: formatInt(page) })}
        </span>
        <button type="button" className={buttonClass} disabled={!nextEnabled} onClick={() => go(page + 1)} aria-label={t("Next")} title={t("Next")} data-pagination-next="">
          <span className="hidden sm:inline">{t("Next")}</span>
          <ChevronRight className="h-3.5 w-3.5 rtl:rotate-180" />
        </button>
        {sequential ? null : (
          <button
            type="button"
            className={buttonClass}
            disabled={!canLast || (lastPage != null && page >= lastPage)}
            onClick={() => lastPage != null && go(lastPage)}
            aria-label={t("Last page")}
            title={canLast ? t("Last page") : t("The last page is not known.")}
            data-pagination-last=""
          >
            <span className="hidden sm:inline">{t("Last page")}</span>
            <ChevronsRight className="h-3.5 w-3.5 rtl:rotate-180" />
          </button>
        )}
        {jumpLimit != null && jumpLimit > 1 ? (
          <form className="ms-1 inline-flex items-center gap-1" onSubmit={submitJump} data-pagination-jump="">
            <label htmlFor={inputId} className="whitespace-nowrap">{t("Go to page")}</label>
            <input
              id={inputId}
              value={jump}
              onChange={(event) => setJump(event.target.value.replace(/[^\d]/g, ""))}
              inputMode="numeric"
              placeholder={String(page)}
              aria-label={t("Go to page")}
              className="h-8 w-14 rounded-md border border-line bg-card px-2 text-xs text-ink outline-none focus:border-link"
            />
            <button type="submit" className={buttonClass} disabled={!jump.trim()}>{t("Go")}</button>
          </form>
        ) : null}
      </div>
    </nav>
  )
}
