import { predictionMarketIds } from "./bitassetIndex.ts"
import { esSearch, esTotal, objectIndex } from "./es.ts"
import { parseDescription } from "./assetPage.ts"
import { db } from "./node.ts"

/* Assets-page search and filters, served from the ES `objects-asset` mirror (~6.5k docs). */

export type AssetType = "uia" | "smart" | "pm"
export type AssetSort = "relevance" | "symbol" | "newest" | "oldest"

export type AssetFilters = {
  q: string
  type: AssetType | ""
  year: number | null
  /** Bit mask: every selected flag must be set on the asset. */
  flags: number
  issuer: string
  sort: AssetSort
}

/** Flags worth filtering on, as [bit, label]. Labels match the strings in ASSET_FLAGS. */
export const FILTER_FLAGS: Array<[number, string]> = [
  [0x01, "Charge market fee"],
  [0x02, "Whitelist"],
  [0x04, "Override authority"],
  [0x08, "Transfer restricted"],
  [0x10, "Disable force settle"],
  [0x80, "Witness-fed"],
  [0x100, "Committee-fed"],
  [0x400, "Disable new supply"],
]

export function parseAssetFilters(params: URLSearchParams, defaultSort: AssetSort = "symbol"): AssetFilters {
  const type = params.get("type")
  const year = Number(params.get("year"))
  const flags = Number(params.get("flags"))
  const sortParam = params.get("sort")
  const q = (params.get("q") || "").trim()
  const sort = (["relevance", "symbol", "newest", "oldest"] as const).find((value) => value === sortParam)
    ?? (q && defaultSort === "symbol" ? "relevance" : defaultSort)
  return {
    q,
    type: type === "uia" || type === "smart" || type === "pm" ? type : "",
    year: Number.isInteger(year) && year >= 2015 && year < 2100 ? year : null,
    flags: Number.isInteger(flags) && flags > 0 ? flags : 0,
    issuer: (params.get("issuer") || "").trim(),
    sort: sort === "relevance" && !q ? defaultSort : sort,
  }
}

/** True when the node-backed alphabetical list should give way to an ES query. */
export function hasAssetFilters(filters: AssetFilters): boolean {
  return Boolean(filters.q || filters.type || filters.year || filters.flags || filters.issuer || filters.sort === "newest" || filters.sort === "oldest")
}

export type AssetHit = {
  id: string
  symbol: string
  precision: number
  issuer: string
  description: string
  creationTime: string | null
  flags: number
  smart: boolean
  predictionMarket: boolean
  dynamicId: string
  supply: number | null
}

export type AssetSearchResult = { rows: AssetHit[]; total: number; totalExact: boolean }

type EsAsset = {
  id?: string
  symbol?: string
  precision?: number
  issuer?: string
  dynamic_asset_data_id?: string
  bitasset_data_id?: string
  creation_time?: string
  options?: { flags?: number; description?: string }
}

function escapeWildcard(value: string) {
  return value.replace(/[\\*?]/g, (char) => `\\${char}`)
}

async function issuerIds(text: string): Promise<string[]> {
  if (/^1\.2\.\d+$/.test(text)) return [text]
  const lower = text.toLowerCase()
  if (lower.length < 2) return []
  const data = await esSearch<{ id?: string }>(objectIndex("account"), {
    size: 100,
    query: { prefix: { "name.keyword": lower } },
    _source: ["id"],
  })
  return (data.hits?.hits ?? []).map((hit) => hit._source?.id).filter((id): id is string => !!id)
}

async function typeClause(type: AssetType): Promise<Record<string, unknown>> {
  if (type === "uia") return { bool: { must_not: [{ exists: { field: "bitasset_data_id" } }] } }
  const pm = await predictionMarketIds()
  if (type === "pm") return { terms: { "id.keyword": pm.length ? pm : ["none"] } }
  return {
    bool: {
      filter: [{ exists: { field: "bitasset_data_id" } }],
      must_not: pm.length ? [{ terms: { "id.keyword": pm } }] : [],
    },
  }
}

export async function searchAssets(filters: AssetFilters, page: number, size: number, options: { listedSymbolsOnly?: boolean } = {}): Promise<AssetSearchResult> {
  const filter: Array<Record<string, unknown>> = []
  const must: Array<Record<string, unknown>> = []
  // The node's list_assets only lists assets whose symbol is a valid asset symbol; the ES mirror also holds a few
  // objects with junk symbols, so the alphabetical list can ask for the same set.
  if (options.listedSymbolsOnly) filter.push({ regexp: { "symbol.keyword": "[A-Z][A-Z0-9.]*" } })
  if (filters.type) filter.push(await typeClause(filters.type))
  if (filters.year) {
    filter.push({ range: { creation_time: { gte: `${filters.year}-01-01T00:00:00`, lt: `${filters.year + 1}-01-01T00:00:00` } } })
  }
  if (filters.flags) {
    filter.push({
      script: { script: { source: "(doc['options.flags'].value & params.f) == params.f", params: { f: filters.flags } } },
    })
  }
  if (filters.issuer) {
    const ids = await issuerIds(filters.issuer)
    filter.push({ terms: { "issuer.keyword": ids.length ? ids : ["none"] } })
  }
  const text = filters.q
  if (text) {
    const should: Array<Record<string, unknown>> = [
      { term: { "symbol.keyword": { value: text.toUpperCase(), boost: 20 } } },
      { prefix: { "symbol.keyword": { value: text.toUpperCase(), boost: 8 } } },
      { wildcard: { "symbol.keyword": { value: `*${escapeWildcard(text)}*`, case_insensitive: true, boost: 4 } } },
      { match_phrase_prefix: { "options.description": { query: text, boost: 1 } } },
    ]
    if (/^1\.3\.\d+$/.test(text)) should.push({ term: { "id.keyword": { value: text, boost: 30 } } })
    const ids = await issuerIds(text)
    if (ids.length) should.push({ terms: { "issuer.keyword": ids, boost: 2 } })
    must.push({ bool: { should, minimum_should_match: 1 } })
  }
  const sort: Array<Record<string, unknown> | string> =
    filters.sort === "newest"
      ? [{ creation_block_num: "desc" }, { "id.keyword": "desc" }]
      : filters.sort === "oldest"
        ? [{ creation_block_num: "asc" }, { "id.keyword": "asc" }]
        : filters.sort === "relevance" && text
          ? ["_score", { "symbol.keyword": "asc" }]
          : [{ "symbol.keyword": "asc" }]
  const data = await esSearch<EsAsset>(objectIndex("asset"), {
    from: (page - 1) * size,
    size,
    track_total_hits: true,
    query: { bool: { filter, must: must.length ? must : [{ match_all: {} }] } },
    sort,
    _source: ["id", "symbol", "precision", "issuer", "dynamic_asset_data_id", "bitasset_data_id", "creation_time", "options.flags", "options.description"],
  })
  const total = esTotal(data)
  const pm = new Set(await predictionMarketIds().catch(() => [] as string[]))
  const rows: AssetHit[] = (data.hits?.hits ?? []).flatMap((hit) => {
    const doc = hit._source
    if (!doc?.id || !doc.symbol) return []
    const parsed = parseDescription(doc.options?.description ?? "")
    return [{
      id: doc.id,
      symbol: doc.symbol,
      precision: doc.precision ?? 0,
      issuer: doc.issuer ?? "",
      description: (parsed.shortName || parsed.main || parsed.market || "").replace(/\s+/g, " ").trim(),
      creationTime: doc.creation_time ?? null,
      flags: doc.options?.flags ?? 0,
      smart: Boolean(doc.bitasset_data_id),
      predictionMarket: pm.has(doc.id),
      dynamicId: doc.dynamic_asset_data_id ?? "",
      supply: null,
    }]
  })
  try {
    const ids = rows.map((row) => row.dynamicId).filter(Boolean)
    const dyn = ids.length ? await db<Array<{ id: string; current_supply?: string | number } | null>>("get_objects", [ids]) : []
    const supply = new Map<string, string | number>()
    for (const entry of dyn ?? []) if (entry?.id) supply.set(entry.id, entry.current_supply ?? 0)
    for (const row of rows) {
      const raw = supply.get(row.dynamicId)
      if (raw != null) row.supply = Number(raw)
    }
  } catch {
    /* supplies stay null */
  }
  return { rows, total: total.value, totalExact: total.relation === "eq" }
}

let yearCache: Promise<Array<{ year: number; count: number }>> | null = null

/** Asset counts per creation year, for the year filter. */
export function fetchCreationYears(): Promise<Array<{ year: number; count: number }>> {
  if (!yearCache) {
    yearCache = esSearch<unknown>(objectIndex("asset"), {
      size: 0,
      aggs: { years: { date_histogram: { field: "creation_time", calendar_interval: "year", format: "yyyy" } } },
    }).then((data) => {
      const buckets = (data.aggregations?.years?.buckets ?? []) as Array<{ key_as_string?: string; doc_count?: number }>
      return buckets
        .map((bucket) => ({ year: Number(bucket.key_as_string), count: bucket.doc_count ?? 0 }))
        .filter((entry) => Number.isInteger(entry.year) && entry.count > 0)
        .reverse()
    }).catch((error: unknown) => {
      yearCache = null
      throw error
    })
  }
  return yearCache
}
