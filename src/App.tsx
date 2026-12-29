import { Suspense, useEffect, useLayoutEffect, useMemo } from "react"
import { HashRouter, Navigate, Route, Routes, useLocation, useParams } from "react-router-dom"
import { isMarketPairSegment, legacyMarketPairTarget } from "./lib/marketPath.ts"
import { ErrorBoundary } from "./components/ErrorBoundary.tsx"
import { Layout } from "./components/Layout.tsx"
import { LoadingBlock } from "./components/widgets.tsx"
import { I18nProvider } from "./lib/i18n.tsx"
import { NavigationContext } from "./lib/navigation.ts"
import { installLinkPrefetch } from "./lib/routePreload.ts"
import * as pages from "./lib/routePreload.ts"
// The home page ships in the entry chunk; every other page is its own chunk, loaded on first visit.
import Home from "./pages/Home.tsx"

export default function App() {
  return (
    <I18nProvider>
      {/* Location updates are urgent: a route change swaps to the new page (or its skeleton) at once. */}
      <HashRouter useTransitions={false}>
        <Suspense fallback={<LoadingBlock lines={8} />}>
          <AppShell />
        </Suspense>
      </HashRouter>
    </I18nProvider>
  )
}

function AppShell() {
  const location = useLocation()
  const navigation = useMemo(() => ({ isNavigating: false }), [])

  useEffect(() => installLinkPrefetch(), [])

  return (
    <NavigationContext.Provider value={navigation}>
      <ScrollToTop pathname={location.pathname} />
      <Layout>
        {/* A page that throws (or whose chunk fails to load) shows a message and a reload button; the header stays usable. */}
        <ErrorBoundary scope="route" resetKey={location.pathname}>
        <Suspense fallback={<LoadingBlock lines={8} />}>
          {/* Keyed by path so a param change (account A -> B) remounts the page and drops the old page's state. */}
          <Routes key={location.pathname} location={location}>
            <Route index element={<Home />} />
            <Route path="charts" element={<pages.Charts />} />
            <Route path="charts/:id" element={<pages.ChartDetail />} />
            <Route path="history" element={<pages.History />} />
            <Route path="docs" element={<pages.Docs />} />
            <Route path="dev-tools" element={<pages.DevTools />} />
            <Route path="large-transfers" element={<pages.LargeTransfers />} />
            <Route path="accounts" element={<pages.Accounts />} />
            <Route path="accounts/label/:label" element={<pages.LabelAccounts />} />
            <Route path="referrals" element={<pages.Referrals />} />
            <Route path="blocks" element={<pages.Blocks />} />
            <Route path="block/:num" element={<pages.BlockDetail />} />
            <Route path="txs" element={<pages.Transactions />} />
            <Route path="confidential" element={<pages.Confidential />} />
            <Route path="tx/:id" element={<pages.TxDetail />} />
            <Route path="op/:id" element={<pages.OpDetail />} />
            <Route path="account/:id" element={<pages.AccountPage />} />
            <Route path="export" element={<pages.ExportData />} />
            <Route path="assets" element={<pages.Assets />} />
            <Route path="asset/:id" element={<pages.AssetDetail />} />
            <Route path="witnesses" element={<pages.Witnesses />} />
            <Route path="committee" element={<pages.Committee />} />
            <Route path="committee/votes" element={<pages.Committee />} />
            <Route path="workers" element={<pages.Workers />} />
            <Route path="worker/:id" element={<pages.WorkerDetail />} />
            <Route path="proposals" element={<pages.Proposals />} />
            <Route path="proposal/:id" element={<pages.ProposalDetail />} />
            <Route path="network" element={<pages.Network />} />
            <Route path="unclaimed-balances" element={<pages.UnclaimedBalancesList />} />
            <Route path="nodetracker" element={<pages.NodeTracker />} />
            <Route path="markets" element={<pages.Markets />} />
            {/* #/market/BTS -> per-asset overview; #/market/BTS_USD -> pair detail (traded_pricing). */}
            <Route path="market/:asset" element={<MarketAssetRoute />} />
            {/* Legacy #/market/:base/:quote (pricing/traded), e.g. #/market/USD/BTS -> #/market/BTS_USD. */}
            <Route path="market/:base/:quote" element={<LegacyMarketPairRedirect />} />
            <Route path="pools" element={<pages.Pools />} />
            <Route path="pool/:id" element={<pages.PoolDetail />} />
            <Route path="lending" element={<pages.Lending />} />
            <Route path="credit-offer/:id" element={<pages.CreditOfferDetail />} />
            <Route path="credit-deal/:id" element={<pages.CreditDealDetail />} />
            <Route path="flash" element={<pages.FlashLoans />} />
            <Route path="samet/:id" element={<pages.SametDetail />} />
            <Route path="locking" element={<pages.Locking />} />
            <Route path="ticket/:id" element={<pages.TicketDetail />} />
            <Route path="object/:id" element={<pages.ObjectPage />} />
            <Route path="search" element={<pages.SearchPage />} />
            <Route path="watchlist" element={<pages.Watchlist />} />
            <Route path="pending" element={<pages.Pending />} />
            <Route path="htlcs" element={<pages.Htlcs />} />
            <Route path="withdraw-permissions" element={<pages.WithdrawPermissions />} />
            <Route path="tx-tools" element={<pages.TxTools />} />
            <Route path="key" element={<pages.KeyLookup />} />
            <Route path="key/:key" element={<pages.KeyLookup />} />
            <Route path="custom-authorities" element={<pages.CustomAuthorities />} />
            <Route path="settlements" element={<pages.Settlements />} />
            <Route path="feeds" element={<pages.FeedHealth />} />
            <Route path="smartcoins" element={<pages.Smartcoins />} />
            <Route path="open-interest" element={<pages.OpenInterest />} />
            <Route path="margin-activity" element={<pages.MarginActivity />} />
            <Route path="collateral-risk" element={<pages.CollateralRisk />} />
            <Route path="orders" element={<pages.OpenOrders />} />
            <Route path="rankings" element={<pages.Rankings />} />
            <Route path="flows" element={<pages.Flows />} />
            <Route path="route-scanner" element={<pages.RouteScanner />} />
            <Route path="authority" element={<pages.AuthorityPage />} />
            <Route path="authority/:id" element={<pages.AuthorityPage />} />
            <Route path="trace" element={<pages.TracePage />} />
            <Route path="trace/:id" element={<pages.TracePage />} />
            <Route path="batch-tools" element={<pages.BatchTools />} />
            <Route path="live" element={<pages.LiveMonitor />} />
            <Route path="liquidation-sim" element={<pages.LiquidationSim />} />
            <Route path="issuers" element={<pages.Issuers />} />
            <Route path="issuers/:account" element={<pages.Issuers />} />
            <Route path="compare" element={<pages.Compare />} />
            <Route path="supply" element={<pages.SupplyComposition />} />
            <Route path="chain-activity" element={<pages.ChainActivity />} />
            <Route path="op-activity" element={<pages.OpActivity />} />
            <Route path="issuer-income" element={<pages.IssuerIncome />} />
            <Route path="votes" element={<pages.VoteConcentration />} />
            <Route path="storage" element={<pages.StorageCatalogs />} />
            <Route path="*" element={<pages.NotFound />} />
          </Routes>
        </Suspense>
        </ErrorBoundary>
      </Layout>
    </NavigationContext.Provider>
  )
}

function ScrollToTop({ pathname }: { pathname: string }) {
  // Before paint, and without the smooth-scroll animation the stylesheet sets on <html>.
  useLayoutEffect(() => {
    const root = document.documentElement
    const prev = root.style.scrollBehavior
    root.style.scrollBehavior = "auto"
    window.scrollTo(0, 0)
    root.style.scrollBehavior = prev
  }, [pathname])
  return null
}

/** One path segment serves both the per-asset overview (#/market/BTS) and a pair (#/market/BTS_USD). */
function MarketAssetRoute() {
  const { asset = "" } = useParams()
  return isMarketPairSegment(asset) ? <pages.MarketDetail /> : <pages.MarketOverview />
}

/** Old pair links put the pricing asset first (#/market/USD/BTS); send them to #/market/BTS_USD. */
function LegacyMarketPairRedirect() {
  const { base = "", quote = "" } = useParams()
  const location = useLocation()
  return <Navigate to={{ pathname: legacyMarketPairTarget(base, quote), search: location.search }} replace />
}
