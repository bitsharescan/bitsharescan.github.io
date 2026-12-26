/** Opt-in browser notification settings. The polling engine (alertEngine.ts) is only loaded once alerts are on. */
export type AlertSettings = {
  enabled: boolean
  watchlist: boolean
  largeTransfers: boolean
  /** Watched accounts: also notify on account permission updates (6), created proposals (22) and expired credit deals (74). */
  security: boolean
  /** Minimum transfer value in the core asset (BTS) for a large-transfer alert. */
  threshold: number
}

const KEY = "bitscan.alerts"
export const DEFAULT_ALERTS: AlertSettings = { enabled: false, watchlist: true, largeTransfers: false, security: false, threshold: 1_000_000 }

const listeners = new Set<() => void>()
let cache: AlertSettings | null = null

export function getAlertSettings(): AlertSettings {
  if (cache) return cache
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "null") as Partial<AlertSettings> | null
    cache = {
      enabled: raw?.enabled === true,
      watchlist: raw?.watchlist !== false,
      largeTransfers: raw?.largeTransfers === true,
      security: raw?.security === true,
      threshold: Number.isFinite(raw?.threshold) && (raw?.threshold ?? 0) > 0 ? Number(raw?.threshold) : DEFAULT_ALERTS.threshold,
    }
  } catch {
    cache = { ...DEFAULT_ALERTS }
  }
  return cache
}

export function setAlertSettings(patch: Partial<AlertSettings>) {
  cache = { ...getAlertSettings(), ...patch }
  try {
    localStorage.setItem(KEY, JSON.stringify(cache))
  } catch {
    /* private mode */
  }
  for (const fn of listeners) fn()
}

export function subscribeAlerts(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export function notificationsSupported(): boolean {
  return typeof window !== "undefined" && "Notification" in window
}

export function notificationPermission(): NotificationPermission | "unsupported" {
  return notificationsSupported() ? Notification.permission : "unsupported"
}

/** Ask for permission (must run from a click). Turns alerts on only when granted. */
export async function enableAlerts(): Promise<NotificationPermission | "unsupported"> {
  if (!notificationsSupported()) return "unsupported"
  const result = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission
  setAlertSettings({ enabled: result === "granted" })
  return result
}

export function showNotification(title: string, body: string, path?: string, tag?: string) {
  if (!notificationsSupported() || Notification.permission !== "granted") return
  try {
    const note = new Notification(title, { body, tag, icon: `${import.meta.env.BASE_URL}favicon-32.png` })
    note.onclick = () => {
      window.focus()
      if (path) window.location.hash = `#${path}`
      note.close()
    }
  } catch {
    /* some mobile browsers only allow notifications from a service worker */
    void navigator.serviceWorker?.getRegistration?.().then((reg) => reg?.showNotification(title, { body, tag, data: { path } }))
  }
}
