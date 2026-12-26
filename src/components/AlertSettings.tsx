import { useEffect, useState } from "react"
import { useAlertSettings } from "./AlertRunner.tsx"
import { Panel } from "./widgets.tsx"
import { enableAlerts, notificationPermission, setAlertSettings, showNotification } from "../lib/alerts.ts"
import { useI18n } from "../lib/i18n.tsx"
import { coreSymbol } from "../lib/network.ts"


/** Opt-in panel for browser notifications about watched accounts and large transfers. */
export function AlertSettingsPanel() {
  const { t } = useI18n()
  const settings = useAlertSettings()
  const [permission, setPermission] = useState(notificationPermission())
  const [threshold, setThreshold] = useState(String(settings.threshold))
  useEffect(() => setThreshold(String(settings.threshold)), [settings.threshold])
  const on = settings.enabled && permission === "granted"

  async function toggle() {
    if (on) {
      setAlertSettings({ enabled: false })
      return
    }
    setPermission(await enableAlerts())
  }

  return (
    <Panel title="Browser notifications" className="mb-4">
      <div className="space-y-3 p-4 text-sm" data-alert-settings="">
        <p className="text-muted">
          {t("Get a desktop notification when a watched account sends, receives, has an order filled or is margin called, or when any transfer above a threshold lands in a block. Checks run every few seconds while a BitSharesScan tab is open; nothing is sent to a server.")}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={toggle}
            disabled={permission === "unsupported" || permission === "denied"}
            className={`h-9 rounded-md px-4 font-medium disabled:opacity-50 ${on ? "border border-line bg-card text-ink" : "bg-link text-white"}`}
          >
            {on ? t("Turn off notifications") : t("Turn on notifications")}
          </button>
          {on ? (
            <button type="button" onClick={() => showNotification("BitSharesScan", t("Notifications are working."), "/watchlist", "test")} className="h-9 rounded-md border border-line px-3 text-ink">
              {t("Send a test notification")}
            </button>
          ) : null}
          <span className="text-xs text-muted">
            {permission === "unsupported"
              ? t("This browser does not support notifications.")
              : permission === "denied"
                ? t("Notifications are blocked for this site in the browser settings.")
                : on
                  ? t("On")
                  : t("Off")}
          </span>
        </div>
        <fieldset disabled={!on} className="space-y-2 disabled:opacity-60">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={settings.watchlist} onChange={(event) => setAlertSettings({ watchlist: event.target.checked })} />
            {t("Watched accounts: transfers, order fills and margin calls")}
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={settings.security}
              disabled={!settings.watchlist}
              onChange={(event) => setAlertSettings({ security: event.target.checked })}
            />
            {t("Watched accounts: account permission updates, created proposals and expired credit deals")}
          </label>
          <label className="flex flex-wrap items-center gap-2">
            <input type="checkbox" checked={settings.largeTransfers} onChange={(event) => setAlertSettings({ largeTransfers: event.target.checked })} />
            {t("Any transfer worth at least")}
            <input
              type="number"
              min={1}
              inputMode="numeric"
              value={threshold}
              onChange={(event) => setThreshold(event.target.value)}
              onBlur={() => {
                const value = Number(threshold)
                if (Number.isFinite(value) && value > 0) setAlertSettings({ threshold: value })
                else setThreshold(String(settings.threshold))
              }}
              className="h-8 w-36 rounded-md border border-line bg-card px-2 font-mono"
              aria-label={t("Threshold")}
            />
            {coreSymbol()}
          </label>
        </fieldset>
      </div>
    </Panel>
  )
}
