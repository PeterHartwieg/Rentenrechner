# RentenWiki — Architecture Map

First-read map for agents and contributors. Compact by design: it links out
rather than duplicating.

- For developer commands and product guardrails: `AGENTS.md` (imported by `CLAUDE.md`).
- For deeper domain-area maps: `docs/context/{products,rules-and-tax,ui}.md`.
- For binding migration / schema designs: `docs/portfolio-schema-design.md`,
  `docs/golden-coverage-audit.md`.
- ADRs (when they exist) live under `docs/adr/`.

## Project at a glance

German retirement calculator (publicly: **RentenWiki.de**, internal codename
`Rentenrechner`). Compares ETF, bAV, private insurance, Basisrente,
Altersvorsorgedepot (AVD), and Riester against the GRV statutory baseline,
using BMF-/DRV-/GKV-published 2027 statutory values.

- **Stack:** React + TypeScript + Vite. Calculator is frontend-only — no auth,
  no telemetry. State is localStorage + share-URLs. The QA feedback Worker
  (`qa.rentenwiki.de`) is the first sanctioned backend exception (ADR-0001,
  opt-in, QA mode only).
- **License posture:** PolyForm Noncommercial 1.0.0 source-available, with a
  paid commercial license for brokers/advisors/employers.
- **Output:** illustrations, never advice. The session-only disclaimer banner
  is a publication-blocking compliance contract.

See `AGENTS.md` → "Compliance & Product Guardrails" for the binding policy.

## Domain glossary

These terms have specific meanings in this codebase. Use them as-is when
naming code, tests, issues, and ADRs.

| Term | Meaning |
|------|---------|
| **Compare mode** | Singleton path: one `ScenarioAssumptions` × one set of products. Simulated by `simulateRetirementComparison` (`src/engine/simulate.ts`). Saved under `STORAGE_KEY_V1`. |
| **Combine mode** | Workspace path: per-product **instance arrays** (multiple bAV / ETF / insurance / etc. contracts) combined into one household-level result. Simulated by `simulatePortfolio` (`portfolioAdapter.ts` → `portfolioCombine.ts`). Saved under `STORAGE_KEY_V2`. |
| **Workspace** | The combine-mode container: profile, partner, baseline scenario, what-if scenarios, per-product instance arrays, transfer events. Type: `Workspace` in `src/domain/workspace.ts`. SchemaVersion 2. |
| **Baseline scenario** | The user's current-state scenario inside a workspace. Always exactly one per workspace. Identified by `assumptions.activeScenarioId === 'baseline'`. |
| **What-if scenario** | A mutation of the baseline (different contributions, transfer events, paid-up flips). Uses scenario IDs prefixed `whatif-…` from `newScenarioId()` in `workspaceIdentity.ts`. |
| **Product instance** | One concrete contract (e.g. one bAV at employer X, one specific Riester contract). Has its own `instanceId` (`${productId}-${random8}`). Lives in `workspace.assumptions.{bav,etf,insurance,basisrente,altersvorsorgedepot,riester}` arrays. Per-instance simulation is driven by projecting the instance into a singleton-shaped `ScenarioAssumptions` (see Projection below). |
| **Singleton view** | Compare-mode-shaped projection of a workspace. `singletonViewOfWorkspace()` in `portfolioProjection.ts` returns one ScenarioAssumptions for share-URL ingest, legacy compare paths, and Monte Carlo. |
| **Transfer event** | A scheduled cash/capital transition between instances or out of an instance: `certified` (tax-free Direktübertragung) or `surrender_reinvest` (surrender with haircut, proceeds reinvested). Type: `TransferEvent` in `src/domain/instances.ts`. Note: `partial_transfer` is not yet in the schema (planned future work); `paid_up` is an instance **status** flag (see `InstanceCommon.status`), not a transfer event type. Collected by `collectTransferEvents` in `portfolioTransfer.ts`. Storage backfill uses the same `transferEventKey` shape from `storage.ts`. |
| **Capital policy** | Per-instance contract for how transfer events are realised at simulation time (initial capital injections, paid-up runtime overrides, surrender tax). Built by `buildInstanceCapitalPolicy` in `portfolioTransfer.ts`. |
| **Transfer settlement** | Invariant: each transfer event is settled once per return scenario against the capital its source holds at the event's year start (`settleTransferEvents` in `portfolioTransfer.ts`, driven by `simulatePortfolio`). The settled gross drives both the source withdrawal and the target credit (a surrender haircut and surrender tax reduce only the credit, after settlement), so a transfer can never increase household capital. Settlement is chronological: when some order funds every transfer of a year in full, that year is settled in full as planned (within the call-wide exact-search budget, `FULL_ORDER_SEARCH_*` in `portfolioTransfer.ts`; once spent, the heuristic search may miss such an order), even if it leaves less capital for a later year's request. Only a year with an unavoidable shortfall picks among orders by the smallest total shortfall over the remaining timeline. A shortfall is reported on `ProductResult.transferSettlements` and as the `transfer-shortfall` readiness assumption. |
| **Paid-up (beitragsfrei)** | Phase-2 contract state: contributions stop, capital continues to grow under (usually elevated) paid-up fees. Per-product paid-up funding helpers live in `portfolioFunding.ts`. |
| **Evidence state** | Per-instance per-field confidence flag: `'user_confirmed' \| 'model_estimate' \| 'statement'`. Domain type in `src/domain/instances.ts`. Display mapping via `evidenceStateToProvKind` in `src/features/results/provenanceHelpers.ts`. |
| **Provenance kind** | Display-layer confidence label (`'user' \| 'confirmed' \| 'model' \| 'default'`) used by `ProvLabel` / `FieldWithProv` in `src/features/results/provenance.tsx`. |
| **Input status** | Per-field answer state independent of evidence: `'unknown' \| 'assumed' \| 'entered' \| 'document'` (`src/domain/inputStatus.ts`). Carried in an `InputStatusMap` on instances, workspace assumptions and scenario assumptions. Absent means `assumed`; `unknown` means the user explicitly said so and **never** writes a value (a typed `0` is an entered zero). |
| **Readiness** | Whether a result may be shown, and why not: `'available' \| 'estimated' \| 'incomplete' \| 'error'` plus blocking reasons with route targets (`selectResultReadiness` in `src/app/resultReadiness.ts`). A blocked household total is suppressed everywhere — UI, CSV and PDF — never approximated. |
| **Plan summary** | One scoped household result for the plan surface: total on both money bases, per-source rows with duration descriptors, the target gap and the readiness verdict. Built by `selectPlanSummary` in `src/app/planSummary.ts`. |
| **Alternative** | User-facing name for a what-if on the plan surface (`/alternativen`). **Apply** writes the what-if's diff onto the current baseline (`applyWhatIf`, refused when stale or shape-drifted); **undo** restores the whole workspace from the handle the mutation returned. |
| **Undo handle** | `WorkspaceUndo` — a whole-workspace snapshot plus a German label, returned by every recording mutation. One level, in memory, module-level (so it survives a route change), never persisted; superseded by the next mutation and cleared once consumed. |
| **Recommendation atom** | Smallest unit of recommender output: `{ id, priority, context }`. Pure rules in `src/app/recommendations.ts`; German copy templates in `src/content/recommendationCopy.ts`. |
| **Combine context** | Statutory pension + tax + KV/PV routing decisions shared by combine simulation and the recommender. Built by `buildCombineContext` in `src/engine/combineContext.ts`. |
| **Funding headroom** | Authoritative combine-mode snapshot of requested, accepted, and remaining statutory funding budgets. Built with per-instance funding by `buildPortfolioFunding`; simulation, recommendation atoms, candidate sizing, and contract warnings consume the same snapshot. |
| **Schicht 1 / 2 / 3** | The German three-pillar retirement layering: Schicht 1 = Basisrente / GRV, Schicht 2 = Riester / AVD / bAV, Schicht 3 = ETF / private insurance. |

## Module ownership map

Where to look for what. Each row points to the module that **owns** the
behaviour; tests live next to the module unless noted.

### Engine — math primitives (unchanged by the architecture-readability refactor)

| Concern | Module |
|---------|--------|
| Income / capital-gains tax | `src/engine/tax.ts` |
| Salary, BMF PAP Vorsorgepauschale, bAV two-pass funding | `src/engine/salary.ts` |
| Retirement-phase tax (cohort tables, Versorgungsfreibetrag, Ehegattensplitting) | `src/engine/retirementTax.ts` |
| Monthly retirement net-payout cascade (bAV/pAV/AVD/Riester/Basisrente) | `src/engine/retirementPayout.ts` |
| Private-insurance monthly income classification (effective tax mode + taxable annual; shared by compare and combine) | `src/engine/insurancePayout.ts` (`classifyInsuranceMonthlyIncome`) |
| Accumulation, fee drag, ETF Vorabpauschale | `src/engine/accumulation.ts` |
| Salary-phase §10 Sonderausgaben tax-delta primitives | `src/engine/salaryPhaseFunding.ts` |
| Monte Carlo return paths | `src/engine/marketReturns.ts`, `src/engine/monteCarlo.ts` |
| Per-product simulators / validators | `src/engine/products/<product>.ts` |
| Single source of truth for product identity | `src/engine/productRegistry.ts` |

### Engine — orchestration

| Concern | Module |
|---------|--------|
| Compare-mode top-level | `src/engine/simulate.ts` (`simulateRetirementComparison`) |
| Pre-scenario funding context (bAV, Basisrente, AVD, Riester) | `src/engine/simulationContext.ts` (`buildContext`; plus `EtfCalculationContext` — the first narrow per-product context, ADR-0003) |
| Combine-mode top-level | `src/engine/portfolioCombine.ts` (`combinePortfolio`) |
| Combine-mode adapter (per-instance projection + simulation orchestration) | `src/engine/portfolioAdapter.ts` (thin) |

### Combine-mode submodules — the architecture-readability split

The portfolio adapter was split into focused modules. The adapter itself is
now thin orchestration; each concern below has its own home with co-located
tests.

| Concern | Module |
|---------|--------|
| Instance → singleton-shaped `ScenarioAssumptions` projection, neutralised defaults, `singletonViewOfWorkspace` | `src/engine/portfolioProjection.ts` |
| Transfer event collection, calendar-year ↔ contract-year, `buildInstanceCapitalPolicy`, surrender-tax | `src/engine/portfolioTransfer.ts` |
| Cross-instance funding apportionment (bAV §3 Nr. 63, Basisrente §10 Abs. 3, Riester €2 100 old law; AVD + switched Riester one new-law entitlement per saver, own-payment ceiling per contract) | `src/engine/portfolioFunding.ts`, `src/engine/avdSaverFunding.ts` |
| §20 Abs. 9 EStG Sparerpauschbetrag allocation across multiple ETF instances | `src/engine/portfolioAllowance.ts` |
| Statutory pension + KV/PV + retirement health routing for combine and recommender | `src/engine/combineContext.ts` |

### App layer

| Concern | Module |
|---------|--------|
| Workspace IDs + pure workspace mutations (no React, breaks the app↔inventory cycle) | `src/app/workspaceIdentity.ts` |
| Workspace state hook (combine mode) | `src/app/portfolioState.ts`, `src/app/useWorkspace.ts` |
| Compare-mode state hook | `src/app/useCalculatorState.ts` |
| Mode-aware state hook for `/eingaben` (Deine Angaben) | `src/app/useAngabenState.ts` |
| Simulation hook (compare + Monte Carlo + tax-mode derivation) | `src/app/useSimulationResult.ts` |
| Workspace UI toggles (no simulation deps) | `src/app/useWorkspaceUiState.ts` |
| Derived chart/table/CSV/share-link views | `src/app/useDerivedViews.ts`, `src/app/simulationSelectors.ts` |
| Combine simulation hook | `src/app/useCombineSimulation.ts` |
| Recommender orchestrator (candidate selection, ranking, what-if materialisation) | `src/app/recommender.ts` |
| Per-product candidate generation (registry pattern) | `src/app/recommenderCandidates/` |
| Recommendation rules (pure, atoms in/out) | `src/app/recommendations.ts` |
| Input-status metadata (types + sanitisers, React-free) | `src/domain/inputStatus.ts` |
| Result readiness (status, blocking reasons, export suppression labels) | `src/app/resultReadiness.ts` |
| Plan summary (household total, source rows, durations, target gap) | `src/app/planSummary.ts` |
| Explicit compare seeding from a saved plan (`/vergleich` only) | `src/app/compareSeed.ts` |
| What-if preview construction + labels (pure) | `src/app/whatIfPreview.ts` |
| Routing (tagged-union `Route` + `ROUTES` constructors + `pathToRoute` / `routeToPath` translators; dynamic segments for `/vertrag/:instanceId` and `/vertrag/:instanceId/bearbeiten`, plus `/vergleich`, `/vorsorge/neu`, `/alternativen`) | `src/app/useRoute.ts` |

### Content (no React)

| Concern | Module |
|---------|--------|
| German copy templates for recommendation atoms | `src/content/recommendationCopy.ts` |
| Glossary, product-focus copy, guided-setup paths | `src/content/{terms,productFocus,triggers}.ts` |

### Features (UI)

| Concern | Module |
|---------|--------|
| Inventory wizard, sidebar, instance cards | `src/features/inventory/{InventoryWizard,CombineDashboardSidebar,InstanceCard}.tsx` |
| Inventory product registry (defaults, drafts, draft→instance, labels) | `src/features/inventory/inventoryProductRegistry.ts` |
| Shared inventory field components (`InvField`, …) | `src/features/inventory/fields.tsx` |
| Inventory field non-component helpers (`toNumber`, option tables) | `src/features/inventory/fieldHelpers.ts` |
| Compare-mode inputs + per-product UI dispatch | `src/features/inputs/productUiRegistry.tsx`, `src/features/inputs/sections/` |
| Provenance primitives (`ProvLabel`, `FieldWithProv`) | `src/features/results/provenance.tsx` |
| Evidence ↔ provenance + export-label mapping | `src/features/results/provenanceHelpers.ts` |
| Legal pages (Impressum, Datenschutz, footer) | `src/features/legal/` |
| "Dein Ergebnis" — the combine-mode result page: figures, income chart, contract cards and answers on one page, all live; everything secondary in one "Erweitert" section | `src/features/mein-plan/MeinPlanPage.tsx`, with `PlanResults`, `IncomeByAgeChart`, `CapitalChart`, `VorsorgePanel`, `ContractCard`, `PlanNav`, `ProfilePanel`, `PlanAdvanced`; host wiring in `src/Calculator.tsx` |
| Assumed values of a new contract: a likely contribution per product type and an estimated tax history for a balance. Input values with status `assumed`, never `entered`; the first edit replaces them | `src/app/assumedDefaults.ts` |
| Income by age in retirement (one aggregate run per year over the sources that still pay; ETF amounts from `etfPayoutRows`) | `src/app/incomeByAge.ts` |
| Net income today and the suggested Wunschrente (never stored) | `src/app/planTarget.ts` |
| Quick start (plan from age + income) and one-click contract, both through the shared drafts and validators | `src/app/quickStart.ts` (answers, light), `src/app/quickPlan.ts` (plan), form `src/features/inventory/QuickStartForm.tsx` |
| Independent comparison journey at `/vergleich` (setup + result, compare-mode singleton only, own `PrintReport` mirror) | `src/features/vergleich/VergleichJourneyPage.tsx`, `VergleichJourneyView.tsx`, `VergleichResultCard.tsx` |
| Adding a contract: on the result page (`#vorsorge`, `?produkt=<id>` highlights a type); `/vorsorge/neu` redirects there | `src/features/mein-plan/VorsorgePanel.tsx`, copy in `src/content/vorsorgeTypes.ts` |
| Contract editor for an existing instance (`/vertrag/:id/bearbeiten`) | `src/features/vertrag-detail/{VertragBearbeitenPage,ContractEditorHost,ContractEditor,ContractEditorField}.tsx`, labels + hints in `contractFieldCopy.ts` |
| Effect of the last contract change on the result (before → after) | `src/app/planChange.ts` |
| Contract draft model + hook (spec-driven fields, unknown handling, draft→instance patch) | `src/features/inventory/{contractDraft.ts,useContractDraft.ts}` |
| One-screen onboarding / profile + pension editing (`scenario`, `mode`, `section`) | `src/features/inventory/{InventoryWizard,onboardingDraft,useOnboardingDraft}.tsx` |
| Alternatives (what-if before/after, apply, rebase, remove, undo) | `src/features/alternativen/{AlternativenPage,useAlternativenFlow}.ts(x)` |
| Numeric input with an explicit "Weiß ich nicht" (unknown ≠ 0) | `src/ui/UnknownNumberField.tsx` |
| Sensitivity-row perturbation selectors (Rendite konservativ / Renteneintritt 70 / Inflation 3 % / ETF-Beitrag +100 €) — pure, framework-agnostic, re-run `runCombineSimulation` over a cloned workspace | `src/features/mein-plan/sensitivitySelectors.ts` |
| Policy-default constants for the sensitivity rows (target scenario id, age cap, inflation rate, ETF-bump amount) | `src/features/mein-plan/sensitivityConfig.ts` |
| Per-contract Vertrag-Detail Sober D surface (header + KPI strip + § 1 "Was wäre, wenn …" scenarios + § 2 "Wie wir das berechnen" provenance + right-rail Vertragsdaten metadata aside; mounted via the dynamic `/vertrag/:instanceId` route, drill-in from Mein Plan § 1 instance rows) | `src/features/vertrag-detail/VertragDetailPage.tsx`, plus co-located `VertragKpiStrip.tsx`, `VertragScenarioTable.tsx`, `VertragProvenanceList.tsx`, `VertragMetadataAside.tsx` |
| Per-contract decision atoms (weiterführen / beitragsfrei / beitrag-erhöhen / beitrag-senken / kündigen / übertragen) consumed by the Vertrag-Detail scenario table and `applyContractDecision` mutation pipeline | `src/app/contractDecisions.ts` |
| Kapital & Auszahlungen Sober D surface (kicker + H1 + page-level filter chips + full-width lifecycle chart + § 1 Wendepunkte table; mounted on the static `/kapital` route, drill-in from Mein Plan headline aside; dual-source — renders for both compare and combine modes) | `src/features/kapital/KapitalPage.tsx`, plus co-located `KapitalFilterChips.tsx`, `KapitalWendepunkteTable.tsx`, `kapitalFilters.ts`, `wendepunkte.ts` |
| Wohin geht das Geld Sober D surface (kicker + H1 + per-product card grid: § 1 Ansparphase / § 2 Mit `{retirementAge}` / § 3 Im Alter; mounted on the static `/vergleich/details` route, compare-mode drill-in from VergleichPage; combine-mode renders an EmptyState pointing to Mein Plan) | `src/features/vergleich-detail/VergleichDetailPage.tsx`, plus co-located `VergleichDetailCard.tsx`, `VergleichDetailCardSection.tsx`, `vergleichDetailRows.ts`, `vergleichDetailAvailability.ts`; content registry `src/content/productAvailabilityCopy.ts` |
| Viewport-aware chart-density tokens (axis-label visibility, axis width, margins, callout font sizes) consumed by `BreakEvenChart` (and intended for `FeeDragChart` / `MonteCarloPanel` migration) | `src/ui/charts/useChartDensity.ts` |
| Printable A4 report (compare-mode + combine-mode branches; disclaimer first child of `#print-report`, header, profile + GRV, scenario table, product table, Wohin geht das Geld, Methode & Quellen pointer, Hinweise und Grenzen, footer; combine-mode adds Zusammensetzung, Wendepunkte je Vertrag, Vertrag im Detail per-contract blocks). Reuses pure helpers from `vergleichDetailRows.ts`, `wendepunkte.ts`, `breakEvenSeries.ts` so the print and web report identical figures | `src/features/results/PrintReport.tsx` + `PrintReport.css`; row builders `src/features/results/printReportRows.ts` |

### Storage

`src/storage.ts` is the **only** load/save module. It is split into clear
sections:

- v1 / v2 storage keys + version constants
- `mergeDeep` + `applyPreMergeMigrations`
- `migrateAndValidateState` (shared by compare-mode load and the scenario library)
- v2 workspace load path (production runs `validateWorkspace` after migration)
- `transferEventKey` (exported so `portfolioTransfer.ts` can dedupe consistently)
- compare-mode save / load
- workspace save / load

Migration posture: malformed v2 workspaces fall back to defaults locally;
malformed share-URL ingest produces a null result so the caller can surface
an "invalid link" state. Scenario-library entries that fail validation are
dropped silently on load.

## Cross-cutting invariants

These are the rules that survive multiple refactors. Violating any of them
should be flagged in review.

- **Engine is React-free.** `src/engine/**` must not import React, DOM APIs,
  or files under `src/features/**`. UI counterparts to engine registries (e.g.
  `productUiRegistry.tsx`, `inventoryProductRegistry.ts`) live in `src/features/**`.
- **Statutory rounding only where the law requires it.** UI rounding happens at
  the display boundary (`<NumberField>`, `formatCurrency`, `formatPercent`).
  See `AGENTS.md` → "Core Calculation & Architecture Invariants" and
  `docs/engineering-reference.md`.
- **Disclaimer is session-only.** `DisclaimerBanner` uses `sessionStorage`,
  never `localStorage`. Regressing this is publication-blocking.
- **Public copy uses RentenWiki.de.** `Rentenrechner` is fine in code symbols,
  npm package, internal docs, ADRs, and design notes — never in user-facing
  page titles, marketing copy, OG tags, or share-URL slugs.
- **Fair-comparison invariant** applies to compare-mode only (see
  `AGENTS.md` → "Core Calculation & Architecture Invariants"). In combine mode,
  ETF and insurance honor independent per-instance monthly contributions.
  All six contract types may set optional `InstanceCommon.expectedReturn`
  (decimal ratio, −0.5 to 0.5). `scenarioForInstance` in
  `portfolioProjection.ts` replaces the scenario market return absolutely,
  preserving scenario ids/labels in all three scenarios and the ETF shared
  allowance re-run. Clearing it restores the scenario rate. The AVD safety
  allocation/glidepath still applies to its risky-market return. Singleton
  projections strip the field, leaving comparison and its Monte Carlo on one
  shared return; combine-mode Monte Carlo remains out of scope. Contract
  details, sensitivity captions, PDF and combine CSV disclose these overrides.
- **Combine context is shared.** Recommender and combine simulation both call
  `buildCombineContext`. If you find tax / KV/PV routing being rebuilt
  somewhere else, fold it into `combineContext.ts`.
- **PRODUCT_REGISTRY is the source of truth for engine product identity;
  INVENTORY_PRODUCT_REGISTRY is the source of truth for inventory metadata.**
  Both should be edited locally when adding a product.
- **Oracle goldens.** `simulate.integration.test.ts` and dedicated oracle
  tests pin externally-verified payroll, retirement-tax, and bAV-funding
  outputs. Do not update snapshots without an explicit justified reason.

## Where to start for common tasks

| Task | Start here |
|------|-----------|
| Change a product's calculation | `docs/context/products.md`, then `src/engine/products/<product>.ts` |
| Change tax / social-security rules | `docs/context/rules-and-tax.md` |
| Change UI layout or inputs (compare mode) | `docs/context/ui.md`, `src/features/inputs/productUiRegistry.tsx` |
| Add a product / change inventory metadata | `src/features/inventory/inventoryProductRegistry.ts` (UI side), `src/engine/productRegistry.ts` (engine side) |
| Change combine-mode projection / instance shape | `src/engine/portfolioProjection.ts` |
| Change cross-instance funding caps | `src/engine/portfolioFunding.ts` |
| Change Sparerpauschbetrag allocation across ETFs | `src/engine/portfolioAllowance.ts` |
| Change transfer-event behaviour | `src/engine/portfolioTransfer.ts` (and `transferEventKey` in `storage.ts` for dedupe) |
| Change statutory-pension / KV/PV routing for combine + recommender | `src/engine/combineContext.ts` |
| Change recommendation rules | `src/app/recommendations.ts` |
| Change recommendation copy | `src/content/recommendationCopy.ts` |
| Add a recommender product candidate | `src/app/recommenderCandidates/<product>.ts` + register in `recommenderCandidates/index.ts` |
| Change evidence ↔ confidence display | `src/features/results/provenanceHelpers.ts` |
| Change storage migration / load path | `src/storage.ts` (sections clearly marked) |
| Plan future schema changes | `docs/portfolio-schema-design.md` |
| Audit oracle / integration coverage | `docs/golden-coverage-audit.md` |
| Extend property tests / run the mutation pilot | `docs/property-and-mutation-testing.md` |
| Update annual statutory values | `src/rules/de2027.ts` (active year; swap in `src/rules/index.ts`) |
| Edit Impressum / Datenschutz / footer | `src/features/legal/` |
| Extend the printable A4 report (compare or combine mode) | `src/features/results/PrintReport.tsx`, plus row builders in `src/features/results/printReportRows.ts` |

## Out of scope (do not introduce here)

- Backend / fetch / cookies / telemetry / analytics — see "Compliance &
  Product Guardrails" in `AGENTS.md`.
- Commercial-license enforcement gates (default to free until product reasons
  exist).
- Renaming the npm package, code symbols, or historical "Rentenrechner"
  references in design docs / ADRs / backlog.
- Changes to calculation results, statutory rules, payout math, or rounding
  policy — those are product changes and need their own issue.

### Private health insurance in retirement (#390, #400)

`profile.publicHealthInsurance` is the membership gate for both phases. The
legacy `retirementHealthStatus: 'pkv'` value does not independently switch
membership; a future insurance switch is not modelled. `buildCombineContext`
owns the bAV and statutory KV/PV channels consumed by combine and recommender.
It resolves retirement health status to PKV for private profiles, overriding stale
GKV selections before any freiwillig-GKV channel is built.
`calculatePkvRetirementMonthlyCost` in `grv.ts` owns the private expense:
current KV + PV premiums held constant, less the §106 subsidy on GRV only
(average Zusatzbeitrag, capped at half the KV premium, no PV subsidy).
`projectStatutoryPension.netMonthlyPension` includes that expense and can be
negative when it exceeds the pension. `CombinedResult.statutoryPensionMonthlyNet`
is the income share before this household expense; `pkvRetirementMonthlyCost`
is subtracted once from the total and shown separately in composition and exports.

### Freiwillig GKV in retirement (#484)

`calculateRetirementKvPv` charges freiwillig members the full §240 SGB V rate
on the GRV and nets out the §106 Abs. 1/2 SGB VI Zuschuss (half of
allgemeiner + kassenindividueller Zusatzbeitragssatz on the pension), reported
as `statutoryPensionKvSubsidyMonthly`. Below the BBG the net KV burden on the
GRV therefore equals the KVdR half rate; above it the BBG caps the
contribution, not the subsidy (no §106 Abs. 3 ceiling for GKV members), and
compare and combine mode agree; PV on the GRV is not
subsidised (§59 SGB XI) and every other income source keeps the full §240 rate.
