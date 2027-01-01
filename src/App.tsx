import { Suspense, useEffect, useLayoutEffect, useState, useTransition, ViewTransition, type ReactNode } from 'react'
import type { AppView } from './app/useRoute'
import { useRoute, detectSavedMode, appViewFromMode, appViewFromUrl, routeToPath, ROUTES } from './app/useRoute'
import { useWorkspaceUiState } from './app/useWorkspaceUiState'
import {
  AlternativenPage, AltersvorsorgedepotAnbieterPage, AltersvorsorgedepotGesetzPage, AltersvorsorgedepotRechnerPage,
  AltersvorsorgeproduktePage, AngabenPage, AngabenProduktePage, ArticleHubPage, BasisrenteRechnerPage, BavRechnerPage,
  Calculator, DatenschutzPage, EtfVsBavPage, ImpressumPage, KapitalPage, LandingPage, MethodePage, PageNotFound,
  PrivateRentenversicherungRechnerPage, RenteNettoBerechnePage, RentenluckeRechnerPage, RiesterRechnerPage,
  RiesterVsAltersvorsorgedepotPage, VergleichDetailPage, VergleichJourneyPage, VertragBearbeitenPage, VertragDetailPage,
} from './app/pages'
import type { LandingChoice } from './features/landing/LandingPage'
import { QaFeedbackProvider, QaModeIndicator } from './features/qa-feedback'
import { AppShell } from './ui/chrome/AppShell'
import { NavigationProgress, PageSkeleton } from './ui/loading/PageSkeleton'
import { isEditorialChromeRoute } from './features/articles/articleResolver'
import './ui/tokens.css'
import './App.css'

function App() {
  const { route, navigate, isPending } = useRoute()
  const [isStarting, startTransition] = useTransition()

  // The page is about to paint: the outline from public/boot.js has done its job.
  useLayoutEffect(() => { delete document.documentElement.dataset.boot }, [])

  // Landing-vs-dashboard decision for route `/`. Lifted into `App` (from the
  // pre-PR-2 `CalculatorRoute` wrapper) so the top-level `<AppShell>` can read
  // the view and flip into editorial mode when the LandingPage is showing.
  // Returning users (`detectSavedMode()` non-null) bypass the landing branch
  // entirely — they pay the lazy Calculator chunk cost on first paint.
  const [calculatorView, setCalculatorView] = useState<AppView>(() => {
    // URL override (`?view=landing`) wins over saved-mode resolution.
    // Used by the Vergleich tab to force the picker view regardless of
    // any saved compare/combine state (PR #296 Codex P1 fix).
    if (typeof window !== 'undefined') {
      const override = appViewFromUrl(window.location.search)
      if (override !== null) return override
    }
    return appViewFromMode(detectSavedMode())
  })
  // Re-derive `calculatorView` after every SPA hop. The URL is the source
  // of truth: if `?view=landing` is present we force the picker; if
  // absent we fall back to `appViewFromMode(detectSavedMode())` so a
  // saved-mode dashboard restores cleanly when the user navigates away
  // from the picker (e.g. browser back from `/?view=landing` to `/`).
  //
  // Note: `handleLandingChoice` scrubs `?view=landing` via `replaceState`,
  // which does NOT fire `rentenwiki:navigated` (the popstate handler
  // only emits on browser back/forward, not on programmatic
  // replaceState). This is intentional — without it, the scrub would
  // re-trigger this listener and reset `calculatorView` away from the
  // user's just-chosen mode before Calculator has had a chance to write
  // the saved mode to localStorage.
  useEffect(() => {
    function rederiveFromUrl() {
      if (typeof window === 'undefined') return
      const override = appViewFromUrl(window.location.search)
      if (override !== null) {
        setCalculatorView(override)
      } else {
        // Override was just removed (e.g. browser back from
        // `/?view=landing` to `/`). Restore the saved-mode dashboard so
        // the picker doesn't linger after the user navigates away.
        // Codex R2 P1 fix.
        setCalculatorView(appViewFromMode(detectSavedMode()))
      }
    }
    window.addEventListener('rentenwiki:navigated', rederiveFromUrl)
    return () => {
      window.removeEventListener('rentenwiki:navigated', rederiveFromUrl)
    }
  }, [])

  const [pendingChoice, setPendingChoice] = useState<LandingChoice | null>(null)

  // Workspace UI toggles (selected scenario id, real-values toggle, cashflow
  // product picker, tarifgebunden checkbox, show-assumptions toggle). Lifted
  // into `App` so the `selectedScenarioId` survives SPA navigation between
  // `Calculator` and the `/vergleich/details` drill-in — without this lift
  // the drill-in would default back to `'basis'` even when the user picked a
  // different return scenario on `VergleichPage` (PR 290 Codex P1 fix).
  const workspaceUi = useWorkspaceUiState()

  function handleLandingChoice(choice: LandingChoice) {
    // Scrub ?view=landing from the URL so back-button + refresh land cleanly
    // on the chosen destination, not back on the picker.
    if (typeof window !== 'undefined' && appViewFromUrl(window.location.search) !== null) {
      window.history.replaceState(null, '', routeToPath(ROUTES.home))
    }
    // The choice's `visibleProducts` seed (topic preselection) rides along in
    // `pendingChoice`; each destination consumes it in its own mount effect.
    if (choice.kind === 'compare') {
      setPendingChoice(choice)
      // The comparison is its own route now. `/` stays the plan, so picking
      // "Vergleich" must not flip the home view into a compare dashboard —
      // that is what used to make the two surfaces fight over one URL.
      navigate(ROUTES.vergleich)
      return
    }
    // Combine: `/` hosts the plan. Calculator's pendingChoice effect sets the
    // workspace mode and turns the two answers into the plan.
    // As a transition, so the form stays until the calculator is there.
    startTransition(() => {
      setPendingChoice(choice)
      setCalculatorView('combine')
    })
  }

  // `/vorsorge/neu[?produkt=x]` was the page for adding a contract. Adding
  // happens on the result now, so old links and bookmarks land there, with the
  // product carried along. Opening a link never adds anything by itself.
  const isOldAddRoute = route.kind === 'vorsorge-neu'
  useEffect(() => {
    if (!isOldAddRoute) return
    const product = new URLSearchParams(window.location.search).get('produkt')
    const search = product ? `?produkt=${encodeURIComponent(product)}` : ''
    window.history.replaceState(null, '', `${routeToPath(ROUTES.home)}${search}#vorsorge`)
    navigate(ROUTES.home, search, '#vorsorge')
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `navigate` is a new function on every render
  }, [isOldAddRoute])

  // Workspace-tabs collapse: the legacy `rw-dashboard-meta__home-btn`
  // duplicated the chrome nav's Startseite tab and has been removed.
  // The only remaining caller for `handleGoHome` was that button; the chrome
  // nav owns "go back to landing" via the route swap to `/`.

  let body: ReactNode
  // Dispatch on the tagged-union variant. The `route` value is a stable
  // object created by `pathToRoute`; the discriminant `kind` field drives
  // the switch. Dynamic routes carry their payload inside the variant
  // (e.g. `route.instanceId` for `vertrag`).
  switch (route.kind) {
    case 'impressum':
      body = <ImpressumPage navigate={navigate} />
      break
    case 'datenschutz':
      body = <DatenschutzPage navigate={navigate} />
      break
    case 'artikel':
      body = <ArticleHubPage navigate={navigate} />
      break
    case 'methode':
      body = <MethodePage navigate={navigate} />
      break
    case 'eingaben':
      // Pass the lifted `workspaceUi` so `/eingaben` sees the same
      // `selectedScenarioId` the user picked elsewhere. The page itself no
      // longer mounts a per-product surface (PR 2 split the page); the prop
      // is kept on both `/eingaben` and `/eingaben/produkte` so `App.tsx`
      // can pass the same lifted store to either page without branching.
      body = <AngabenPage navigate={navigate} workspaceUi={workspaceUi} />
      break
    case 'eingaben-produkte':
      // The contracts page. It hosts the legacy
      // InputsPanel / CombineDashboardSidebar inside the new shell; PR 3
      // will replace the body with Sober D Produkte components and PR 4
      // will retire the legacy combine-mode panel.
      body = <AngabenProduktePage navigate={navigate} workspaceUi={workspaceUi} />
      break
    case 'rentenluecke-rechner':
      body = <RentenluckeRechnerPage navigate={navigate} />
      break
    case 'bav-rechner':
      body = <BavRechnerPage navigate={navigate} />
      break
    case 'etf-vs-bav':
      body = <EtfVsBavPage navigate={navigate} />
      break
    case 'riester-rechner':
      body = <RiesterRechnerPage navigate={navigate} />
      break
    case 'altersvorsorgedepot-rechner':
      body = <AltersvorsorgedepotRechnerPage navigate={navigate} />
      break
    case 'riester-vs-altersvorsorgedepot':
      body = <RiesterVsAltersvorsorgedepotPage navigate={navigate} />
      break
    case 'altersvorsorgedepot-anbieter':
      body = <AltersvorsorgedepotAnbieterPage navigate={navigate} />
      break
    case 'altersvorsorgedepot-gesetz':
      body = <AltersvorsorgedepotGesetzPage navigate={navigate} />
      break
    case 'basisrente-rechner':
      body = <BasisrenteRechnerPage navigate={navigate} />
      break
    case 'private-rentenversicherung-rechner':
      body = <PrivateRentenversicherungRechnerPage navigate={navigate} />
      break
    case 'rente-netto-berechnen':
      body = <RenteNettoBerechnePage navigate={navigate} />
      break
    case 'altersvorsorgeprodukte-vergleichen':
      body = <AltersvorsorgeproduktePage navigate={navigate} />
      break
    case 'not-found':
      body = <PageNotFound navigate={navigate} />
      break
    case 'vertrag':
      // Combine-mode drill-in from Mein Plan. The page itself handles the
      // invalid-id and compare-mode empty states; App.tsx only routes the
      // tagged variant and forwards the instance id.
      body = <VertragDetailPage instanceId={route.instanceId} navigate={navigate} />
      break
    case 'vertrag-bearbeiten':
      // Editable sibling of the drill-in. Resolves the instance across the
      // workspace product arrays and renders the same empty state for an
      // unknown id.
      body = <VertragBearbeitenPage instanceId={route.instanceId} navigate={navigate} />
      break
    case 'vorsorge-neu':
      // Redirected to the result by the effect above.
      body = null
      break
    case 'alternativen':
      // Saved "Was wäre wenn"-Alternativen for the plan. `?id=<whatIfId>`
      // (read by the container, not carried in the Route variant) opens one.
      body = <AlternativenPage navigate={navigate} />
      break
    case 'vergleich':
      // Independent comparison journey. Uses the compare-mode singleton
      // state and never touches the combine workspace, so `/` (the personal
      // plan) and `/vergleich` cannot overwrite each other.
      body = (
        <VergleichJourneyPage
          selectedScenarioId={workspaceUi.selectedScenarioId}
          onSelectScenario={workspaceUi.setSelectedScenarioId}
          moneyBasis={workspaceUi.moneyBasis}
          onMoneyBasisChange={workspaceUi.setMoneyBasis}
          navigate={navigate}
          pendingChoice={pendingChoice}
          onPendingChoiceConsumed={() => setPendingChoice(null)}
        />
      )
      break
    case 'kapital':
      // Full-page lifecycle chart + Wendepunkte table (PR 8). Dual-source:
      // the page itself reads workspace.mode and renders compare-mode or
      // combine-mode data — no per-mode App.tsx branching needed.
      body = <KapitalPage navigate={navigate}
        selectedScenarioId={workspaceUi.selectedScenarioId}
        onSelectScenario={workspaceUi.setSelectedScenarioId} />
      break
    case 'vergleich-detail':
      // Compare-mode-only per-product breakdown drill-in (PR 10). The page
      // reads workspace.mode and renders a combine-mode empty state when
      // the user is on Mein Plan. `selectedScenarioId` flows from the lifted
      // `useWorkspaceUiState` so the drill-in respects the user's scenario
      // pick on `VergleichPage` (PR 290 Codex P1 fix). `onSelectScenario`
      // lets the page read a `?scenario=<id>` query param on first mount
      // and sync the workspace UI for non-SPA arrivals (PR 290 R3 Codex P2
      // fix — Cmd/Ctrl-click, hard reload, JS-disabled fallback).
      body = (
        <VergleichDetailPage
          navigate={navigate}
          selectedScenarioId={workspaceUi.selectedScenarioId}
          onSelectScenario={workspaceUi.setSelectedScenarioId}
        />
      )
      break
    case 'home':
      if (calculatorView === 'landing') {
        body = <LandingPage onChoice={handleLandingChoice} />
      } else {
        body = (
          <Calculator
            navigate={navigate}
            pendingChoice={pendingChoice}
            onPendingChoiceConsumed={() => setPendingChoice(null)}
            workspaceUi={workspaceUi}
          />
        )
      }
      break
    default: {
      const _exhaustive: never = route
      body = <PageNotFound navigate={navigate} />
      void _exhaustive
    }
  }

  // Editorial routes are the reading pages: the Artikel hub, every topic page,
  // and the home route while it shows the LandingPage. The flag only sets a
  // class on the shell; all routes share one set of colours and type.
  const isHome = route.kind === 'home'
  const isEditorial =
    (isHome && calculatorView === 'landing') || isEditorialChromeRoute(routeToPath(route))

  // QA feedback mode (issue 02 — Phase 1 Lane A). Wraps the entire route
  // surface so the overlay can target legal pages too. Inert when disabled
  // (?qa=1 / ?qa=0 controls activation; sessionStorage persists per session).
  //
  // The single Suspense boundary covers every page. For prerendered routes the
  // chunks load after initial paint and the prerendered HTML stays visible until
  // it is hydrated. An in-app navigation is a transition, so the current page
  // stays until the next is ready; the outline only shows where there is no
  // current page to keep (browser back to a page not loaded yet).
  // `src/seo/prerenderShell.tsx` renders the same wrappers.
  // Wrap every route in the shared chrome (PR 1). AppShell renders the
  // DisclaimerBanner above the StatusBar; individual pages must NOT render
  // their own DisclaimerBanner (PrintReport.tsx remains the only other
  // render path, for the printed report).
  // Pass the resolved `calculatorView` down to the chrome on every route so
  // the AppHeader / MobileNav label of the dashboard tab matches the user's
  // saved mode — a combine-mode user on `/kapital` sees "Mein Plan", not
  // "Vergleich". `calculatorView` stays in sync with saved mode + URL
  // overrides via the `rentenwiki:navigated` useEffect above, so it is
  // valid for non-`/` routes too. The active-tab resolver only consults
  // `appView` for `/` (drill-ins return `'compare'` from `routeToNavId`
  // unconditionally), so passing it everywhere is safe.
  return (
    <QaFeedbackProvider>
      <AppShell
        route={route}
        navigate={navigate}
        editorial={isEditorial}
        appView={calculatorView}
      >
        <Suspense fallback={<PageSkeleton />}>
          <ViewTransition key={isHome ? calculatorView === 'landing' ? 'landing' : 'plan' : routeToPath(route)}
            enter="rw-page-in" exit="rw-page-out" default="none">{body}</ViewTransition>
        </Suspense>
      </AppShell>
      <NavigationProgress active={isPending || isStarting} />
      <QaModeIndicator />
    </QaFeedbackProvider>
  )
}

export default App
