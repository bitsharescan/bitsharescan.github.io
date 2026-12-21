import { CopyLinkButton } from "../components/PageTools.tsx"
import { useState } from "react"
import { Link } from "react-router-dom"
import { TimeAgo, TimeHead } from "../components/Now.tsx"
import { Crumbs, ErrorBox, LoadingBlock, Panel } from "../components/widgets.tsx"
import { blockFeeText, fetchBlockHeaders, fetchBlocks, fetchDynamic, type BlockHeaderRow, type BlockRow } from "../lib/chain.ts"
import { formatInt } from "../lib/format.ts"
import { linkClass } from "../lib/utils.ts"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { useI18n } from "../lib/i18n.tsx"
import { TableScroll } from "../components/ui/table-scroll.tsx"
import { Pagination, useUrlPaging } from "../components/Pagination.tsx"

const PAGE_SIZE = 50

type ListRow = {
  num: number
  time: string
  witness: string
  witnessName: string
  txCount: number | null
  feeCore: bigint
  feeConverted: boolean
  feesPending: boolean
}

function mergeRows(light: BlockHeaderRow[] | null | undefined, full: BlockRow[] | null | undefined): ListRow[] {
  const byFull = new Map((full ?? []).map((row) => [row.num, row]))
  const source = light?.length ? light : (full ?? [])
  return source.map((row) => {
    const rich = byFull.get(row.num)
    if (rich) {
      return {
        num: rich.num,
        time: rich.time,
        witness: rich.witness,
        witnessName: rich.witnessName,
        txCount: rich.txCount,
        feeCore: rich.feeCore,
        feeConverted: rich.feeConverted,
        feesPending: false,
      }
    }
    return {
      num: row.num,
      time: row.time,
      witness: row.witness,
      witnessName: row.witnessName,
      txCount: null,
      feeCore: 0n,
      feeConverted: false,
      feesPending: true,
    }
  })
}

export default function Blocks() {
  const { t } = useI18n()
  useTitle("Blocks")
  
  const { page, pageSize, setPage, setPageSize } = useUrlPaging(PAGE_SIZE)
  const [jump, setJump] = useState("")
  const head = useQuery(() => fetchDynamic(), [])
  const headNum = head.data?.head_block_number ?? 0
  const start = headNum - (page - 1) * pageSize
  const nums = Array.from({ length: pageSize }, (_, index) => start - index).filter((num) => num > 0)
  // Headers first (get_block_header_batch); full get_block fills txn/fee columns when ready.
  const headers = useQuery(() => (headNum ? fetchBlockHeaders(nums) : Promise.resolve([])), [headNum, page, pageSize])
  const full = useQuery(() => (headNum ? fetchBlocks(nums) : Promise.resolve([])), [headNum, page, pageSize])
  const rows = mergeRows(headers.data, full.data)
  const loading = (headers.loading || (!headNum && !head.error)) && !rows.length
  const error = headers.error || full.error

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Blocks" }]} />
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold text-ink">{t("Blocks")}</h1>
            <CopyLinkButton iconOnly />
          </div>
          <p className="mt-1 text-sm text-muted">
            {headNum ? t("Newest block #{n}. BitShares produces a block every 3 seconds.", { n: formatInt(headNum) }) : t("Loading the chain head.")}
          </p>
        </div>
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            const num = Number(jump)
            if (Number.isFinite(num) && num > 0) window.location.hash = `#/block/${Math.floor(num)}`
          }}
        >
          <input
            value={jump}
            onChange={(event) => setJump(event.target.value)}
            inputMode="numeric"
            placeholder={t("Block number")}
            aria-label={t("Block number")}
            className="h-10 w-36 rounded-lg border border-line bg-card px-3 text-sm text-ink outline-none focus:border-link"
          />
          <button type="submit" className="h-10 rounded-lg bg-link px-3 text-sm font-medium text-white hover:bg-link-dark">
            {t("Go")}
          </button>
        </form>
      </div>
      {head.error ? <ErrorBox message={head.error} onRetry={head.reload} /> : null}
      <Panel>
        {loading ? <LoadingBlock /> : null}
        {error ? (
          <div className="p-4">
            <ErrorBox
              message={error}
              onRetry={() => {
                headers.reload()
                full.reload()
              }}
            />
          </div>
        ) : null}
        <TableScroll>
          <table className="w-full min-w-[780px] text-start text-sm">
            <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">{t("Block")}</th>
                <th className="px-4 py-2.5 font-medium"><TimeHead /></th>
                <th className="px-4 py-2.5 font-medium">{t("Witness")}</th>
                <th className="px-4 py-2.5 font-medium">{t("Txn")}</th>
                <th className="px-4 py-2.5 font-medium">{t("Fees")}</th>
                <th className="px-4 py-2.5 font-medium">{t("Witness id")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((block) => (
                <tr key={block.num} className="hover:bg-row">
                  <td className="px-4 py-3">
                    <Link to={`/block/${block.num}`} className={linkClass}>
                      {formatInt(block.num)}
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-muted">
                    {block.time ? <TimeAgo time={block.time} /> : "—"}
                  </td>
                  <td className="px-4 py-3">{block.witnessName}</td>
                  <td className="px-4 py-3">{block.txCount == null ? <span className="text-muted">…</span> : block.txCount}</td>
                  <td className="whitespace-nowrap px-4 py-3 tabular-nums">
                    {block.feesPending ? <span className="text-muted">…</span> : blockFeeText(block)}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-muted">{block.witness || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
        <Pagination
          page={page}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          total={headNum || null}
          unit={t("blocks")}
        />
      </Panel>
    </div>
  )
}
