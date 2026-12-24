import { peekAsset, resolveAssets } from "./directory.ts"
import { allOpIndexes, esSearch, monthIndexes } from "./es.ts"
import type { EsResponse } from "./es.ts"
import { toFloat } from "./format.ts"
import { networkHasEs } from "./network.ts"
import { dedupeOps, hydrateOps, toOpView } from "./ops.ts"
import type { OpView } from "./ops.ts"
import { collectGroupedOps } from "./txGroups.ts"

/** Window sizes offered on the asset Activity tab, in days. */
export const ACTIVITY_RANGES = [30, 90, 365] as const
export type ActivityRange = (typeof ACTIVITY_RANGES)[number]

const OP = "operation_history.op_object"
const SOURCE = ["block_data", "operation_type", "operation_id_num", "operation_history", "account_history"]

/**
 * The index holds one document per (operation, account). A transfer, issue or similar op is
 * therefore stored once for the sender and once for the receiver; keeping only the document of
 * the fee payer counts every operation exactly once. Fill and pool-exchange operations only
 * touch their own account, so they are unique without this filter.
 */
const PAYER = {
  script: {
    script: {
      source:
        "doc['operation_history.fee_payer.keyword'].size()!=0 && doc['account_history.account.keyword'].size()!=0 && doc['operation_history.fee_payer.keyword'].value==doc['account_history.account.keyword'].value",
    },
  },
}

export type ActivityPoint = {
  date: string
  transferCount: number
  transferAmount: number
  transferSenders: number
  fillCount: number
  fillVolume: number
  fillTraders: number
  swapCount: number
  /** Amount of this asset sold into liquidity pools (swaps that pay this asset in). */
  swapSold: number
  issueCount: number
  issued: number
  reserveCount: number
  reserved: number
  /** Core-asset amount added to this asset's fee pool (asset_fund_fee_pool). */
  poolFunded: number
  poolFundCount: number
  /** Core-asset amount the issuer took back out of the fee pool (asset_claim_pool). */
  poolClaimed: number
  poolClaimCount: number
  /** Accumulated market fees the issuer claimed, in this asset (asset_claim_fees). */
  feesClaimed: number
  feeClaimCount: number
}

export type ActivityTotals = Omit<ActivityPoint, "date" | "transferSenders" | "fillTraders">

export type AssetActivity = {
  assetId: string
  symbol: string
  precision: number
  corePrecision: number
  days: number
  start: string
  end: string
  points: ActivityPoint[]
  totals: ActivityTotals
  hasEs: boolean
}

type DayBucket = {
  key_as_string?: string
  doc_count?: number
  amt?: { value?: number }
  who?: { value?: number }
  kinds?: { buckets?: Record<string, KindBucket> }
}
type KindBucket = {
  doc_count?: number
  amt?: { value?: number }
  who?: { value?: number }
  sold?: { amt?: { value?: number } }
}

function dayBuckets(data: EsResponse<unknown>): DayBucket[] {
  return (data.aggregations as { day?: { buckets?: DayBucket[] } } | undefined)?.day?.buckets ?? []
}

function windowFor(days: number) {
  const now = new Date()
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  const start = new Date(today - (days - 1) * 86400_000)
  return { start, end: now }
}

function dayHistogram(start: Date, end: Date, aggs: Record<string, unknown>) {
  return {
    date_histogram: {
      field: "block_data.block_time",
      calendar_interval: "1d",
      time_zone: "UTC",
      min_doc_count: 0,
      extended_bounds: { min: start.toISOString(), max: end.toISOString() },
    },
    aggs,
  }
}

function timeRange(start: Date, end: Date) {
  return { range: { "block_data.block_time": { gte: start.toISOString(), lte: end.toISOString() } } }
}

const emptyPoint = (date: string): ActivityPoint => ({
  date,
  transferCount: 0,
  transferAmount: 0,
  transferSenders: 0,
  fillCount: 0,
  fillVolume: 0,
  fillTraders: 0,
  swapCount: 0,
  swapSold: 0,
  issueCount: 0,
  issued: 0,
  reserveCount: 0,
  reserved: 0,
  poolFunded: 0,
  poolFundCount: 0,
  poolClaimed: 0,
  poolClaimCount: 0,
  feesClaimed: 0,
  feeClaimCount: 0,
})

/** Daily transfers (op 0) of the asset: count, summed amount, distinct senders. */
async function fetchTransfers(index: string, start: Date, end: Date, assetId: string) {
  const data = await esSearch<unknown>(index, {
    size: 0,
    track_total_hits: false,
    query: {
      bool: {
        filter: [
          { term: { operation_type: 0 } },
          { term: { [`${OP}.amount_.asset_id.keyword`]: assetId } },
          timeRange(start, end),
          PAYER,
        ],
      },
    },
    aggs: {
      day: dayHistogram(start, end, {
        amt: { sum: { field: `${OP}.amount_.amount` } },
        who: { cardinality: { field: `${OP}.from.keyword`, precision_threshold: 3000 } },
      }),
    },
  })
  return dayBuckets(data)
}

/** Daily fills (op 4, once per order side that paid this asset) and pool swaps (op 63) touching the asset. */
async function fetchDex(index: string, start: Date, end: Date, assetId: string) {
  const data = await esSearch<unknown>(index, {
    size: 0,
    track_total_hits: false,
    query: {
      bool: {
        filter: [
          timeRange(start, end),
          {
            bool: {
              minimum_should_match: 1,
              should: [
                { bool: { filter: [{ term: { operation_type: 4 } }, { term: { [`${OP}.pays.asset_id.keyword`]: assetId } }] } },
                {
                  bool: {
                    filter: [{ term: { operation_type: 63 } }],
                    should: [
                      { term: { [`${OP}.amount_to_sell.asset_id.keyword`]: assetId } },
                      { term: { [`${OP}.min_to_receive.asset_id.keyword`]: assetId } },
                    ],
                    minimum_should_match: 1,
                  },
                },
              ],
            },
          },
        ],
      },
    },
    aggs: {
      day: dayHistogram(start, end, {
        kinds: {
          filters: {
            filters: { fills: { term: { operation_type: 4 } }, swaps: { term: { operation_type: 63 } } },
          },
          aggs: {
            amt: { sum: { field: `${OP}.pays.amount` } },
            who: { cardinality: { field: "account_history.account.keyword", precision_threshold: 3000 } },
            sold: {
              filter: { term: { [`${OP}.amount_to_sell.asset_id.keyword`]: assetId } },
              aggs: { amt: { sum: { field: `${OP}.amount_to_sell.amount` } } },
            },
          },
        },
      }),
    },
  })
  return dayBuckets(data)
}

const SUPPLY_AMOUNT_FIELDS: Record<string, string> = {
  issue: `${OP}.asset_to_issue.amount`,
  reserve: `${OP}.amount_to_reserve.amount`,
  fund: `${OP}.amount`,
  claimFees: `${OP}.amount_to_claim.amount`,
  claimPool: `${OP}.amount_to_claim.amount`,
}

/**
 * Daily issue (14), reserve/burn (15), fee-pool funding (16), pool claims (47) and fee claims (43).
 * A `filters` aggregation cannot hold a different sum field per bucket, so each kind is its own
 * filter aggregation under the day bucket.
 */
async function fetchSupplyDaily(index: string, start: Date, end: Date, assetId: string) {
  const kindFilters: Record<string, unknown> = {
    issue: { bool: { filter: [{ term: { operation_type: 14 } }, { term: { [`${OP}.asset_to_issue.asset_id.keyword`]: assetId } }] } },
    reserve: { bool: { filter: [{ term: { operation_type: 15 } }, { term: { [`${OP}.amount_to_reserve.asset_id.keyword`]: assetId } }] } },
    fund: { bool: { filter: [{ term: { operation_type: 16 } }, { term: { [`${OP}.asset_id.keyword`]: assetId } }] } },
    claimFees: { bool: { filter: [{ term: { operation_type: 43 } }, { term: { [`${OP}.amount_to_claim.asset_id.keyword`]: assetId } }] } },
    claimPool: { bool: { filter: [{ term: { operation_type: 47 } }, { term: { [`${OP}.asset_id.keyword`]: assetId } }] } },
  }
  const subAggs: Record<string, unknown> = {}
  for (const [kind, filter] of Object.entries(kindFilters)) {
    subAggs[kind] = { filter, aggs: { amt: { sum: { field: SUPPLY_AMOUNT_FIELDS[kind]! } } } }
  }
  const data = await esSearch<unknown>(index, {
    size: 0,
    track_total_hits: false,
    query: {
      bool: {
        filter: [
          timeRange(start, end),
          PAYER,
          { bool: { minimum_should_match: 1, should: Object.values(kindFilters) } },
        ],
      },
    },
    aggs: { day: dayHistogram(start, end, subAggs) },
  })
  return (data.aggregations as { day?: { buckets?: Array<Record<string, unknown> & { key_as_string?: string }> } } | undefined)?.day?.buckets ?? []
}

function dateOf(bucket: { key_as_string?: string }) {
  return (bucket.key_as_string ?? "").slice(0, 10)
}

/** Daily activity of one asset over the last `days` UTC days, from the Elasticsearch operation index. */
export async function fetchAssetActivity(assetIdOrSymbol: string, days: number): Promise<AssetActivity> {
  await resolveAssets([assetIdOrSymbol, "1.3.0"])
  const asset = peekAsset(assetIdOrSymbol)
  if (!asset?.id) throw new Error(`Unknown asset ${assetIdOrSymbol}`)
  const corePrecision = peekAsset("1.3.0")?.precision ?? 5
  const { start, end } = windowFor(days)
  const base = {
    assetId: asset.id,
    symbol: asset.symbol,
    precision: asset.precision,
    corePrecision,
    days,
    start: start.toISOString().slice(0, 10),
    end: end.toISOString().slice(0, 10),
  }
  if (!networkHasEs()) {
    return { ...base, points: [], totals: totalsOf([]), hasEs: false }
  }
  const index = monthIndexes(start, end)
  const [transfers, dex, supply] = await Promise.all([
    fetchTransfers(index, start, end, asset.id),
    fetchDex(index, start, end, asset.id),
    fetchSupplyDaily(index, start, end, asset.id),
  ])

  const map = new Map<string, ActivityPoint>()
  for (let t = start.getTime(); t <= end.getTime(); t += 86400_000) {
    const date = new Date(t).toISOString().slice(0, 10)
    map.set(date, emptyPoint(date))
  }
  const get = (date: string) => {
    let point = map.get(date)
    if (!point) {
      point = emptyPoint(date)
      map.set(date, point)
    }
    return point
  }
  const p = asset.precision
  for (const bucket of transfers) {
    const point = get(dateOf(bucket))
    point.transferCount = bucket.doc_count ?? 0
    point.transferAmount = toFloat(bucket.amt?.value ?? 0, p)
    point.transferSenders = bucket.who?.value ?? 0
  }
  for (const bucket of dex) {
    const point = get(dateOf(bucket))
    const kinds = (bucket as unknown as { kinds?: { buckets?: Record<string, KindBucket> } }).kinds?.buckets ?? {}
    const fills = kinds.fills
    const swaps = kinds.swaps
    point.fillCount = fills?.doc_count ?? 0
    point.fillVolume = toFloat(fills?.amt?.value ?? 0, p)
    point.fillTraders = fills?.who?.value ?? 0
    point.swapCount = swaps?.doc_count ?? 0
    point.swapSold = toFloat(swaps?.sold?.amt?.value ?? 0, p)
  }
  for (const bucket of supply) {
    const point = get(dateOf(bucket))
    const kind = (name: string) => bucket[name] as { doc_count?: number; amt?: { value?: number } } | undefined
    point.issueCount = kind("issue")?.doc_count ?? 0
    point.issued = toFloat(kind("issue")?.amt?.value ?? 0, p)
    point.reserveCount = kind("reserve")?.doc_count ?? 0
    point.reserved = toFloat(kind("reserve")?.amt?.value ?? 0, p)
    point.poolFundCount = kind("fund")?.doc_count ?? 0
    point.poolFunded = toFloat(kind("fund")?.amt?.value ?? 0, corePrecision)
    point.poolClaimCount = kind("claimPool")?.doc_count ?? 0
    point.poolClaimed = toFloat(kind("claimPool")?.amt?.value ?? 0, corePrecision)
    point.feeClaimCount = kind("claimFees")?.doc_count ?? 0
    point.feesClaimed = toFloat(kind("claimFees")?.amt?.value ?? 0, p)
  }
  const points = [...map.values()].sort((a, b) => a.date.localeCompare(b.date))
  return { ...base, points, totals: totalsOf(points), hasEs: true }
}

function totalsOf(points: ActivityPoint[]): ActivityTotals {
  const total: ActivityTotals = {
    transferCount: 0,
    transferAmount: 0,
    fillCount: 0,
    fillVolume: 0,
    swapCount: 0,
    swapSold: 0,
    issueCount: 0,
    issued: 0,
    reserveCount: 0,
    reserved: 0,
    poolFunded: 0,
    poolFundCount: 0,
    poolClaimed: 0,
    poolClaimCount: 0,
    feesClaimed: 0,
    feeClaimCount: 0,
  }
  for (const point of points) {
    for (const key of Object.keys(total) as Array<keyof ActivityTotals>) total[key] += point[key]
  }
  return total
}

export type ActivityListKind = "supply" | "pool"

/**
 * Newest operations of one kind for an asset: issues and reserves (supply) or fee-pool
 * funding and claims (pool). The recent monthly indexes are searched first and older ones
 * only if the list is still short.
 */
export async function fetchActivityOps(assetId: string, kind: ActivityListKind, limit = 12): Promise<OpView[]> {
  if (!networkHasEs()) return []
  const now = new Date()
  const monthsAgo = (n: number) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - n, 1))
  const groups = [monthIndexes(monthsAgo(2), now), monthIndexes(monthsAgo(14), monthsAgo(3)), allOpIndexes()]
  const should =
    kind === "supply"
      ? [
          { bool: { filter: [{ term: { operation_type: 14 } }, { term: { [`${OP}.asset_to_issue.asset_id.keyword`]: assetId } }] } },
          { bool: { filter: [{ term: { operation_type: 15 } }, { term: { [`${OP}.amount_to_reserve.asset_id.keyword`]: assetId } }] } },
        ]
      : [
          { bool: { filter: [{ term: { operation_type: 16 } }, { term: { [`${OP}.asset_id.keyword`]: assetId } }] } },
          { bool: { filter: [{ term: { operation_type: 47 } }, { term: { [`${OP}.asset_id.keyword`]: assetId } }] } },
          { bool: { filter: [{ term: { operation_type: 43 } }, { term: { [`${OP}.amount_to_claim.asset_id.keyword`]: assetId } }] } },
        ]
  let tier = 0
  const baseFilter: Record<string, unknown>[] = [PAYER, { bool: { should, minimum_should_match: 1 } }]
  const res = await collectGroupedOps(limit, async (cursor, size) => {
    while (tier < groups.length) {
      const index = groups[tier]!
      const filter = cursor != null ? [...baseFilter, { range: { operation_id_num: { lt: cursor } } }] : baseFilter
      const data = await esSearch<Parameters<typeof toOpView>[0]>(index, {
        size,
        track_total_hits: false,
        sort: [{ operation_id_num: "desc" }],
        query: { bool: { filter } },
        _source: SOURCE,
      })
      const hits = data.hits?.hits ?? []
      const rows = dedupeOps(hits.map((hit, i) => toOpView(hit._source ?? {}, i)))
      if (hits.length < size) tier += 1
      if (rows.length) return { rows, done: tier >= groups.length }
    }
    return { rows: [], done: true }
  })
  await hydrateOps(res.rows)
  return res.rows
}
