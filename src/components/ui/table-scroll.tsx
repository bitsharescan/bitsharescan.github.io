import { useEffect, useRef, useState, type ReactNode } from "react"
import { useI18n } from "../../lib/i18n.tsx"
import { cn } from "../../lib/utils.ts"

/**
 * Wrapper for every wide table. It scrolls sideways, shows edge shadows, and on phones adds a "swipe" hint (only when
 * the table really overflows) and freezes the identifying first column. When the first header is just a rank ("#"),
 * the first two columns are frozen instead so the account/market name stays visible. A frozen block wider than half the
 * table is skipped.
 */
export function TableScroll({ children, className, hint = true }: { children: ReactNode; className?: string; hint?: boolean }) {
  const { t } = useI18n()
  const ref = useRef<HTMLDivElement>(null)
  const [overflowing, setOverflowing] = useState(false)
  const [frozen, setFrozen] = useState<0 | 1 | 2>(1)

  useEffect(() => {
    const node = ref.current
    if (!node) return
    function measure() {
      const el = ref.current
      if (!el) return
      setOverflowing(el.scrollWidth > el.clientWidth + 2)
      const first = el.querySelector("thead th:first-child, tr:first-child > th:first-child")
      const label = first ? (first.textContent ?? "").trim() : ""
      // Only a numbered or explicitly marked column is an index. Short translated headers such as "账户" are not.
      const rank = first
        ? first.hasAttribute("data-index-column") || label === "#" || /^\p{Nd}+$/u.test(label)
        : false
      const cells = first?.parentElement?.children
      const width = (first as HTMLElement | null)?.offsetWidth ?? 0
      const frozenWidth = rank && cells?.[1] ? width + (cells[1] as HTMLElement).offsetWidth : width
      // Freezing more than half the viewport would leave no room for the scrolling columns.
      // If an index column and the next column do not fit together, keep the index column frozen when it fits.
      if (frozenWidth <= el.clientWidth * 0.5) setFrozen(rank ? 2 : 1)
      else setFrozen(rank && width <= el.clientWidth * 0.5 ? 1 : 0)
      if (rank) el.style.setProperty("--bx-col1", `${width}px`)
    }
    measure()
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure)
    observer?.observe(node)
    const table = node.querySelector("table")
    if (table) observer?.observe(table)
    return () => observer?.disconnect()
  })

  return (
    <div className="bx-tablewrap">
      {hint && overflowing ? (
        <p className="bx-swipe">
          {t("Swipe sideways to see all columns →").replace(/\s*→\s*$/, "")} <span className="inline-block rtl:rotate-180" aria-hidden="true">→</span>
        </p>
      ) : null}
      <div ref={ref} data-sticky={frozen} className={cn("bx-scroll bx-sticky overflow-x-auto", className)} tabIndex={overflowing ? 0 : undefined}>
        {children}
      </div>
    </div>
  )
}
