import { useEffect, useMemo, useRef, useState } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { CopyLinkButton } from "../components/PageTools.tsx"
import { Crumbs } from "../components/widgets.tsx"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/tabs.tsx"
import { TableScroll } from "../components/ui/table-scroll.tsx"
import { ChronicleContributors } from "../components/ChronicleContributors.tsx"
import { useTitle } from "../hooks/useQuery.ts"
import { useI18n } from "../lib/i18n.tsx"
import {
  CHRONICLE_CATEGORIES,
  CHRONICLE_ENTRIES,
  CHRONICLE_ERAS,
  CHRONICLE_RELEASES,
  ERA_LABEL,
  chronicleEntry,
  internalRoute,
  type ChronicleCategory,
  type ChronicleEntry,
  type ChronicleEra,
  type ChronicleLink,
} from "../lib/chronicle.ts"

type CategoryFilter = "all" | ChronicleCategory

/** English UI keys for the category labels stored in Chinese in the chronicle data. */
const CATEGORY_KEY: Record<ChronicleCategory, string> = {
  版本发布: "Version releases",
  协议治理: "Protocol governance",
  历史事件: "Chronicle historical events",
  人物: "People",
}

const CATEGORY_STYLE: Record<ChronicleCategory, string> = {
  版本发布: "bg-tint text-link",
  协议治理: "bg-chip text-success",
  历史事件: "bg-chip text-danger",
  人物: "bg-chip text-ink",
}

function RefLinks({ links }: { links: ChronicleLink[] }) {
  const { t } = useI18n()
  if (!links.length) return null
  return (
    <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs">
      {links.map((link) => {
        const route = internalRoute(link.href)
        const label = t(link.label)
        return route ? (
          <Link key={link.href + link.label} to={route} className="text-link hover:underline">
            {label}
          </Link>
        ) : (
          <a key={link.href + link.label} href={link.href} target="_blank" rel="noreferrer" className="text-link hover:underline">
            {label} <span aria-hidden>↗</span>
          </a>
        )
      })}
    </div>
  )
}

function matches(entry: ChronicleEntry, needle: string) {
  if (!needle) return true
  const hay = [entry.date, entry.title, entry.detail, entry.category, ERA_LABEL[entry.era], ...entry.links.map((link) => link.label)].join("\n").toLowerCase()
  return hay.includes(needle)
}

export default function History() {
  const { t, lang } = useI18n()
  useTitle("BitShares Chronicle")
  const [params, setParams] = useSearchParams()
  const tabParam = params.get("tab")
  const tab = tabParam === "releases" || tabParam === "contributors" ? tabParam : "timeline"
  const eventId = params.get("event") ?? ""
  const target = eventId ? chronicleEntry(eventId) : undefined

  const [category, setCategory] = useState<CategoryFilter>("all")
  const [era, setEra] = useState<ChronicleEra | "all">("all")
  const [query, setQuery] = useState("")
  const [activeEra, setActiveEra] = useState<ChronicleEra | null>(null)
  const [highlight, setHighlight] = useState<string | null>(null)
  const handledEvent = useRef<string | null>(null)

  const needle = query.trim().toLowerCase()

  // Deep link #/history?event=<id>: show the whole timeline, then scroll to and highlight that entry.
  useEffect(() => {
    if (!eventId || !target) {
      handledEvent.current = null
      return
    }
    if (handledEvent.current === eventId) return
    handledEvent.current = eventId
    setCategory("all")
    setEra("all")
    setQuery("")
    setHighlight(eventId)
  }, [eventId, target])

  const inScope = useMemo(
    () => CHRONICLE_ENTRIES.filter((entry) => (era === "all" || entry.era === era) && matches(entry, needle)),
    [era, needle],
  )

  const counts = useMemo(() => {
    const count = (cat: ChronicleCategory) => inScope.filter((entry) => entry.category === cat).length
    return {
      all: inScope.length,
      版本发布: count("版本发布"),
      协议治理: count("协议治理"),
      历史事件: count("历史事件"),
      人物: count("人物"),
    } as Record<CategoryFilter, number>
  }, [inScope])

  const filtered = useMemo(
    () => inScope.filter((entry) => category === "all" || entry.category === category).sort((a, b) => a.sort.localeCompare(b.sort)),
    [inScope, category],
  )

  const groups = useMemo(
    () => CHRONICLE_ERAS.map((id) => ({ id, entries: filtered.filter((entry) => entry.era === id) })).filter((group) => group.entries.length),
    [filtered],
  )

  const eraCounts = useMemo(() => {
    const base = CHRONICLE_ENTRIES.filter((entry) => (category === "all" || entry.category === category) && matches(entry, needle))
    return Object.fromEntries(CHRONICLE_ERAS.map((id) => [id, base.filter((entry) => entry.era === id).length])) as Record<ChronicleEra, number>
  }, [category, needle])

  useEffect(() => {
    if (!highlight || tab !== "timeline") return
    if (!filtered.some((entry) => entry.id === highlight)) return
    const timer = window.setTimeout(() => {
      const node = document.getElementById("chronicle-" + highlight)
      if (!node) return
      const root = document.documentElement
      const prev = root.style.scrollBehavior
      root.style.scrollBehavior = "auto"
      node.scrollIntoView({ block: "center" })
      root.style.scrollBehavior = prev
      node.focus({ preventScroll: true })
    }, 60)
    return () => window.clearTimeout(timer)
  }, [highlight, tab, filtered])

  function setTab(next: string) {
    setParams(
      (prev) => {
        const copy = new URLSearchParams(prev)
        if (next === "releases" || next === "contributors") copy.set("tab", next)
        else copy.delete("tab")
        return copy
      },
      { replace: true },
    )
  }

  function jumpToEra(id: ChronicleEra) {
    // Showing every period: jump to that period. Showing one period already: switch to the clicked one, or clear it.
    if (era !== "all") {
      setEra(era === id ? "all" : id)
      return
    }
    setActiveEra(id)
    const node = document.getElementById("era-" + id)
    if (node) node.scrollIntoView({ block: "start", behavior: "smooth" })
  }


  const categoryOptions: { value: CategoryFilter; label: string }[] = [
    { value: "all", label: "All" },
    ...CHRONICLE_CATEGORIES.map((cat) => ({ value: cat as CategoryFilter, label: cat })),
  ]

  const pill = (active: boolean) =>
    "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium " +
    (active ? "border-link bg-tint text-link" : "border-line text-ink hover:border-link")

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "BitShares Chronicle" }]} />
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{t("BitShares Chronicle")}</h1>
        <CopyLinkButton iconOnly />
      </div>
      <p className="mt-1 max-w-3xl text-sm text-muted">
        {t("From the 2008 Bitcoin whitepaper and Satoshi Nakamoto's early public activity, through BM (Daniel Larimer) proposing BitShares and BitShares 2.0 on Graphene, to Core 7.1.0 and the XBTS gateway incident in 2026. Dates are UTC unless noted.")}
      </p>
      {lang === "zh" || lang === "zh-TW" ? null : <p className="mt-1 max-w-3xl text-xs text-muted">{t("Chronicle entries are written in Chinese.")}</p>}

      <Tabs value={tab} onValueChange={setTab} className="mt-4">
        <TabsList>
          <TabsTrigger value="timeline">{t("Timeline")}</TabsTrigger>
          <TabsTrigger value="releases">{t("Hardforks & versions")}</TabsTrigger>
          <TabsTrigger value="contributors">{t("Core contributors")}</TabsTrigger>
        </TabsList>

        <TabsContent value="timeline">
          <div className="rounded-xl border border-line bg-card p-3">
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("Category")}>
              {categoryOptions.map((option) => (
                <button key={option.value} type="button" onClick={() => setCategory(option.value)} aria-pressed={category === option.value} className={pill(category === option.value)}>
                  {t(option.value === "all" ? "All" : CATEGORY_KEY[option.value])}
                  <span className="rounded-full bg-canvas px-1.5 text-[11px] tabular-nums text-muted">{counts[option.value]}</span>
                </button>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("Search the chronicle")}
                aria-label={t("Search the chronicle")}
                className="h-9 w-full max-w-md rounded-lg border border-line bg-canvas px-3 text-sm text-ink outline-none focus:border-link"
              />
              {era !== "all" || category !== "all" || query ? (
                <button
                  type="button"
                  onClick={() => {
                    setEra("all")
                    setCategory("all")
                    setQuery("")
                  }}
                  className="h-9 text-xs text-link hover:underline"
                >
                  {t("Reset filters")}
                </button>
              ) : null}
              <span className="text-xs text-muted">{t("Showing {count} entries", { count: filtered.length })}</span>
            </div>
            {eventId && !target ? <p className="mt-2 text-xs text-danger">{t("That chronicle entry does not exist.")}</p> : null}
          </div>

          {/* Mobile: horizontally scrolling period pills. */}
          <div className="mt-3 flex gap-2 overflow-x-auto pb-1 lg:hidden" aria-label={t("Periods")}>
            <button type="button" onClick={() => setEra("all")} aria-pressed={era === "all"} className={pill(era === "all")}>
              {t("All periods")}
            </button>
            {CHRONICLE_ERAS.map((id) => (
              <button key={id} type="button" onClick={() => jumpToEra(id)} aria-pressed={era === id} className={pill(era === id)}>
                {t(ERA_LABEL[id])}
                <span className="tabular-nums text-muted">{eraCounts[id]}</span>
              </button>
            ))}
          </div>

          <div className="mt-4 grid gap-6 lg:grid-cols-[230px_minmax(0,1fr)]">
            <aside className="hidden lg:block">
              <nav className="sticky top-20 rounded-xl border border-line bg-card p-2" aria-label={t("Periods")}>
                <div className="px-2 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wide text-muted">{t("Periods")}</div>
                <button
                  type="button"
                  onClick={() => setEra("all")}
                  aria-pressed={era === "all"}
                  className={"flex w-full items-center justify-between rounded-md px-2 py-1.5 text-start text-sm " + (era === "all" ? "bg-tint text-link" : "text-ink hover:bg-canvas")}
                >
                  <span>{t("All periods")}</span>
                </button>
                {CHRONICLE_ERAS.map((id) => {
                  const active = era === id || (era === "all" && activeEra === id)
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => jumpToEra(id)}
                      aria-pressed={era === id}
                      className={"flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-start text-sm " + (active ? "bg-tint text-link" : "text-ink hover:bg-canvas")}
                    >
                      <span>{t(ERA_LABEL[id])}</span>
                      <span className="text-xs tabular-nums text-muted">{eraCounts[id]}</span>
                    </button>
                  )
                })}
                <p className="px-2 pb-1 pt-2 text-[11px] text-muted">{t("Click a period to jump to it.")}</p>
              </nav>
            </aside>

            <div className="min-w-0">
              {groups.length === 0 ? <p className="rounded-xl border border-line bg-card p-6 text-center text-sm text-muted">{t("No matching entries.")}</p> : null}
              {groups.map((group) => (
                <section key={group.id} id={"era-" + group.id} className="mb-6 scroll-mt-20">
                  <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted">{t(ERA_LABEL[group.id])}</h2>
                  <ol className="relative ms-2 border-s-2 border-line ps-5">
                    {group.entries.map((entry) => {
                      const lit = highlight === entry.id
                      return (
                        <li key={entry.id} className="relative pb-4 last:pb-0">
                          <span
                            aria-hidden
                            className={"absolute -start-[27px] top-4 h-3 w-3 rounded-full border-2 " + (lit ? "border-link bg-link" : "border-link bg-card")}
                          />
                          <article
                            id={"chronicle-" + entry.id}
                            tabIndex={-1}
                            data-event={entry.id}
                            className={"rounded-xl border bg-card p-4 outline-none transition-shadow " + (lit ? "border-link shadow-[0_0_0_3px_var(--color-tint)]" : "border-line")}
                          >
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <time className="font-mono tabular-nums text-muted">{entry.date}</time>
                              <span className={"rounded-full px-2 py-0.5 font-medium " + CATEGORY_STYLE[entry.category]}>{t(CATEGORY_KEY[entry.category])}</span>
                              {lit ? (
                                <Link to="/history" className="ms-auto text-link hover:underline" onClick={() => setHighlight(null)}>
                                  {t("Clear highlight")}
                                </Link>
                              ) : null}
                            </div>
                            <h3 className="mt-1.5 text-base font-semibold text-ink">{entry.title}</h3>
                            <p className="mt-1 text-sm leading-6 text-ink/90">{entry.detail}</p>
                            <RefLinks links={entry.links} />
                          </article>
                        </li>
                      )
                    })}
                  </ol>
                </section>
              ))}
            </div>
          </div>
        </TabsContent>

        <TabsContent value="releases">
          <p className="mb-3 max-w-3xl text-sm text-muted">
            {t("Release dates are the GitHub Releases publication dates (UTC). Activation times come from the release notes.")}
          </p>
          <div className="overflow-hidden rounded-xl border border-line bg-card">
            <TableScroll>
              <table className="w-full min-w-[860px] text-start text-sm">
                <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">{t("Version")}</th>
                    <th className="px-4 py-2.5 font-medium">{t("Release date")}</th>
                    <th className="px-4 py-2.5 font-medium">{t("Hardfork / activation")}</th>
                    <th className="px-4 py-2.5 font-medium">{t("Type")}</th>
                    <th className="px-4 py-2.5 font-medium">{t("Highlights")}</th>
                    <th className="px-4 py-2.5 font-medium">{t("References")}</th>
                  </tr>
                </thead>
                <tbody>
                  {CHRONICLE_RELEASES.map((row) => (
                    <tr key={row.version} className="border-t border-line align-top">
                      <td className="whitespace-nowrap px-4 py-3 font-medium text-ink">{row.version}</td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono tabular-nums">{row.released}</td>
                      <td className="px-4 py-3">
                        <div>{row.activation}</div>
                        {row.chain.length ? (
                          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                            {row.chain.map((link) => {
                              const route = internalRoute(link.href)
                              return route ? (
                                <Link key={link.href} to={route} className="text-link hover:underline">
                                  {t(link.label)}
                                </Link>
                              ) : null
                            })}
                          </div>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">{row.kind}</td>
                      <td className="px-4 py-3">{row.highlights}</td>
                      <td className="px-4 py-3">
                        <div className="-mt-3">
                          <RefLinks links={row.links} />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          </div>
        </TabsContent>
        <TabsContent value="contributors">
          <ChronicleContributors />
        </TabsContent>
      </Tabs>
    </div>
  )
}
