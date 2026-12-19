import { useEffect, useState, useSyncExternalStore } from "react"
import { Link } from "react-router-dom"
import {
  ensureAccountRoleTags,
  exchangeLogoUrl,
  labelPath,
  ROLE_LABEL,
  subscribeAccountTags,
  TAG_CLASS,
  tagsForAccount,
  type AccountTag,
} from "../lib/labels.ts"
import { useI18n } from "../lib/i18n.tsx"
import { cn } from "../lib/utils.ts"
import { HoverLabel } from "./Now.tsx"

let epoch = 0
const original = subscribeAccountTags
function subscribe(fn: () => void) {
  return original(() => {
    epoch += 1
    fn()
  })
}
function getEpoch() {
  return epoch
}

function useAccountTags(id?: string | null, name?: string | null) {
  useSyncExternalStore(subscribe, getEpoch, getEpoch)
  useEffect(() => {
    void ensureAccountRoleTags()
  }, [])
  return tagsForAccount(id, name)
}

type T = (text: string, vars?: Record<string, string | number>) => string

/** Full name of an exchange tag, e.g. "Binance Exchange" or "AEX Exchange Deposit". */
function exchangeFullName(tag: AccountTag, t: T): string {
  const venue = tag.detail ?? ""
  const base = `${venue} ${t("Exchange")}`.trim()
  return tag.role ? `${base} ${t(ROLE_LABEL[tag.role])}` : base
}

function ExchangeLogo({ venue, size }: { venue?: string; size: string }) {
  const url = exchangeLogoUrl(venue)
  const [failed, setFailed] = useState(false)
  if (!url || failed) return null
  return (
    <img
      src={url}
      alt=""
      aria-hidden="true"
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={cn("shrink-0 rounded-full object-contain", size)}
    />
  )
}

export function AccountTags({
  id,
  name,
  compact = false,
  hideExchange = false,
  className,
}: {
  id?: string | null
  name?: string | null
  compact?: boolean
  /** Skip the exchange tag (the account page header shows it as its own label row). */
  hideExchange?: boolean
  className?: string
}) {
  const { t } = useI18n()
  const allTags = useAccountTags(id, name)
  const tags = hideExchange ? allTags.filter((tag) => tag.kind !== "exchange") : allTags
  if (!tags.length) return null
  const account = name || id || ""
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1", className)}>
      {tags.map((tag) => {
        if (tag.kind === "exchange" && tag.detail) {
          // Compact exchange tag: logo + venue name only; the full name is in the hover tooltip.
          const full = exchangeFullName(tag, t)
          const tip = account ? `${full}\n(${account})` : full
          return (
            <HoverLabel key={tag.kind} text={tip} immediate className="shrink-0">
              <span
                aria-label={account ? `${full} (${account})` : full}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full font-medium leading-none",
                  compact ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-xs",
                  TAG_CLASS.exchange,
                )}
              >
                <ExchangeLogo venue={tag.detail} size={compact ? "h-3 w-3" : "h-3.5 w-3.5"} />
                {tag.detail}
              </span>
            </HoverLabel>
          )
        }
        return (
          <span
            key={tag.kind}
            className={cn(
              "rounded-full font-medium leading-none",
              compact ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-xs",
              TAG_CLASS[tag.kind],
            )}
          >
            {tag.detail ? `${t(tag.label)} · ${tag.detail}` : t(tag.label)}
          </span>
        )
      })}
    </span>
  )
}

const PILL =
  "inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-line bg-card px-2 py-1 text-xs font-medium leading-none text-ink"

/**
 * Etherscan-style label row for the account page header of an exchange wallet:
 * [logo] Venue (public name tag) · # Venue (links to the label page) · Exchange · role (when known).
 * Renders nothing for accounts without an exchange label.
 */
export function AccountLabelHeader({
  id,
  name,
  className,
}: {
  id?: string | null
  name?: string | null
  className?: string
}) {
  const { t } = useI18n()
  const tags = useAccountTags(id, name)
  const tag = tags.find((item) => item.kind === "exchange" && item.detail)
  if (!tag?.detail) return null
  const venue = tag.detail
  const account = name || id || ""
  const full = exchangeFullName(tag, t)
  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)} data-exchange-labels="">
      <HoverLabel text={`${t("Public name tag")} (${t("visible to anyone")})\n${full}${account ? ` (${account})` : ""}`} immediate>
        <span className={cn(PILL, "bg-chip")}>
          <ExchangeLogo venue={venue} size="h-4 w-4" />
          {venue}
        </span>
      </HoverLabel>
      <HoverLabel text={t("All accounts labelled {venue}", { venue })} immediate>
        <Link to={labelPath(venue)} className={cn(PILL, "hover:bg-canvas hover:text-link")} data-label-link={venue}>
          <span className="text-muted" aria-hidden="true">#</span>
          {venue}
        </Link>
      </HoverLabel>
      <HoverLabel text={t("Cryptocurrency exchange")} immediate>
        <span className={PILL}>{t("Exchange")}</span>
      </HoverLabel>
      {tag.role ? (
        <span className={PILL}>{t(ROLE_LABEL[tag.role])}</span>
      ) : null}
    </div>
  )
}
