# Rentenrechner — Developer Guide (Claude Code)

German retirement calculator comparing ETF, bAV, private insurance, Basisrente, Altersvorsorgedepot, and Riester.
Stack: React + TypeScript + Vite. Frontend-only today; small backend planned for upload/OCR features (see "Backend boundary").

> **First-read map: [`CONTEXT.md`](CONTEXT.md)** — domain glossary (compare/combine mode, baseline/what-if, instance, transfer event, evidence state, combine context) and module ownership map for engine, app, content, and features. Read it before this file when you need to find code.

## About this project

**Public, free tool.** Anyone can use the hosted version at no cost. All voluntary contributions, after payment processing fees, go back into developing the project. Payment setup and provider choice are documented in `docs/donation-setup.md`; the verified checkout URL lives in `src/content/support.ts`.

**Source-available, non-commercial license.** Code is published under **PolyForm Noncommercial 1.0.0**. Personal, research, and internal-evaluation use is free. **Insurance brokers, investment advisors, employers, and any other commercial use require a separate paid license** — contact `peter@hartwieg.com`.

**Public brand: `RentenWiki.de`** (long form) / `RentenWiki` (short form, only in tight UI copy). Use this in every user-visible surface: page titles, marketing copy, OG tags, share-URL slugs, PDF/CSV export headers. Filenames stay ASCII (e.g. `rentenwiki-export.csv`).

The internal working name "Rentenrechner" still appears in design docs, ADRs, backlog notes, and code symbols (npm package, identifiers, file paths) — leave those as-is. Don't introduce new "Rentenrechner" references in public-facing copy.

## Critical guardrails

These shape every change. Read before touching UI, exports, or anything user-facing.

1. **Not advice.** This tool produces illustrations, never advice. The disclaimer banner ("keine Steuer-, Rechts-, oder Anlageberatung") must remain visible — users may collapse it per session, never permanently dismiss it. Every PDF/CSV export embeds the disclaimer at the top. The commercial license obligates brokers/advisors to indemnify us for client-facing use.
2. **License posture is product-shaping.** When adding features, ask whether they advantage commercial users in a way that erodes the donation model (bulk-export, white-label, batch scenarios). Such features either gate behind a future commercial-license check, or are explicitly free. Default to free until we have a reason to gate.
3. **No PII collection without a backend story.** Frontend is purely localStorage today. Anything that would phone home (analytics, error tracking, OCR upload) must be GDPR-compliant by design (region, retention, consent) and is a separate backlog item, not a casual addition.

### Agent-authored PR guardrails

These apply to every agent-authored PR that touches engine/combine/export math or ships a polish fix (UI layout, mobile, accessibility, copy).

1. **Wrong-number-fix preflight.** Every PR fixing a wrong-number bug (engine/combine/export tax, payout, or funding math) must name in the PR body: (a) one invariant the fix preserves or restores — cite the `CONTEXT.md` or `CLAUDE.md` invariant by name; (b) one affected user-visible surface (UI metric, CSV column, PDF row); (c) one regression test file created or updated in the same PR.
2. **Paired test assertions.** For combine-mode bugs, the regression test must cover both the compare-mode singleton path (fix must not break it) and a combine-mode multi-instance or transfer case. For export-layer bugs (CSV/PDF), the test must assert the exported cell value or blank directly, not only the helper output.
3. **Oracle-snapshot guardrail.** Do NOT update oracle snapshots (`simulate.integration.test.ts`, dedicated oracle tests) unless the issue body explicitly states the old oracle was wrong. Oracles pin externally-verified math — if a fix breaks an oracle, the fix is wrong, not the oracle.
4. **Architectural-invariant naming.** Polish fixes (UI layout, mobile, accessibility, copy) that do not touch engine/tax math must still name the nearest architectural invariant from `CONTEXT.md` in the PR body.

## Backend boundary

Today: **no backend.** All calculator state in localStorage + share-URLs. No accounts, no telemetry, no cookies.

Planned: a small backend will be introduced **only** when a feature requires it. Sanctioned triggers:

1. **QA submission for testers without GitHub accounts** — Cloudflare Worker (or equivalent) that creates a GitHub issue with screenshot included. Requires object storage (R2 / S3) for screenshots because GitHub user-attachment URLs cannot be minted server-side via the public API. Storage scoped to the lifetime of the linked GitHub issue; purge on closure. **Sanctioned by [ADR-0001](docs/adr/0001-qa-submission-backend-amendment.md).**
2. **Simulate API Worker** (`api.rentenwiki.de/simulate`) — authenticated HTTP facade over `runComparison()` for commercial-licence holders (brokers, advisors, employers) who need programmatic access. Input profiles processed ephemerally; no PII stored. EU residency required for GDPR compliance. **Sanctioned by [ADR-0002](docs/adr/0002-simulate-api-worker.md).**
3. **OCR / document upload** (Riester, bAV, GRV-Renteninformation parsing). Files processed ephemerally; not stored beyond the request. *(Planned — not yet implemented.)*

Constraints (apply to every sanctioned backend):
- Stack chosen at implementation time (Cloudflare Workers + R2, Vercel + S3, or Hetzner VPS — GDPR region required).
- Calculator continues to work fully offline for users who don't use these features.
- GDPR-compliant by design (region, retention, consent) per guardrail 3.

Outside these three sanctioned triggers, do not add fetch/auth/cookies to the frontend.

## Review guidelines

Read by the Codex GitHub review integration (and any Claude reviewer) to focus PR review on serious findings. Mirrored in `AGENTS.md` so both reviewers apply the same bar. **P0 = block merge; P1 = strong objection; everything else = nit at most.**

### P0 — must be addressed before merge

- **Disclaimer regression.** `DisclaimerBanner` switched from `sessionStorage` to `localStorage`; OR disclaimer no longer the literal first child of `#print-report` in `PrintReport.tsx`; OR removed from the first section of `buildExportCsv` output; OR README's not-advice notice removed. See "Critical guardrails" §1.
- **Unsanctioned network call.** New `fetch` / `XMLHttpRequest` / `navigator.sendBeacon` / `Image()` ping / `<iframe src=>` to a remote endpoint, anywhere outside the QA Worker (`qa.rentenwiki.de`), the Simulate API Worker (`api.rentenwiki.de/simulate`), or the planned OCR upload. Backend boundary is binding; new endpoints need an ADR.
- **PII or telemetry without ADR.** Cookies, accounts, analytics, error tracking, persisted user identifiers — none allowed without GDPR-by-design (region, retention, consent) and a sanctioned ADR.
- **Public copy regresses to "Rentenrechner".** Page titles, marketing copy, OG tags, share-URL slugs, PDF/CSV export headers must say `RentenWiki.de`. Internal symbols (npm package, file paths, identifiers) keep "Rentenrechner".
- **Statutory values hardcoded outside `src/rules/`.** Year-specific values must live in `src/rules/de2026.ts`; cross-year constants in `src/rules/legalConstants.ts`. Any statutory literal in `src/engine/`, `src/app/`, or `src/features/` is P0.

### P1 — strong objection

- **Engine-side rounding.** Engine returns full-precision floats. The only sanctioned engine rounding is statutory (e.g. `floorEuro(zvE)`) where the law requires it. Display rounding belongs in `src/utils/format.ts` (`formatCurrency`, `formatPercent`) or `<NumberField>`. Engine rounding compounds and breaks external oracle goldens.
- **Fair-comparison invariant broken in compare mode.** ETF and private insurance must invest `bavFunding.monthlyNetCost`. Combine-mode honouring per-instance `monthlyContribution` via `BuildContextOverrides` is intentional, not a violation.
- **Retirement tax bypassing `calculateRetirementTax`.** All retirement-phase taxable income (cohort-based Versorgungsfreibetrag + Besteuerungsanteil, Werbungskosten, Sonderausgaben, Ehegattensplitting) goes through that single pipeline. Extend it; don't bypass it.
- **Monthly retirement payouts bypassing `calculateMonthlyRetirementPayout`.** bAV / pAV / certified pension / Basisrente monthly payouts share that one cascade for marginal retirement tax + KV/PV. Lump-sum helpers stay separate; do not fold them in.
- **`PRODUCT_REGISTRY` bypassed.** New product missing a registry entry; or hardcoded product list / colors / order outside the registry. `ProductId` is derived from `metadata.id` literals — never a hand-maintained union.
- **`SimulationContext` / `buildContext` bypassed.** Product simulators must consume `ctx`, never call funding helpers (bAV, Basisrente, AVD, Riester) directly. Combine mode also routes through `portfolioFunding.ts` and `combineContext.ts` so recommender + combine cannot drift. A narrow per-product context is the sanctioned alternative **only** when it is defined and built in `simulationContext.ts` with an adapter from the full context (ETF first — ADR-0003); a simulator assembling its own inputs or calling funding helpers is still P1.
- **Storage path bypassing `migrateAndValidateState`.** Compare-mode localStorage and the scenario library both go through that single migrate+validate pipeline (`src/storage.ts`). Direct `localStorage.getItem` / `JSON.parse` of saved state is P1.
- **`AccumulationPolicy` extension point ignored.** New accumulation behavior (per-year override, glidepath, contribution growth, initial capital) belongs in `AccumulationPolicy`, not as new top-level options on `ScenarioAssumptions`.
- **Statutory pension / KV/PV routing diverges between recommender and combine simulation.** Both must consume `combineContext.ts` (`buildCombineContext`). Local re-derivation is P1.

### Out of scope for review

- Style nits, formatting preferences, naming bikesheds.
- Test additions for already-passing behavior — suggest, don't block.
- Refactoring opportunities in unrelated code — comment, don't block.
- Documentation phrasing (unless it's a P0 like brand or disclaimer).

## Commands

```bash
npm run verify:focused  # changed-file checks against origin/main (PR default)
npm run verify          # full verification (before deploy / broad or high-risk changes)
npx vitest run          # unit tests only
npx tsc --noEmit        # type-check only
npm run dev             # dev server
npm run build           # production build
npm run repo:stats      # file/symbol inventory
npm run scenario:report # scenario-report suite → artifacts/ (exit 1 on drift; see docs/scenario-reports.md)
```

**Scenario baselines are deliberate.** `src/test/scenarioReports/` replays frozen synthetic inputs against the engine and fails on any unexpected stage divergence. Baselines update only via `npm run scenario:update -- --reason "..."` on a clean tree — never auto-accept; captured values are INTERNAL REGRESSION anchors, not legal proof.

**Build-artifact side effect:** `npm run verify` (and `npm run build`) regenerates `public/og/*.png` via `scripts/generate-og-images.mjs`. These PNGs appear as dirty/unstaged files after every build run. Do not stage or commit them; they are derived artifacts, not source changes. Before staging a fix commit, run `git checkout -- public/og/` to discard them.

## CI working mode

PRs keep the required `verify` check, running `npm run verify:focused` against the
PR base SHA. It lints changed code, runs `tsc -b` and related Vitest tests plus
changed tests, and selects route coverage, worker checks and build checks by
their inputs. Documentation-only diffs do no work after installation and the
blocking production dependency audit. Workers Builds provides the preview build.

Full verification automatically applies to >40 changed files, package manifests
or locks (including workers), tsconfig files, Vite/Vitest/ESLint config, test setup,
`src/test/**`, `src/rules/**`, `src/domain/**`, or `.github/workflows/**`.
Add `full-ci` for other broad/high-risk PRs and explain why in the PR body;
the job summary records automatic escalation reasons. PR dispatch accepts
`suite: focused|full` (default full).

Main pushes run full verification and both audits as the pre-deploy full run.
The same workflow runs at 11:17 / 23:17 UTC and by dispatch on main; scheduled
runs skip when this SHA already has a successful full workflow run. Weekly
property/mutation sweeps skip unchanged main relative to their last successful
scheduled run. Scenario artifacts come from main full runs, with push generation
limited to scenario inputs. A failed main full job opens/comments on an assigned
`ci-red` issue; the next green full run comments and closes it. PRs have read-only
tokens and cannot reach issue-writing jobs. Production deploys are gated on full
verification: the Workers Builds production trigger (`main`) runs `npm run verify`
before `npx wrangler deploy`, so a commit that fails it never reaches rentenwiki.de.
Non-production branch builds stay on `npm run build` + `wrangler versions upload`.
Workers Builds settings live in the Cloudflare dashboard/API, not in this repo.

## Quick navigation

For the full module map (combine mode, projection, transfer, funding, allowance, recommender, inventory) see [`CONTEXT.md`](CONTEXT.md). High-frequency landings only here:

| Task | Start here |
|------|-----------|
| Change a product's calculation | `docs/context/products.md`, then `src/engine/products/<product>.ts` |
| Change tax / social-security rules | `docs/context/rules-and-tax.md` |
| Change UI layout or inputs (compare mode) | `docs/context/ui.md`, `src/features/inputs/productUiRegistry.tsx` |
| Add a new product | `src/engine/products/README.md`, plus `src/features/inventory/inventoryProductRegistry.ts` (inventory side) |
| Update annual statutory values | `src/rules/de2026.ts` |
| Extend property tests / run the mutation pilot | `docs/property-and-mutation-testing.md` |
| SEO content freshness for rule-year update | `docs/seo/yearly-update-checklist.md` |
| Add a publication / commercial-license feature | `BACKLOG.md` → "Publication polish" |
| Edit Impressum / Datenschutz / footer | `src/features/legal/{ImpressumPage,DatenschutzPage,LegalFooter}.tsx` |
| Add a new app route | `src/app/useRoute.ts` — extend the `Route` tagged-union, add a `ROUTES.x` constructor, extend the `routeToPath` + `pathToRoute` switches, then render the new variant in `src/App.tsx`'s `route.kind` dispatch |
| Change `/eingaben` (Deine Angaben) mode-aware state binding | `src/app/useAngabenState.ts` — captures `detectSavedMode()` once at mount; compare-mode writes STORAGE_KEY_V1, combine-mode projects onto `baseline.assumptions` and writes STORAGE_KEY_V2 |
| Change the combine-mode result page "Dein Ergebnis" (figures + income chart + contract cards + answers, all live, then one "Erweitert" section) | `src/features/mein-plan/MeinPlanPage.tsx` (page); `PlanResults.tsx`, `IncomeByAgeChart.tsx`, `CapitalChart.tsx`, `VorsorgePanel.tsx`, `ContractCard.tsx`, `PlanNav.tsx` (jump bar), `ProfilePanel.tsx`, `PlanAdvanced.tsx`; selectors `src/app/incomeByAge.ts`, `src/app/planTarget.ts`; quick start `src/app/quickPlan.ts` |
| Change what a new contract starts with (likely contribution, estimated tax history; always status `assumed`, labelled "Annahme") | `src/app/assumedDefaults.ts` (values, from `activeRules`), copy in `src/content/assumedContributionCopy.ts`, tag `src/ui/AssumedTag.tsx` |
| Change a product colour or icon | colour: registry `metadata.color` + the matching `--rw-product-*` token in `src/ui/tokens.css` (`ProductIcon.test.ts` pins both, contrast and uniqueness); icon: `src/ui/ProductIcon.tsx`; statutory pension: `GRV_COLOR` in `src/app/productPresentation.ts` |
| Change page loading or transitions | `src/app/pages.ts` (every lazy page + preload), `src/app/lazyPage.tsx`, `src/app/viewTransition.ts`, `src/ui/loading/`; the first paint for a saved plan is `public/boot.js`. `src/seo/prerenderShell.tsx` must mirror the wrappers in `App.tsx` |
| Add or modify a sensitivity row (perturbation over `runCombineSimulation`) | `src/features/mein-plan/sensitivitySelectors.ts` (selectors) + `src/features/mein-plan/sensitivityConfig.ts` (policy-default constants) + `src/features/mein-plan/SensitivitySection.tsx` `buildSensitivityRows` for the row copy + condition gating |
| Change the per-contract Vertrag-Detail surface (KPI strip + § 1 scenarios + § 2 provenance + right-rail Vertragsdaten) | `src/features/vertrag-detail/VertragDetailPage.tsx` (page + empty states); sub-components `VertragKpiStrip.tsx`, `VertragScenarioTable.tsx`, `VertragProvenanceList.tsx`, `VertragMetadataAside.tsx` |
| Change the Kapital & Auszahlungen full-page lifecycle surface (`/kapital`: kicker + H1 + filter chips + lifecycle chart + § 1 Wendepunkte table). Dual-source — renders for both compare and combine modes | `src/features/kapital/KapitalPage.tsx` (page); sub-components `KapitalFilterChips.tsx`, `KapitalWendepunkteTable.tsx`; pure helpers `kapitalFilters.ts` (per-mode chip option builders), `wendepunkte.ts` (turning-point row builder) |
| Change the Vergleich compare-mode surface (lead + rendite-annahme chip strip + comparison picker + § 1 6-product table + § 2 pro/contra grid). Compare-mode-only — combine-mode routes to `MeinPlanPage` | `src/features/vergleich/VergleichPage.tsx` (page); sub-components `VergleichRenditeStrip.tsx`, `VergleichComparisonTable.tsx`, `VergleichProContraGrid.tsx`; copy in `src/content/proContraCopy.ts` + `src/features/vergleich/productTaglines.ts` |
| Change the per-product breakdown surface (`/vergleich/details`: header + one card per visible product, with Ansparphase / Mit `{retirementAge}` / Im Alter sections + Verfügbar-ab footer). Compare-mode-only drill-in from VergleichPage; combine-mode renders an EmptyState | `src/features/vergleich-detail/VergleichDetailPage.tsx` (page); sub-components `VergleichDetailCard.tsx`, `VergleichDetailCardSection.tsx`; pure helpers `vergleichDetailRows.ts` (per-product row builder), `vergleichDetailAvailability.ts` (Verfügbarkeit text); content registry `src/content/productAvailabilityCopy.ts` (`AvailabilityEntry.label` must **not** start with `"ab "` — the footer prepends `"Verfügbar ab "` in both `VergleichDetailCard.tsx` and its `PrintReport.tsx` mirror; the mirror uses different CSS classes and must be updated separately) |
| Change the live Monte-Carlo panel on `/methode` (relocated from the legacy Vergleich pane in PR 9) | `src/features/methode/MethodeMonteCarloSection.tsx` (live wrapper that subscribes to compare-mode `useSimulationResult`) + `src/features/results/MonteCarloPanel.tsx` (chart) |
| Extend the printable A4 report (compare-mode + combine-mode). Disclaimer is the LITERAL first child of `#print-report` — adding a section means inserting AFTER the `.pr-disclaimer-top` block, never before. Compare-mode mirrors `/vergleich/details` and `/methode`; combine-mode adds Zusammensetzung / Wendepunkte / Vertrag im Detail + Methode | `src/features/results/PrintReport.tsx` + `PrintReport.css`; pure row builders in `src/features/results/printReportRows.ts` (reuses `vergleichDetailRows.ts`, `wendepunkte.ts`, `breakEvenSeries.ts`) |
| Tune viewport chart density (axis label visibility, axis width, margins, callout font sizes) for any Recharts surface | `src/ui/charts/useChartDensity.ts` — width-based token provider (`useChartDensity(chartWidth)` returns Recharts-friendly tokens). Adopted by `BreakEvenChart`, `FeeDragChart`, `MonteCarloPanel` |
| Add or modify a per-contract decision atom (weiterführen / beitragsfrei / beitrag-erhöhen / beitrag-senken / kündigen / übertragen) | `src/app/contractDecisions.ts` (helpers + types); the Vertrag-Detail scenario table consumes them via `generateContractDecisions` + the dedicated Beitrag-up/Beitrag-down sibling helpers |
| Deep-link a topic page into the calculator (mode + product preselection) | `src/seo/publicRouteRegistry.ts` (`preselection` on the route entry); `LandingPage` reads `?topic=<slug>` via `resolveTopicPreselection`. Issue #13. |
| Reuse a payout-mode / fee / Beitragsdynamik / offer-capital section | `src/features/inputs/sections/` |
| Reuse an inventory field component (`InvField`, option tables) | `src/features/inventory/{fields.tsx,fieldHelpers.ts}` |
| Change combine-mode instance projection (singleton view, neutralised defaults) | `src/engine/portfolioProjection.ts` |
| Change cross-instance funding caps (bAV / Basisrente / Riester / AVD) | `src/engine/portfolioFunding.ts` |
| Change §20 Abs. 9 EStG Sparerpauschbetrag allocation across ETF instances | `src/engine/portfolioAllowance.ts` |
| Change transfer-event collection or `buildInstanceCapitalPolicy` | `src/engine/portfolioTransfer.ts` (use `transferEventKey` from `src/storage.ts` for dedupe) |
| Change statutory-pension / KV/PV routing for combine + recommender | `src/engine/combineContext.ts` (`buildCombineContext`) |
| Change recommendation rules | `src/app/recommendations.ts` |
| Change recommendation copy | `src/content/recommendationCopy.ts` |
| Add or change a recommender product candidate | `src/app/recommenderCandidates/<product>.ts` (registered via `recommenderCandidates/index.ts`) |
| Change evidence ↔ provenance display or export labels | `src/features/results/provenanceHelpers.ts` |
| Change workspace ID generation or pure workspace mutations | `src/app/workspaceIdentity.ts` |
| Change storage migration / load path / scenario library | `src/storage.ts` (sections clearly marked) |
| Plan future schema changes | `docs/portfolio-schema-design.md` |

## Key files

### Rules and constants

| File | Role |
|------|------|
| `src/rules/de2026.ts` | All year-specific 2026 statutory values. Update once a year. Never hardcode statutory numbers in the engine. |
| `src/rules/legalConstants.ts` | Cross-year statutory constants (1/120 SGB V, Fünftelregelung divisor, §20 Abs. 1 Nr. 6 EStG thresholds, halbeinkünfte factor). Change only on law amendment. |
| `src/rules/index.ts` | Single swap-point: add `de2027.ts`, change one line, run tests. |

### Engine — core math

| File | Role |
|------|------|
| `src/engine/tax.ts` | `calculateIncomeTax2026`, soli, capital-gains tax. |
| `src/engine/salary.ts` | `calculateSalaryResult` (BMF PAP Vorsorgepauschale), `calculateBavFunding` (two-pass). |
| `src/engine/retirementTax.ts` | `calculateRetirementTax` — single pipeline for all retirement-phase taxable income. |
| `src/engine/accumulation.ts` | `projectAccumulation` accumulation loop, yearly rows, fee drag, ETF Vorabpauschale accrual. |
| `src/engine/payoutMath.ts` | Shared payout math: `monthlyRate`, `monthlyPayoutFromCapital`, `computeGrossMonthlyPayout`. |
| `src/engine/productPayout.ts` | Shared product payout plumbing: pension payout fee deduction, Leibrente break-even age. |
| `src/engine/{etfPayout,insurancePayout,bavPayout,certifiedPensionPayout}.ts` | Per-channel after-tax payout helpers (ETF exit tax; private-insurance tax mode + lump sum; bAV tax mode + lump sum; shared §22 Nr. 5 helpers for AVD/Riester). The four monthly-payout helpers wrap `calculateMonthlyRetirementPayout`; lump sums stay per-channel. |
| `src/engine/retirementPayout.ts` | `calculateMonthlyRetirementPayout` — single cascade for marginal retirement tax + KV/PV across bAV, pAV, certified pension (AVD/Riester), and Basisrente monthly payouts. Returns `{ netMonthly, marginalTaxAnnual, kvPvMonthly }`; thin public wrappers preserve `number` return types. |
| `src/engine/salaryPhaseFunding.ts` | `calculateSalaryPhaseTaxDelta`, `calculateAllowanceExcessBenefit` — shared §10 Sonderausgaben tax-delta primitives used by Basisrente, AVD, and Riester funding. bAV funding lives in `salary.ts` (different code path). |
| `src/engine/fees.ts` | RIY / Effektivkosten bisection solver. |
| `src/engine/marketReturns.ts` | Shared stochastic return-path helpers; product simulators compose Monte Carlo paths via this. |
| `src/engine/{grv,basisrente,altersvorsorgedepot,riester,monteCarlo}.ts` | Pension-system, Schicht-1, Schicht-2, and stochastic engines. |

### Engine — orchestration

| File | Role |
|------|------|
| `src/engine/simulationContext.ts` | `buildContext` — pre-scenario funding (bAV, Basisrente, AVD, Riester) computed once. Product simulators must consume this, not call funding helpers directly. |
| `src/engine/buildResult.ts` | Shared accumulation + payout/tax pipeline; assembles `ProductResult`. |
| `src/engine/simulate.ts` | Top-level compare-mode `simulateRetirementComparison`. |
| `src/engine/productRegistry.ts` | Single source of truth for product ids, labels, colors, simulators, validators, sort order. `ProductId` is derived from registry entries — never hardcode the union. |
| `src/engine/products/<product>.ts` | One folder per product (simulator + validator + tests). See `products/README.md` for the routing table. |

### Engine — combine-mode submodules (architecture-readability split)

The portfolio adapter is now thin orchestration. Each concern below has its
own home with co-located tests; the adapter just iterates instances and
delegates.

| File | Role |
|------|------|
| `src/engine/portfolioAdapter.ts` | Thin combine-mode orchestrator: iterates per-product instance arrays, drives per-instance simulation, tags results with `instanceId`. |
| `src/engine/portfolioCombine.ts` | Top-level `combinePortfolio`: per-instance retirement-tax + KV/PV aggregation across the `perInstance` map. |
| `src/engine/combineContext.ts` | `buildCombineContext` — single home for statutory-pension tax channel, statutory-pension KV channel, and retirement health status. Recommender + combine simulation share this. |
| `src/engine/portfolioProjection.ts` | Instance → singleton-shaped `ScenarioAssumptions` projection: neutralised defaults, slot detection, paid-up overrides, `projectInstanceToScenarioAssumptions`, and `singletonViewOfWorkspace` (used by storage / share-URL ingest). |
| `src/engine/portfolioTransfer.ts` | Transfer event collection (outbound/inbound), calendar-year ↔ contract-year conversion, surrender-tax computation, `buildInstanceCapitalPolicy`. Pairs with `transferEventKey` exported from `src/storage.ts` for backfill dedupe. |
| `src/engine/portfolioFunding.ts` | Cross-instance funding apportionment under statutory caps: bAV §3 Nr. 63 / §1 SvEV, Basisrente §10 Abs. 3, Riester €2 100 (old law), AVD per saver (one Zulage + §10a base across the first two new contracts and switched Riester contracts, pooled in `avdSaverFunding.ts`; 6 840 € own-payment ceiling per contract). Owns paid-up funding helpers. |
| `src/engine/portfolioAllowance.ts` | §20 Abs. 9 EStG Sparerpauschbetrag allocation across multiple ETF instances (demand calculation, per-year apportionment, ETF re-run orchestration). |

### App, UI, storage

- `src/app/` — `useCalculatorState.ts` (compare-mode localStorage + URL init); `portfolioState.ts` + `useWorkspace.ts` (combine-mode workspace state); `workspaceIdentity.ts` (pure workspace IDs + add/remove mutations, React-free, breaks the app↔inventory cycle); `useSimulationResult.ts` (runs `simulateRetirementComparison` + Monte Carlo + tax-mode derivation), `useWorkspaceUiState.ts` (workspace UI toggles, **no** simulation deps so toggles never trigger reruns), `useDerivedViews.ts` (chart/table data + CSV/share-link composition), and `simulationSelectors.ts` (pure framework-agnostic selectors). `useSimulationViewModel.ts` is a back-compat facade over the three hooks. `useCombineSimulation.ts` drives combine-mode simulation. `productPresentation.ts` (presets + warnings + colors). `useRoute.ts` (minimal pathname-based router for `/`, `/impressum`, `/datenschutz`). `recommender.ts` orchestrator + `recommenderCandidates/` per-product candidate registry. `recommendations.ts` is the pure rules engine (atom shape).
- `src/features/` — `inputs/`, `results/`, `cashflows/`, `assumptions/`, `workspace/`, `legal/`, `inventory/`, `dashboard/`, `qa-feedback/` (each with co-located CSS).
  - `inputs/productUiRegistry.tsx` — UI-side `Record<ProductId, ProductUiEntry>` that collapses the per-product input dispatch in `InputsPanel`. Adding or removing a product input is a registry edit, not a branch-chain change. Engine `productRegistry.ts` stays React-free; this is its UI sibling.
  - `inputs/sections/` — reusable section components consumed by `BavInputs` / `InsuranceInputs` / `InputsPanel` (`PayoutModeSection`, `FeeSection`, `BeitragsdynamikField`, `OfferCapitalCompareField`).
  - `inventory/inventoryProductRegistry.ts` — UI-side `Record<MultiInstanceProductId, InventoryProductEntry>`: per-product default-draft construction, draft→instance conversion, label fallback. Mirrors engine `productRegistry.ts` but lives here because it depends on `defaultAssumptions`. React-free; ID generation injected via `makeId`.
  - `inventory/{fields.tsx,fieldHelpers.ts}` — shared inventory field components (`InvField`) and non-component helpers (`toNumber`, payout option tables) consumed by both wizard cards and the combine sidebar.
  - `legal/` — `ImpressumPage`, `DatenschutzPage`, `LegalLayout` (back-link + H1), `LegalFooter` (the site footer, rendered once by `AppShell` on every route).
  - `results/provenance.tsx` — `ProvLabel` + `FieldWithProv` primitives.
  - `results/provenanceHelpers.ts` — single mapping layer between domain `EvidenceState` and display `ProvKind`, plus German export labels (`Bestätigt` / `lt. Beleg` / `Schätzwert` / `Unbekannt`). All evidence-bearing surfaces route through `evidenceStateToProvKind`.
- `src/content/` — content/config without React deps: `terms.ts` (glossary), `productFocus.ts` (per-product "lead with user task" copy), `triggers.ts` (guided-setup paths + comparison-picker product groupings), `recommendationCopy.ts` (German atom templates for `recommendations.ts`).
- `src/ui/` — shared primitives (`NumberField`, `ResultMetric`, formatters, `InfoTip`).
- `src/domain/` — type barrel; import from `src/domain/index.ts` unless you need one product's types.
- `src/storage.ts` — only load/save module. Sections are clearly marked: storage keys, `mergeDeep` + pre-merge migrations, `migrateAndValidateState` (shared with `scenarioLibrary.ts`), v2 workspace load path (production runs `validateWorkspace`), `transferEventKey` (consumed by `portfolioTransfer.ts` for backfill dedupe), compare-mode and workspace save/load. Scenario-library entries that fail validation are dropped silently on load. Malformed v2 workspaces fall back to defaults locally; malformed share-URL ingest produces a null result so the caller can surface "invalid link".
- `src/utils/{scenarioSchema,urlShare,csvExport,format}.ts`.
- `public/_redirects` (Netlify) and `vercel.json` at repo root supply the SPA fallback for non-Worker hosts; Cloudflare Workers serves prerendered routes directly via the asset binding (`wrangler.jsonc` `not_found_handling`).

## UI rounding boundary (display layer only)

The engine returns full-precision floats. Statutory rounding (e.g. `floorEuro(zvE)`) is applied surgically inside the engine **only where the law requires it** — not as a global policy. Rounding for human consumption happens at the display boundary so that intermediate composition (RIY, Günstigerprüfung, payout schedules, oracle-validation goldens) stays exact.

| Surface | Rule |
|------|------|
| `<NumberField>` (`src/ui/NumberField.tsx`) | Always use this for numeric inputs bound to engine output. Decimals default from `step`; pass `decimals={n}` to override. Never bind a raw float to a hand-rolled `<input>`. |
| Currency in JSX | `formatCurrency(value, decimals=0)` from `src/utils/format.ts`. Use 2 decimals only when cents matter (oracles, fee deltas). |
| Percent in JSX | `formatPercent(value, decimals=1)`. Pass the ratio (`0.024`), not the multiplied value. |
| `<ResultMetric>` | Caller must pre-format. |
| Chart axis ticks | Recharts `tickFormatter` (typically `formatCurrency` rounded to 1k). |

If you find a UI leak (raw float reaching the user), fix it at the formatter — never round inside the engine.

## UI chart conventions

- **Lifecycle chart** (`BreakEvenChart.tsx`): single neutral dotted line for cumulative net paid-in (shared benchmark). Product color only for product-specific lines: solid = remaining capital, dashed = cumulative net payouts, filled marker = first age payouts cover paid-in. Open-ring marker = Leibrente product overtaking a Kapitalverzehr product (`findLeibrenteCrossovers`); off-frame crossovers surface as a text callout below the chart.
- **Fee-drag chart** (`FeeDragChart.tsx`): blue + green stack must equal the lifecycle chart's max cumulative `Netto ausgezahlt` over the same horizon. Green = surplus above recovered net cost; do not add `afterTaxLumpSum`.
- **Monte Carlo panel** (`MonteCarloPanel.tsx`): uses the selected return scenario as expected risky-market return and `ScenarioAssumptions.monteCarlo.annualVolatility` as annual volatility. All visible products share the same market path per run; product fees, taxes, payout modes, and AVD glidepath then diverge normally.
- **Recharts canonical reference** (`BreakEvenChart.tsx`): when adding a new Recharts surface to one of the Sober D pages (Vergleich, Kapital, Vertrag-Detail, Methode, Mein Plan), use `BreakEvenChart.tsx` as the template. Three recurring tsc-b errors to avoid: (1) import `TooltipContentProps` (not `TooltipProps`) from `recharts/types/component/Tooltip`; (2) pass the tooltip as a render prop (`content={(props) => <MyTooltip {...props} />}`) not a JSX element; (3) pass `useFeedbackTarget` an object `{ id, label, precision }` not a bare string; spread `{ targetProps }` onto the host element. Skipping any of these causes `tsc -b` failures caught only by `npm run verify`, not `npx tsc --noEmit`.

## Non-obvious architecture

Cross-cutting decisions you'll keep hitting:

- **Retirement tax goes through `calculateRetirementTax`.** Cohort-based Versorgungsfreibetrag and Besteuerungsanteil, Werbungskosten/Sonderausgaben Pauschbeträge, halbeinkünfte/Abgeltungsteuer/pre-2005/Ertragsanteil branching, Ehegattensplitting (§32a Abs. 5 EStG). New retirement-phase tax behavior extends this pipeline; it does not bypass it. `retirementYear` is required so cohort tables lock to the correct year.
- **Monthly retirement payouts go through `calculateMonthlyRetirementPayout`.** The four monthly net-payout channels (bAV, pAV, certified pension, Basisrente) share one cascade for marginal retirement tax + KV/PV. The primitive stacks `otherMonthlyIncome + grvBaselineMonthly` for §240 SGB V freiwillig-GKV BBG headroom across all channels — pre-Wave-3 the certified pension dropped `otherMonthlyIncome` while Basisrente summed it, an inconsistency now fixed and pinned by regression tests. Lump-sum helpers (`afterTaxBavLumpSum`, `insuranceLumpSumBreakdown`, `afterTaxCertifiedPensionLumpSum`, etc.) stay separate paths; do **not** fold them into the monthly primitive.
- **KV/PV proportional apportionment over BBG.** When aggregate retirement income exceeds the monthly KV/PV BBG, contributions are scaled proportionally across sources (`calculateRetirementKvPv`). No statute mandates priority for single-member cases — this is a documented modeling choice.
- **Vorsorgepauschale deducts only RV + GKV + PV, not AV.** `SalaryResult.vorsorgepauschale` exposes the breakdown. PKV branch uses actual `pkvMonthlyPremium` + `pPVMonthlyPremium` as Teilbeträge; net PKV cost (premium − §257 subsidy) deducts from `annualNet`.
- **bAV two-pass funding.** `calculateBavFunding` estimates employer subsidy, computes total bAV against §3 Nr. 63 / §1 SvEV limits, then reruns salary with corrected effective limits. Iterative fixed-point (≤20 iterations).
- **`SimulationContext` / `buildContext`.** Pre-scenario funding (bAV, Basisrente, AVD, Riester) runs once before the scenario loop. Product simulators receive `ctx` and must not call funding helpers directly. In combine mode, `portfolioFunding.ts` apportions cross-instance funding under statutory caps before delegating into `buildContext`; statutory-pension and KV/PV routing are factored out into `combineContext.ts` so the recommender and combine simulation cannot drift.
- **`PRODUCT_REGISTRY` is the source of truth for product identity.** `ProductId` is derived from each product's `metadata.id` literal. Adding a product is local to `engine/products/` + per-product domain types + one registry entry. Use `getProductMeta(id)` in UI instead of local color/order maps — note it returns `ProductManifestEntry | undefined`, so every call-site must null-guard even when the product id is known (`meta?.label ?? result.productId`). The UI sibling `productUiRegistry.tsx` (`Record<ProductId, ProductUiEntry>`) drives `InputsPanel` dispatch; engine code never imports React.
- **`visibleProducts` empty means "no comparison".** `simulateRetirementComparison` filters by `assumptions.visibleProducts` and returns `products: []` when the array is empty; the UI surfaces an empty-state. `mergeDeep` in `storage.ts` **preserves** explicit empty arrays so a user clearing the comparison survives reload and share-link round-trip; `applyPreMergeMigrations` separately normalizes `returnScenarios` to the canonical baseline before mergeDeep so the simulation always has at least one scenario.
- **Fair-comparison invariant (compare-mode only).** In compare-mode (singleton state, `simulateRetirementComparison` path), ETF and insurance always invest `bavFunding.monthlyNetCost` — the same net cash the user pays for bAV. There is no "custom amount" toggle in compare-mode: every product invests the same net. `ScenarioAssumptions.contributionInput` is **not** such a toggle — it changes only *which quantity the user types*, not whether the amounts stay equal. In `{ kind: 'avd-own' }` the user steers the AVD Eigenbeitrag (the statutory AVD thresholds apply to it, not to net cost) and `syncMonthlyContributions` derives the shared anchor from it, so all products still invest AVD's true net cost. Because the anchor is derived by a fixed-point iteration rather than in closed form, equality is a **numerical postcondition** with a bounded residual (measured worst case 0.0933 EUR/month at the pension BBG), not an exact identity — `src/utils/syncContributions.test.ts` pins it. The anchor must be re-derived inside the sync on every call; storing it lets it go stale and silently breaks this invariant. In **combine-mode** (workspace with per-instance arrays via `simulatePortfolio`), each ETF instance's `monthlyContribution` is honored via `BuildContextOverrides.etfMonthlyUserCostOverride` and each insurance instance's `monthlyContribution` is honored via `BuildContextOverrides.insuranceMonthlyUserCostOverride`; the invariant doesn't apply because users are modeling actual independent contracts. Each contract may also set `InstanceCommon.expectedReturn` (optional decimal ratio, −0.5 to 0.5): `scenarioForInstance` replaces the market return absolutely in all three scenarios, preserving scenario ids and labels, including the shared ETF allowance re-run. Clearing the field restores the scenario rate. Singleton projections strip it, so compare mode and its Monte Carlo keep one shared return; combine mode does not run Monte Carlo. AVD applies its existing safety allocation and glidepath to the overridden risky-market return.
- **Fee model is split.** `FeeModel` has `wrapperAssetFee` (Versicherungsmantel) + `fundAssetFee` (TER); `projectAccumulation` uses the sum. `pensionPayoutFeePct` is deducted from gross monthly Leibrente/Zeitrente before tax/KV/PV (bAV + pAV only). `accumulationRiy` on `ProductResult` is a **decimal** (0.012 = 1.2 % p.a.), not pp.
- **Accumulation policy is the extension point.** `AccumulationPolicy` carries opt-in behaviors: `yearlyReturn` (per-year override; Standarddepot glidepath, Monte Carlo plugs here), `vorabpauschale` (InvStG §18), `initialCapital` (Riester→AVD, paid-up phase 2), `contributionGrowth` (Beitragsdynamik). New extensions go here, not as new top-level options.
- **`capitalInjections` and `costBasisInjections` have distinct single-responsibility semantics.** `capitalInjections` grows the pot (capital-only, no cost-basis implication). `costBasisInjections` extends the tracked cost basis only (no capital injection). `projectAccumulation` sums both into `totalContributionsBeforeFees` via one shared accumulator — populating *both* arrays with the same proceeds (as `portfolioTransfer.ts` formerly did for surrender-reinvest targets) double-counts the basis. For certified inbound transfers, `costBasisInjections` must be omitted entirely (`portfolioTransfer.test.ts:612` guards this invariant explicitly).
- **Beitragsdynamik uses geometric-sum Beitragssumme.** When `contributionGrowth.annualRate > 0`, `acquisitionCostPct` is computed off `c × 12 × ((1+r)^Y − 1) / r` (Versicherungs convention). For bAV, the §3 Nr. 63 / §1 SvEV cap and statutory subsidy are computed from year-1 inputs and held constant — documented approximation.
- **Payout modes** (`leibrente` / `zeitrente` / `kapitalverzehr`). bAV and pAV support all three. ETF is hardcoded to `kapitalverzehr`. Basisrente: capital payout legally prohibited (`afterTaxLumpSum = null`); only `leibrente`/`zeitrente`. Net pipeline (tax + KV/PV) is unchanged across modes — only the gross figure differs.
- **External oracle goldens.** `simulate.integration.test.ts` and dedicated oracle tests pin payroll, retirement-tax, and bAV-funding outputs to externally-verified values. Engine rounding compounds — keep rounding at the display boundary so these stay exact.
- **`returnScenarios[0]` is not necessarily 'basis'.** `defaultAssumptions.returnScenarios` orders them `[konservativ, basis, optimistisch]`. Never index by position when you need the basis scenario — always `find(s => s.id === 'basis') ?? returnScenarios[0]`. Hardcoding `[0]` picks `konservativ` (3 %) instead of `basis` (5 %), a 2 pp gap that compounds to hundreds of EUR/month over a 39-year projection. See `pickBasisScenario` in `src/app/recommender.ts:362–377` for the canonical pattern; `simulateContractDecision` in `src/app/optimiereVorsorge.ts` must pair baseline and applied on the same scenario.
- **`ProductResult` shape gap fix path.** When adding a field to `BaseProductResult` in `src/domain/results.ts`, the complete propagation checklist is: (1) `BaseProductResult` in `results.ts`, (2) `buildResult.ts` return object, (3) any downstream consumer (e.g., `portfolioCombine.ts`), (4) `synthesizeProductResult` in `src/app/recommenderCandidates/types.ts` — this factory uses an `as ProductResult` cast so `npx tsc --noEmit` misses missing fields; only `tsc -b` (i.e., `npm run verify`) catches it, (5) test fixtures that manually construct `ProductResult` literals. Missing step 4 causes silent `NaN` in downstream gain-ratio calculations. The same tsc-b-only catch applies to `BavFundingResult`: `src/app/recommenderCandidates/bav.ts` manually synthesizes a `BavFundingResult` with an implicit return type — new fields added to `BavFundingResult` in `src/domain/products/bav.ts` need zero/false defaults added there too.

Product-specific gotchas (will surprise you when first opening these simulators):

- **bAV lump-sum tax routing depends on Durchführungsweg.** `deriveBavLumpSumTaxMode` is the single source of truth. §3 Nr. 63 → full marginal rate (no Fünftelregelung); §40b a.F. eligible → tax-free; Direktzusage / Unterstützungskasse → Fünftelregelung. KV/PV via §229 SGB V 1/120 spreading applies to all modes.
- **Private insurance monthly income classification is shared across modes.** The contract's capital-payout tax mode is auto-derived by `deriveInsuranceTaxMode(contractStartYear, runtimeYears, retirementAge)` → `pre2005 | halbeinkuenfte | abgeltungsteuer`. The effective monthly classification — Ertragsanteil override for `payoutMode === 'leibrente'` in **all** contract eras (even pre-2005), gain ratio with loss floor otherwise, `taxableAnnual: 0` for pre-2005 capital payouts — is owned by `classifyInsuranceMonthlyIncome` (`src/engine/insurancePayout.ts`). Compare mode consumes it via `netInsurancePayout` / `netInsurancePayoutFull`; combine mode consumes it in `portfolioCombine` when building per-instance private-insurance tax lines. Do not re-derive the mode/base locally in either mode.
- **KVdR vs. freiwillig changes the KV side of payouts.** `netBavPayout(..., kvdrMember)`: KVdR applies §226(2) Freibetrag; freiwillig (§240 SGB V) applies KV on full amount. PV is the same in both.

## Current state

Live at **rentenwiki.de** since 2026-05-05 (Cloudflare Workers, deploy commit `348fe8c`). Branding (`RentenWiki.de`), legal/export guardrails, and the combine-mode (= portfolio-mode) foundation are all shipped. Headline behaviour now in main:

- **Combine mode** — workspace with per-product instance arrays (`schemaVersion: 2`), baseline + what-if scenarios, transfer events (`certified` / `surrender_reinvest`; `partial_transfer` is not yet in the schema; `paid_up` is an instance status, not a transfer event type), cross-instance funding caps, shared §20 Abs. 9 EStG Sparerpauschbetrag, and household-level results via `combinePortfolio`. Architecture map in [`CONTEXT.md`](CONTEXT.md). Compare mode remains as the singleton path for the legacy share-URL / scenario-library surface.
- **Recommender** — "Wo geht mein nächster Euro hin?" with cap-headroom-driven candidates and Monte Carlo P10 risk score (`src/app/recommender.ts`, per-product candidates under `src/app/recommenderCandidates/`).
- **Decision UI** — three-card per-contract menu (weiterführen / kündigen / übertragen) wired through `applyContractDecision` in `src/app/contractDecisions.ts`. Beitragsfrei is engine-supported across all 5 paid-up-capable simulators (`portfolioAdapter.ts` `paidUpFeeModel`). The `Optimiere deine Vorsorge` portfolio-audit modal (`OptimiereVorsorgeModal`) wraps the per-contract decisions in a step machine.
- **License files** at root: `LICENSE.md` (PolyForm Noncommercial 1.0.0 verbatim) and `COMMERCIAL_LICENSE.md` (scope, indemnification, German jurisdiction).
- **Disclaimer infrastructure**: `DisclaimerBanner` is session-only via `sessionStorage` (never `localStorage` — regressing this is a publication-blocking compliance issue). Disclaimer is the literal first child of `#print-report` in `PrintReport.tsx` and the first section of `buildExportCsv` output. README carries the same notice.
- **Legal pages** at `/impressum` and `/datenschutz` via the small custom router in `src/app/useRoute.ts` (no react-router dependency). Wired through `LegalLayout`/`LegalFooter` in `src/features/legal/`. SPA fallback for non-Worker hosts is configured in `public/_redirects` (Netlify) and `vercel.json` (root); Cloudflare Workers uses the asset binding + `not_found_handling`.
- **Phase 0 design docs** in `docs/`: `golden-coverage-audit.md` (read-only audit of every external oracle and integration snapshot — Group G's safety net) and `portfolio-schema-design.md` (binding design for the singleton-to-instance migration: schemaVersion 1 → 2, instance-id format, storage-key bump, `PortfolioAdapter` shape).
- **Reusable input sections** in `src/features/inputs/sections/`: `PayoutModeSection`, `FeeSection`, `BeitragsdynamikField`, `OfferCapitalCompareField`. Provenance primitives in `src/features/results/provenance.tsx`. `BavInputs` and `InsuranceInputs` share one fee-input implementation (presets, threshold warnings, Effektivkosten all-in toggle).
- **Hardened scenario-library load**: `migrateAndValidateState` in `storage.ts` is the shared migrate+validate pipeline; `scenarioLibrary.ts` runs every entry through it on load and drops malformed entries silently. Forward-compat guard via `SAVED_SCENARIO_VERSION`.
- **Trigger config** in `src/content/triggers.ts`: `PRIMARY_PRODUCT_IDS`, `SECONDARY_PRODUCT_IDS` group the comparison picker. The earlier `PATH_OPTIONS` / `VISIBLE_PRODUCTS_BY_PATH` / `WIZARD_REGISTRY` mechanism is gone — guided setup is now the two-field `QuickStartForm` on `LandingPage` (or on the empty result page) → `MeinPlanPage`; `InventoryWizard` is the complete form behind "Weitere Angaben". Topic-page deep-linking lives in the SEO route registry (issue #13): each `PublicRoute` may declare an optional `preselection: { mode, visibleProducts? }`, and `LandingPage` reads `?topic=<slug>` via `resolveTopicPreselection` to auto-fire the right mode + product seed for first-time visitors. Returning users (saved state) are never overridden.
- **Reusable scaffolding** still in place: input sections in `src/features/inputs/sections/`; provenance primitives in `src/features/results/provenance.tsx`; trigger config in `src/content/triggers.ts`. Design docs `docs/golden-coverage-audit.md` (oracle safety net) and `docs/portfolio-schema-design.md` (historical reference for the v1 → v2 migration) remain authoritative for the invariants they pin.

Open work after launch now lives in GitHub Issues. Historical PRDs and scratch notes remain under `.scratch/<slug>/` (notably `qa-feedback-mode`, `group-g-qa`, `pure-frontend-api`) and themes remain in `BACKLOG.md` (publication polish, decision views and UX expansion, deferred backend, analytical/publishing, scenario coverage gaps), but new actionable work should be filed in GitHub.

## Agent skills

### Issue tracker

Issues and PRDs live in GitHub Issues for `PeterHartwieg/Rentenrechner`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default mattpocock/skills label vocabulary maps directly to GitHub labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout — one `CONTEXT.md` + `docs/adr/` at repo root. See `docs/agents/domain.md`.
