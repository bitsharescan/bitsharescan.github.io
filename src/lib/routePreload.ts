import type { ComponentType } from "react"
import { lazyPage } from "./lazyPage.ts"

const load = {
  Account: () => import("../pages/Account.tsx"),
  AssetDetail: () => import("../pages/AssetDetail.tsx"),
  Assets: () => import("../pages/Assets.tsx"),
  BlockDetail: () => import("../pages/BlockDetail.tsx"),
  Blocks: () => import("../pages/Blocks.tsx"),
  ChartDetail: () => import("../pages/ChartDetail.tsx"),
  Charts: () => import("../pages/Charts.tsx"),
  History: () => import("../pages/History.tsx"),
  Docs: () => import("../pages/Docs.tsx"),
  DevTools: () => import("../pages/DevTools.tsx"),
  LargeTransfers: () => import("../pages/LargeTransfers.tsx"),
  Accounts: () => import("../pages/Accounts.tsx"),
  LabelAccounts: () => import("../pages/LabelAccounts.tsx"),
  Referrals: () => import("../pages/Referrals.tsx"),
  Committee: () => import("../pages/Committee.tsx"),
  Confidential: () => import("../pages/Confidential.tsx"),
  Lending: () => import("../pages/Lending.tsx"),
  CreditDealDetail: () => import("../pages/CreditDealDetail.tsx"),
  CreditOfferDetail: () => import("../pages/CreditOfferDetail.tsx"),
  FlashLoans: () => import("../pages/FlashLoans.tsx"),
  ExportData: () => import("../pages/ExportData.tsx"),
  Locking: () => import("../pages/Locking.tsx"),
  MarketDetail: () => import("../pages/MarketDetail.tsx"),
  MarketOverview: () => import("../pages/MarketOverview.tsx"),
  Markets: () => import("../pages/Markets.tsx"),
  PoolDetail: () => import("../pages/PoolDetail.tsx"),
  Pools: () => import("../pages/Pools.tsx"),
  SametDetail: () => import("../pages/SametDetail.tsx"),
  Network: () => import("../pages/Network.tsx"),
  NodeTracker: () => import("../pages/NodeTracker.tsx"),
  NotFound: () => import("../pages/NotFound.tsx"),
  ObjectPage: () => import("../pages/ObjectPage.tsx"),
  OpDetail: () => import("../pages/OpDetail.tsx"),
  SearchPage: () => import("../pages/SearchPage.tsx"),
  Watchlist: () => import("../pages/Watchlist.tsx"),
  TicketDetail: () => import("../pages/TicketDetail.tsx"),
  Transactions: () => import("../pages/Transactions.tsx"),
  UnclaimedBalancesList: () => import("../pages/UnclaimedBalancesList.tsx"),
  TxDetail: () => import("../pages/TxDetail.tsx"),
  Witnesses: () => import("../pages/Witnesses.tsx"),
  Workers: () => import("../pages/Workers.tsx"),
  WorkerDetail: () => import("../pages/WorkerDetail.tsx"),
  Proposals: () => import("../pages/Proposals.tsx"),
  Pending: () => import("../pages/Pending.tsx"),
  Htlcs: () => import("../pages/Htlcs.tsx"),
  WithdrawPermissions: () => import("../pages/WithdrawPermissions.tsx"),
  KeyLookup: () => import("../pages/KeyLookup.tsx"),
  TxTools: () => import("../pages/TxTools.tsx"),
  ProposalDetail: () => import("../pages/ProposalDetail.tsx"),
  CustomAuthorities: () => import("../pages/CustomAuthorities.tsx"),
  Settlements: () => import("../pages/Settlements.tsx"),
  FeedHealth: () => import("../pages/FeedHealth.tsx"),
  Smartcoins: () => import("../pages/Smartcoins.tsx"),
  OpenInterest: () => import("../pages/OpenInterest.tsx"),
  MarginActivity: () => import("../pages/MarginActivity.tsx"),
  CollateralRisk: () => import("../pages/CollateralRisk.tsx"),
  OpenOrders: () => import("../pages/OpenOrders.tsx"),
  Rankings: () => import("../pages/Rankings.tsx"),
  Flows: () => import("../pages/Flows.tsx"),
  SupplyComposition: () => import("../pages/SupplyComposition.tsx"),
  ChainActivity: () => import("../pages/ChainActivity.tsx"),
  OpActivity: () => import("../pages/OpActivity.tsx"),
  IssuerIncome: () => import("../pages/IssuerIncome.tsx"),
  VoteConcentration: () => import("../pages/VoteConcentration.tsx"),
  StorageCatalogs: () => import("../pages/StorageCatalogs.tsx"),
  RouteScanner: () => import("../pages/RouteScanner.tsx"),
  AuthorityPage: () => import("../pages/Authority.tsx"),
  TracePage: () => import("../pages/Trace.tsx"),
  BatchTools: () => import("../pages/BatchTools.tsx"),
  LiveMonitor: () => import("../pages/LiveMonitor.tsx"),
  LiquidationSim: () => import("../pages/LiquidationSim.tsx"),
  Issuers: () => import("../pages/Issuers.tsx"),
  Compare: () => import("../pages/Compare.tsx"),
}

export const AccountPage = lazyPage(load.Account)
export const AssetDetail = lazyPage(load.AssetDetail)
export const Assets = lazyPage(load.Assets)
export const BlockDetail = lazyPage(load.BlockDetail)
export const Blocks = lazyPage(load.Blocks)
export const ChartDetail = lazyPage(load.ChartDetail)
export const Charts = lazyPage(load.Charts)
export const History = lazyPage(load.History)
export const Docs = lazyPage(load.Docs)
export const DevTools = lazyPage(load.DevTools)
export const LargeTransfers = lazyPage(load.LargeTransfers)
export const Accounts = lazyPage(load.Accounts)
export const LabelAccounts = lazyPage(load.LabelAccounts)
export const Referrals = lazyPage(load.Referrals)
export const Committee = lazyPage(load.Committee)
export const Confidential = lazyPage(load.Confidential)
export const Lending = lazyPage(load.Lending)
export const CreditDealDetail = lazyPage(load.CreditDealDetail)
export const CreditOfferDetail = lazyPage(load.CreditOfferDetail)
export const FlashLoans = lazyPage(load.FlashLoans)
export const ExportData = lazyPage(load.ExportData)
export const Locking = lazyPage(load.Locking)
export const MarketDetail = lazyPage(load.MarketDetail)
export const MarketOverview = lazyPage(load.MarketOverview)
export const Markets = lazyPage(load.Markets)
export const PoolDetail = lazyPage(load.PoolDetail)
export const Pools = lazyPage(load.Pools)
export const SametDetail = lazyPage(load.SametDetail)
export const Network = lazyPage(load.Network)
export const NodeTracker = lazyPage(load.NodeTracker)
export const NotFound = lazyPage(load.NotFound)
export const UnclaimedBalancesList = lazyPage(load.UnclaimedBalancesList)
export const ObjectPage = lazyPage(load.ObjectPage)
export const OpDetail = lazyPage(load.OpDetail)
export const SearchPage = lazyPage(load.SearchPage)
export const Watchlist = lazyPage(load.Watchlist)
export const TicketDetail = lazyPage(load.TicketDetail)
export const Transactions = lazyPage(load.Transactions)
export const TxDetail = lazyPage(load.TxDetail)
export const Witnesses = lazyPage(load.Witnesses)
export const Workers = lazyPage(load.Workers)
export const WorkerDetail = lazyPage(load.WorkerDetail)
export const Proposals = lazyPage(load.Proposals)
export const ProposalDetail = lazyPage(load.ProposalDetail)
export const Pending = lazyPage(load.Pending)
export const Htlcs = lazyPage(load.Htlcs)
export const WithdrawPermissions = lazyPage(load.WithdrawPermissions)
export const KeyLookup = lazyPage(load.KeyLookup)
export const TxTools = lazyPage(load.TxTools)
export const CustomAuthorities = lazyPage(load.CustomAuthorities)
export const Settlements = lazyPage(load.Settlements)
export const FeedHealth = lazyPage(load.FeedHealth)
export const Smartcoins = lazyPage(load.Smartcoins)
export const OpenInterest = lazyPage(load.OpenInterest)
export const MarginActivity = lazyPage(load.MarginActivity)
export const CollateralRisk = lazyPage(load.CollateralRisk)
export const OpenOrders = lazyPage(load.OpenOrders)
export const Rankings = lazyPage(load.Rankings)
export const Flows = lazyPage(load.Flows)
export const SupplyComposition = lazyPage(load.SupplyComposition)
export const ChainActivity = lazyPage(load.ChainActivity)
export const OpActivity = lazyPage(load.OpActivity)
export const IssuerIncome = lazyPage(load.IssuerIncome)
export const VoteConcentration = lazyPage(load.VoteConcentration)
export const StorageCatalogs = lazyPage(load.StorageCatalogs)
export const RouteScanner = lazyPage(load.RouteScanner)
export const AuthorityPage = lazyPage(load.AuthorityPage)
export const TracePage = lazyPage(load.TracePage)
export const BatchTools = lazyPage(load.BatchTools)
export const LiveMonitor = lazyPage(load.LiveMonitor)
export const LiquidationSim = lazyPage(load.LiquidationSim)
export const Issuers = lazyPage(load.Issuers)
export const Compare = lazyPage(load.Compare)

type Loader = () => Promise<{ default: ComponentType<object> }>

const STATIC_ROUTES: Record<string, Loader> = {
  "/blocks": load.Blocks,
  "/txs": load.Transactions,
  "/confidential": load.Confidential,
  "/charts": load.Charts,
  "/history": load.History,
  "/docs": load.Docs,
  "/dev-tools": load.DevTools,
  "/large-transfers": load.LargeTransfers,
  "/accounts": load.Accounts,
  "/referrals": load.Referrals,
  "/nodetracker": load.NodeTracker,
  "/assets": load.Assets,
  "/markets": load.Markets,
  "/pools": load.Pools,
  "/lending": load.Lending,
  "/flash": load.FlashLoans,
  "/locking": load.Locking,
  "/committee": load.Committee,
  "/committee/votes": load.Committee,
  "/witnesses": load.Witnesses,
  "/workers": load.Workers,
  "/proposals": load.Proposals,
  "/network": load.Network,
  "/unclaimed-balances": load.UnclaimedBalancesList,
  "/export": load.ExportData,
  "/search": load.SearchPage,
  "/watchlist": load.Watchlist,
  "/pending": load.Pending,
  "/htlcs": load.Htlcs,
  "/withdraw-permissions": load.WithdrawPermissions,
  "/key": load.KeyLookup,
  "/tx-tools": load.TxTools,
  "/custom-authorities": load.CustomAuthorities,
  "/settlements": load.Settlements,
  "/feeds": load.FeedHealth,
  "/smartcoins": load.Smartcoins,
  "/open-interest": load.OpenInterest,
  "/margin-activity": load.MarginActivity,
  "/collateral-risk": load.CollateralRisk,
  "/orders": load.OpenOrders,
  "/rankings": load.Rankings,
  "/flows": load.Flows,
  "/route-scanner": load.RouteScanner,
  "/authority": load.AuthorityPage,
  "/trace": load.TracePage,
  "/batch-tools": load.BatchTools,
  "/live": load.LiveMonitor,
  "/liquidation-sim": load.LiquidationSim,
  "/issuers": load.Issuers,
  "/compare": load.Compare,
  "/supply": load.SupplyComposition,
  "/chain-activity": load.ChainActivity,
  "/op-activity": load.OpActivity,
  "/issuer-income": load.IssuerIncome,
  "/votes": load.VoteConcentration,
  "/storage": load.StorageCatalogs,
}

const DYNAMIC_ROUTES: Array<[RegExp, Loader]> = [
  [/^\/issuers\/[^/]+$/, load.Issuers],
  [/^\/block\/[^/]+$/, load.BlockDetail],
  [/^\/tx\/[^/]+$/, load.TxDetail],
  [/^\/op\/[^/]+$/, load.OpDetail],
  [/^\/account\/[^/]+$/, load.Account],
  [/^\/asset\/[^/]+$/, load.AssetDetail],
  [/^\/pool\/[^/]+$/, load.PoolDetail],
  [/^\/market\/[^/]+\/[^/]+$/, load.MarketDetail],
  [/^\/market\/[^/]*_[^/]*$/, load.MarketDetail],
  [/^\/market\/[^/]+$/, load.MarketOverview],
  [/^\/charts\/[^/]+$/, load.ChartDetail],
  [/^\/worker\/[^/]+$/, load.WorkerDetail],
  [/^\/proposal\/[^/]+$/, load.ProposalDetail],
  [/^\/credit-offer\/[^/]+$/, load.CreditOfferDetail],
  [/^\/credit-deal\/[^/]+$/, load.CreditDealDetail],
  [/^\/samet\/[^/]+$/, load.SametDetail],
  [/^\/ticket\/[^/]+$/, load.TicketDetail],
  [/^\/object\/[^/]+$/, load.ObjectPage],
  [/^\/key\/[^/]+$/, load.KeyLookup],
  [/^\/authority\/[^/]+$/, load.AuthorityPage],
  [/^\/trace\/[^/]+$/, load.TracePage],
]

export function normalizeRoutePath(pathname: string): string {
  let path = pathname.trim()
  if (path.startsWith("#")) path = path.slice(1)
  const query = path.search(/[?#]/)
  if (query === 0) return "/"
  if (query > 0 && path[query] === "?") path = path.slice(0, query)
  if (!path.startsWith("/")) path = `/${path}`
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1)
  return path || "/"
}

export function matchRouteLoader(pathname: string): Loader | undefined {
  const path = normalizeRoutePath(pathname)
  if (STATIC_ROUTES[path]) return STATIC_ROUTES[path]
  for (const [pattern, loader] of DYNAMIC_ROUTES) {
    if (pattern.test(path)) return loader
  }
  return undefined
}

/** Kick off the memoized dynamic import for a hash or pathname once. */
export function preloadRoute(pathname: string) {
  const loader = matchRouteLoader(pathname)
  if (loader) void loader()
}

export function pathFromInternalAnchor(anchor: HTMLAnchorElement): string | null {
  const raw = anchor.getAttribute("href")
  if (!raw || raw.startsWith("mailto:") || raw.startsWith("tel:")) return null
  try {
    const url = new URL(anchor.href, window.location.href)
    if (url.origin !== window.location.origin) return null
    const hash = url.hash.startsWith("#") ? url.hash.slice(1) : url.hash
    if (!hash || hash === "/") return hash === "/" ? "/" : null
    return normalizeRoutePath(hash)
  } catch {
    return null
  }
}

/** Prefetch a route chunk when any in-page `#/...` link is hovered, focused, or pressed. */
export function installLinkPrefetch() {
  const onIntent = (event: Event) => {
    const target = event.target
    if (!(target instanceof Element)) return
    const anchor = target.closest("a")
    if (!anchor) return
    const path = pathFromInternalAnchor(anchor)
    if (path) preloadRoute(path)
  }
  document.addEventListener("mouseover", onIntent, { passive: true })
  document.addEventListener("focusin", onIntent)
  document.addEventListener("pointerdown", onIntent)
  return () => {
    document.removeEventListener("mouseover", onIntent)
    document.removeEventListener("focusin", onIntent)
    document.removeEventListener("pointerdown", onIntent)
  }
}
