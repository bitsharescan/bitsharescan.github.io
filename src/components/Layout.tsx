import * as Dialog from "@radix-ui/react-dialog"
import { ChevronDown, Clock, Globe, Menu, Settings, Star, X } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react"
import { Link, NavLink, useLocation } from "react-router-dom"
import { loadConfig, saveConfig, type AppConfig } from "../lib/config.ts"
import { getNode, retryNode, type NodeStatus } from "../lib/node.ts"
import { NETWORKS, coreSymbol, currentNetwork, endpointUrlError, networkInfo, switchNetwork, withCoreSymbol, type NetworkId } from "../lib/network.ts"
import { getTheme, setTheme, subscribeTheme, type ThemeChoice } from "../lib/theme.ts"
import { useI18n } from "../lib/i18n.tsx"
import { LANG_OPTIONS } from "../lib/locale.ts"
import { useNavigating } from "../lib/navigation.ts"
import { preloadRoute } from "../lib/routePreload.ts"
import { cn } from "../lib/utils.ts"
import { Logo } from "./Logo.tsx"
import { NowProvider, useTimeMode } from "./Now.tsx"
import { localOffsetLabel, localTimeZoneName, setTimeMode } from "../lib/timePref.ts"
import { NoticeBanner } from "./NoticeBanner.tsx"
import { AlertRunner } from "./AlertRunner.tsx"
import { AlertBell } from "./AlertBell.tsx"
import { ensureAccountRoleTags } from "../lib/labels.ts"
import { SearchBar } from "./SearchBar.tsx"
import { Button } from "./ui/button.tsx"
import { DialogContent } from "./ui/dialog.tsx"

type NavChild = { label: string; to: string }
type NavItem = { label: string; to?: string; mobileOnly?: boolean; children?: NavChild[] }

// Groups follow how people use the explorer: browse the chain, look at ranked data, then drill into assets, markets,
// DeFi, governance and the small tools. Newer pages (rankings, flows, supply, open orders) sit in "Data" up front.
const NAV: NavItem[] = [
  { label: "Home", to: "/", mobileOnly: true },
  {
    label: "Blockchain",
    children: [
      { label: "Blocks", to: "/blocks" },
      { label: "Transactions", to: "/txs" },
      { label: "Pending transactions", to: "/pending" },
      { label: "Accounts", to: "/accounts" },
      { label: "Charts", to: "/charts" },
      { label: "BitShares Chronicle", to: "/history" },
      { label: "BitShares technical docs", to: "/docs" },
      { label: "Watchlist", to: "/watchlist" },
      { label: "Live chain monitor", to: "/live" },
    ],
  },
  {
    label: "Data",
    children: [
      { label: "Chain activity history", to: "/chain-activity" },
      { label: "Rankings", to: "/rankings" },
      { label: "Exchange flows", to: "/flows" },
      { label: "Fund flow tracer", to: "/trace" },
      { label: "BTS supply composition", to: "/supply" },
      { label: "Open orders", to: "/orders" },
      { label: "24h Large Transfers", to: "/large-transfers" },
      { label: "Operation activity", to: "/op-activity" },
      { label: "Referral leaderboard", to: "/referrals" },
      { label: "Side-by-side compare", to: "/compare" },
    ],
  },
  {
    label: "Assets",
    children: [
      { label: "Assets", to: "/assets" },
      { label: "Smartcoins & prediction markets", to: "/smartcoins" },
      { label: "Smartcoin risk & collateral", to: "/collateral-risk" },
      { label: "Issuer income", to: "/issuer-income" },
      { label: "Gateway & issuer audit", to: "/issuers" },
      { label: "Liquidation stress simulator", to: "/liquidation-sim" },
      { label: "Unclaimed balances", to: "/unclaimed-balances" },
    ],
  },
  {
    label: "Markets",
    children: [
      { label: "DEX markets", to: "/markets" },
      { label: "Route & spread scanner", to: "/route-scanner" },
      { label: "BTS markets", to: "/market/BTS" },
    ],
  },
  {
    label: "DeFi",
    children: [
      { label: "Liquidity pools", to: "/pools" },
      { label: "Lending", to: "/lending" },
      { label: "Flash loans", to: "/flash" },
      { label: "Locking", to: "/locking" },
      { label: "HTLCs", to: "/htlcs" },
      { label: "Withdraw permissions", to: "/withdraw-permissions" },
    ],
  },
  {
    label: "Governance",
    children: [
      { label: "Committee", to: "/committee" },
      { label: "Witnesses", to: "/witnesses" },
      { label: "Workers", to: "/workers" },
      { label: "Proposals", to: "/proposals" },
      { label: "Vote concentration", to: "/votes" },
      { label: "Parameters & fees", to: "/network" },
    ],
  },
  {
    label: "Tools",
    children: [
      { label: "Fee & signature tools", to: "/tx-tools" },
      { label: "Developer tools", to: "/dev-tools" },
      { label: "Public key lookup", to: "/key" },
      { label: "Export Data", to: "/export" },
      { label: "Custom authorities", to: "/custom-authorities" },
      { label: "On-chain storage", to: "/storage" },
      { label: "Confidential transfers", to: "/confidential" },
      { label: "Node tracker", to: "/nodetracker" },
      { label: "Batch query & holder snapshot", to: "/batch-tools" },
      { label: "Authority & proxy audit", to: "/authority" },
    ],
  },
]

function pathOf(to: string) {
  return to.split("?")[0]
}

function groupActive(item: NavItem, pathname: string) {
  return Boolean(item.children?.some((child) => pathOf(child.to) === pathname || (pathOf(child.to) !== "/" && pathname.startsWith(`${pathOf(child.to)}/`))))
}

function navClass(active: boolean) {
  return cn(
    "rounded-md px-2.5 py-2 text-sm font-medium",
    active ? "text-link" : "text-ink hover:bg-canvas hover:text-link",
  )
}

function useMountTransition(open: boolean, duration = 150) {
  const [mounted, setMounted] = useState(open)
  const [shown, setShown] = useState(open)
  if (open && !mounted) setMounted(true)

  useLayoutEffect(() => {
    if (open) {
      const frame = requestAnimationFrame(() => setShown(true))
      return () => cancelAnimationFrame(frame)
    }
    setShown(false)
    const timer = window.setTimeout(() => setMounted(false), duration)
    return () => clearTimeout(timer)
  }, [open, duration])

  return { mounted, shown }
}

function flyoutClass(open: boolean, extra?: string) {
  return cn(
    "nav-flyout origin-top motion-reduce:transition-none",
    open ? "visible translate-y-0 scale-100 opacity-100" : "invisible pointer-events-none translate-y-2 scale-[0.98] opacity-0",
    extra,
  )
}

function NavDropdown({ label, items }: { label: string; items: { label: string; to: string }[] }) {
  const { t, lang } = useI18n()
  const location = useLocation()
  const rootRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const closeTimer = useRef(0)
  const [open, setOpen] = useState(false)
  const [alignEnd, setAlignEnd] = useState(false)

  function place() {
    const root = rootRef.current
    const menu = menuRef.current
    if (!root || !menu) return
    const trigger = root.getBoundingClientRect()
    const width = menu.offsetWidth
    const margin = 8
    const rtl = getComputedStyle(root).direction === "rtl"
    const overflowsEnd = rtl
      ? trigger.right - width < margin
      : trigger.left + width > window.innerWidth - margin
    const overflowsStart = rtl
      ? trigger.left + width > window.innerWidth - margin
      : trigger.right - width < margin
    setAlignEnd(overflowsEnd && !overflowsStart)
  }

  function prefetchAll() {
    for (const item of items) preloadRoute(item.to)
  }

  function openMenu() {
    window.clearTimeout(closeTimer.current)
    setOpen(true)
  }

  function closeMenu() {
    window.clearTimeout(closeTimer.current)
    setOpen(false)
  }

  function closeSoon() {
    window.clearTimeout(closeTimer.current)
    closeTimer.current = window.setTimeout(() => setOpen(false), 120)
  }

  useLayoutEffect(() => {
    if (open) place()
  }, [open, lang, label, items])

  useEffect(() => {
    const onResize = () => place()
    window.addEventListener("resize", onResize)
    return () => window.removeEventListener("resize", onResize)
  }, [lang])

  useEffect(() => {
    closeMenu()
  }, [location.pathname])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeMenu()
    }
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) closeMenu()
    }
    window.addEventListener("keydown", onKey)
    window.addEventListener("pointerdown", onPointer)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("pointerdown", onPointer)
    }
  }, [open])

  useEffect(() => () => window.clearTimeout(closeTimer.current), [])

  return (
    <div
      ref={rootRef}
      className="relative"
      onMouseEnter={() => {
        prefetchAll()
        openMenu()
      }}
      onMouseLeave={closeSoon}
      onFocus={() => {
        prefetchAll()
        openMenu()
      }}
      onBlur={(event) => {
        if (!rootRef.current?.contains(event.relatedTarget as Node)) closeSoon()
      }}
    >
      <button
        type="button"
        className="inline-flex items-center gap-1 rounded-md px-2.5 py-2 text-sm font-medium text-ink hover:bg-canvas hover:text-link"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => {
          prefetchAll()
          if (window.matchMedia("(hover: hover)").matches) {
            openMenu()
            return
          }
          if (open) closeMenu()
          else openMenu()
        }}
      >
        {t(label)}
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 opacity-70 transition-transform duration-150 ease-out motion-reduce:transition-none",
            open && "rotate-180",
          )}
          aria-hidden
        />
      </button>
      <div
        ref={menuRef}
        data-open={open ? "true" : "false"}
        className={flyoutClass(open, cn("absolute top-full z-20 min-w-44 pt-1", alignEnd ? "end-0" : "start-0"))}
        aria-hidden={!open}
        inert={!open}
      >
        <div className="rounded-lg border border-line border-t-2 border-t-link bg-card py-1 shadow-lg shadow-black/10">
          {items.map((child) => (
            <NavLink
              key={child.to}
              to={navTarget(child.to)}
              className={({ isActive }) => cn("block whitespace-nowrap px-3 py-2 text-sm", navClass(isActive))}
              onMouseEnter={() => preloadRoute(child.to)}
              onFocus={() => preloadRoute(child.to)}
              onClick={closeMenu}
            >
              {withCoreSymbol(t(child.label))}
            </NavLink>
          ))}
        </div>
      </div>
    </div>
  )
}

function LanguageMenu() {
  const { t, lang, setLang } = useI18n()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const current = LANG_OPTIONS.find((option) => option.id === lang) ?? LANG_OPTIONS[0]
  const pathname = useLocation().pathname
  const motion = useMountTransition(open)

  useEffect(() => {
    setOpen(false)
  }, [pathname])

  useLayoutEffect(() => {
    if (!motion.mounted) return
    const menu = menuRef.current
    if (!menu) return
    function place() {
      const node = menuRef.current
      if (!node) return
      node.style.transform = ""
      const box = node.getBoundingClientRect()
      const margin = 8
      let shift = 0
      if (box.left < margin) shift += margin - box.left
      if (box.right + shift > window.innerWidth - margin) shift -= box.right + shift - (window.innerWidth - margin)
      node.style.transform = shift ? `translateX(${shift}px)` : ""
    }
    place()
    window.addEventListener("resize", place)
    return () => window.removeEventListener("resize", place)
  }, [motion.mounted, lang])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false)
    }
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    window.addEventListener("keydown", onKey)
    window.addEventListener("pointerdown", onPointer)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("pointerdown", onPointer)
    }
  }, [open])

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        className="inline-flex h-7 w-auto items-center gap-1 rounded-md border border-line bg-card px-2 text-xs text-ink"
        aria-label={t("Language")}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Globe className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden />
        <span className="whitespace-nowrap">{current.label}</span>
        <ChevronDown className={cn("h-3 w-3 shrink-0 opacity-70 transition-transform duration-150 ease-out motion-reduce:transition-none", open && "rotate-180")} aria-hidden />
      </button>
      {motion.mounted ? (
        <div ref={menuRef} className="absolute end-0 top-full z-50 pt-1">
          <div
            data-open={motion.shown ? "true" : "false"}
            className={flyoutClass(motion.shown)}
            aria-hidden={!motion.shown}
            inert={!motion.shown}
          >
          <div
            role="listbox"
            aria-label={t("Language")}
            className="grid w-72 max-h-[70vh] max-w-[calc(100vw-1rem)] grid-cols-2 gap-1 overflow-y-auto rounded-lg border border-line border-t-2 border-t-link bg-card p-1.5 shadow-lg shadow-black/10 sm:w-[26rem] sm:grid-cols-3"
          >
            {LANG_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                role="option"
                aria-selected={lang === option.id}
                onClick={() => {
                  setLang(option.id)
                  setOpen(false)
                }}
                className={cn(
                  "rounded-md px-2 py-1.5 text-start text-xs leading-tight",
                  lang === option.id ? "bg-tint font-medium text-link" : "text-ink hover:bg-canvas",
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}

export function Layout({ children }: { children: ReactNode }) {
  const { t } = useI18n()
  const location = useLocation()
  const isNavigating = useNavigating().isNavigating
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState<NodeStatus>("connecting")
  const [settingsOpen, setSettingsOpen] = useState(false)
  const settingsMotion = useMountTransition(settingsOpen)
  const [endpointsOpen, setEndpointsOpen] = useState(false)
  const [openGroups, setOpenGroups] = useState<string[]>([])
  const settingsRef = useRef<HTMLDivElement>(null)
  const headerRef = useRef<HTMLElement>(null)
  useTimeMode()
  const [theme, setThemeChoice] = useState<ThemeChoice>(getTheme)
  const network = networkInfo()

  useEffect(() => subscribeTheme(setThemeChoice), [])

  useEffect(() => getNode().subscribe(setStatus), [])
  useEffect(() => { void ensureAccountRoleTags() }, [network.id])
  // Popovers, the mobile menu and the node dialog never outlive a route change.
  useEffect(() => {
    setOpen(false)
    setSettingsOpen(false)
    setEndpointsOpen(false)
  }, [location.pathname, location.search])
  // Sticky page furniture (the account and asset tab bars) pins itself right under the header, whatever its height.
  useEffect(() => {
    const node = headerRef.current
    if (!node) return
    const write = () => document.documentElement.style.setProperty("--bx-header-h", `${Math.round(node.getBoundingClientRect().height)}px`)
    write()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(write)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (!settingsOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSettingsOpen(false)
    }
    const onPointer = (event: PointerEvent) => {
      if (!settingsRef.current?.contains(event.target as Node)) setSettingsOpen(false)
    }
    window.addEventListener("keydown", onKey)
    window.addEventListener("pointerdown", onPointer)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("pointerdown", onPointer)
    }
  }, [settingsOpen])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (event.key === "/" && target && !["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) {
        event.preventDefault()
        document.getElementById("page-search")?.focus()
        document.getElementById("hero-search")?.focus()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  const dot =
    status === "online" ? "bg-emerald-500" : status === "http" ? "bg-amber-400" : status === "connecting" ? "bg-amber-400" : "bg-red-500"
  const statusLabel =
    status === "online" ? (getNode().host ? `${t("WebSocket")} · ${getNode().host}` : t("WebSocket")) : status === "http" ? t("HTTP proxy") : status === "connecting" ? t("Connecting") : t("Offline")

  return (
    <NowProvider>
      <AlertRunner />
      <a
        href="#main-content"
        className="bx-skip"
        onClick={(event) => {
          // Hash routing owns the URL, so focus the content by hand instead of letting the anchor change the hash.
          event.preventDefault()
          const main = document.getElementById("main-content")
          main?.focus({ preventScroll: true })
          main?.scrollIntoView({ block: "start" })
        }}
      >
        {t("Skip to main content")}
      </a>
      <div className="flex min-h-screen flex-col bg-page">
        <div
          className={cn("nav-progress-bar transition-opacity duration-150", isNavigating ? "opacity-100" : "opacity-0")}
          role="progressbar"
          aria-hidden={!isNavigating}
        >
          <span />
        </div>
        <NoticeBanner />
        <div className="border-b border-line bg-page">
          <div className="shell flex items-center justify-between gap-x-3 gap-y-1 py-1 text-xs text-muted max-md:min-h-9 md:flex-wrap">
            <span className="inline-flex min-w-0 items-center gap-2">
              <span className={`h-2 w-2 shrink-0 rounded-full ${dot}`} />
              <Link to="/nodetracker?panel=speed" className="truncate hover:text-link" title={t("RPC speed test & switcher")}>{t("BitShares {net}", { net: t(network.label) })} · {statusLabel}</Link>
            </span>
            <span className="inline-flex flex-wrap items-center gap-2">
              <select
                value={currentNetwork()}
                aria-label={t("Network")}
                onChange={(event) => switchNetwork(event.target.value as NetworkId)}
                className="hidden h-7 rounded-md border border-line bg-card px-2 text-xs text-ink md:block"
              >
                <option value="mainnet">{t("Mainnet")}</option>
                <option value="testnet">{t("Testnet")}</option>
              </select>
              <select
                value={theme}
                aria-label={t("Theme")}
                onChange={(event) => setTheme(event.target.value as ThemeChoice)}
                className="hidden h-7 rounded-md border border-line bg-card px-2 text-xs text-ink md:block"
              >
                <option value="light">{t("Light")}</option>
                <option value="dim">{t("Dim")}</option>
                <option value="black">{t("Black")}</option>
              </select>
              <TimeModeButton />
              <span className="hidden md:inline-flex"><LanguageMenu /></span>
              <button type="button" className="hidden hover:text-link md:inline" onClick={() => { setSettingsOpen(false); setEndpointsOpen(true) }}>
                {t("Nodes")}
              </button>
            </span>
          </div>
        </div>
        <header ref={headerRef} className="sticky top-0 z-30 border-b border-line bg-card/95 backdrop-blur">
          <div className="shell flex items-center gap-3 py-1 lg:py-2">
            <NavLink to="/" className="flex shrink-0 items-center gap-2" aria-label={t("BitSharesScan home")}>
              <Logo />
              <span className="flex items-center gap-1.5 text-base font-semibold tracking-tight text-ink">
                BitSharesScan
                {network.id === "testnet" ? (
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-900">{t("Testnet")}</span>
                ) : null}
              </span>
            </NavLink>
            <div className="ms-auto flex items-center gap-0.5">
              <nav className="hidden items-center gap-0.5 lg:flex" aria-label={t("Primary")}>
                {NAV.filter((item) => !item.mobileOnly).map((item) =>
                  item.children ? (
                    <NavDropdown key={item.label} label={item.label} items={item.children} />
                  ) : (
                    <NavLink
                      key={item.label}
                      to={item.to!}
                      className={({ isActive }) => navClass(isActive)}
                      onMouseEnter={() => preloadRoute(item.to!)}
                      onFocus={() => preloadRoute(item.to!)}
                    >
                      {t(item.label)}
                    </NavLink>
                  ),
                )}
              </nav>
              <NavLink
                to="/watchlist"
                className="inline-flex h-10 w-10 items-center justify-center rounded-md text-muted hover:bg-canvas hover:text-ink"
                aria-label={t("Watchlist")}
                title={t("Watchlist")}
                onMouseEnter={() => preloadRoute("/watchlist")}
                onFocus={() => preloadRoute("/watchlist")}
              >
                <Star className="h-5 w-5" />
              </NavLink>
              <AlertBell />
              <div ref={settingsRef} className="relative">
                <button
                  type="button"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-md text-muted hover:bg-canvas hover:text-ink"
                  aria-label={t("Settings")}
                  aria-expanded={settingsOpen}
                  aria-haspopup="dialog"
                  onClick={() => setSettingsOpen((value) => !value)}
                >
                  <Settings className="h-5 w-5" />
                </button>
                {settingsMotion.mounted ? (
                  <div
                    data-open={settingsMotion.shown ? "true" : "false"}
                    className={flyoutClass(settingsMotion.shown, "absolute end-0 top-full z-50 w-80 max-w-[calc(100vw-1.5rem)] pt-1")}
                    aria-hidden={!settingsMotion.shown}
                    inert={!settingsMotion.shown}
                  >
                    <SettingsMenu onEndpoints={() => { setSettingsOpen(false); setEndpointsOpen(true) }} />
                  </div>
                ) : null}
              </div>
              <button
                type="button"
                className="inline-flex h-10 w-10 items-center justify-center rounded-md text-ink hover:bg-canvas lg:hidden"
                aria-label={t("Open menu")}
                aria-expanded={open}
                onClick={() => {
                  // The mobile menu opens with the current page's group expanded and the rest folded.
                  if (!open) setOpenGroups([NAV.find((item) => groupActive(item, location.pathname))?.label ?? ""])
                  setOpen((value) => !value)
                }}
              >
                {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
              </button>
            </div>
          </div>
          {location.pathname !== "/" ? (
            <div className="border-t border-line">
              <div className="shell flex justify-end py-1 lg:py-2">
                <div className="bx-pagesearch w-full">
                  <SearchBar id="page-search" />
                </div>
              </div>
            </div>
          ) : null}
          {open ? (
            <nav className="shell max-h-[calc(100dvh-8.5rem)] overflow-y-auto overscroll-contain border-t border-line py-2 pb-8 lg:hidden" aria-label={t("Mobile")}>
              {NAV.map((item) =>
                item.to ? (
                  <NavLink
                    key={item.label}
                    to={item.to}
                    className={({ isActive }) => cn("flex min-h-11 items-center", navClass(isActive))}
                    onMouseEnter={() => preloadRoute(item.to!)}
                    onFocus={() => preloadRoute(item.to!)}
                  >
                    {t(item.label)}
                  </NavLink>
                ) : (
                  <MobileGroup
                    key={item.label}
                    item={item}
                    expanded={openGroups.includes(item.label)}
                    active={groupActive(item, location.pathname)}
                    onToggle={() => setOpenGroups((groups) => (groups.includes(item.label) ? groups.filter((x) => x !== item.label) : [...groups, item.label]))}
                  />
                ),
              )}
            </nav>
          ) : null}
        </header>
        {status === "offline" && getNode().lastError ? (
          <div className="border-b border-amber-200 bg-amber-50 py-2 text-sm text-amber-950">
            <div className="shell flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>{getNode().lastError}</span>
              <span>
                {t("Browser calls use")} <span className="font-mono">{loadConfig().ws}</span>. {t("If that socket is blocked, run the optional proxy and set an HTTP RPC URL.")}
              </span>
              <button
                type="button"
                className="font-medium text-link"
                onClick={() => {
                  retryNode()
                  window.location.reload()
                }}
              >
                {t("Retry")}
              </button>
            </div>
          </div>
        ) : null}
        <main id="main-content" tabIndex={-1} className="shell w-full flex-1 py-3 outline-none">
          <SmartcoinTabs />
          {children}
        </main>
        <footer className="site-footer mt-8 text-sm">
          <div className="shell grid gap-8 py-10 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <div className="footer-brand text-base font-semibold">BitSharesScan</div>
              <p className="footer-muted mt-2">
                {t("A static BitShares explorer. Blocks, accounts, and markets come from the public node. Operation history, charts, and holders come from Elasticsearch.")}
              </p>
            </div>
            <FooterCol title={t("Explore")}>
              <FooterLink to="/blocks">{t("Blocks")}</FooterLink>
              <FooterLink to="/txs">{t("Transactions")}</FooterLink>
              <FooterLink to="/pending">{t("Pending transactions")}</FooterLink>
              <FooterLink to="/key">{t("Public key lookup")}</FooterLink>
              <FooterLink to="/custom-authorities">{t("Custom authorities")}</FooterLink>
              <FooterLink to="/settlements">{t("Force settlements")}</FooterLink>
              <FooterLink to="/feeds">{t("Feed health")}</FooterLink>
              <FooterLink to="/open-interest">{t("Open interest")}</FooterLink>
              <FooterLink to="/margin-activity">{t("Margin activity")}</FooterLink>
              <FooterLink to="/collateral-risk">{t("Collateral risk distribution")}</FooterLink>
              <FooterLink to="/op-activity">{t("Operation activity")}</FooterLink>
              <FooterLink to="/issuer-income">{t("Issuer income")}</FooterLink>
              <FooterLink to="/votes">{t("Vote concentration")}</FooterLink>
              <FooterLink to="/storage">{t("On-chain storage")}</FooterLink>
              <FooterLink to="/accounts">{t("Accounts")}</FooterLink>
              <FooterLink to="/referrals">{t("Referral leaderboard")}</FooterLink>
              <FooterLink to="/rankings">{t("Rankings")}</FooterLink>
              <FooterLink to="/large-transfers">{t("24h Large Transfers")}</FooterLink>
              <FooterLink to="/flows">{t("Exchange flows")}</FooterLink>
              <FooterLink to="/supply">{withCoreSymbol(t("BTS supply composition"))}</FooterLink>
              <FooterLink to="/confidential">{t("Confidential transfers")}</FooterLink>
              <FooterLink to="/charts">{t("Charts")}</FooterLink>
              <FooterLink to="/history">{t("BitShares Chronicle")}</FooterLink>
              <FooterLink to="/docs">{t("BitShares technical docs")}</FooterLink>
              <FooterLink to="/dev-tools">{t("Developer tools")}</FooterLink>
              <FooterLink to="/watchlist">{t("Watchlist")}</FooterLink>
              <FooterLink to="/export">{t("Data export")}</FooterLink>
              <FooterLink to="/assets">{t("Assets")}</FooterLink>
              <FooterLink to="/markets">{t("Markets")}</FooterLink>
              <FooterLink to={`/market/${coreSymbol()}`}>{withCoreSymbol(t("BTS markets"))}</FooterLink>
              <FooterLink to="/orders">{t("Open orders")}</FooterLink>
            </FooterCol>
            <FooterCol title={t("DeFi")}>
              <FooterLink to="/pools">{t("Liquidity pools")}</FooterLink>
              <FooterLink to="/lending">{t("Lending")}</FooterLink>
              <FooterLink to="/flash">{t("Flash loans")}</FooterLink>
              <FooterLink to="/locking">{t("Locking")}</FooterLink>
              <FooterLink to="/htlcs">{t("HTLCs")}</FooterLink>
              <FooterLink to="/withdraw-permissions">{t("Withdraw permissions")}</FooterLink>
            </FooterCol>
            <FooterCol title={t("Governance")}>
              <FooterLink to="/witnesses">{t("Witnesses")}</FooterLink>
              <FooterLink to="/committee">{t("Committee")}</FooterLink>
              <FooterLink to="/workers">{t("Workers")}</FooterLink>
              <FooterLink to="/proposals">{t("Proposals")}</FooterLink>
              <FooterLink to="/network">{t("Parameters & fees")}</FooterLink>
            </FooterCol>
            <FooterCol title={t("Data sources")}>
              <a className="footer-link" href="https://api.bitshares.dev" target="_blank" rel="noopener noreferrer">
                api.bitshares.dev
              </a>
              <a className="footer-link" href="https://es.bitshares.dev" target="_blank" rel="noopener noreferrer">
                es.bitshares.dev
              </a>
              <a className="footer-link" href="https://kibana.bitshares.dev" target="_blank" rel="noopener noreferrer">
                kibana.bitshares.dev
              </a>
              <a className="footer-link" href="https://docs.bitshares.dev" target="_blank" rel="noopener noreferrer">
                {t("BitShares docs")}
              </a>
            </FooterCol>
          </div>
          <div className="footer-rule border-t">
            <div className="footer-muted shell flex flex-wrap items-center justify-between gap-2 py-4 text-xs">
              <span>{t("BitSharesScan reads public chain data. It does not broadcast transactions.")}</span>
              <span>{t("Press / to search")}</span>
            </div>
          </div>
        </footer>
        <EndpointsDialog open={endpointsOpen} onOpenChange={setEndpointsOpen} />
      </div>
    </NowProvider>
  )
}

function MobileGroup({ item, expanded, active, onToggle }: { item: NavItem; expanded: boolean; active: boolean; onToggle: () => void }) {
  const { t } = useI18n()
  const panelId = `mnav-${item.label.replace(/\W+/g, "-").toLowerCase()}`
  return (
    <div className="border-b border-line/60 last:border-b-0">
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={onToggle}
        className={cn("flex min-h-11 w-full items-center justify-between gap-2 rounded-md px-2.5 text-start text-sm font-semibold", active ? "text-link" : "text-ink")}
      >
        {t(item.label)}
        <span className="inline-flex items-center gap-2 text-xs font-normal text-muted">
          {expanded ? null : <span>{item.children?.length}</span>}
          <ChevronDown className={cn("h-4 w-4 transition-transform duration-150 motion-reduce:transition-none", expanded && "rotate-180")} aria-hidden />
        </span>
      </button>
      {expanded ? (
        <div id={panelId} className="pb-1">
          {item.children?.map((child) => (
            <NavLink
              key={child.to}
              to={navTarget(child.to)}
              className={({ isActive }) => cn("flex min-h-10 items-center ps-5", navClass(isActive && !child.to.includes("?")))}
              onMouseEnter={() => preloadRoute(child.to)}
              onFocus={() => preloadRoute(child.to)}
            >
              {withCoreSymbol(t(child.label))}
            </NavLink>
          ))}
        </div>
      ) : null}
    </div>
  )
}

function TimeModeButton() {
  const { t } = useI18n()
  const mode = useTimeMode()
  const title = `${t("Date Time Format")}: ${mode === "local" ? t("Local") : "UTC"} · ${localTimeZoneName()} ${localOffsetLabel()}`
  return (
    <button
      type="button"
      className="inline-flex h-7 items-center gap-1 rounded-md border border-line bg-card px-2 text-xs text-ink hover:border-link max-md:h-8"
      aria-label={title}
      title={title}
      onClick={() => setTimeMode(mode === "local" ? "utc" : "local")}
    >
      <Clock className="h-3.5 w-3.5 text-muted" aria-hidden />
      {mode === "local" ? t("Local") : "UTC"}
    </button>
  )
}

function FooterCol({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="footer-heading font-semibold">{title}</div>
      {children}
    </div>
  )
}

function FooterLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <NavLink to={to} className="footer-link" onMouseEnter={() => preloadRoute(to)} onFocus={() => preloadRoute(to)}>
      {children}
    </NavLink>
  )
}

const COMMON_LANGS = ["en", "zh", "zh-TW", "ja", "ko", "ru"]

function SettingsMenu({ onEndpoints }: { onEndpoints: () => void }) {
  const { t } = useI18n()
  const [theme, setThemeChoice] = useState<ThemeChoice>(getTheme)
  const timeMode = useTimeMode()
  useEffect(() => subscribeTheme(setThemeChoice), [])
  return (
    <div role="dialog" aria-label={t("Settings")}>
      <div className="max-h-[75vh] overflow-y-auto rounded-lg border border-line border-t-2 border-t-link bg-card p-3 shadow-lg shadow-black/10">
        <Segmented
          label={t("Date Time Format")}
          value={timeMode}
          options={[
            { value: "utc", label: "UTC" },
            { value: "local", label: t("Local") },
          ]}
          onChange={(value) => setTimeMode(value === "local" ? "local" : "utc")}
          hint={timeMode === "local" ? `${t("Local")} · ${localTimeZoneName()} · ${localOffsetLabel()}` : t("Times are shown in UTC")}
        />
        <Segmented
          label={t("Theme")}
          value={theme}
          options={[
            { value: "light", label: t("Light") },
            { value: "dim", label: t("Dim") },
            { value: "black", label: t("Black") },
          ]}
          onChange={(value) => setTheme(value as ThemeChoice)}
        />
        <Segmented
          label={t("Network")}
          value={currentNetwork()}
          options={[
            { value: "mainnet", label: t("Mainnet") },
            { value: "testnet", label: t("Testnet") },
          ]}
          onChange={(value) => {
            if (value !== currentNetwork()) switchNetwork(value as NetworkId)
          }}
        />
        <LanguagePicker />
        <button type="button" className="mt-1 flex min-h-10 w-full items-center whitespace-normal rounded-md px-2 py-1.5 text-start text-xs font-medium leading-snug text-link hover:bg-canvas" onClick={onEndpoints}>
          {t("API endpoints…")}
        </button>
      </div>
    </div>
  )
}

/** Language list with the common choices pinned on top and a filter box for the rest. */
function LanguagePicker() {
  const { t, lang, setLang } = useI18n()
  const [query, setQuery] = useState("")
  const needle = query.trim().toLowerCase()
  const options = LANG_OPTIONS.filter((option) => !needle || option.label.toLowerCase().includes(needle) || option.id.toLowerCase().includes(needle) || option.locale.toLowerCase().includes(needle))
  const common = needle ? [] : COMMON_LANGS.map((id) => LANG_OPTIONS.find((option) => option.id === id)).filter((option) => option != null)
  const rest = needle ? options : LANG_OPTIONS.filter((option) => !COMMON_LANGS.includes(option.id))
  const item = (option: (typeof LANG_OPTIONS)[number]) => (
    <button
      key={option.id}
      type="button"
      role="option"
      aria-selected={lang === option.id}
      onClick={() => setLang(option.id)}
      className={cn(
        "min-h-9 rounded-md px-2 py-1.5 text-start text-xs leading-tight",
        lang === option.id ? "bg-tint font-medium text-link" : "text-ink hover:bg-canvas",
      )}
    >
      {option.label}
    </button>
  )
  return (
    <div className="mb-2.5">
      <div className="mb-1 text-[11px] font-medium uppercase tracking-wide text-muted">{t("Language")}</div>
      <input
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={t("Search languages")}
        aria-label={t("Search languages")}
        className="mb-1.5 h-9 w-full rounded-md border border-line bg-card px-2 text-xs text-ink outline-none placeholder:text-muted focus:border-link"
      />
      <div role="listbox" aria-label={t("Language")} className="max-h-[min(14rem,32vh)] overflow-y-auto pe-0.5">
        {common.length ? (
          <>
            <div className="grid grid-cols-2 gap-1">{common.map(item)}</div>
            <div className="my-1.5 border-t border-line px-1 pt-1 text-[11px] text-muted">{t("All languages")}</div>
          </>
        ) : null}
        {rest.length || common.length ? <div className="grid grid-cols-2 gap-1">{rest.map(item)}</div> : <p className="px-2 py-3 text-xs text-muted">{t("No matching languages")}</p>}
      </div>
    </div>
  )
}

function Segmented({ label, value, options, onChange, hint }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void; hint?: string }) {
  return (
    <div className="mb-2.5">
      <div className="mb-1 text-[11px] font-medium uppercase tracking-wide text-muted">{label}</div>
      <div className="flex rounded-md border border-line bg-canvas p-0.5" role="radiogroup" aria-label={label}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={value === option.value}
            onClick={() => onChange(option.value)}
            className={cn("min-h-9 flex-1 rounded px-2 py-1 text-xs font-medium", value === option.value ? "bg-link text-white" : "text-ink hover:bg-card")}
          >
            {option.label}
          </button>
        ))}
      </div>
      {hint ? <p className="mt-1 truncate text-[11px] text-muted">{hint}</p> : null}
    </div>
  )
}

/** Nav entries written for mainnet point at the current network's core asset (e.g. /market/TEST on testnet). */
function navTarget(to: string) {
  return to === "/market/BTS" ? `/market/${coreSymbol()}` : to
}

function EndpointsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useI18n()
  const [form, setForm] = useState<AppConfig>(loadConfig())
  const [errors, setErrors] = useState<{ ws?: string; es?: string; http?: string }>({})
  useEffect(() => {
    if (open) {
      setForm(loadConfig())
      setErrors({})
    }
  }, [open])

  function onSubmit(event: FormEvent) {
    event.preventDefault()
    const next: { ws?: string; es?: string; http?: string } = {}
    for (const kind of ["ws", "es", "http"] as const) {
      const message = endpointUrlError(kind, form[kind])
      if (message) next[kind] = t(message)
    }
    // An empty WebSocket would silently fall back to the default node, so ask for one explicitly.
    if (!form.ws.trim()) next.ws = t("WebSocket URL must start with ws:// or wss://.")
    setErrors(next)
    if (next.ws || next.es || next.http) return
    saveConfig(form)
    retryNode()
    window.location.reload()
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <DialogContent title={t("API endpoints")} description={t("These endpoints are saved for {net} only.", { net: t(networkInfo().label) })}>
        <form className="space-y-3" onSubmit={onSubmit}>
          <p className="text-xs text-muted">{t("The explorer talks to these URLs directly from your browser. Leave HTTP RPC empty unless WebSocket is blocked.")}</p>
          <Field label={t("Node WebSocket")} value={form.ws} onChange={(ws) => { setForm({ ...form, ws }); setErrors({ ...errors, ws: undefined }) }} placeholder={NETWORKS[currentNetwork()].defaults.ws} error={errors.ws} />
          <Field label={t("Elasticsearch")} value={form.es} onChange={(es) => { setForm({ ...form, es }); setErrors({ ...errors, es: undefined }) }} placeholder={t("Leave Elasticsearch empty when this network has no public history index.")} error={errors.es} />
          <Field label={t("Optional HTTP RPC proxy")} value={form.http} onChange={(http) => { setForm({ ...form, http }); setErrors({ ...errors, http: undefined }) }} placeholder="http://127.0.0.1:8787" error={errors.http} />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setForm({ ...NETWORKS[currentNetwork()].defaults })}>
              {t("Reset")}
            </Button>
            <Button type="submit">{t("Save and reload")}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog.Root>
  )
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  error,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder: string
  error?: string
}) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium text-ink">{label}</span>
      <input
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error ? true : undefined}
        className={cn("h-10 w-full rounded-lg border bg-card px-3 font-mono text-xs text-ink outline-none focus:border-link focus:ring-2 focus:ring-link/20", error ? "border-danger" : "border-line")}
      />
      {error ? <span role="alert" className="mt-1 block text-xs text-danger">{error}</span> : null}
    </label>
  )
}

/** Pages about smartcoins and their collateral risk, linked by one shared tab bar. Every route stays reachable directly. */
const SMARTCOIN_TABS: { label: string; to: string; match: (pathname: string, search: string) => boolean }[] = [
  { label: "Smartcoins & prediction markets", to: "/smartcoins", match: (pathname) => pathname === "/smartcoins" },
  { label: "Smart asset risk", to: "/assets?view=risk", match: (pathname, search) => pathname === "/assets" && new URLSearchParams(search).get("view") === "risk" },
  { label: "Collateral risk distribution", to: "/collateral-risk", match: (pathname) => pathname === "/collateral-risk" },
  { label: "Feed health", to: "/feeds", match: (pathname) => pathname === "/feeds" },
  { label: "Force settlements", to: "/settlements", match: (pathname) => pathname === "/settlements" },
  { label: "Open interest", to: "/open-interest", match: (pathname) => pathname === "/open-interest" },
  { label: "Margin activity", to: "/margin-activity", match: (pathname) => pathname === "/margin-activity" },
]

function SmartcoinTabs() {
  const { t } = useI18n()
  const location = useLocation()
  if (!SMARTCOIN_TABS.some((tab) => tab.match(location.pathname, location.search))) return null
  return (
    <nav className="mb-3 flex gap-1 overflow-x-auto rounded-lg border border-line bg-card px-2" aria-label={t("Smartcoin risk pages")} data-smartcoin-tabs="">
      {SMARTCOIN_TABS.map((tab) => {
        const active = tab.match(location.pathname, location.search)
        return (
          <NavLink
            key={tab.to}
            to={tab.to}
            aria-current={active ? "page" : undefined}
            onMouseEnter={() => preloadRoute(tab.to)}
            className={`shrink-0 border-b-2 px-3 py-2 text-sm font-medium ${active ? "border-link text-link" : "border-transparent text-muted hover:text-link"}`}
          >
            {t(tab.label)}
          </NavLink>
        )
      })}
    </nav>
  )
}
