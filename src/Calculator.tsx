// Calculator dashboard — extracted from App.tsx so the static-content routes
// (homepage landing, topic pages, /impressum, /datenschutz, /404) can ship a
// much smaller initial JS bundle.
//
// App.tsx imports this module via React.lazy(); the dashboard, engine,
// inventory components, charts and Monte Carlo only enter the network when
// the user is on `/` and the App resolves to a non-`landing` view.
//
// Landing-page rendering and the landing → dashboard transition live in
// App.tsx (RootRouter). When the user clicks a CTA, App stores the
// LandingChoice in `pendingChoice` and flips its internal view; this
// component receives the choice via props and applies it on mount.

import { useEffect, useMemo, useState } from 'react'
// PR 6: `MeinPlanSidebar` removed from the combine-mode render path. PR 9:
// the per-pane Vergleich sidebar + its pane registry are likewise gone — the
// compare-mode surface is now the linear Sober D `VergleichPage`.
import { MeinPlanPage, type PlanTopicIntent } from './features/mein-plan/MeinPlanPage'
import type { PlanNotification } from './features/mein-plan/VorsorgePanel'
import type { EditDrafts } from './features/mein-plan/ProfilePanel'
import { resolveTopicPreselection } from './seo/publicRouteRegistry'
import { getProductMeta } from './app/productPresentation'
import { VergleichPage } from './features/vergleich/VergleichPage'
import type { ProductId } from './domain'
import { computeBavMinimumEntitlement } from './engine/bavWarnings'
import { deriveCombinePerInstanceTaxModes } from './app/combineCsvWiring'
import { de2026Rules } from './rules/de2026'
import { buildAllProductsSimulation } from './app/buildAllProductsSimulation'
import { buildCombinePortfolioCsv, buildExportCsv, downloadCsv } from './utils/csvExport'
import { hasShareStateInUrl } from './utils/urlShareDetect'
import { householdTotalBlockedLabels, selectResultReadiness } from './app/resultReadiness'
import { selectPlanSummary } from './app/planSummary'
import { selectPartialPlanSummary } from './app/partialPlanSummary'
import { useCalculatorState } from './app/useCalculatorState'
import { useDerivedViews } from './app/useDerivedViews'
import { useSimulationResult } from './app/useSimulationResult'
import type { WorkspaceUiState } from './app/useWorkspaceUiState'
import {
  getWorkspaceSnapshot, hasStartedPlan, undoNoticeText, usePortfolioState, withoutPlanInstances,
  type AnyInstance, type MultiInstanceProductId,
} from './app/portfolioState'
import { totalsBeforeChange } from './app/planChange'
import { withAssumedTaxHistory, withEstimates } from './app/assumedDefaults'
import { preloadWhenIdle } from './app/pages'
import { withViewTransition } from './app/viewTransition'
import { editScenario, quickContract, quickStartScenario } from './app/quickPlan'
import type { QuickStartAnswers } from './app/quickStart'
import { listWorkspaceInstances } from './app/resultReadiness'
import { PRODUCT_REGISTRY } from './engine/productRegistry'
import type { Scenario } from './domain/workspace'
import { draftFromInstance, draftToInstancePatch, patchDraftField, type ContractDraft } from './features/inventory/contractDraft'
import type { Route } from './app/useRoute'
import { ROUTES } from './app/useRoute'
import { CalculationWarnings } from './features/results/CalculationWarnings'
import { CombineDetailView } from './features/results/CombineDetailView'
import { PrintReport } from './features/results/PrintReport'
import { usePrintSensitivityRows } from './app/usePrintSensitivityRows'
import { AssumptionsPanel } from './features/assumptions/AssumptionsPanel'
import { ScenarioToolbar } from './features/workspace/ScenarioToolbar'
import type { LandingChoice } from './features/landing/LandingPage'
import { LiveNumberField } from './ui/LiveNumberField'
import { InventoryWizard, type WizardSection } from './features/inventory/InventoryWizard'
import { PENSION_PROMPT_SEARCH, planScenarioFromComparison } from './app/angabenPlanHandoff'
import { useCombineSimulation } from './app/useCombineSimulation'
import { LueckeSchliessenModal } from './features/dashboard/LueckeSchliessenModal'
import { buildOfferActivationWhatIf } from './app/whatIfPreview'
import { buildWhatIfFromCandidate } from './app/recommender'
import { PageSkeleton } from './ui/loading/PageSkeleton'
import { ErrorStatePanel } from './ui/chrome/ErrorStatePanel'
import {
  setQaWorkspaceContext,
  useFeedbackTarget,
} from './features/qa-feedback'

// PR 6: PORTFOLIO_COLOR / PORTFOLIO_LIFECYCLE_ID / buildPortfolioLifecycleViews
// were tied to the removed combine-mode lifecycle pane. PR 8 (Kapital &
// Auszahlungen) re-introduces them on a dedicated `/kapital` route.
//
// PR 9: the compare-mode `vergleichPane` switcher + `VERGLEICH_STUB_PANES`
// set are likewise gone. The compare-mode surface is now the linear Sober D
// `VergleichPage`.
//
// Workspace-tabs collapse (this PR): the per-workspace nav strip
// (`Eingaben/Vergleich/Details & Export` and the combine-mode swap) is gone.
// Inputs (compare + combine) moved to `/eingaben` § 5 via
// `AngabenProduktSection`. Vergleich and Details & Export now render as one
// linear surface here, scrolled via the chrome nav's existing routing.

// Workspace-context value pushed into the QA-feedback ref. The legacy
// `activeView` field tracked the now-removed workspace tab; passing a stable
// `'vergleich'` keeps QA reports populated without claiming a tab still
// exists. Defined as a module constant so the `useEffect` below sees a stable
// reference and never re-fires.
const QA_WORKSPACE_CONTEXT = { activeView: 'vergleich' } as const

interface CalculatorProps {
  navigate: (target: Route, search?: string, hash?: string) => void
  /**
   * Optional landing-page choice forwarded from App.RootRouter. Applied once
   * on mount via useEffect: sets the workspace mode, optionally seeds
   * `visibleProducts` (compare-mode), or starts the plan from the two answers
   * of the landing page (combine-mode). `onPendingChoiceConsumed` is invoked once the choice has
   * been applied so the parent can clear the pending state.
   */
  pendingChoice?: LandingChoice | null
  onPendingChoiceConsumed?: () => void
  /**
   * Workspace UI toggles owned by `App` so `selectedScenarioId` survives SPA
   * navigation to `/vergleich/details` (PR 290 Codex P1 fix). When the user
   * picks a non-basis scenario on `VergleichPage`, the drill-in receives the
   * same id from App's lifted `useWorkspaceUiState` call.
   */
  workspaceUi: WorkspaceUiState
}

/**
 * The one product a topic page was about. Registry preselections pair it with
 * ETF as the benchmark (`['etf', 'versicherung']`), so it is the non-ETF one; a
 * lone product is itself; two non-ETF products name no single product.
 */
function topicProduct(products: readonly ProductId[] | undefined): ProductId | undefined {
  if (!products) return undefined
  const nonEtf = products.filter((id) => id !== 'etf')
  return nonEtf.length === 1 ? nonEtf[0] : products.length === 1 ? products[0] : undefined
}

/** `?produkt=<ProductId>`: the button to highlight. Anything unknown is ignored. */
function readSuggestedProduct(): MultiInstanceProductId | undefined {
  const id = new URLSearchParams(window.location.search).get('produkt')
  return PRODUCT_REGISTRY.find(({ metadata }) => metadata.id === id)?.metadata.id
}

function removeSearchParam(name: string): void {
  const url = new URL(window.location.href)
  if (!url.searchParams.has(name)) return
  url.searchParams.delete(name)
  window.history.replaceState(window.history.state, '', url)
}

function Calculator({ navigate, pendingChoice, onPendingChoiceConsumed, workspaceUi: ui }: CalculatorProps) {
  const [showLueckeModal, setShowLueckeModal] = useState(false)
  // PR 6: combine-mode Mein-Plan pane switcher removed — the Sober D
  // `MeinPlanPage` renders all sections inline. PR 9: compare-mode Vergleich
  // pane switcher likewise gone — `VergleichPage` is now a single linear
  // surface. No per-pane state needed.

  const {
    profile,
    setProfile,
    assumptions,
    setAssumptions,
    invalidLink,
    dismissInvalidLink,
  } = useCalculatorState()
  const portfolioState = usePortfolioState()
  // "Deine Angaben" does not ask for the statutory pension. When it hands over
  // a plan without one, the form opens on that question instead of leaving the
  // visitor on an open result. Read once; the flag is removed below.
  const [pensionPrompt] = useState(() =>
    typeof window !== 'undefined' &&
    window.location.search === PENSION_PROMPT_SEARCH &&
    hasStartedPlan(portfolioState.workspace) &&
    portfolioState.baseline.assumptions.statutoryPension.pensionEntryMethod?.kind === 'skipped')
  const [showInventoryWizard, setShowInventoryWizard] = useState(pensionPrompt)
  // Which section of the form receives focus when it opens.
  const [wizardSection, setWizardSection] = useState<WizardSection>(pensionPrompt ? 'pension' : 'profile')
  useEffect(() => {
    if (window.location.search !== PENSION_PROMPT_SEARCH) return
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.hash)
  }, [])
  // QA-06: the quick estimate starts from what the visitor already gave on the
  // Angaben pages (compare singleton). Untouched defaults stay `assumed`, so
  // they still open empty and must be answered.
  const [freshOnboardingScenario] = useState(() =>
    planScenarioFromComparison(profile, assumptions, { deferMissingPension: false }))

  // Only answers the visitor gave; a model default is not one.
  const [quickStartInitial] = useState<Partial<QuickStartAnswers>>(() => {
    const given = freshOnboardingScenario.assumptions.inputStatus ?? {}
    return {
      ...(given['profile.age'] === 'entered' && { age: freshOnboardingScenario.profile.age }),
      ...(given['profile.grossSalaryYear'] === 'entered' && { grossSalaryYear: freshOnboardingScenario.profile.grossSalaryYear }),
    }
  })

  // `?topic=<slug>` on an existing plan. `LandingPage` only auto-fires the
  // preselection for first-time visitors, so a returning user who clicked a
  // topic page's "jetzt berechnen" link used to land on the plain plan with
  // the intent lost. Read once at mount, offered as a banner, cleared on use.
  const [topicPreselection, setTopicPreselection] = useState(() => {
    if (typeof window === 'undefined') return null
    if (!hasStartedPlan(portfolioState.workspace)) return null
    return resolveTopicPreselection(window.location.search)
  })
  const topicIntent = useMemo<PlanTopicIntent | undefined>(() => {
    // Topics about the pension itself name no product: the result is the answer.
    if (!topicPreselection?.visibleProducts) return undefined
    const products = topicPreselection.visibleProducts
    const productId = topicProduct(products)
    const productLabel = productId ? getProductMeta(productId)?.label : undefined
    const dismiss = () => {
      setTopicPreselection(null)
      removeSearchParam('topic')
    }
    return {
      productLabel,
      onAddProduct: productId
        ? () => { dismiss(); addContract(productId) }
        : undefined,
      onCompareExample: () => {
        // The comparison owns its own state hook. Carry intent across the
        // route transition instead of relying on this unmounting hook's save effect.
        const topic = new URLSearchParams(window.location.search).get('topic')
        dismiss()
        navigate(ROUTES.vergleich, topic ? `?topic=${encodeURIComponent(topic)}` : undefined)
      },
      onDismiss: dismiss,
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- addContract only reads the live store
  }, [topicPreselection, navigate])

  // Workspace-tabs collapse (this PR): the pre-existing `?view=<WorkspaceView>`
  // deep-link is gone — the tab strip it routed to was removed. Any legacy
  // share-URL that still carries `?view=…` is silently ignored; the chrome
  // nav owns route-level navigation, and Inputs live at `/eingaben`.
  //
  // PR 9: the `?pane=<VergleichPaneSlug>` deep-linking is gone — the legacy
  // pane switcher has been collapsed into a single Sober D `VergleichPage`
  // surface, so there is no per-pane URL fragment to honour.

  // The product a visitor came for, from `/vorsorge/neu?produkt=x` or an
  // in-app link. The URL carries it, so a reload keeps it.
  const [suggestedProduct, setSuggestedProduct] = useState(readSuggestedProduct)
  useEffect(() => {
    const resync = () => setSuggestedProduct(readSuggestedProduct())
    window.addEventListener('rentenwiki:navigated', resync)
    return () => window.removeEventListener('rentenwiki:navigated', resync)
  }, [])

  /** Add a contract with stated defaults; its card on the page edits it. */
  function addContract(productId: MultiInstanceProductId): void {
    const contract = quickContract(productId, getWorkspaceSnapshot())
    removeSearchParam('produkt')
    withViewTransition(() => {
      portfolioState.addPopulatedInstance(productId, contract)
      setSuggestedProduct(undefined)
    })
  }

  function removeContract(productId: MultiInstanceProductId, instanceId: string): void {
    withViewTransition(() => portfolioState.removeInstance(productId, instanceId))
  }

  /** One field of a contract, straight from its card. A moving slider records no undo. */
  function changeContract(productId: MultiInstanceProductId, instanceId: string, fieldId: string, value: number): void {
    editContract(productId, instanceId, (draft) => {
      const next = patchDraftField(draft, fieldId, value)
      // A balance needs a tax history; assume one instead of asking for it.
      return fieldId === 'currentValueEUR' ? withAssumedTaxHistory(next) : next
    })
  }

  /** Answer with estimates what the result still waits for. */
  function estimateContracts(instanceIds: readonly string[]): void {
    const workspace = getWorkspaceSnapshot()
    for (const { productId, instance } of listWorkspaceInstances(workspace.baseline.assumptions)) {
      if (!instanceIds.includes(instance.instanceId)) continue
      editContract(productId as MultiInstanceProductId, instance.instanceId, (draft) => withEstimates(draft, workspace))
    }
  }

  function editContract(productId: MultiInstanceProductId, instanceId: string, edit: (draft: ContractDraft) => ContractDraft): void {
    const { profile: current, assumptions: live } = getWorkspaceSnapshot().baseline
    const instance = listWorkspaceInstances(live).find((entry) => entry.instance.instanceId === instanceId)?.instance
    if (!instance) return
    const draft = edit(draftFromInstance(productId, instance, current.childBirthYears.length > 0))
    const { patch, inputStatus, evidenceMap } = draftToInstancePatch(draft)
    portfolioState.updateInstance(productId, instanceId, { ...patch, evidenceMap } as Partial<AnyInstance>, inputStatus, { recordUndo: false })
  }

  /** Write a new baseline and keep the compare singleton's profile/pension mirror. */
  function commitPlanScenario(scenario: Scenario): void {
    portfolioState.replaceWorkspace({ ...getWorkspaceSnapshot(), mode: 'combine', baseline: scenario })
    setProfile((current) => ({
      ...current,
      age: scenario.profile.age,
      retirementAge: scenario.profile.retirementAge,
      grossSalaryYear: scenario.profile.grossSalaryYear,
      publicHealthInsurance: scenario.profile.publicHealthInsurance,
      childBirthYears: [...scenario.profile.childBirthYears],
    }))
    setAssumptions((current) => ({
      ...current,
      statutoryPension: { ...current.statutoryPension, ...scenario.assumptions.statutoryPension },
    }))
  }

  const editPlan: EditDrafts = (edit) => {
    const next = editScenario(getWorkspaceSnapshot().baseline, edit)
    if ('error' in next) return next.error
    commitPlanScenario(next.scenario)
    return null
  }

  // A topic page's product, added right after the first two answers.
  const [preselectedProduct, setPreselectedProduct] = useState<ProductId | undefined>(undefined)

  function startPlan(answers: QuickStartAnswers, product = preselectedProduct): void {
    const next = quickStartScenario(freshOnboardingScenario, answers)
    // Answers from the Angaben pages can contradict the two new ones. The
    // complete form shows them all and says which one.
    if ('error' in next) {
      openWizard('profile')
      return
    }
    commitPlanScenario(next.scenario)
    if (product) addContract(product)
    window.scrollTo?.(0, 0)
  }

  useEffect(() => {
    if (!pendingChoice) return
    if (pendingChoice.kind === 'compare') {
      // The comparison lives at `/vergleich` now and App navigates there, so
      // this branch is only reached by a caller that mounts Calculator with a
      // compare choice directly. Seed `visibleProducts` but do NOT flip the
      // workspace mode — `/` is the plan, and the comparison must never
      // rewrite the plan's mode.
      if (pendingChoice.visibleProducts) {
        const seed = [...pendingChoice.visibleProducts]
        setAssumptions((current) => ({ ...current, visibleProducts: seed }))
      }
    } else if (pendingChoice.kind === 'combine') {
      portfolioState.setMode('combine')
      // A saved plan already has a result; it is never overwritten from here.
      if (!hasStartedPlan(getWorkspaceSnapshot())) {
        const product = topicProduct(pendingChoice.visibleProducts)
        // One-shot initialization from a parent-provided choice;
        // `onPendingChoiceConsumed` clears the prop, so this runs once.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setPreselectedProduct(product)
        if (pendingChoice.quickStart) startPlan(pendingChoice.quickStart, product)
      }
    }
    onPendingChoiceConsumed?.()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingChoice])

  // The pages people open from here, fetched once this one has settled.
  useEffect(() => preloadWhenIdle([ROUTES.vertragBearbeiten(''), ROUTES.vergleich, ROUTES.kapital, ROUTES.artikel]), [])

  // Section-fallback targets for the two main workspace surfaces. The hook
  // gates the data-qa-* attributes behind QA mode so non-QA sessions render
  // no extra attributes (PRD US-33 / "inert when disabled"). The legacy
  // workspace-tab nav is gone (this PR) but the section ids stay so existing
  // QA report selectors keep resolving against the inlined surface below.
  const { targetProps: vergleichSectionProps } = useFeedbackTarget({
    id: 'results.section',
    label: 'Vergleich',
    precision: 'section',
  })
  const { targetProps: detailsSectionProps } = useFeedbackTarget({
    id: 'results.details.section',
    label: 'Details',
    precision: 'section',
  })

  // Push a stable workspace context into the QA-feedback ref. The pre-collapse
  // implementation stamped the live tab id; with tabs gone the constant keeps
  // `?qa=1` reports populated (the field is still read by the report
  // assembler) without claiming a tab still exists.
  useEffect(() => {
    setQaWorkspaceContext(QA_WORKSPACE_CONTEXT)
  }, [])

  // Which workspace the plan surface computes on.
  //
  // `loadInitialWorkspace` may hand back instances that the user never
  // entered: a compare-only session persists a v1 envelope, and
  // `migrateV1ToV2` projects it into one instance per meaningful product
  // slot. `hasStartedPlan` already refuses to call that a plan; the
  // simulation, the readiness verdict and `selectPlanSummary` must not be
  // computed against those instances either, or the not-started state would
  // sit on a household total for contracts that do not exist.
  //
  // `withoutPlanInstances` returns the same reference when there is nothing
  // to strip, so a real plan keeps its memo identities.
  const planNotStarted = !hasStartedPlan(portfolioState.workspace)
  const pensionSkipped = portfolioState.baseline.assumptions.statutoryPension.pensionEntryMethod?.kind === 'skipped'
  const planWorkspace = useMemo(
    () =>
      planNotStarted
        ? withoutPlanInstances(portfolioState.workspace)
        : portfolioState.workspace,
    [planNotStarted, portfolioState.workspace],
  )

  const combineSimulation = useCombineSimulation(planWorkspace)
  // Workspace-tabs collapse: `useScenarioLibrary` was wired into the
  // `InputsPanel` that moved to `/eingaben` § 5; the singleton scenario lib
  // is now mounted there. The dashboard no longer needs it.
  //
  // `ui` (WorkspaceUiState) is owned by `App` and threaded in via the
  // `workspaceUi` prop so `selectedScenarioId` survives SPA navigation to
  // `/vergleich/details` (PR 290 Codex P1).
  const result = useSimulationResult(profile, assumptions, ui.selectedScenarioId)

  // Which surface `/` renders.
  //
  //   `?s=` share link  → the compare journey, exactly as before (a share URL
  //                       carries singleton compare state and nothing else).
  //   otherwise         → the personal plan, for every saved mode.
  //
  // A user whose saved mode is still `'compare'` (legacy v1 key, or v2 with
  // `mode: 'compare'`) therefore lands on the plan's not-started state rather
  // than on the comparison — the comparison stays reachable at `/vergleich`.
  // Nothing here writes `workspace.mode`; the wizard's `onComplete` is the
  // only place that promotes the workspace to `'combine'`.
  const [isShareView] = useState(() => hasShareStateInUrl())
  const isCombineMode = !isShareView
  const combineProfile = portfolioState.workspace.baseline.profile
  // In combine mode, resolve the effective scenario id against workspace
  // assumptions (not singleton) so custom scenarios added via the toolbar pill
  // are found and the pill highlights correctly. (#25 round 2)
  const combineEffectiveScenarioId = (() => {
    const scenarios = portfolioState.workspace.baseline.assumptions.returnScenarios
    return scenarios.some((s) => s.id === ui.selectedScenarioId)
      ? ui.selectedScenarioId
      : (scenarios.find((s) => s.id === 'basis')?.id ?? scenarios[0]?.id ?? 'basis')
  })()
  // In combine mode the CSV / print exports must consume portfolio output
  // rather than singleton-compare data (Group G issue 11). The bundle is
  // assembled lazily so compare-mode never pays the cost.
  const combineExportBundle = useMemo(() => {
    if (!isCombineMode) return undefined
    const wa = portfolioState.workspace.baseline.assumptions
    const scenarioLabels: Record<string, string> = {}
    for (const s of wa.returnScenarios) {
      scenarioLabels[s.id] = s.label
    }
    // Per-instance tax modes for Section 3 after-tax columns. Pure derivation
    // lives in combineCsvWiring so the production flow is unit-tested.
    const perInstanceTaxModes = deriveCombinePerInstanceTaxModes(wa, combineProfile)
    return {
      perInstance: combineSimulation.perInstance,
      combinedByScenarioId: combineSimulation.combinedByScenarioId,
      scenarioLabels,
      perInstanceTaxModes,
      jointFiling: portfolioState.workspace.baseline.partner !== undefined,
      assumptions: wa,
      inflationRate: wa.inflationRate,
    }
  }, [
    isCombineMode,
    combineSimulation.perInstance,
    combineSimulation.combinedByScenarioId,
    portfolioState.workspace.baseline.assumptions,
    portfolioState.workspace.baseline.partner,
    combineProfile,
  ])

  // PR 332 R2 (Codex P2): compare-mode all-6-products simulation lifted
  // from VergleichPage's local useMemo to here. The Sober D
  // `VergleichPage` (PR 329 R1) renders all 6 products always — even when
  // the user's `visibleProducts` is a subset — and the print compare-mode
  // mirror (PR R3) does the same. Owning the simulation here lets us:
  //   1. Power a new `handleExportCsvAllProducts` so the CSV matches
  //      what the user sees on `/vergleich` (the prior `handleExportCsv`
  //      from `useDerivedViews` was filtered by `assumptions.visibleProducts`).
  //   2. Thread the same result into VergleichPage and PrintReport
  //      (collapses their duplicate useMemos into a shared source).
  //
  // Mirrors `useSimulationResult`'s construction exactly: normalize the
  // monthly netto-belastung, then `syncMonthlyContributions` so the
  // bavFunding two-pass + fair-comparison invariant still hold.
  //
  // Returns null in combine-mode — there is no compare-mode export path
  // there; the combine-mode `handleExportCsv` from useDerivedViews
  // continues to drive the per-instance + combined CSV.
  const compareAllProductsSimulation = useMemo(() => {
    if (isCombineMode) return null
    return buildAllProductsSimulation(profile, assumptions)
  }, [isCombineMode, profile, assumptions])

  // Sensitivity perturbation rows for the combine-mode print (PR 11 R1
  // scope restore + R2 perf fix). Each row drives a full
  // `runCombineSimulation` pass — up to 4 extra simulations per build.
  //
  // PR 11 R2 (Codex P1): the previous `useMemo` keyed on
  // `portfolioState.workspace` recomputed on every combine-mode workspace
  // mutation, so users paid the cost during normal editing even when they
  // never printed. The work is now deferred to `window.beforeprint` inside
  // `usePrintSensitivityRows` — initial value is `undefined`, the listener
  // computes + caches on first print, and subsequent workspace edits do not
  // trigger a recompute. PrintReport's `sensitivityRows && length > 0`
  // guard handles the empty / undefined branch gracefully.
  const readiness = useMemo(
    () =>
      selectResultReadiness(
        planWorkspace,
        combineSimulation,
        combineSimulation.error,
      ),
    [planWorkspace, combineSimulation],
  )
  // #504: the recommender's whole-plan figures (bAV funding, Schicht-1 /
  // Riester caps, Entgeltpunkte) all depend on the salary. With a declined
  // salary they would rest on the model fallback, so they are withheld.
  const salaryUnknown = readiness.blocking.some((reason) => reason.code === 'salary-unknown')
  // QA-02: the same holds for a declined age (saving horizon, cohort rules).
  const ageUnknown = readiness.blocking.some((reason) => reason.code === 'age-unknown')
  const recommenderWithheld = salaryUnknown || ageUnknown
  const printSensitivityRows = usePrintSensitivityRows({
    isCombineMode,
    workspace: portfolioState.workspace,
    combinedByScenarioId: combineSimulation.combinedByScenarioId,
    rules: de2026Rules,
    // A blocked household total has no valid baseline to perturb (#494).
    canShowHouseholdTotal: readiness.canShowHouseholdTotal,
  })
  const views = useDerivedViews(profile, assumptions, result, {
    showRealValues: ui.showRealValues,
    cashflowProductId: ui.cashflowProductId,
  }, {
    combineMode: isCombineMode,
    combine: combineExportBundle,
  })
  const { simulation } = result
  const {
    handleCopyLink,
    linkCopied,
  } = views

  // PR 332 R2 (Codex P2): compare-mode CSV export aligned with what
  // VergleichPage actually renders. `useDerivedViews.handleExportCsv` is
  // built from the singleton simulation filtered by
  // `assumptions.visibleProducts`, which can be a subset (the user's
  // `/eingaben` selection). VergleichPage forces all 6 products on screen,
  // so a stale subset would diverge from the CSV. We rebuild the export
  // here against `compareAllProductsSimulation` so the file matches the
  // page byte-for-byte (all 6 rows in registry/payout order).
  //
  // Combine-mode uses `handleExportCsvCombine` above (same per-instance +
  // combined CSV, plus the blocked-total labels); compare-mode swaps in this
  // handler for VergleichPage's action bar.
  function handleExportCsvAllProducts(): void {
    if (!compareAllProductsSimulation) return
    const csv = buildExportCsv({
      statutoryPension: compareAllProductsSimulation.statutoryPension,
      products: compareAllProductsSimulation.products,
      bavAnnualTaxSvSavings: compareAllProductsSimulation.bavFunding.annualTaxAndSvSavings,
      bavProfile: profile,
      bavKvdrMember: result.taxModes.kvdrMember,
      bavOtherAnnualIncome: assumptions.bav.monthlyOtherRetirementIncome * 12,
      insuranceTaxMode: result.taxModes.insuranceTaxMode,
      equityPartialExemption: assumptions.etf.equityPartialExemption,
      insuranceOtherAnnualIncome: assumptions.insurance.monthlyOtherRetirementIncome * 12,
      avdOtherAnnualIncome: assumptions.altersvorsorgedepot.monthlyOtherRetirementIncome * 12,
      riesterOtherAnnualIncome: assumptions.riester.monthlyOtherRetirementIncome * 12,
      rules: de2026Rules,
      inflationRate: assumptions.inflationRate,
    })
    downloadCsv('rentenwiki-export.csv', csv)
  }

  const { annualMin: bavMinAnnual, monthlyMin: bavMinMonthly } = computeBavMinimumEntitlement(de2026Rules)

  // In combine mode the toolbar must read from and write to the workspace
  // baseline assumptions so that scenario/MC changes propagate to
  // `useCombineSimulation` (which reads `workspace.baseline.assumptions`).
  // The singleton `assumptions` / `setAssumptions` must NOT be used here —
  // those drive the compare-mode simulation only.  (#25)
  //
  // `ScenarioToolbar` uses a narrow `ToolbarAssumptions` interface
  // (returnScenarios + monteCarlo only) so it is structurally compatible with
  // both `ScenarioAssumptions` (compare) and `WorkspaceAssumptionsV2` (combine).
  // Each branch wraps the state setter with a merge so only the two touched
  // fields are updated while all other assumption fields are preserved.
  const toolbar = isCombineMode ? (
    <ScenarioToolbar
      assumptions={portfolioState.workspace.baseline.assumptions}
      onAssumptionsChange={(updater) => {
        const current = portfolioState.workspace.baseline.assumptions
        portfolioState.patchBaseline({
          assumptions: { ...current, ...updater(current) },
        })
      }}
      selectedScenarioId={combineEffectiveScenarioId}
      onSelectScenario={ui.setSelectedScenarioId}
    />
  ) : (
    <ScenarioToolbar
      assumptions={assumptions}
      onAssumptionsChange={(updater) => {
        setAssumptions((current) => ({ ...current, ...updater(current) }))
      }}
      selectedScenarioId={result.effectiveScenarioId}
      onSelectScenario={ui.setSelectedScenarioId}
    />
  )

  // In combine mode, pick the selected scenario (or 'basis' as fallback) from
  // the combined simulation bundle to drive the income summary panel and the
  // Lücke-schließen recommender. Using the selected scenario ensures the
  // modal result step reacts when the user switches the scenario picker (#08).
  // `combineEffectiveScenarioId` is already resolved against workspace
  // assumptions so custom scenarios are visible here too (#25 round 2).
  const combineSelectedScenarioId = combineSimulation.combinedByScenarioId[combineEffectiveScenarioId]
    ? combineEffectiveScenarioId
    : (portfolioState.workspace.baseline.assumptions.returnScenarios.find((s) => s.id === 'basis')?.id ??
       portfolioState.workspace.baseline.assumptions.returnScenarios[0]?.id ??
       'basis')
  const combineBasisScenarioId = combineSelectedScenarioId
  const combineBasisResult = combineSimulation.combinedByScenarioId[combineBasisScenarioId]
  const combineBasisLabel =
    portfolioState.workspace.baseline.assumptions.returnScenarios.find(
      (s) => s.id === combineBasisScenarioId,
    )?.label ?? 'Basis'

  // ---------------------------------------------------------------------------
  // Plan readiness + summary (simplification phase 2D wiring).
  //
  // `selectResultReadiness` decides whether the household total may be shown
  // at all; `householdTotalBlockedLabels` turns a blocking verdict into the
  // German labels the CSV/PDF print instead of a number. Passing them into the
  // export options is what *arms* the suppression delivered in Phase 1 — until
  // this call site existed, exports behaved exactly as before.
  // ---------------------------------------------------------------------------
  const planSummary = useMemo(
    () =>
      selectPlanSummary(planWorkspace, combineSimulation, combineBasisScenarioId, {
        simulationError: combineSimulation.error,
        rules: de2026Rules,
      }),
    [planWorkspace, combineSimulation, combineBasisScenarioId],
  )
  // QA-10: what the plan pays without the contracts that still lack data.
  // Only computed while the household total is blocked.
  const partialPlanSummary = useMemo(
    () => planSummary.readiness.canShowHouseholdTotal ? null
      : selectPartialPlanSummary(planWorkspace, combineSimulation, combineBasisScenarioId, {
        simulationError: combineSimulation.error,
        rules: de2026Rules,
      }),
    [planSummary, planWorkspace, combineSimulation, combineBasisScenarioId],
  )
  const householdTotalBlocked = useMemo(() => {
    if (readiness.canShowHouseholdTotal) return undefined
    return { reasonLabels: householdTotalBlockedLabels(readiness) }
  }, [readiness])

  // One-level undo, surfaced on the plan. `portfolioState.lastUndo` is a
  // module-level handle, so a contract removed on `/vertrag/:id/bearbeiten`
  // still offers "Rückgängig" here after the redirect back to `/`. Consuming
  // or superseding it clears the handle in `portfolioState`, so the banner
  // disappears on its own.
  const { lastUndo, undo: undoWorkspace } = portfolioState
  const planNotification = useMemo<PlanNotification | undefined>(() => {
    if (!lastUndo) return undefined
    return {
      id: lastUndo.id,
      message: undoNoticeText(lastUndo),
      onUndo: () => withViewTransition(() => undoWorkspace(lastUndo)),
      contract: lastUndo.contract && {
        kind: lastUndo.contract.kind,
        instanceId: lastUndo.contract.instanceId,
        totalsBefore: totalsBeforeChange(lastUndo, combineBasisScenarioId, de2026Rules),
      },
    }
  }, [lastUndo, undoWorkspace, combineBasisScenarioId])

  function openWizard(section: WizardSection): void {
    setWizardSection(section)
    setShowInventoryWizard(true)
  }
  const handleEditProfile = () => openWizard('profile')
  const handleEditPension = () => openWizard('pension')

  // Combine-mode CSV. Built here rather than through `useDerivedViews` so the
  // blocked-total labels can ride along — `CombineExportBundle` has no slot for
  // them and widening it would touch a file this phase does not own.
  function handleExportCsvCombine(): void {
    if (!combineExportBundle) return
    const csv = buildCombinePortfolioCsv({
      ...combineExportBundle,
      rules: de2026Rules,
      profile: combineProfile,
      inflationRate:
        combineExportBundle.inflationRate ??
        portfolioState.workspace.baseline.assumptions.inflationRate,
      householdTotalBlocked,
    })
    downloadCsv('rentenwiki-export.csv', csv)
  }
  // PR 9: compare-mode no longer renders a BreakEvenChart inline — the
  // lifecycle chart now lives on `/kapital` (PR 8), driven from its own
  // GRV-contribution timeline. The legacy `compareGrvContributionTimeline`
  // memo is therefore dropped.

  // Workspace-tabs collapse (this PR): the page body renders as a single
  // linear surface — the Vergleich/Mein-Plan headline view followed by the
  // Details & Export section. Inputs (compare) and the per-contract sidebar
  // (combine) moved to `/eingaben` § 5; the old `angebot` tab + workspace
  // tab strip are gone, along with the per-tab scroll-on-change effect
  // (chrome nav's `navigate()` already scrolls).

  // Parts of the plan's "Erweitert" section that need the host's state.
  const planAssumptions = portfolioState.baseline.assumptions
  const patchPlanAssumption = (patch: { inflationRate: number } | { retirementEndAge: number }) =>
    portfolioState.patchBaseline({
      assumptions: {
        ...planAssumptions, ...patch,
        inputStatus: { ...planAssumptions.inputStatus, [`assumptions.${Object.keys(patch)[0]}`]: 'entered' },
      },
    })
  const assumptionControls = isCombineMode ? (
    <>
      {toolbar}
      <div className="plan-advanced__fields">
        <LiveNumberField label="Inflation pro Jahr (%)" value={planAssumptions.inflationRate * 100} min={0} max={10} step={0.1} sliderMax={5}
          onChange={(value) => patchPlanAssumption({ inflationRate: value / 100 })} />
        <LiveNumberField label="Kapital reicht bis Alter" value={planAssumptions.retirementEndAge}
          min={portfolioState.baseline.profile.retirementAge + 1} max={110} sliderMin={80} sliderMax={100}
          hint="So lange läuft ein Auszahlplan, zum Beispiel beim ETF-Depot."
          onChange={(value) => patchPlanAssumption({ retirementEndAge: Math.floor(value) })} />
      </div>
      <AssumptionsPanel
        show={ui.showAssumptions}
        onToggle={() => ui.setShowAssumptions((v) => !v)}
        rules={de2026Rules}
        bavMinAnnual={bavMinAnnual}
        bavMinMonthly={bavMinMonthly}
      />
      <details className="disclosure-section">
        <summary><span className="disclosure-toggle">Was das Modell vereinfacht</span></summary>
        <CalculationWarnings />
      </details>
    </>
  ) : null
  const missingForAdvice = salaryUnknown ? 'Jahreseinkommen' : 'Alter'
  const recommendation = combineBasisResult ? (
    <div className="plan-actions" role="group" aria-label="Wo geht mein nächster Euro hin?"
      data-testid={salaryUnknown ? 'recommender-salary-unknown' : ageUnknown ? 'recommender-age-unknown' : undefined}>
      <p><strong>Wo geht mein nächster Euro hin?</strong>
        {recommenderWithheld && <> Dafür brauchen wir dein {missingForAdvice}. Ohne es wären {salaryUnknown ? 'Förderung' : 'Sparzeit'} und Rentenwirkung nur geraten.</>}</p>
      <button type="button" className="plan-button"
        onClick={recommenderWithheld ? handleEditProfile : () => setShowLueckeModal(true)}>
        {recommenderWithheld ? `${missingForAdvice} ergänzen` : 'Beiträge anpassen'}
      </button>
    </div>
  ) : null

  const planDetails = isCombineMode ? (
    <div id="details" {...detailsSectionProps}>
      {!readiness.canShowHouseholdTotal && (
        <p>Solange Angaben fehlen, bleiben die Netto-Renten und die Gesamtsumme offen; die übrigen Werte rechnen vorläufig mit Modellwerten.</p>
      )}
      <CombineDetailView
        workspace={portfolioState.workspace}
        perInstance={combineSimulation.perInstance}
        selectedScenarioId={combineBasisScenarioId}
        selectedScenarioLabel={combineBasisLabel}
        combinedForScenario={combineBasisResult}
        householdTotalBlocked={householdTotalBlocked !== undefined}
        onExportCsv={handleExportCsvCombine}
        onPrint={() => window.print()}
      />
    </div>
  ) : null

  const vergleichView = (
    <section
      className="workspace-view workspace-view--vergleich"
      {...vergleichSectionProps}
    >
      {isCombineMode && (
        <div className="mein-plan-host">
          <MeinPlanPage
            workspace={planWorkspace}
            summary={planSummary}
            partialSummary={partialPlanSummary ?? undefined}
            bundle={combineSimulation}
            scenarioId={combineBasisScenarioId}
            rules={de2026Rules}
            navigate={navigate}
            moneyBasis={ui.moneyBasis}
            onMoneyBasisChange={ui.setMoneyBasis}
            planNotStarted={planNotStarted}
            quickStartInitial={quickStartInitial}
            onQuickStart={(answers) => startPlan(answers)}
            notification={planNotification}
            topicIntent={topicIntent}
            suggestedProduct={suggestedProduct}
            onEditDrafts={editPlan}
            onSetTarget={(value) => portfolioState.patchBaseline({
              profile: { ...portfolioState.baseline.profile, desiredNetMonthlyPension: value },
            })}
            onAddContract={addContract}
            onChangeContract={changeContract}
            onRemoveContract={removeContract}
            onEstimateContracts={estimateContracts}
            onEditProfile={handleEditProfile}
            onEditPension={handleEditPension}
            assumptionControls={assumptionControls}
            recommendation={recommendation}
            onReviewOffer={(instanceId) => {
              const offer = buildOfferActivationWhatIf(portfolioState.workspace, instanceId)
              if (!offer) return
              if (!portfolioState.workspace.whatIfs.some(saved => saved.id === offer.id)) {
                portfolioState.addWhatIf(offer, { preserveUndo: true })
              }
              navigate(ROUTES.alternativen, `?id=${encodeURIComponent(offer.id)}`)
            }}
            details={planDetails}
          />

          {showLueckeModal && combineBasisResult && !recommenderWithheld && (
            <LueckeSchliessenModal
              workspace={portfolioState.workspace}
              baselineCombined={combineBasisResult}
              baselinePerInstance={combineSimulation.perInstance}
              portfolioFunding={combineSimulation.portfolioFunding}
              grvGrossMonthlyPension={combineSimulation.statutoryPension.grossMonthlyPension}
              selectedScenarioId={combineSelectedScenarioId}
              onClose={() => setShowLueckeModal(false)}
              onSaveAsPlan={(candidate) => {
                const whatIf = buildWhatIfFromCandidate(portfolioState.baseline, candidate)
                portfolioState.addWhatIf(whatIf)
                return whatIf.id
              }}
              onOpenSaved={(id) => {
                setShowLueckeModal(false)
                navigate(ROUTES.alternativen, `?id=${encodeURIComponent(id)}`)
              }}
            />
          )}
        </div>
      )}

      {/* Compare-mode surface (Group G issue 11): the new Sober D
          `VergleichPage` renders a single linear surface — rendite strip,
          neutral 6-product comparison table, pro/contra grid. Replaces the
          legacy pane switcher + per-pane chart components (PR 9).
          PR 10 threads `navigate` so the "Wohin geht das Geld →" drill-in
          link uses SPA navigation to `/vergleich/details`. */}
      {!isCombineMode && (
        <VergleichPage
          moneyBasis={ui.moneyBasis}
          onMoneyBasisChange={ui.setMoneyBasis}
          profile={profile}
          assumptions={assumptions}
          result={result}
          allProductsSimulation={compareAllProductsSimulation ?? undefined}
          onAssumptionsChange={(updater) =>
            setAssumptions((current) => ({ ...current, ...updater(current) }))
          }
          selectedScenarioId={result.effectiveScenarioId}
          onSelectScenario={ui.setSelectedScenarioId}
          navigate={navigate}
          onPrint={() => window.print()}
          onExportCsv={handleExportCsvAllProducts}
          onCopyLink={handleCopyLink}
          linkCopied={linkCopied}
        />
      )}
    </section>
  )

  // The InventoryWizard is `position: fixed` so rendering it as a sibling of
  // <main> is fine — it covers the dashboard whenever showInventoryWizard is
  // true (whether triggered by a landing-CTA pendingChoice or by a returning
  // user opening it via the sidebar in the future).
  // The two answers from the homepage become the plan right after mounting.
  // Until then this page would ask for them again.
  if (planNotStarted && pendingChoice?.kind === 'combine' && pendingChoice.quickStart) return <PageSkeleton />

  return (
    <>
      {showInventoryWizard && (
        <InventoryWizard
          scenario={planNotStarted ? freshOnboardingScenario : portfolioState.baseline}
          section={wizardSection}
          // A plan whose pension is still open gets the same questions as a
          // new one, so no model default can pass for an answer.
          mode={planNotStarted || (wizardSection === 'pension' && pensionSkipped) ? 'onboarding' : 'edit'}
          onComplete={(scenario) => {
            commitPlanScenario(scenario)
            setShowInventoryWizard(false)
            window.scrollTo?.(0, 0)
          }}
          onDismiss={() => setShowInventoryWizard(false)}
        />
      )}
      {/*
        R3.1 (Batch 1) introduced an inline Sober D meta strip (mode-aware
        kicker + title + optional Mein-Plan badge). The strip was removed
        in a later iteration because both surfaces below — `VergleichPage`
        (compare) and `MeinPlanPage` (combine) — now render their own
        kicker + H1 inside the Sober D shell, so the chrome heading became
        a duplicate "two-headers" pattern. The outer `AppShell` from
        `App.tsx` still carries the brand chrome (PR 1); PrintReport
        remains a sibling of the body so the printable A4 report stays available regardless of route.
      */}
      {portfolioState.storageError && (
        <ErrorStatePanel
          tone="error"
          message="Speichern nicht möglich. Deine Änderungen sind noch nicht dauerhaft gesichert."
          className="rw-error-state--banner"
        />
      )}

      {invalidLink && (
        <ErrorStatePanel
          tone="error"
          message="Dieser Link ist ungültig oder abgelaufen. Es werden stattdessen die gespeicherten oder Standard-Eingaben angezeigt."
          onDismiss={dismissInvalidLink}
          className="rw-error-state--banner"
        />
      )}

      <section className="rw-dashboard-body">
        {vergleichView}
      </section>

      <PrintReport
        profile={profile}
        assumptions={assumptions}
        simulation={simulation}
        compareAllProductsSimulation={compareAllProductsSimulation ?? undefined}
        combineMode={isCombineMode}
        portfolio={combineExportBundle}
        combineProfile={isCombineMode ? portfolioState.workspace.baseline.profile : undefined}
        combineGrv={isCombineMode ? combineSimulation.statutoryPension : undefined}
        combineReturnScenarios={
          isCombineMode
            ? portfolioState.workspace.baseline.assumptions.returnScenarios
            : undefined
        }
        combineWorkspace={isCombineMode ? portfolioState.workspace : undefined}
        combineSensitivityRows={printSensitivityRows}
        combineHouseholdTotalBlocked={isCombineMode ? householdTotalBlocked : undefined}
        selectedScenarioId={!isCombineMode ? result.effectiveScenarioId : undefined}
      />

    </>
  )
}

export default Calculator
