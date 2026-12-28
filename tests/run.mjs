// Unit tests for pure explorer helpers. Vite loads the TypeScript sources (including .tsx imports),
// so no extra test dependency is needed. Run with: npm test
import { after, before, describe, it } from "node:test"
import assert from "node:assert/strict"
import { createServer } from "vite"
import path from "node:path"

const root = path.resolve(import.meta.dirname, "..")

/** Minimal browser globals used by network/config modules. */
function installBrowserGlobals() {
  const store = new Map()
  globalThis.localStorage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => void store.set(key, String(value)),
    removeItem: (key) => void store.delete(key),
    clear: () => store.clear(),
    key: (index) => [...store.keys()][index] ?? null,
    get length() {
      return store.size
    },
  }
  globalThis.window = {
    location: { search: "", href: "http://localhost/", assign() {} },
    addEventListener() {},
    removeEventListener() {},
    localStorage: globalThis.localStorage,
  }
  return store
}

const storage = installBrowserGlobals()
let server
const mods = {}

before(async () => {
  server = await createServer({ root, server: { middlewareMode: true }, appType: "custom", logLevel: "error" })
  for (const name of ["assetPage", "json", "format", "search", "ops", "netflow", "network", "workerBudget", "marketPath", "routePreload", "svg"]) {
    mods[name] = await server.ssrLoadModule(`/src/lib/${name}.ts`)
  }
})

after(async () => {
  await server?.close()
})

describe("assetPage.mapCallOrder", () => {
  // 1 CNY debt (precision 4) and 10 BTS collateral (precision 5), feed 1 BTS = 0.5 CNY? Use feedRate = collateral price in debt.
  const params = { debtPrec: 4, collPrec: 5, feedRate: 0.5, feedMcr: 1.6 }

  it("computes the call price from the feed MCR, not the borrower's target ratio", () => {
    const plain = mods.assetPage.mapCallOrder({ id: "1.8.0", borrower: "1.2.1", collateral: 1_000_000, debt: 10_000 }, params)
    const targeted = mods.assetPage.mapCallOrder({ id: "1.8.1", borrower: "1.2.1", collateral: 1_000_000, debt: 10_000, target_collateral_ratio: 2000 }, params)
    // debt 1 CNY, collateral 10 BTS, MCR 1.6 => 1 * 1.6 / 10 = 0.16
    assert.equal(plain.callPrice, 0.16)
    assert.equal(targeted.callPrice, 0.16)
    assert.equal(targeted.mcr, 1.6)
    assert.equal(targeted.tcr, 2)
    assert.equal(plain.tcr, null)
  })

  it("reports the drop to the margin-call line from the collateral ratio and MCR", () => {
    // ratio = collateral / (debt * feedRate) = 10 / (1 * 0.5) = 20
    const row = mods.assetPage.mapCallOrder({ collateral: 1_000_000, debt: 10_000, target_collateral_ratio: 3000 }, params)
    assert.equal(row.ratio, 20)
    assert.ok(Math.abs(row.dropToCall - (1 - 1.6 / 20)) < 1e-12)
  })

  it("clamps the drop to zero once the position is below the MCR and returns null without a feed", () => {
    const below = mods.assetPage.mapCallOrder({ collateral: 100_000, debt: 10_000 }, params)
    // ratio = 1 / 0.5 = 2 > 1.6, still positive
    assert.ok(below.dropToCall > 0)
    const under = mods.assetPage.mapCallOrder({ collateral: 50_000, debt: 10_000 }, params)
    // ratio = 0.5 / 0.5 = 1 < 1.6
    assert.equal(under.dropToCall, 0)
    const noFeed = mods.assetPage.mapCallOrder({ collateral: 1_000_000, debt: 10_000 }, { ...params, feedRate: null, feedMcr: null })
    assert.equal(noFeed.callPrice, null)
    assert.equal(noFeed.dropToCall, null)
  })
})

describe("json.parseChainJson", () => {
  it("quotes integers with 16 or more digits so they stay exact", () => {
    const parsed = mods.json.parseChainJson('{"supply":12345678901234567890,"small":123456789012345}')
    assert.equal(parsed.supply, "12345678901234567890")
    assert.equal(parsed.small, 123456789012345)
  })

  it("leaves big numbers inside strings untouched", () => {
    const parsed = mods.json.parseChainJson('{"memo":"12345678901234567890","escaped":"a\\"1234567890123456789"}')
    assert.equal(parsed.memo, "12345678901234567890")
    assert.equal(parsed.escaped, 'a"1234567890123456789')
  })

  it("does not quote decimals or exponents", () => {
    const parsed = mods.json.parseChainJson("[12345678901234567.5, 1.2345678901234567e20, -12345678901234567890]")
    assert.equal(typeof parsed[0], "number")
    assert.equal(typeof parsed[1], "number")
    assert.equal(parsed[2], "-12345678901234567890")
  })
})

describe("format", () => {
  it("formats raw amounts with the asset precision and trims zeros", () => {
    assert.equal(mods.format.formatRaw("123456789012345678901", 5), "1,234,567,890,123,456.78901")
    assert.equal(mods.format.formatRaw(0, 5), "0")
    assert.equal(mods.format.formatRaw(-150000, 5), "-1.5")
    assert.equal(mods.format.formatRaw(150000, 5, false), "1.50000")
  })

  it("groups integers and converts raw amounts to floats", () => {
    assert.equal(mods.format.formatInt(1234567), "1,234,567")
    assert.equal(mods.format.toFloat("123456", 5), 1.23456)
    assert.equal(mods.format.asBig("9007199254740993"), 9007199254740993n)
  })

  it("formats protocol percentages", () => {
    assert.equal(mods.format.percentFromScale(2000), "20%")
    assert.equal(mods.format.protocolPercent(20), "0.2%")
  })
})

describe("search.quickRouteCached", () => {
  it("keeps cached routes separate per network", async () => {
    // Route database calls over HTTP RPC so fetch can answer them deterministically.
    storage.clear()
    storage.set(
      "bitscan.networks",
      JSON.stringify({
        network: "mainnet",
        endpoints: {
          mainnet: { ws: "wss://mainnet.invalid/ws", es: "", http: "https://mainnet.invalid/rpc" },
          testnet: { ws: "wss://testnet.invalid/ws", es: "", http: "https://testnet.invalid/rpc" },
        },
      }),
    )
    const originalWs = globalThis.WebSocket
    globalThis.WebSocket = class {
      constructor() {
        throw new Error("websocket disabled in tests")
      }
    }
    const originalFetch = globalThis.fetch
    const seen = []
    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body)
      const method = body.params[1]
      seen.push(`${url} ${method}`)
      const mainnet = String(url).includes("mainnet")
      let result = null
      if (method === "lookup_accounts") result = mainnet ? [["alice", "1.2.100"]] : []
      if (method === "lookup_asset_symbols") result = mainnet ? [null] : [{ id: "1.3.9", symbol: "ALICE" }]
      return new Response(JSON.stringify({ id: 1, jsonrpc: "2.0", result }), { status: 200, headers: { "content-type": "application/json" } })
    }
    try {
      const main = await mods.search.quickRouteCached("alice")
      assert.equal(main, "/account/alice")
      const again = await mods.search.quickRouteCached("alice")
      assert.equal(again, "/account/alice")
      const before = seen.length
      // Cached: the same network does not look the name up again.
      await mods.search.quickRouteCached("alice")
      assert.equal(seen.length, before)

      const state = JSON.parse(storage.get("bitscan.networks"))
      state.network = "testnet"
      storage.set("bitscan.networks", JSON.stringify(state))
      assert.equal(mods.network.currentNetwork(), "testnet")
      const test = await mods.search.quickRouteCached("alice")
      assert.equal(test, "/asset/ALICE")
      assert.ok(seen.some((entry) => entry.includes("testnet.invalid")))
    } finally {
      globalThis.fetch = originalFetch
      globalThis.WebSocket = originalWs
    }
  })
})

describe("ops summaries and fund flows", () => {
  it("summarizes a transfer", () => {
    const view = mods.ops.fromSignedOp(1, "", "tx", 0, 0, [0, { fee: { amount: 1000, asset_id: "1.3.0" }, from: "1.2.10", to: "1.2.20", amount: { amount: 123456, asset_id: "1.3.0" } }])
    assert.equal(mods.ops.opSummary(view), "123456 1.3.0 to 1.2.20")
  })

  it("summarizes account updates and proposal creation", () => {
    const update = mods.ops.fromSignedOp(1, "", "tx", 0, 0, [6, { fee: { amount: 1, asset_id: "1.3.0" }, account: "1.2.5" }])
    assert.equal(mods.ops.opSummary(update), "Update 1.2.5")
    const proposal = mods.ops.fromSignedOp(1, "", "tx", 0, 0, [22, { fee: { amount: 1, asset_id: "1.3.0" }, fee_paying_account: "1.2.5", proposed_ops: [] }])
    assert.equal(mods.ops.opSummary(proposal), "Proposal by 1.2.5 · 0 ops")
  })

  it("computes fund flows of a transfer including the fee", () => {
    const view = mods.ops.fromSignedOp(1, "", "tx", 0, 0, [0, { fee: { amount: 1000, asset_id: "1.3.0" }, from: "1.2.10", to: "1.2.20", amount: { amount: 123456, asset_id: "1.3.0" } }])
    const result = mods.netflow.computeNetFlows([view])
    const sender = result.accounts.find((row) => row.account === "1.2.10")
    const receiver = result.accounts.find((row) => row.account === "1.2.20")
    assert.equal(sender.paid.get("1.3.0"), 123456n)
    assert.equal(sender.fees.get("1.3.0"), 1000n)
    assert.equal(sender.net.get("1.3.0"), -124456n)
    assert.equal(receiver.received.get("1.3.0"), 123456n)
    assert.equal(receiver.net.get("1.3.0"), 123456n)
  })
})

describe("workerBudget.workerPeriod", () => {
  it("splits the period into elapsed and remaining days and budgets", () => {
    const row = { begin: "2026-01-01T00:00:00", end: "2026-01-11T00:00:00", dailyPay: 100000 }
    const now = Date.parse("2026-01-06T00:00:00Z")
    const period = mods.workerBudget.workerPeriod(row, now)
    assert.equal(period.totalDays, 10)
    assert.equal(period.elapsedDays, 5)
    assert.equal(period.remainingDays, 5)
    assert.equal(period.totalBudget, 1_000_000n)
    assert.equal(period.remainingBudget, 500_000n)
  })
})

describe("marketPath pair URLs", () => {
  it("builds #/market/QUOTE_BASE from pricing base and traded quote", () => {
    assert.equal(mods.marketPath.marketPairPath("USD", "BTS"), "/market/BTS_USD")
    assert.equal(mods.marketPath.marketPairPath(" honest.cny ", "bts"), "/market/BTS_HONEST.CNY")
  })

  it("parses QUOTE_BASE segments and rejects malformed ones", () => {
    assert.deepEqual(mods.marketPath.parseMarketPairSegment("bts_usd"), { quote: "BTS", base: "USD" })
    assert.deepEqual(mods.marketPath.parseMarketPairSegment("BTS_HONEST.CNY"), { quote: "BTS", base: "HONEST.CNY" })
    assert.equal(mods.marketPath.parseMarketPairSegment("BTS"), null)
    assert.equal(mods.marketPath.parseMarketPairSegment("BTS_"), null)
    assert.equal(mods.marketPath.parseMarketPairSegment("_USD"), null)
    assert.equal(mods.marketPath.parseMarketPairSegment("A_B_C"), null)
    assert.equal(mods.marketPath.isMarketPairSegment("BTS"), false)
    assert.equal(mods.marketPath.isMarketPairSegment("BTS_USD"), true)
  })

  it("maps legacy #/market/USD/BTS to #/market/BTS_USD", () => {
    assert.equal(mods.marketPath.legacyMarketPairTarget("USD", "BTS"), "/market/BTS_USD")
    assert.equal(mods.marketPath.legacyMarketPairTarget("usd", "bts"), "/market/BTS_USD")
  })

  it("preloads the right market chunk for overview, pair, and legacy pair routes", () => {
    const overview = mods.routePreload.matchRouteLoader("/market/BTS")
    const pair = mods.routePreload.matchRouteLoader("/market/BTS_USD")
    const legacy = mods.routePreload.matchRouteLoader("/market/USD/BTS")
    assert.ok(overview && pair && legacy)
    assert.notEqual(overview, pair)
    assert.equal(pair, legacy)
  })

  it("search routes BTS_USD and BTS/USD to the pair page", async () => {
    assert.equal(await mods.search.quickRoute("BTS_USD"), "/market/BTS_USD")
    assert.equal(await mods.search.quickRoute("bts/usd"), "/market/BTS_USD")
  })
})

describe("svg.svgPointerX", () => {
  function fakeSvg({ scale = 0.5, offset = 300, ctm = true, singular = false, width = 1100 } = {}) {
    return {
      getScreenCTM() {
        if (!ctm) return null
        return {
          inverse() {
            if (singular) throw new Error("singular matrix")
            return { scale, offset }
          },
        }
      },
      createSVGPoint() {
        return {
          x: 0,
          y: 0,
          matrixTransform(m) {
            return { x: (this.x - m.offset) / m.scale, y: this.y / m.scale }
          },
        }
      },
      getBoundingClientRect() {
        return { left: 100, width }
      },
    }
  }

  it("uses the rendered SVG transform instead of the letterboxed element width", () => {
    const svg = fakeSvg()
    assert.equal(mods.svg.svgPointerX(svg, 300, 50, 760), 0)
    assert.equal(mods.svg.svgPointerX(svg, 490, 50, 760), 380)
    assert.equal(mods.svg.svgPointerX(svg, 680, 50, 760), 760)
    assert.equal(mods.svg.svgPointerX(svg, 250, 50, 760), -100)
  })

  it("falls back to the bounding box when the transform is unavailable", () => {
    assert.equal(mods.svg.svgPointerX(fakeSvg({ ctm: false }), 650, 50, 760), 380)
    assert.equal(mods.svg.svgPointerX(fakeSvg({ singular: true }), 650, 50, 760), 380)
    assert.equal(mods.svg.svgPointerX(fakeSvg({ ctm: false, width: 0 }), 650, 50, 760), 0)
  })

  it("clamps coordinates to the plot area", () => {
    assert.equal(mods.svg.clampSvgX(-20, 8, 752), 8)
    assert.equal(mods.svg.clampSvgX(400, 8, 752), 400)
    assert.equal(mods.svg.clampSvgX(900, 8, 752), 752)
  })
})
