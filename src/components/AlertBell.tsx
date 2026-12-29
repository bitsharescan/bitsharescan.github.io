import { Bell } from "lucide-react"
import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { Link } from "react-router-dom"
import { getRuleStore, markAllRead, startRuleChecker, subscribeRules, unreadCount } from "../lib/alertRules.ts"
import { useI18n } from "../lib/i18n.tsx"
import { linkClass } from "../lib/utils.ts"

export function useRuleStore() {
  return useSyncExternalStore(subscribeRules, getRuleStore, getRuleStore)
}

/** Header bell: unread triggered alerts from the local alert rules, with a small dropdown. */
export function AlertBell() {
  const { t } = useI18n()
  const store = useRuleStore()
  const unread = unreadCount(store)
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => startRuleChecker(), [])
  useEffect(() => {
    if (!open) return
    const onPointer = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false)
    }
    window.addEventListener("pointerdown", onPointer)
    window.addEventListener("keydown", onKey)
    return () => {
      window.removeEventListener("pointerdown", onPointer)
      window.removeEventListener("keydown", onKey)
    }
  }, [open])

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        className="relative inline-flex h-10 w-10 items-center justify-center rounded-md text-muted hover:bg-canvas hover:text-ink"
        aria-label={unread ? t("Alerts ({n} unread)", { n: unread }) : t("Alerts")}
        title={t("Alerts")}
        aria-expanded={open}
        data-alert-bell=""
        onClick={() => setOpen((v) => !v)}
      >
        <Bell className="h-5 w-5" />
        {unread ? (
          <span className="absolute end-1 top-1 min-w-4 rounded-full bg-red-600 px-1 text-center text-[10px] font-semibold leading-4 text-white" data-alert-badge="">
            {unread > 99 ? "99+" : unread}
          </span>
        ) : null}
      </button>
      {open ? (
        <div className="absolute end-0 top-full z-50 w-80 max-w-[calc(100vw-1.5rem)] pt-1">
          <div className="rounded-lg border border-line bg-card p-3 shadow-lg">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-semibold">{t("Alerts")}</span>
              {unread ? (
                <button type="button" className="text-xs text-link hover:underline" onClick={() => markAllRead()}>
                  {t("Mark all read")}
                </button>
              ) : null}
            </div>
            {!store.events.length ? <p className="text-xs text-muted">{t("No alerts triggered yet.")}</p> : null}
            <ul className="max-h-72 space-y-2 overflow-auto">
              {store.events.slice(0, 8).map((event) => (
                <li key={event.id} className={`text-xs ${event.read ? "text-muted" : "text-ink"}`}>
                  <Link to={event.path} className={linkClass} onClick={() => setOpen(false)}>
                    {event.message}
                  </Link>
                  <div className="text-[10px] text-muted">{new Date(event.at).toLocaleString()}</div>
                </li>
              ))}
            </ul>
            <Link to="/watchlist?tab=alerts" className={`mt-2 inline-block text-xs ${linkClass}`} onClick={() => setOpen(false)}>
              {t("Manage alert rules")}
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  )
}
