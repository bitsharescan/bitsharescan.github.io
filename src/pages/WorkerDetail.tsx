import { Link, useParams } from "react-router-dom"
import { AccountLink, Crumbs, DirArrow, ErrorBox, KeyValue, LoadingBlock, Panel } from "../components/widgets.tsx"
import { fetchWorkers } from "../lib/chain.ts"
import type { WorkerRow } from "../lib/chain.ts"
import { VoterList, voterPage } from "../components/VoterList.tsx"
import { FormatTime } from "../components/Now.tsx"
import { compactUsd, formatDecimal, formatRaw, formatStake, toFloat } from "../lib/format.ts"
import { coreSymbol } from "../lib/network.ts"
import { fetchBtsUsd } from "../lib/usd.ts"
import { linkClass, safeHttpUrl } from "../lib/utils.ts"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { useI18n } from "../lib/i18n.tsx"
import { fetchRawObject, RawJsonButton } from "../components/RawJsonButton.tsx"
import { fetchWorkerBudgets, type WorkerBudget } from "../lib/workerBudget.ts"

export default function WorkerDetail() {
  const { id = "" } = useParams()
  const workerId = decodeURIComponent(id)
  const { t } = useI18n()
  useTitle(workerId)
  const query = useQuery(async () => {
    const [page, quote] = await Promise.all([fetchWorkers(), fetchBtsUsd().catch(() => ({ price: null, source: "", anchor: null }))])
    const row = page.rows.find((item) => item.id === workerId)
    if (!row) throw new Error(t("Worker {id} was not found.", { id: workerId }))
    return { row, quote, threshold: page.threshold }
  }, [workerId])
  const voters = useQuery(async () => {
    const row = query.data?.row
    if (!row) return null
    const [yes, no] = await Promise.all([
      voterPage(row.voteFor),
      voterPage(row.voteAgainst),
    ])
    return { yes, no }
  }, [query.data?.row?.id])
  const row = query.data?.row
  const budgetQuery = useQuery(async () => {
    if (!row) return null
    const map = await fetchWorkerBudgets([row])
    return map.get(row.id) ?? null
  }, [row?.id, row?.vestingId])
  const budget: WorkerBudget | null = budgetQuery.data ?? null
  const btsUsd = query.data?.quote.price ?? null
  const core = coreSymbol()

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Workers", to: "/workers" }, { label: row?.title || workerId }]} />
      {query.loading ? <LoadingBlock /> : null}
      {query.error ? <ErrorBox message={query.error} onRetry={query.reload} /> : null}
      {row ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold">{row.title || row.name}</h1>
            <RawJsonButton
            filename={`worker-${row.id}.json`}
            title={row.id}
            load={async () => {
              const object = await fetchRawObject(row.id)
              if (!object) throw new Error(t("The node did not return this object."))
              return { data: object, label: `get_objects ["${row.id}"]` }
            }}
          />
          </div>
          <p className="mb-4 mt-1 font-mono text-sm text-muted">{row.id}</p>
          <Panel title={t("Worker")} className="mb-4">
            <KeyValue rows={[
              { label: "Account", value: <AccountLink id={row.account} /> },
              { label: "URL", value: safeUrl(row.url) ? <a className={linkClass} href={safeUrl(row.url)!} target="_blank" rel="noopener noreferrer">{row.url}</a> : "—" },
              { label: "Daily pay", value: payText(row, btsUsd, core) },
              { label: "Period", value: <span className="inline-flex flex-wrap items-center gap-1"><bdi><FormatTime time={row.begin} /></bdi> <DirArrow /> <bdi><FormatTime time={row.end} /></bdi></span> },
              { label: "Votes for", value: `${formatStake(row.votesFor)} ${core}` },
              { label: "Votes against", value: `${formatStake(row.votesAgainst)} ${core}` },
              { label: "Status", value: statusText(row, t) },
              { label: "Pay threshold", value: query.data?.threshold == null ? "—" : `${formatStake(query.data.threshold)} ${core}` },
              { label: "Type", value: t(row.type) },
              ...(row.burned != null ? [{ label: "Total burned", value: `${formatRaw(row.burned, 5)} ${core}` }] : []),
              { label: "Vesting balance", value: row.vestingId ? <Link to={`/object/${row.vestingId}`} className={`${linkClass} font-mono text-xs`}>{row.vestingId}</Link> : "—" },
              { label: "Unpaid balance", hint: "Unclaimed worker pay sitting in the worker's vesting balance.", value: budget?.unpaid == null ? "—" : `${formatRaw(budget.unpaid, 5)} ${core}` },
              { label: "Total period budget", hint: "Daily pay × total days of the worker period.", value: budget ? `${formatRaw(budget.totalBudget, 5)} ${core}` : "—" },
              { label: "Days (elapsed / left)", value: budget ? `${formatDecimal(budget.elapsedDays, 1)} / ${formatDecimal(budget.remainingDays, 1)} ${t("days")}` : "—" },
              { label: "Est. remaining budget", hint: "Daily pay × days left in the period. An estimate: actual pay depends on votes in each maintenance interval.", value: budget ? `${formatRaw(budget.remainingBudget, 5)} ${core}` : "—" },
              { label: "Vote for", value: <span className="font-mono text-xs">{row.voteFor || "—"}</span> },
              { label: "Vote against", value: <span className="font-mono text-xs">{row.voteAgainst || "—"}</span> },
            ]} />
          </Panel>
          <div className="grid gap-4 lg:grid-cols-2">
            <VoterList title={t("Votes for")} voters={voters.data?.yes} loading={voters.loading} error={voters.error} />
            <VoterList title={t("Votes against")} voters={voters.data?.no} loading={voters.loading} error={voters.error} />
          </div>
        </>
      ) : null}
    </div>
  )
}

function payText(row: WorkerRow, btsUsd: number | null, core: string) {
  const amount = toFloat(row.dailyPay, 5)
  const usd = amount != null && btsUsd != null ? ` · ${Math.abs(amount * btsUsd) < 1 ? `$${formatDecimal(amount * btsUsd, 6)}` : compactUsd(amount * btsUsd)}` : ""
  return `${formatRaw(row.dailyPay, 5)} ${core}${usd}`
}

function statusText(row: WorkerRow, t: (text: string) => string) {
  if (row.state === "expired") return t("Expired")
  if (row.state === "pending") return t("Not started")
  if (row.funding === "funded") return t("Funded")
  if (row.funding === "partial") return t("Partially funded")
  return t("Not funded")
}

function safeUrl(url: string): string | null {
  const text = url.trim()
  if (!text) return null
  const direct = safeHttpUrl(text)
  if (direct) return direct
  // Worker URLs are often written without a scheme (e.g. "example.com/proposal").
  if (/^[\w.-]+\.[a-z]{2,}([/?#].*)?$/i.test(text)) return safeHttpUrl(`https://${text}`)
  return null
}
