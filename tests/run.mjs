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
  for (const name of ["assetPage", "json", "format", "search", "ops", "netflow", "network", "workerBudget", "marketPath", "routePreload", "svg", "liquidationSim", "proposalDiff", "addressBook", "alertRules", "firehose", "issuerAudit"]) {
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

describe("liquidationSim", () => {
  const asset = {
    mcrRaw: 1750,
    mssrRaw: 1100,
    feedDebtPerColl: 0.5,
    minRatio: 2,
    positions: [
      { id: "1.8.0", borrower: "1.2.1", debt: 100n, collateral: 400n, ratio: 2, callPrice: null },
      { id: "1.8.1", borrower: "1.2.2", debt: 100n, collateral: 800n, ratio: 4, callPrice: null },
    ],
  }

  it("marks positions called after a shock and reports the black swan distance", () => {
    const now = mods.liquidationSim.simulateShock(asset, 0)
    assert.equal(now.calledCount, 0)
    assert.ok(Math.abs(now.dropToBlackSwan - 45) < 1e-9)
    assert.ok(Math.abs(now.blackSwanPrice - 0.275) < 1e-9)
    const shocked = mods.liquidationSim.simulateShock(asset, -20)
    assert.equal(shocked.calledCount, 1)
    assert.equal(shocked.calledDebt, 100n)
    assert.equal(shocked.rows[0].status, "call")
    assert.ok(Math.abs(shocked.shockedPrice - 0.4) < 1e-9)
    assert.ok(Math.abs(shocked.callOrderPrice - 0.44) < 1e-9)
    const crash = mods.liquidationSim.simulateShock(asset, -50)
    assert.equal(crash.rows[0].status, "swan")
    assert.equal(crash.swanCount, 1)
  })

  it("calculates a single position", () => {
    const input = { collateral: 1000, debt: 100, feedPrice: 0.5, mcr: 1.75, mssr: 1.1 }
    const calc = mods.liquidationSim.calcPosition(input)
    assert.equal(calc.ratio, 5)
    assert.ok(Math.abs(calc.marginCallPrice - 0.175) < 1e-12)
    assert.ok(Math.abs(calc.blackSwanPrice - 0.11) < 1e-12)
    assert.equal(calc.status, "ok")
    assert.equal(mods.liquidationSim.collateralForTarget(input, 2), 0)
    assert.equal(mods.liquidationSim.collateralForTarget({ ...input, collateral: 300 }, 2), 100)
  })
})

describe("proposalDiff", () => {
  it("diffs only the chain parameters a proposal sets, including fees", () => {
    const current = { block_interval: 3, maximum_transaction_size: 2048, current_fees: { scale: 10000, parameters: [[0, { fee: 100 }]] } }
    const proposed = { block_interval: 6, current_fees: { scale: 10000, parameters: [[0, { fee: 150 }]] } }
    const rows = mods.proposalDiff.diffChainParameters(current, proposed)
    const byField = Object.fromEntries(rows.map((row) => [row.field, row]))
    assert.equal(rows.length, 2)
    assert.equal(byField.block_interval.before, 3)
    assert.equal(byField.block_interval.after, 6)
    assert.equal(byField.block_interval.pct, 100)
    assert.equal(byField["fee.0.fee"].pct, 50)
    assert.equal(byField.maximum_transaction_size, undefined)
  })

  it("diffs asset options and feed producers", () => {
    const rows = mods.proposalDiff.diffOptions({ max_supply: "1000", flags: 0 }, { max_supply: "2000", flags: 0 })
    assert.equal(rows.length, 1)
    assert.equal(rows[0].field, "max_supply")
    assert.equal(rows[0].pct, 100)
    assert.equal(mods.proposalDiff.diffFeedProducers(["1.2.1"], ["1.2.1"]).length, 0)
    assert.equal(mods.proposalDiff.diffFeedProducers(["1.2.1"], ["1.2.2"]).length, 1)
  })
})

describe("address book and alert rules", () => {
  it("parses address book entries and drops invalid ones", () => {
    const entries = mods.addressBook.parseAddressBook({ entries: [
      { id: "1.2.5", name: "Clone", label: " Me ", color: "blue" },
      { name: "bob", label: "" },
      { key: "alice", label: "Alice", color: "neon" },
    ] })
    assert.equal(entries.length, 2)
    const clone = entries.find((e) => e.id === "1.2.5")
    assert.equal(clone.label, "Me")
    assert.equal(clone.name, "clone")
    assert.equal(entries.find((e) => e.key === "alice").color, "slate")
  })

  it("stores, finds and removes labels by id or name", () => {
    storage.clear()
    mods.addressBook.saveAddressBookEntry({ ref: "1.2.9", id: "1.2.9", name: "alice", label: "Desk", color: "green" })
    assert.equal(mods.addressBook.findAddressBookEntry("alice").label, "Desk")
    assert.equal(mods.addressBook.findAddressBookEntry("1.2.9").color, "green")
    assert.equal(mods.addressBook.importAddressBook({ addressBook: [] }), 0)
    mods.addressBook.removeAddressBookEntry("1.2.9")
    assert.equal(mods.addressBook.getAddressBook().length, 0)
  })

  it("serializes alert rules and evaluates thresholds", () => {
    const rules = mods.alertRules.parseRules([{ kind: "cr", target: "clone", threshold: 180 }, { kind: "bogus", target: "x", threshold: 1 }, { kind: "balance", target: "", threshold: 1 }])
    assert.equal(rules.length, 1)
    assert.equal(rules[0].enabled, true)
    assert.equal(mods.alertRules.balanceChanged(undefined, "100", 1).changed, false)
    assert.equal(mods.alertRules.balanceChanged("100000", "300000", 1).changed, true)
    assert.equal(mods.alertRules.balanceChanged("100000", "150000", 1).changed, false)
    assert.equal(mods.alertRules.missedIncreased("5", 6, 1), true)
    assert.equal(mods.alertRules.missedIncreased("5", 5, 1), false)
    const now = Date.parse("2026-12-29T00:00:00Z")
    assert.equal(mods.alertRules.proposalExpiringSoon("2026-12-29T10:00:00", 24, now), true)
    assert.equal(mods.alertRules.proposalExpiringSoon("2027-01-05T00:00:00", 24, now), false)
  })
})

describe("firehose and issuer flags", () => {
  it("filters categories and computes rolling tps", () => {
    assert.equal(mods.firehose.inCategory(0, "transfers"), true)
    assert.equal(mods.firehose.inCategory(63, "dex"), false)
    assert.equal(mods.firehose.inCategory(31, "gov"), true)
    const stats = mods.firehose.rollingTps([
      { num: 1, time: "2026-12-29T00:00:00", ops: 3, txs: 1 },
      { num: 2, time: "2026-12-29T00:00:03", ops: 3, txs: 1 },
    ])
    assert.equal(stats.tps, 1)
    assert.equal(stats.opsPerBlock, 3)
  })

  it("counts enabled risk flags only", () => {
    assert.equal(mods.issuerAudit.riskFlagCount(0x04 | 0x01, 0xff), 1)
    assert.equal(mods.issuerAudit.riskFlagCount(0, 0xff), 0)
    const badges = mods.issuerAudit.auditFlags(0x04, 0x04 | 0x02)
    assert.equal(badges.find((b) => b.label === "Override authority").enabled, true)
    assert.equal(badges.find((b) => b.label === "Whitelist").allowed, true)
  })
})

describe("locale completeness", () => {
  it("every locale has every key and matching placeholders", async () => {
    const fs = await import("node:fs")
    const dir = path.join(root, "src/lib/locales")
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".ts")).sort()
    assert.ok(files.length >= 24, "expected all locale files")
    const dicts = {}
    for (const file of files) {
      const text = fs.readFileSync(path.join(dir, file), "utf8")
      const start = text.indexOf("{")
      const end = text.lastIndexOf("}")
      dicts[file.replace(/\.ts$/, "")] = Function("return (" + text.slice(start, end + 1) + ")")()
    }
    const union = new Set()
    for (const dict of Object.values(dicts)) for (const key of Object.keys(dict)) union.add(key)
    const placeholders = (s) => [...s.matchAll(/\{[A-Za-z0-9_]+\}/g)].map((m) => m[0]).sort().join(" ")
    // zh and zh-TW omit two keys that are not shown by the UI. Every other locale must cover the union.
    const chineseOptional = new Set([
      "Unique fill operations by the asset paid and the asset received. All uses the past year.",
      "On-chain constant-product pools. Swaps, deposits, and withdrawals are liquidity_pool operations. Estimated TVL doubles the BTS side of pools that pair with BTS.",
    ])
    const problems = []
    for (const [lang, dict] of Object.entries(dicts)) {
      const missing = [...union].filter((key) => !(key in dict))
      const unexpected = lang === "zh" || lang === "zh-TW" ? missing.filter((key) => !chineseOptional.has(key)) : missing
      if (unexpected.length) problems.push(lang + " missing " + unexpected.length + ": " + unexpected.slice(0, 3).join(" | "))
      for (const [key, value] of Object.entries(dict)) {
        if (typeof value !== "string" || !value.trim()) problems.push(lang + " empty " + key)
        else if (placeholders(key) !== placeholders(value)) problems.push(lang + " placeholder " + key)
      }
    }
    assert.deepEqual(problems, [])
  })
})

describe("block transaction summaries", () => {
  it("summarizes transfers, orders and fees without counting the fee as the amount", async () => {
    const { blockTxAmounts, blockTxFees, blockTxTargets } = await server.ssrLoadModule("/src/lib/blockTransactions.ts")
    const fee = (amount, asset_id = "1.3.0") => ({ amount, asset_id })
    const transfer = mods.ops.fromSignedOp(1, "", "", 0, 0, [0, {
      fee: fee(10), from: "1.2.1", to: "1.2.2", amount: { amount: 500, asset_id: "1.3.120" },
    }])
    assert.deepEqual(blockTxTargets(transfer), [{ kind: "object", id: "1.2.2" }])
    assert.deepEqual(blockTxAmounts(transfer), [{ amount: 500, asset_id: "1.3.120" }])

    const order = mods.ops.fromSignedOp(1, "", "", 0, 1, [1, {
      fee: fee(20), seller: "1.2.1",
      amount_to_sell: { amount: 100, asset_id: "1.3.0" },
      min_to_receive: { amount: 90, asset_id: "1.3.120" },
    }])
    assert.deepEqual(blockTxTargets(order), [])
    assert.deepEqual(blockTxAmounts(order), [{ amount: 100, asset_id: "1.3.0" }])
    assert.deepEqual(blockTxFees([transfer, order]), [{ amount: "30", asset_id: "1.3.0" }])

    const cancel = mods.ops.fromSignedOp(1, "", "", 0, 2, [2, { fee: fee(7, "1.3.120"), fee_paying_account: "1.2.1", order: "1.7.1" }])
    assert.deepEqual(blockTxAmounts(cancel), [])
    assert.deepEqual(blockTxFees([transfer, cancel]), [
      { amount: "10", asset_id: "1.3.0" },
      { amount: "7", asset_id: "1.3.120" },
    ])
  })
})

describe("transaction detail fixes", () => {
  const make = (type, body, extra = {}) => ({
    ...mods.ops.fromSignedOp(1, "", "abc", 0, 0, [type, body]),
    ...extra,
  });
  const fee = { amount: 10, asset_id: "1.3.0" };

  it("counts each fee-paying account and ignores unpaid virtual operations and market fees", async () => {
    const { transactionFeePayers } = await server.ssrLoadModule("/src/lib/txDetails.ts");
    const ops = [
      make(0, { fee, from: "1.2.1", to: "1.2.2" }),
      make(0, { fee, from: "1.2.2", to: "1.2.1" }),
      make(0, { fee, from: "1.2.1", to: "1.2.3" }),
      make(4, { fee, account_id: "1.2.4" }, { virtual: true }),
      make(0, { fee: { amount: 0, asset_id: "1.3.0" }, from: "1.2.5" }, { virtual: true }),
    ];
    assert.deepEqual(transactionFeePayers(ops).map(({ account, count }) => [account, count]), [["1.2.1", 2], ["1.2.2", 1]]);
  });

  it("fills missing raw results from indexed operations without changing node results", async () => {
    const { rawTransactionWithResults } = await server.ssrLoadModule("/src/lib/txDetails.ts");
    const signed = { operations: [[0, {}], [1, {}]], operation_results: [] };
    const ops = [
      make(1, {}, { opInTrx: 1, result: { which: 1, data: "1.7.1" } }),
      make(0, {}, { opInTrx: 0, rawResult: "[0,{}]", result: { which: 0, data: {} } }),
      make(4, {}, { opInTrx: 1, virtual: true, result: { which: 0, data: {} } }),
    ];
    assert.deepEqual(rawTransactionWithResults(signed, ops).operation_results, [[0, {}], [1, "1.7.1"]]);
    assert.deepEqual(signed.operation_results, []);
    assert.equal(rawTransactionWithResults(signed, ops.slice(0, 1)), signed);
    const existing = { ...signed, operation_results: [[0, {}], [0, {}]] };
    assert.equal(rawTransactionWithResults(existing, ops), existing);
  });

  it("includes transfer senders and preserves operation results in detailed summaries", async () => {
    const { transactionOpSummaryBits } = await server.ssrLoadModule("/src/lib/actions.ts");
    const amount = { amount: 500, asset_id: "1.3.120" };
    const transfer = make(0, { fee, from: "1.2.1", to: "1.2.2", amount });
    const text = mods.ops.summaryText(transactionOpSummaryBits(transfer));
    assert.ok(text.includes("1.2.1") && text.includes("1.2.2"), text);
    const proposal = make(22, { fee, fee_paying_account: "1.2.1", proposed_ops: [{}] }, { result: { which: 1, data: "1.10.99" } });
    assert.ok(mods.ops.summaryText(transactionOpSummaryBits(proposal)).includes("1.10.99"));
  });
});

describe("asset maker and taker fees", () => {
  it("uses a separate taker fee, preserves zero, and falls back to the maker fee", async () => {
    const { assetFees } = await server.ssrLoadModule("/src/lib/assetFees.ts")
    const cny = assetFees({ flags: 1031, market_fee_percent: 8, max_market_fee: "1000", extensions: { taker_fee_percent: 12, reward_percent: 4000 } })
    assert.equal(cny.enabled, true)
    assert.equal(cny.maker, 8)
    assert.equal(cny.taker, 12)
    assert.equal(cny.takerFallback, false)
    assert.equal(cny.reward, 4000)
    assert.equal(cny.max, "1000")
    const fallback = assetFees({ flags: 1, market_fee_percent: 25, extensions: [] })
    assert.equal(fallback.taker, 25)
    assert.equal(fallback.takerFallback, true)
    const zero = assetFees({ flags: 1, market_fee_percent: 25, extensions: { taker_fee_percent: 0 } })
    assert.equal(zero.taker, 0)
    assert.equal(zero.takerFallback, false)
    assert.equal(assetFees({ flags: 2, market_fee_percent: 8, extensions: { taker_fee_percent: 12 } }).enabled, false)
  })

  it("decodes maker and taker fees in asset creation and update operations", async () => {
    const actions = await server.ssrLoadModule("/src/lib/actions.ts")
    const fee = { amount: 10, asset_id: "1.3.0" }
    const options = { flags: 1, market_fee_percent: 8, extensions: { taker_fee_percent: 0 } }
    for (const [type, body] of [
      [10, { fee, issuer: "1.2.1", symbol: "TEST", precision: 4, common_options: options }],
      [11, { fee, issuer: "1.2.1", asset_to_update: "1.3.113", new_options: options }],
    ]) {
      const op = mods.ops.fromSignedOp(1, "", "abc", 0, 0, [type, body])
      for (const bits of [mods.ops.summarizeBits(type, body), actions.opActionBits(op), actions.transactionOpSummaryBits(op)]) {
        const text = mods.ops.summaryText(bits)
        assert.equal(text.split("Maker fee 0.08%").length - 1, 1, text)
        assert.equal(text.split("Taker fee 0%").length - 1, 1, text)
      }
    }
    const unset = mods.ops.summarize(11, { fee, asset_to_update: "1.3.113", new_options: { flags: 1, market_fee_percent: 8, extensions: {} } })
    assert.ok(!unset.includes("Taker fee"), unset)
    const disabled = mods.ops.summarize(11, { fee, asset_to_update: "1.3.113", new_options: { ...options, flags: 0 } })
    assert.ok(disabled.includes("Not charged (market fees disabled)"), disabled)
  })
})
