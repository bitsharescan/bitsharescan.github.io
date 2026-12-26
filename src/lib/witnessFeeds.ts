import { esSearch, objectIndex } from "./es.ts"
import { parseChainTime } from "./format.ts"
import { networkHasEs } from "./network.ts"

export type FeedCoverage = {
  /** BitAssets this account publishes a feed for, still within the feed lifetime. */
  active: number
  /** BitAssets this account publishes a feed for, older than the feed lifetime. */
  expired: number
}

type EsBitassetFeeds = {
  feeds?: unknown
  feeds_object?: unknown
  options?: { feed_lifetime_sec?: number }
}

function feedEntries(doc: EsBitassetFeeds): Array<[string, string]> {
  let raw: unknown = doc.feeds_object
  if (!Array.isArray(raw) || !raw.length) {
    raw = doc.feeds
    if (typeof raw === "string") {
      try {
        raw = JSON.parse(raw)
      } catch {
        raw = []
      }
    }
  }
  if (!Array.isArray(raw)) return []
  const out: Array<[string, string]> = []
  for (const entry of raw) {
    // feeds_object stores { key_string: publisher, data_string: "[time, feed]" }; the feeds string stores [publisher, [time, feed]].
    if (entry && typeof entry === "object" && !Array.isArray(entry)) {
      const item = entry as { key_string?: unknown; data_string?: unknown }
      if (typeof item.key_string !== "string") continue
      let time = ""
      if (typeof item.data_string === "string") {
        try {
          const parsed = JSON.parse(item.data_string) as unknown
          if (Array.isArray(parsed) && typeof parsed[0] === "string") time = parsed[0]
        } catch {
          time = ""
        }
      } else if (Array.isArray(item.data_string) && typeof item.data_string[0] === "string") time = item.data_string[0]
      out.push([item.key_string, time])
      continue
    }
    if (!Array.isArray(entry) || typeof entry[0] !== "string") continue
    const body = entry[1]
    const time = Array.isArray(body) && typeof body[0] === "string" ? body[0] : ""
    out.push([entry[0], time])
  }
  return out
}

/**
 * Feed coverage per publisher account, from the Elasticsearch bitasset mirror.
 * Null when the index is unavailable, so the witnesses page can simply hide the column.
 */
export async function fetchWitnessFeedCoverage(): Promise<Map<string, FeedCoverage> | null> {
  if (!networkHasEs()) return null
  try {
    const data = await esSearch<EsBitassetFeeds>(objectIndex("bitasset"), {
      size: 1000,
      query: { match_all: {} },
      _source: ["feeds", "feeds_object", "options.feed_lifetime_sec"],
    })
    const now = Date.now()
    const out = new Map<string, FeedCoverage>()
    for (const hit of data.hits?.hits ?? []) {
      const doc = hit._source
      if (!doc) continue
      const lifetime = Number(doc.options?.feed_lifetime_sec ?? 0)
      for (const [publisher, time] of feedEntries(doc)) {
        const published = parseChainTime(time)
        const expired = lifetime > 0 && Number.isFinite(published) && now - published > lifetime * 1000
        const row = out.get(publisher) ?? { active: 0, expired: 0 }
        if (expired) row.expired += 1
        else row.active += 1
        out.set(publisher, row)
      }
    }
    return out
  } catch {
    return null
  }
}
