import { useMemo, useState } from "react"
import { TableScroll } from "./ui/table-scroll.tsx"
import { useI18n } from "../lib/i18n.tsx"
import {
  CONTRIBUTORS,
  CONTRIBUTOR_META,
  CONTRIBUTOR_PERIODS,
  CONTRIBUTOR_PERIOD_LABEL,
  CONTRIBUTOR_YEARS,
  changedLines,
  contributorLabel,
  type ContributorCount,
} from "../lib/chronicleContributors.ts"

type SortKey = "commits" | "lines" | "additions"

function pct(part: number, total: number) {
  if (!total) return "0%"
  return `${((part / total) * 100).toFixed(1)}%`
}

function Bar({ value, total }: { value: number; total: number }) {
  const width = total ? Math.max(2, Math.round((value / total) * 100)) : 0
  return (
    <span className="mt-1 block h-1.5 w-full overflow-hidden rounded-full bg-canvas" aria-hidden>
      <span className="block h-full rounded-full bg-link" style={{ width: `${width}%` }} />
    </span>
  )
}

function LeaderList({ rows, totalCommits, totalLines }: { rows: ContributorCount[]; totalCommits: number; totalLines: number }) {
  const { t, lang } = useI18n()
  const n = (value: number) => value.toLocaleString(lang)
  return (
    <ol className="mt-3 space-y-2.5">
      {rows.map((row, index) => (
        <li key={row.name}>
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <span className="min-w-0 truncate font-medium text-ink">
              <span className="me-1.5 tabular-nums text-muted">{index + 1}</span>
              {contributorLabel(row.name)}
            </span>
            <span className="shrink-0 tabular-nums text-muted">
              {n(row.commits)} {t("commits")} · {pct(row.commits, totalCommits)}
            </span>
          </div>
          <Bar value={row.commits} total={totalCommits} />
          <div className="mt-1 text-xs tabular-nums text-muted">
            {t("Changed lines")} {n(changedLines(row))} · {pct(changedLines(row), totalLines)} · +{n(row.additions)} / −{n(row.deletions)}
          </div>
        </li>
      ))}
    </ol>
  )
}

export function ChronicleContributors() {
  const { t, lang } = useI18n()
  const [sort, setSort] = useState<SortKey>("commits")
  const n = (value: number) => value.toLocaleString(lang)
  const meta = CONTRIBUTOR_META

  const ranked = useMemo(() => {
    const rows = [...CONTRIBUTORS].sort((a, b) => {
      if (sort === "commits") return b.commits - a.commits || changedLines(b) - changedLines(a) || a.name.localeCompare(b.name)
      if (sort === "additions") return b.additions - a.additions || b.commits - a.commits || a.name.localeCompare(b.name)
      return changedLines(b) - changedLines(a) || b.commits - a.commits || a.name.localeCompare(b.name)
    })
    return rows.slice(0, meta.shown)
  }, [sort, meta.shown])
  const rest = useMemo(() => {
    const shown = new Set(ranked.map((row) => row.name))
    const others = CONTRIBUTORS.filter((row) => !shown.has(row.name))
    return {
      count: others.length,
      commits: others.reduce((sum, row) => sum + row.commits, 0),
      additions: others.reduce((sum, row) => sum + row.additions, 0),
      deletions: others.reduce((sum, row) => sum + row.deletions, 0),
    }
  }, [ranked])

  const sortOptions: { key: SortKey; label: string }[] = [
    { key: "commits", label: "Sort by commits" },
    { key: "lines", label: "Sort by changed lines" },
    { key: "additions", label: "Sort by additions" },
  ]
  const pill = (active: boolean) =>
    "inline-flex h-8 shrink-0 items-center rounded-full border px-3 text-xs font-medium " +
    (active ? "border-link bg-tint text-link" : "border-line text-ink hover:border-link")

  const maxCommitShare = Math.max(...ranked.map((row) => row.commits), 1)

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-line bg-card p-4">
        <h2 className="text-base font-semibold text-ink">{t("How these contributor counts were made")}</h2>
        <div className="mt-2 space-y-2 text-sm leading-6 text-muted">
          <p>
            {t("Source: git history of {repo}, branch {branch}, through commit {commit} on {date}.", {
              repo: meta.repository,
              branch: meta.branch,
              commit: meta.commit.slice(0, 8),
              date: meta.commitDate,
            })}
          </p>
          <p>
            {t("Author dates run from {from} to {to}, converted to UTC. That history has {all} commits, including {merges} merge commits. Merge commits are excluded, leaving {commits} commits.", {
              from: meta.firstCommitDate,
              to: meta.lastCommitDate,
              all: n(meta.allCommits),
              merges: n(meta.mergeCommits),
              commits: n(meta.nonMergeCommits),
            })}
          </p>
          <p>
            {t("After merging aliases, there are {contributors} contributors. Names are merged only when the repository .mailmap maps them to the same person, which covers Daniel Larimer, Abit and abitmore, Alfredo Garcia and oxarbitrage, Peter Conrad, Nathan Hourt, Eric Frias, Vikram Rajkumar, Ryan R. Fox and Christopher Sanborn where the mailmap or the same email identifies them. Similar names with different emails are not merged by guesswork.", {
              contributors: n(meta.contributors),
            })}
          </p>
          <p>
            {t("Line counts come from git numstat. Changed lines are additions plus deletions. {binary} binary file changes are not counted as lines. The initial commit by Nathan Hourt on 2015-06-08 adds 96,440 lines, including about 49,773 lines in libraries/utilities/words.cpp, so his line total is much larger than his later work. Submodule pointer changes count as one line. License-header rewrites and moved code are counted as the diff records them.", {
              binary: n(meta.binaryFiles),
            })}
          </p>
          <p>{t("Periods follow the chronicle: 2015 and earlier, 2016–2018, 2019–2020, 2021–2023, and 2024–2026. The yearly table ranks contributors by commit count.")}</p>
        </div>
      </section>

      <section>
        <h2 className="text-base font-semibold text-ink">{t("Leading contributors by period")}</h2>
        <p className="mt-1 text-sm text-muted">{t("Each card lists the top contributors of that period by commit count, with their share of the period.")}</p>
        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          {CONTRIBUTOR_PERIODS.map((period) => {
            const lines = changedLines(period)
            const lineLeader = period.topByLines[0]
            return (
              <article key={period.id} className="rounded-xl border border-line bg-card p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-sm font-semibold text-ink">{t(CONTRIBUTOR_PERIOD_LABEL[period.id])}</h3>
                  <span className="font-mono text-xs tabular-nums text-muted">{period.from} – {period.to}</span>
                </div>
                <p className="mt-1 text-xs tabular-nums text-muted">
                  {n(period.commits)} {t("commits")} · {t("Changed lines")} {n(lines)} · {n(period.contributors)} {t("contributors")}
                </p>
                <LeaderList rows={period.topByCommits} totalCommits={period.commits} totalLines={lines} />
                {lineLeader ? (
                  <p className="mt-3 text-xs text-muted">
                    {t("Most changed lines in this period: {name}, {lines} lines.", {
                      name: contributorLabel(lineLeader.name),
                      lines: n(changedLines(lineLeader)),
                    })}
                  </p>
                ) : null}
              </article>
            )
          })}
        </div>
      </section>

      <section className="rounded-xl border border-line bg-card">
        <div className="px-4 pt-4">
          <h2 className="text-base font-semibold text-ink">{t("Leading contributor by year")}</h2>
          <p className="mt-1 text-sm text-muted">{t("The leader of each year is the contributor with the most non-merge commits that year.")}</p>
        </div>
        <TableScroll className="mt-3">
          <table className="w-full min-w-[720px] text-start text-sm">
            <thead className="bg-canvas text-xs text-muted">
              <tr>
                <th className="px-4 py-2 font-medium">{t("Year")}</th>
                <th className="px-4 py-2 font-medium">{t("Commits")}</th>
                <th className="px-4 py-2 font-medium">{t("Leading contributor")}</th>
                <th className="px-4 py-2 font-medium">{t("Share of commits")}</th>
                <th className="px-4 py-2 font-medium">{t("Next contributors")}</th>
              </tr>
            </thead>
            <tbody>
              {CONTRIBUTOR_YEARS.map((year) => {
                const lead = year.leaders[0]
                const next = year.leaders.slice(1)
                return (
                  <tr key={year.year} className="border-t border-line align-top">
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono tabular-nums">{year.year}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 tabular-nums">{n(year.commits)}</td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-ink">{lead ? contributorLabel(lead.name) : "—"}</div>
                      {lead ? <div className="text-xs tabular-nums text-muted">{n(lead.commits)} {t("commits")}</div> : null}
                      {lead ? <Bar value={lead.commits} total={year.commits} /> : null}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 tabular-nums">{lead ? pct(lead.commits, year.commits) : "—"}</td>
                    <td className="px-4 py-2.5 text-muted">
                      {next.length
                        ? next.map((row) => `${contributorLabel(row.name)} ${n(row.commits)}`).join(" · ")
                        : "—"}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </TableScroll>
      </section>

      <section className="rounded-xl border border-line bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4">
          <div>
            <h2 className="text-base font-semibold text-ink">{t("Overall contributor ranking")}</h2>
            <p className="mt-1 text-sm text-muted">{t("Top {shown} contributors. Switch the ranking between commit count, changed lines and additions.", { shown: String(meta.shown) })}</p>
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label={t("Ranking")}>
            {sortOptions.map((option) => (
              <button key={option.key} type="button" className={pill(sort === option.key)} aria-pressed={sort === option.key} onClick={() => setSort(option.key)}>
                {t(option.label)}
              </button>
            ))}
          </div>
        </div>
        <TableScroll className="mt-3">
          <table className="w-full min-w-[920px] text-start text-sm">
            <thead className="bg-canvas text-xs text-muted">
              <tr>
                <th className="px-4 py-2 font-medium">#</th>
                <th className="px-4 py-2 font-medium">{t("Contributor")}</th>
                <th className="px-4 py-2 font-medium">{t("Commits")}</th>
                <th className="px-4 py-2 font-medium">{t("Additions")}</th>
                <th className="px-4 py-2 font-medium">{t("Deletions")}</th>
                <th className="px-4 py-2 font-medium">{t("Changed lines")}</th>
                <th className="px-4 py-2 font-medium">{t("Active period")}</th>
                <th className="px-4 py-2 font-medium">{t("Main period")}</th>
              </tr>
            </thead>
            <tbody>
              {ranked.map((row, index) => (
                <tr key={row.name} className="border-t border-line align-top">
                  <td className="px-4 py-2.5 tabular-nums text-muted">{index + 1}</td>
                  <td className="px-4 py-2.5 font-medium text-ink">{contributorLabel(row.name)}</td>
                  <td className="px-4 py-2.5 tabular-nums">
                    <div>{n(row.commits)} <span className="text-xs text-muted">{pct(row.commits, meta.nonMergeCommits)}</span></div>
                    <Bar value={row.commits} total={sort === "commits" ? maxCommitShare : meta.nonMergeCommits} />
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 tabular-nums">{n(row.additions)}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 tabular-nums">{n(row.deletions)}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 tabular-nums">{n(changedLines(row))}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs tabular-nums">{row.first} – {row.last}</td>
                  <td className="whitespace-nowrap px-4 py-2.5">{t(CONTRIBUTOR_PERIOD_LABEL[row.mainPeriod])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
        <p className="px-4 py-3 text-xs leading-5 text-muted">
          {t("The other {rest} contributors together have {commits} commits, {additions} additions and {deletions} deletions.", {
            rest: n(rest.count),
            commits: n(rest.commits),
            additions: n(rest.additions),
            deletions: n(rest.deletions),
          })}
        </p>
      </section>
    </div>
  )
}
