import { CopyLinkButton } from "../components/PageTools.tsx"
import { useEffect, useState } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { Crumbs, ErrorBox, LoadingBlock, Panel } from "../components/widgets.tsx"
import { AssetFilterBar, AssetSearchResults } from "../components/AssetSearch.tsx"
import { SmartAssetRiskTable } from "../components/SmartAssetRisk.tsx"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/tabs.tsx"
import { hasAssetFilters, parseAssetFilters } from "../lib/assetSearch.ts"
import { fetchCounts, listAssets } from "../lib/chain.ts"
import type { AssetInfo } from "../lib/directory.ts"
import { networkHasEs } from "../lib/network.ts"
import { searchAssets, type AssetFilters } from "../lib/assetSearch.ts"
import { assetTitle, peekAsset } from "../lib/directory.ts"
import { formatInt, formatRaw } from "../lib/format.ts"
import { db } from "../lib/node.ts"
import { linkClass } from "../lib/utils.ts"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { useI18n } from "../lib/i18n.tsx"
import { TableScroll } from "../components/ui/table-scroll.tsx"
import { esWindowMaxPage, Pagination, readPage, readPageSize } from "../components/Pagination.tsx"

const PAGE_SIZE = 50

const ALPHA_FILTERS: AssetFilters = { q: "", type: "", year: null, flags: 0, issuer: "", sort: "symbol" }

export default function Assets() {
  const { t } = useI18n()
  const [params, setParams] = useSearchParams()
  const view = params.get("view") === "risk" ? "risk" : params.get("view") === "new" ? "new" : "list"
  useTitle(view === "risk" ? "Smart asset risk" : view === "new" ? "New assets" : "Assets")
  const filters = parseAssetFilters(params, view === "new" ? "newest" : "symbol")
  // Default view keeps the node's alphabetical list; any search, filter or date sort switches to the ES index.
  const searching = view !== "risk" && (view === "new" || hasAssetFilters(filters))
  const pageSize = readPageSize(params, PAGE_SIZE)
  const [esListFailed, setEsListFailed] = useState(false)
  // The node list walks list_assets by symbol cursor. When the ES asset mirror is available, the same alphabetical
  // order is read with from/size instead, so any page (Last, jump) can be opened directly.
  const esList = networkHasEs() && !esListFailed
  const requestedPage = readPage(params)
  const page = esList ? Math.min(requestedPage, esWindowMaxPage(pageSize)) : requestedPage
  const [cursorStack, setCursorStack] = useState<string[]>([""])
  const [stackSize, setStackSize] = useState(pageSize)
  if (stackSize !== pageSize) {
    setStackSize(pageSize)
    setCursorStack([""])
  }
  const start = cursorStack[page - 1]
  const counts = useQuery(() => fetchCounts(), [])
  const query = useQuery(async () => {
    if (view === "risk" || searching) return null
    let pageRows: AssetInfo[]
    let hasMore: boolean
    let total: number | null = null
    if (esList) {
      try {
        const result = await searchAssets(ALPHA_FILTERS, page, pageSize, { listedSymbolsOnly: true })
        pageRows = result.rows.map((row) => peekAsset(row.id) ?? {
          id: row.id,
          symbol: row.symbol,
          precision: row.precision,
          issuer: row.issuer,
          dynamic_asset_data_id: row.dynamicId,
          options: {},
        })
        total = result.total
        hasMore = page * pageSize < result.total
      } catch {
        setEsListFailed(true)
        return null
      }
    } else {
      // Cursor list: a page whose cursor is not known yet (deep link, reload) is reached by walking from the start.
      const stack = [...cursorStack]
      if (stackSize === pageSize) {
        // list_assets returns at most 101 rows.
        const limit = Math.min(101, pageSize + 1)
        for (let k = 1; k < page && stack[k] == null; k++) {
          const from = stack[k - 1] ?? ""
          const rows = await listAssets(from, limit)
          const sliced = from && rows[0]?.symbol === from ? rows.slice(1) : rows
          const last = sliced[Math.min(pageSize, sliced.length) - 1]
          // sliced has up to pageSize rows of this page (plus one when the limit allowed it).
          if (!last || sliced.length < pageSize || rows.length < limit) break
          stack[k] = last.symbol
        }
        if (stack.length !== cursorStack.length) setCursorStack(stack)
      }
      const from = stack[page - 1]
      if (from == null) return { rows: [], next: "", supply: new Map<string, string | number>(), hasMore: false, total: null }
      const collected: AssetInfo[] = []
      let cursor = from
      let exhausted = false
      const limit = Math.min(101, pageSize + 1)
      while (collected.length < pageSize + 1 && !exhausted) {
        const rows = await listAssets(cursor, limit)
        const sliced = cursor && rows[0]?.symbol === cursor ? rows.slice(1) : rows
        if (!sliced.length) { exhausted = true; break }
        collected.push(...sliced)
        cursor = sliced[sliced.length - 1]!.symbol
        if (rows.length < limit) exhausted = true
      }
      pageRows = collected.slice(0, pageSize)
      hasMore = collected.length > pageSize
    }
    const dynIds = pageRows.map((row) => peekAsset(row.id)?.dynamic_asset_data_id).filter((id): id is string => !!id)
    const dyn = dynIds.length
      ? await db<Array<{ id: string; current_supply?: string | number } | null>>("get_objects", [dynIds])
      : []
    const supply = new Map(dyn.filter((row): row is NonNullable<typeof row> => !!row).map((row) => [row.id, row.current_supply ?? 0]))
    return { rows: pageRows, next: pageRows.at(-1)?.symbol ?? "", supply, hasMore, total }
  }, [start, view, searching, page, pageSize, esList])

  function setPaging(next: { page?: number; ps?: number }) {
    const copy = new URLSearchParams(params)
    if (next.ps != null) {
      if (next.ps === PAGE_SIZE) copy.delete("ps")
      else copy.set("ps", String(next.ps))
      copy.delete("page")
      setCursorStack([""])
    }
    if (next.page != null) {
      if (next.page <= 1) copy.delete("page")
      else copy.set("page", String(next.page))
    }
    copy.delete("view")
    setParams(copy)
  }

  function setView(next: string) {
    const copy = new URLSearchParams()
    if (next === "risk" || next === "new") copy.set("view", next)
    setCursorStack([""])
    setParams(copy)
  }

  useEffect(() => {
    if (view === "risk" || !params.has("asset")) return
    const copy = new URLSearchParams(params)
    copy.delete("asset")
    setParams(copy, { replace: true })
  }, [view, params, setParams])

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Assets" }]} />
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-semibold">{t(view === "risk" ? "Smart asset risk" : "Assets")}</h1>
        <CopyLinkButton iconOnly />
      </div>
      <p className="mb-4 mt-1 text-sm text-muted">
        {view === "risk"
          ? t("Margin positions across smart assets, closest to the margin-call line first. Distance is the collateral ratio minus that position's MCR.")
          : view === "new"
            ? t("Recently created assets, newest first. Use the filters to narrow by type, flags or issuer.")
            : counts.data ? t("{n} user-issued and smart assets, listed by symbol.", { n: formatInt(counts.data.assets) }) : t("User-issued and smart assets.")}
      </p>
      <Panel>
        <Tabs value={view} onValueChange={setView}>
          <TabsList className="px-2">
            <TabsTrigger value="list">{t("Assets")}</TabsTrigger>
            <TabsTrigger value="new">{t("New assets")}</TabsTrigger>
            <TabsTrigger value="risk">{t("Smart asset risk")}</TabsTrigger>
            <Link to="/smartcoins" className="ms-auto shrink-0 self-center px-3 text-sm text-link hover:underline">{t("Smartcoins & prediction markets")} →</Link>
          </TabsList>
          <TabsContent value="new" className="pt-0">
            {view === "new" ? <><AssetFilterBar filters={filters} /><AssetSearchResults filters={filters} /></> : null}
          </TabsContent>
          <TabsContent value="list" className="pt-0">
            <AssetFilterBar filters={filters} />
            {searching ? <AssetSearchResults filters={filters} /> : <>
            {query.loading && !query.data ? <LoadingBlock /> : null}
            {query.error ? <div className="p-4"><ErrorBox message={query.error} onRetry={query.reload} /></div> : null}
            <TableScroll>
              <table className="w-full min-w-[720px] text-start text-sm">
                <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">{t("Symbol")}</th>
                    <th className="px-4 py-2.5 font-medium">{t("Description")}</th>
                    <th className="px-4 py-2.5 font-medium">{t("Issuer")}</th>
                    <th className="px-4 py-2.5 font-medium">{t("Supply")}</th>
                    <th className="px-4 py-2.5 font-medium">{t("Precision")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {query.data?.rows.map((row) => {
                    const asset = peekAsset(row.id) ?? row
                    const dynId = asset.dynamic_asset_data_id
                    return (
                      <tr key={row.id} className="hover:bg-row">
                        <td className="px-4 py-3">
                          <Link to={`/asset/${asset.symbol}`} className={linkClass}>{asset.symbol}</Link>
                          <div className="font-mono text-[11px] text-muted">{asset.id}</div>
                        </td>
                        <td className="max-w-xs truncate px-4 py-3 text-muted">{assetTitle(asset) || "—"}</td>
                        <td className="px-4 py-3 font-mono text-xs text-muted">{asset.issuer}</td>
                        <td className="px-4 py-3">{formatRaw(query.data?.supply.get(dynId) ?? 0, asset.precision)}</td>
                        <td className="px-4 py-3">{asset.precision}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </TableScroll>
            <Pagination
              page={page}
              pageSize={pageSize}
              onPageChange={(next) => {
                if (!esList) {
                  setCursorStack((stack) => {
                    const copy = stack.slice(0, page)
                    if (next === page + 1 && query.data?.next) copy[next - 1] = query.data.next
                    return copy
                  })
                }
                setPaging({ page: next })
              }}
              onPageSizeChange={(next) => setPaging({ ps: next })}
              total={esList ? query.data?.total ?? counts.data?.assets ?? null : counts.data?.assets ?? null}
              hasNext={Boolean(query.data?.hasMore)}
              sequential={!esList}
              maxPage={esList ? esWindowMaxPage(pageSize) : undefined}
              unit={t("assets")}
            />
            </>}
          </TabsContent>
          <TabsContent value="risk" className="pt-0">
            <SmartAssetRiskTable />
          </TabsContent>
        </Tabs>
      </Panel>
    </div>
  )
}
