# Claims: CONTEXT.md, docs/context/*, DESIGN.md and the domain design docs (#510)

Sizes come from `git cat-file -s ef8114d:<path>`. Classes: **R** restates code,
types, tests, config, git history or another doc (delete). **E** mechanically
enforceable (an existing or possible lint, `tsc -b` check, typed API or test).
**J** irreducible judgment (keep only if concise; `Jn` = rule n of the new
root `AGENTS.md`). This refines the section-level rows at the end of
`docs/agent-text-audit/claims.md` down to claim groups.

## Summary

| File | Bytes | Rows | R | E | J |
|---|---|---|---|---|---|
| CONTEXT.md | 25765 | 25 | 15 | 7 | 3 |
| docs/context/products.md | 8493 | 11 | 7 | 2 | 2 |
| docs/context/rules-and-tax.md | 13254 | 6 | 6 | 0 | 0 |
| docs/context/ui.md | 17766 | 17 | 14 | 3 | 0 |
| DESIGN.md | 15985 | 16 | 12 | 0 | 4 |
| src/engine/products/README.md | 4056 | 5 | 4 | 1 | 0 |
| docs/portfolio-schema-design.md | 15182 | 13 | 9 | 1 | 3 |
| docs/golden-coverage-audit.md | 10219 | 6 | 2 | 1 | 3 |
| docs/property-and-mutation-testing.md | 9808 | 11 | 7 | 2 | 2 |
| docs/riester-spouse-funding.md | 3317 | 4 | 3 | 0 | 1 |
| docs/user-scenarios.md | 52937 | 7 | 7 | 0 | 0 |
| **Total** | 176782 | 121 | 86 | 17 | 18 |

Mixed rows (`E + J`, `R + E`, …) count under their first letter.

**Stale claims (contradicted by current code), 24:**

1. CONTEXT.md: `src/features/inventory/CombineDashboardSidebar.tsx` does not exist; `useOnboardingDraft` is `.ts`, not `.tsx`.
2. CONTEXT.md: "QA feedback Worker is the first sanctioned backend exception" omits ADR-0002 (Simulate API Worker).
3. products.md and `src/engine/products/README.md`: ETF UI input is "`ProfileInputs.tsx` (inline)". It is `src/features/inputs/EtfInputs.tsx`, wired in `PRODUCT_UI_REGISTRY`.
4. ui.md: `ScenarioPresetPanel.tsx` and `ReturnScenarioEditor.tsx` do not exist (only `ScenarioPresetPanel.css`, imported by `ScenariosPanel.tsx`).
5. ui.md: `CapitalChart.tsx` and `PensionChart.tsx` do not exist.
6. ui.md: `src/ui/formatting.ts` is said to export `formatEur`/`formatPct`/`formatYears`. It exports `clampNumber`/`updateNumber`. `formatEur` exists nowhere, and the formatters live in `src/utils/format.ts`. `helpers.ts` is said to export `clampNumber, updateNumber, bestResult`; it exports only `bestResult`.
7. ui.md: `InputsPanel` does not exist (named three times, including "do not add a branch in `InputsPanel`").
8. ui.md: "`App.tsx` consumes the three hooks directly". `Calculator.tsx` does. `useSimulationViewModel` has no consumer left, only comments.
9. DESIGN.md: the `src/` tree lists `engine/projections.ts` (missing) and omits most current modules.
10. DESIGN.md: Monte Carlo is "out of scope for v1", and "All projections use fixed annual returns, not stochastic simulation". Monte Carlo ships (`monteCarlo.ts`, `MonteCarloPanel.tsx`).
11. DESIGN.md: break-even view and PDF export are listed as planned. Both ship (`BreakEvenChart.tsx`, `PrintReport.tsx`).
12. DESIGN.md: "The first screen is the working calculator, not a landing page". First-time visitors get `LandingPage` (ui.md routing).
13. DESIGN.md defaults: bAV monthly gross conversion is `300 EUR`. `defaultScenario.ts:147` has `200`.
14. DESIGN.md defaults: inflation is `2% p.a.`. `defaultScenario.ts:113` has `inflationRate: 0`, and inflation is an expert opt-in.
15. DESIGN.md tax model and limitations: "only tax class I / single, no Ehegattensplitting". Retirement-phase splitting is implemented (`calculateRetirementTax`, Bayern oracle married rows), and so are child PV discounts and the PKV path.
16. DESIGN.md "Next milestones" points to `.scratch/<slug>/` PRDs. That contradicts the GitHub-Issues-only tracker (see `claims/skills-and-process.md`).
17. portfolio-schema-design §1: `diffScenario` in `src/app/scenarioDiff.ts` is "(planned, not yet implemented)". `scenarioDiff`/`applyDiff` exist and are used by `portfolioState.ts:249`. The `Workspace` block also lacks `mode`, and `WhatIfScenario` lacks `derivedFromBaselineSnapshot`.
18. portfolio-schema-design §2/§4: the `status` union lacks `'offered'`, and `InstanceCommon` lacks `expectedReturn`, `historicalCostBasisEUR` and `historicalVorabpauschaleEUR` (`src/domain/instances.ts:32-40`).
19. portfolio-schema-design §2: the adapter is "(planned)" and aggregation "happens in `useSimulationViewModel`". Aggregation is `combinePortfolio` (`portfolioCombine.ts`), and `combineAcrossInstances()` does not exist.
20. portfolio-schema-design §3: `rentenrechner-state-v1` is marked "abandoned: writers stop emitting this key". It remains the compare-mode write path (`storage.ts:25,35`).
21. portfolio-schema-design §3: the v1 share-URL compatibility window ends "2027-01-01", four weeks from today. No code, TODO or test carries that date. Only the unrelated `de2027` swap TODO in `src/rules/index.ts:24` does.
22. user-scenarios Scenario 2B: "Rest bis §3 Nr. 63 EStG-Cap = 4 % BBG" is a legal misstatement. §3 Nr. 63 is 8 % BBG tax-free, and 4 % BBG is the SvEV social-security-free part. The same doc gets it right at line 398, and the code is correct (`estg-bav-contribution-limits` golden).
23. user-scenarios: the "Suggested development sequencing" and "Open design questions" sections describe shipped or decided work as open: instance arrays, recommender, `triggers.ts`, `recommendations.ts`, baseline flag, partner profile, compare/combine split.
24. riester-spouse-funding: "recorded in Peter's handoff" refers to a private, non-repo artefact. No reader can follow it.

**Legal sources and model limits not preserved elsewhere.** `docs/model-decisions.md`
already holds the bAV classification, KV/PV Sonderausgaben, PKV and freiwillig-GKV
sections verbatim. Not preserved anywhere else:

- products.md: "Existing ETF and private-insurance tax basis", the proportional surrender basis rule with its BMF EStH 2025 Anhang 22a I Rn. 61-64 link. No `src/` file cites Anhang 22a. Its model limits (no basis inferred from market value; future-dated surrender blocked) are only half-stated in `portfolioTransfer.ts:163-165`.
- riester-spouse-funding: "Remaining limitations" (no funded/unfunded Riester payout split; all children attributed to one person; compare mode shows only the selected contract's share). The statutes are cited in `riesterHousehold.ts:92`, but the limits are not.
- DESIGN.md: "Known limitations". Saxony PV is already in `LEGAL_REVIEW.md:43-44`, and the AVD BR-Drs. 206/26 caveat is in the AVD public page. Nothing else needs saving.
- golden-coverage-audit: "Real coverage gaps?", the per-gap reasons why no external oracle exists (no public §22 Nr. 5 AVD/Riester payout calculator, the ZfA-Rechner rejects sub-Sockelbetrag input, and so on).

Move these into `docs/model-decisions.md` (or the owning docstring) before deleting their source files.

**J claims not covered by AGENTS.md:**

- (a) CONTEXT "Out of scope": a calculation, statutory-rule, payout or rounding change is a product change and needs its own issue. This is scope control; J8/J10 cover only oracles and the PR body.
- (b) Readiness: a blocked household total is suppressed everywhere (UI, CSV, PDF) and never approximated. It is E, but no single test asserts all three surfaces. J10 covers only "export fixes assert the exported cell".
- (c) Schema design: new persisted fields are additive via `mergeDeep`, and legacy v1/v2 saved states and share URLs must round-trip. Partly E (storage tests); the "update the binding note" half is J.
- (d) Golden coverage: do not add external-oracle cases prophylactically or "tidy" goldens; add one only where an independent calculator distinguishes the branch.
- (e) Property testing: generators stay inside the valid domain, boundaries go in deterministic `it.each` matrices, and every monotonicity property names its precondition.
- (f) Mutation pilot: triage a new survivor against the four classes (equivalent by law, by composition, within domain, outside the window) before writing tests.
- (g) DESIGN.md: a utilitarian, work-focused dashboard style, no marketing-page styling, German-only UI. Taste only; the landing page has already partly overridden it.
- (h) The CONTEXT glossary as naming vocabulary (compare/combine mode, baseline, what-if, instance, transfer event, readiness, alternative). AGENTS.md defines only compare and combine mode.

## CONTEXT.md

| File | Bytes | Section / claim | Class (R/E/J) | Replacement check or deletion rationale |
|---|---|---|---|---|
| CONTEXT.md | 25765 | Header: pointers to CLAUDE/AGENTS, docs/context, design docs, `docs/adr/` | R | File tree. AGENTS.md is auto-loaded. |
| CONTEXT.md | | At a glance: stack, six products, frontend-only, localStorage + share URLs | R | AGENTS.md intro, `package.json`. |
| CONTEXT.md | | At a glance: QA Worker is "the first sanctioned backend exception" | R (stale) | ADR-0001 and ADR-0002. Omits the Simulate API (stale 2). Rule is J2. |
| CONTEXT.md | | At a glance: PolyForm NC + commercial licence; illustration not advice; disclaimer publication-blocking | R | `LICENSE.md`, `COMMERCIAL_LICENSE.md`; J1, J9. |
| CONTEXT.md | | Glossary: compare/combine mode, workspace (singleton vs instance arrays, `STORAGE_KEY_V1/V2`, `Workspace` schemaVersion 2) | R + J | `src/domain/workspace.ts:92`, `src/storageKeys.ts:11-12`. AGENTS.md intro defines both modes. The vocabulary itself is J (h). |
| CONTEXT.md | | Glossary: baseline (`activeScenarioId === 'baseline'`), what-if (`whatif-` ids via `newScenarioId`), product instance (`${productId}-${random8}`), singleton view | R | `workspaceIdentity.ts`, `InstanceCommon` in `src/domain/instances.ts`, `singletonViewOfWorkspace` header in `portfolioProjection.ts`. |
| CONTEXT.md | | Glossary: transfer event types, `partial_transfer` not in schema, `paid_up` is a status, `transferEventKey` dedupe | R | `TransferEvent` union `instances.ts:11`. Naming a nonexistent type is noise (0 hits in `src`). |
| CONTEXT.md | | Glossary: capital policy (`buildInstanceCapitalPolicy`) | R | Its docstring in `portfolioTransfer.ts`. |
| CONTEXT.md | | Glossary: transfer settlement invariant (settled once per scenario at year start; a transfer never increases household capital; chronological order; `FULL_ORDER_SEARCH_*` budget; shortfall reporting) | E + R | Conservation is pinned by property T4 in `portfolioTransfer.property.test.ts`. The search budget is documented at `portfolioTransfer.ts:721`. `transfer-shortfall` is a readiness assumption id in code. Possible check: a property "sum of household capital after settlement ≤ before". |
| CONTEXT.md | | Glossary: paid-up, evidence state, provenance kind (type unions + mapping fn) | R | `InstanceCommon.status`, `EvidenceState`, `evidenceStateToProvKind` in `provenanceHelpers.ts`. |
| CONTEXT.md | | Glossary: input status; "absent = assumed; `unknown` never writes a value; typed 0 is an entered zero" | E | `src/domain/inputStatus.ts` sanitisers, `AngabenPage.numberEntry.test.tsx`, `UnknownNumberField` props. |
| CONTEXT.md | | Glossary: readiness; blocked household total suppressed in UI, CSV and PDF, never approximated | E + J | `selectResultReadiness` / `householdTotalBlockedLabels` in `resultReadiness.ts`. Possible check: one test asserting blank CSV cell + PDF label + UI "Noch offen" for the same blocked fixture. Not in AGENTS (b). |
| CONTEXT.md | | Glossary: plan summary, alternative (apply refused when stale), undo handle (one level, in memory, never persisted) | R + E | Docstrings in `planSummary.ts`, `portfolioState.ts` (`applyWhatIf`, `WorkspaceUndo`). "Never persisted" is E: the eslint storage rule confines writes to `storage.ts`. |
| CONTEXT.md | | Glossary: recommendation atom, combine context, funding headroom, Schicht 1/2/3 | R + J | `recommendations.ts`, `combineContext.ts`, `buildPortfolioFunding`, `src/content/terms.ts`. "Shared snapshot, do not rebuild" is J5. |
| CONTEXT.md | | Module ownership map (engine primitives, orchestration, combine submodules, app, content, features, ~60 rows) | R (stale) | File tree + module header docstrings. Stale 1. "Unchanged by the refactor" and "Sober D" labels are history. |
| CONTEXT.md | | Storage: `storage.ts` is the only load/save module; section list | E + R | eslint storage rule (`eslint.config.js:32-56`). Section comments in `storage.ts`. |
| CONTEXT.md | | Storage: migration posture (malformed v2 → defaults; bad share URL → null; bad library entries dropped) | R | `storage.ts` + storage tests. |
| CONTEXT.md | | Invariant: engine React-free, no `src/features` imports | E | eslint `src/engine` import restriction (AGENTS "Lints and tests already enforce"). |
| CONTEXT.md | | Invariants: rounding only where law requires; disclaimer session-only; brand | E + J | eslint engine rounding rule, `DisclaimerBanner.tsx` rule (`eslint.config.js:126`), `brandSurface.test.ts`; J3, J6. |
| CONTEXT.md | | Invariant: fair comparison compare-only; `expectedReturn` override semantics (absolute replace, ids preserved, AVD glidepath, stripped in singleton, MC out of scope, disclosed in exports) | J + R | J7. Override details: `instances.ts:34` docstring and `scenarioForInstance` in `portfolioProjection.ts`. |
| CONTEXT.md | | Invariants: combine context shared; `PRODUCT_REGISTRY` / `INVENTORY_PRODUCT_REGISTRY` sources of truth, edit both | J + E | J5. "Edit both" is E: `INVENTORY_PRODUCT_REGISTRY` is a mapped type over `MultiInstanceProductId` (`inventoryProductRegistry.ts:464`) and `PRODUCT_UI_REGISTRY: Record<ProductId,…>`, so `tsc -b` fails when one is missing. |
| CONTEXT.md | | Invariant: oracle goldens not updated without reason | J | J8. |
| CONTEXT.md | | "Where to start" table (21 rows) | R | Duplicates the ownership map. File tree. |
| CONTEXT.md | | Out of scope: backend/telemetry; licence gates; renaming "Rentenrechner"; calc/rule/rounding changes need their own issue | E + J | eslint network/cookie rules; J2, J9, J3. "Own issue for calculation changes" is not in AGENTS (a). |
| CONTEXT.md | | PKV in retirement (#390/#400); freiwillig GKV (#484) | R | Moved verbatim to `docs/model-decisions.md` §§ "Private health insurance…", "Freiwillig GKV…". Legal source / model limit, preserved. |

## docs/context/products.md

| File | Bytes | Section / claim | Class (R/E/J) | Replacement check or deletion rationale |
|---|---|---|---|---|
| docs/context/products.md | 8493 | Routing table (simulator, validator, domain types, tests, UI input) | R (stale) | `src/engine/products/` listing, `PRODUCT_REGISTRY`, `PRODUCT_UI_REGISTRY`. ETF UI path is wrong (stale 3). |
| docs/context/products.md | | Engine helpers per product (`calculateBavFunding`, `netBavPayout`, `classifyInsuranceMonthlyIncome`, …) | R | All named exports exist (grep-verified). Module docstrings. |
| docs/context/products.md | | Behavioral scope per product (statute one-liners) | R | Duplicate of `src/engine/products/README.md`. Statute cites in module docstrings. |
| docs/context/products.md | | Research sources table; "Adding a product" pointer | R | Root `*_RESEARCH.md` files exist. Pointer to README. |
| docs/context/products.md | | Historical basis fields: meaning, optional, nonnegative, may exceed market value; VP before partial exemption | R | `instances.ts:37-40` docstrings. Contract-draft bounds in `contractDraft.ts`. |
| docs/context/products.md | | Missing historical inputs block dependent net results; Leibrente/tax-free capital exempt; raw engine keeps placeholders, callers must consume readiness | E | `resultReadiness.ts`, `capitalTaxReadiness.ts` + tests. Possible check: a test that `simulatePortfolio` consumers in `src/app` route through readiness. |
| docs/context/products.md | | No basis inferred from current market value; historical principal never counted as new contributions | J | Model decision. Not stated in a docstring. Keep in `docs/model-decisions.md`. |
| docs/context/products.md | | Current-year surrender: proportional basis disposal, source-array order, target basis = after-tax injection; BMF EStH 2025 Anhang 22a I Rn. 61-64 | J (legal source) | `portfolioTransfer.ts:182,258` implements it, but no `src/` file cites Anhang 22a. Move to `docs/model-decisions.md`. Not preserved yet. |
| docs/context/products.md | | Future-dated surrender is incomplete; no alternate projection invented; preview delta null | R | `portfolioTransfer.ts:163-165` docstring + readiness. |
| docs/context/products.md | | `YearlyProjection.cumulativeTaxBasis` semantics; consumers (cashflow table, exports) | R | `src/domain/results.ts:27-30` docstring. |
| docs/context/products.md | | Combine CSV hypothetical liquidation + allowance apportionment; blank cells when blocked; capital-tax vs monthly readiness distinct; Simulate API excludes combine holdings | E + R | `exportProjection.ts`, `capitalTaxReadiness.ts`, csv export tests; ADR-0002 for the API scope. |

## docs/context/rules-and-tax.md

| File | Bytes | Section / claim | Class (R/E/J) | Replacement check or deletion rationale |
|---|---|---|---|---|
| docs/context/rules-and-tax.md | 13254 | Rule files table (`de2026.ts`, `legalConstants.ts`, `ruleMetadata.ts`, `index.ts`, when to edit) | R | File headers. `docs/rules-versioning.md` owns the workflow. The placement rule is J4. |
| docs/context/rules-and-tax.md | | Engine files by legal area (24 rows, statute → file → function) | R | All functions exist (grep-verified). Statute cites in docstrings. |
| docs/context/rules-and-tax.md | | Corrected values: GRV wizard EP estimate (47 079 → rule value, −9.37 %) | R | `inventoryHelpers.ts:78-95` docstring records the history. Git history. |
| docs/context/rules-and-tax.md | | Research and source references table | R | Root research files + `docs/validation.md`. |
| docs/context/rules-and-tax.md | | bAV monthly classification (math audit, Oct 2026) incl. sources, model limits, reproduction | R | Verbatim in `docs/model-decisions.md` §"bAV monthly classification". Legal source, preserved. |
| docs/context/rules-and-tax.md | | Retirement KV/PV as Sonderausgaben (#486) | R | Verbatim in `docs/model-decisions.md` §"Retirement KV/PV as Sonderausgaben". Legal source, preserved. |

## docs/context/ui.md

| File | Bytes | Section / claim | Class (R/E/J) | Replacement check or deletion rationale |
|---|---|---|---|---|
| docs/context/ui.md | 17766 | App-level routing tree; `/` plan vs `/vergleich`; prerendered vs dynamic | R | `useRoute.ts` union + `routeToPath`, `publicRouteRegistry.ts`, `App.tsx`. |
| docs/context/ui.md | | `pathToRoute` tests `/bearbeiten` before greedy bare `/vertrag/:id` | R | Comment at `useRoute.ts:187`. Route tests. |
| docs/context/ui.md | | "Add a route to the union, both conversion functions, the App dispatch, and the public registry" | E | `routeToPath` already ends in an exhaustive `const _exhaustive: never = route` default (`useRoute.ts`), so `tsc -b` enforces the conversion half; App dispatch is not covered. SEO registry tests cover public routes. |
| docs/context/ui.md | | Calculator layout tree (compare/combine branches, disclosures, PrintReport, LegalFooter) | R | `Calculator.tsx`. |
| docs/context/ui.md | | Input components table | R (stale) | `src/features/inputs/` listing. Stale 4; ETF row stale 3. |
| docs/context/ui.md | | Result components table | R (stale) | `src/features/results/` listing. Stale 5. |
| docs/context/ui.md | | Chart conventions: BreakEven line styles/legend; FeeDrag shares `LIFECYCLE_HORIZON_AGE`, no `afterTaxLumpSum`; MonteCarlo shared path | R + E | Component docstrings (as in claims.md). The shared horizon is E: both charts import the constant (`BreakEvenChart.tsx`, `FeeDragChart.tsx`). |
| docs/context/ui.md | | Cashflow and assumptions table (`makeRowAfterTaxBalance`, `CALCULATION_NOTES`) | R | `simulationSelectors.ts`, `calculationNotes.ts`. |
| docs/context/ui.md | | Shared UI primitives table | R (stale) | Stale 6. |
| docs/context/ui.md | | Reusable input sections (generic `value + onChange`) | R (stale) | `src/features/inputs/sections/` prop types. `InputsPanel` is gone (stale 7). |
| docs/context/ui.md | | Legal pages table | R | `src/features/legal/` files and their content. |
| docs/context/ui.md | | Provenance primitives | R | `provenance.tsx` exports. |
| docs/context/ui.md | | Disclaimer guardrail (sessionStorage, legacy-key cleanup, PDF first child, CSV `Hinweis` first) | E | eslint `DisclaimerBanner.tsx` override, `contractReturns.test.tsx:39` / `inert-app-boundary.test.tsx:211` (first child), `csvExport.ts:85` + `csvExport.test.ts`. |
| docs/context/ui.md | | App-layer hooks table; facade back-compat; re-run triggers | R (stale) | Hook files and their `useMemo` deps. Stale 8. `useSimulationViewModel.ts` is dead and could be deleted. |
| docs/context/ui.md | | Simplification surfaces (PlanOverview, wizard steps, picker placeholder reset, contract editor saves via `addPopulatedInstance`/`updateInstance`, alternatives) | R | Component docstrings and props. The save path is J5-style, enforced by the mutation API being the only workspace writer. |
| docs/context/ui.md | | `UnknownNumberField` contract; input status and readiness table; `employment` reconstructed, some provenance not carried | R | Component props, `inputStatus.ts`, `resultReadiness.ts`. "Never approximated" is the CONTEXT readiness row (E). |
| docs/context/ui.md | | Adding a UI input for a new product (4 steps) | E (stale) | `PRODUCT_UI_REGISTRY: Record<ProductId, ProductUiEntry>` (`productUiRegistry.tsx:113`) makes `tsc -b` fail on a missing entry. `scenarioSchema.ts` gates by `PRODUCT_IDS`. `InputsPanel` reference stale. |

## DESIGN.md

| File | Bytes | Section / claim | Class (R/E/J) | Replacement check or deletion rationale |
|---|---|---|---|---|
| DESIGN.md | 15985 | Design vision: cashflow pipeline salary → tax/SV → fees → accumulation → payout → tax/KV/PV → net | R | `/methode` page and README describe it. Code structure (`buildResult.ts`). |
| DESIGN.md | | Product scope v1 / out of scope v1 | R (stale) | History. Stale 10 (Monte Carlo). Backend line is J2. |
| DESIGN.md | | Principle: fair comparison at bAV net cost | J | J7. |
| DESIGN.md | | Principles: auditability, configurability (rules vs defaults separate), local-first | J + E | J4. Local-first is E (eslint network rules) + J2. |
| DESIGN.md | | Principle: conservative precision, "not a full BMF PAP engine" | R | `ruleMetadata.ts` replay limitations; `LEGAL_REVIEW.md`. |
| DESIGN.md | | Technical stack; `src/` structure tree | R (stale) | `package.json`, file tree. Stale 9. |
| DESIGN.md | | Data flow; domain types list | R | `simulateRetirementComparison` signature; `src/domain/index.ts`. |
| DESIGN.md | | Salary/bAV model; employer subsidy capped by employer SV saving | R | `calculateBavFunding` docstring; golden `estg-bav-contribution-limits` (§1a Abs. 1a cap case). |
| DESIGN.md | | Tax model: class I, no children, simplified zvE | R (stale) | Stale 15. `calculateVorsorgepauschale2026`, `calculateRetirementTax`. |
| DESIGN.md | | Social-security model; product models (ETF, bAV, private insurance tax modes, payout modes) | R | `de2026.ts`, `deriveInsuranceTaxMode`, `PayoutMode` types, product docstrings. |
| DESIGN.md | | UI: layout (calculator first), German UI, product colours | R (stale) | Stale 12. Colours are in registry metadata. German UI is in the copy catalog. |
| DESIGN.md | | UI: utilitarian dashboard style, avoid marketing-page styling | J | Design taste. Not in AGENTS (g); the landing page already partly overrides it. Delete unless the owner reaffirms it. |
| DESIGN.md | | Main visualizations implemented/planned | R (stale) | Stale 11. Components exist. |
| DESIGN.md | | Current defaults (profile, bAV, insurance, returns, inflation, payout) | R (stale) | `src/data/defaultScenario.ts`. Stale 13, 14. Returns 3/5/7 % match `defaultScenario.ts:126-128`. |
| DESIGN.md | | Legal and data references (BMF PAP, BetrAVG, EStG, SvEV, BBG, InvStG) | R | `LEGAL_REVIEW.md`, `de2026RulesMetadata` provenance. Legal sources, preserved. |
| DESIGN.md | | Deferred items; known limitations; next milestones | J (model limits) + R (stale) | Limits: Saxony PV is in `LEGAL_REVIEW.md:43-44`; class-I/stochastic lines are stale (15, 10). Deferred items belong in GitHub Issues. Milestones stale 16. |

## src/engine/products/README.md

| File | Bytes | Section / claim | Class (R/E/J) | Replacement check or deletion rationale |
|---|---|---|---|---|
| src/engine/products/README.md | 4056 | Product table | R (stale) | Directory listing + `PRODUCT_REGISTRY`. ETF UI stale 3. |
| src/engine/products/README.md | | Adding a product, steps 1-5 (`metadata` + `simulate`, validator, factories test, domain types + `ProductResult` union, registry entry) | E | `ProductId` is derived from registry literals. `ProductResult` union + `ScenarioAssumptions` key + `Record<ProductId,…>` registries make `tsc -b` fail on omissions. "Fed by `buildContext`" is the eslint products import rule. |
| src/engine/products/README.md | | Step 1: use full `SimulationContext` unless funding is fully known; ETF narrow context precedent | R | ADR-0003. |
| src/engine/products/README.md | | Step 6: add a row here and in `docs/context/products.md` | R | Self-referential doc maintenance. Disappears with the tables. |
| src/engine/products/README.md | | Shared infrastructure table; behavioral scope | R | `simulationContext.ts`, `buildResult.ts`, `primitives.ts`, `productManifest.ts` headers. Duplicate of products.md scope list. |

## docs/portfolio-schema-design.md

| File | Bytes | Section / claim | Class (R/E/J) | Replacement check or deletion rationale |
|---|---|---|---|---|
| docs/portfolio-schema-design.md | 15182 | Status: historical, but "binding"; deviation must update the note and prove v1/v2 round-trip | J + E | Round-trip is E (storage migration tests, `migrateV1ToV2`). "Binding note" is J (c), not in AGENTS. |
| docs/portfolio-schema-design.md | | §1 baseline vs what-if definitions; materialised-not-delta rationale; explicit re-base | J + R | Rationale is a design decision; behaviour is in `portfolioState.ts:208-260` docstrings (`derivedFromBaselineSnapshot`, rebase). Keep ≤3 lines if kept. |
| docs/portfolio-schema-design.md | | §1 schema code block (`Workspace`, `Scenario`, `WhatIfScenario`) | R (stale) | `src/domain/workspace.ts:92`. Stale 17. |
| docs/portfolio-schema-design.md | | §1 diff helper `diffScenario` planned | R (stale) | `src/app/scenarioDiff.ts`. Stale 17. |
| docs/portfolio-schema-design.md | | §2 instance arrays; `InstanceCommon` block; `instanceId` format; label not unique | R (stale) | `src/domain/instances.ts`. Stale 18. |
| docs/portfolio-schema-design.md | | §2 migration steps; deterministic `${productId}-singleton` id | R | `migrateV1ToV2` in `storage.ts`; comment at `portfolioState.ts:104`. |
| docs/portfolio-schema-design.md | | §2 adapter shape "(planned)"; aggregation location | R (stale) | Stale 19. |
| docs/portfolio-schema-design.md | | §2 test invariant: length-1 workspace byte-identical to singleton | E | `portfolioAdapter.test.ts:560` ("length-1 ETF workspace is byte-identical to compare-mode") and line 2067. |
| docs/portfolio-schema-design.md | | §3 storage-key table; v2-first load, v1 fallback | R (stale) | `src/storageKeys.ts`, `scenarioLibrary.ts:29`, `storage.ts:904-961`. Stale 20. |
| docs/portfolio-schema-design.md | | §3 share-URL v1 window "until 2027-01-01", keep one v1 round-trip test until then | J | Dated policy with no code anchor (stale 21). Possible E: a dated TODO or a test that fails after the date. It needs a decision now. |
| docs/portfolio-schema-design.md | | §3 validation order (migrate before `mergeDeep`) | R | `storage.ts` load path. |
| docs/portfolio-schema-design.md | | §4 paid-up / surrender representation; vintage branches read `contractStartYear` | R | `InstanceCommon.status`, per-product paid-up fields, `deriveInsuranceTaxMode`. |
| docs/portfolio-schema-design.md | | §5 rollout history; §6 open questions (labels, `visibleInstanceIds`, URL size, Versorgungswerk instance) | R | Git history. URL compaction is in `urlShare.ts`. The open Versorgungswerk question belongs in a GitHub issue. |

## docs/golden-coverage-audit.md

| File | Bytes | Section / claim | Class (R/E/J) | Replacement check or deletion rationale |
|---|---|---|---|---|
| docs/golden-coverage-audit.md | 10219 | Status / "use this when"; "do not tidy the goldens" | J | J8. |
| docs/golden-coverage-audit.md | | Oracle table (15 sourceIds, case counts) | R | `validationSources` in `src/test/externalGoldenFixtures.ts`. All 15 ids grep-verified. Counts drift. |
| docs/golden-coverage-audit.md | | Integration-test block table | R | `describe` blocks in `simulate.integration.test.ts` + committed `.snap`. |
| docs/golden-coverage-audit.md | | "Real coverage gaps?": 9 skip decisions with oracle-availability reasons | J (model limits) | Test-strategy judgment plus facts about which public calculators exist. Not in AGENTS (d) and not preserved elsewhere; fold the reasons into `docs/validation.md`. |
| docs/golden-coverage-audit.md | | Why it matters after migration (math untouched) | J | History, and it points back to J8. |
| docs/golden-coverage-audit.md | | Standing rules: additive `mergeDeep`; default-profile output change needs a test-diff comment; compare goldens byte-identical on combine-only change | E + J | Round-trip and byte-identity are E (storage tests, `portfolioAdapter.test.ts:560`, snapshot diff). The test-diff comment and compare-path check are J10. |

## docs/property-and-mutation-testing.md

| File | Bytes | Section / claim | Class (R/E/J) | Replacement check or deletion rationale |
|---|---|---|---|---|
| docs/property-and-mutation-testing.md | 9808 | Intro; property-suite table (files, A1-A8, F1-F7, T1-T5, C1-C7) | R | The four `*.property.test.ts` files and their test names. |
| docs/property-and-mutation-testing.md | | Discipline: in-domain generators, `it.each` boundaries, no broad monotonicity, real interfaces | J | Test-authoring judgment. Not in AGENTS (e). The sub-euro reason is already in `portfolioFunding.property.test.ts:111-116`. |
| docs/property-and-mutation-testing.md | | Discipline: fixed seeds via `propertyRunParams` | E | `src/utils/propertyRunConfig.ts`. Possible lint: `fc.assert` calls without a `propertyRunParams(...)` argument. |
| docs/property-and-mutation-testing.md | | Run config env vars (multiplier 1-8, seed 378, fail loudly) | R | `propertyRunConfig.ts:3-15` header + `resolvePropertyRunConfig`. |
| docs/property-and-mutation-testing.md | | Scheduled sweep (Mon 04:37 UTC, defaults 5/378, 20 min, separate mutation job) | R | `.github/workflows/property-sweep.yml:16,22,26,69,106` (verified). |
| docs/property-and-mutation-testing.md | | Known domain exclusion < 0.1 EUR/month (PAP rounding) | R (model limit) | Stated in `portfolioFunding.property.test.ts:111-116`. |
| docs/property-and-mutation-testing.md | | Deliberately not property-tested: Riester max-selection; out-of-domain guards | R | `riesterSpouse.test.ts` examples. |
| docs/property-and-mutation-testing.md | | Mutation pilot command, scope, window, report path | R | `stryker.pilot.json` `_comment` + `mutate`, `vitest.stryker.config.ts`, `package.json`. |
| docs/property-and-mutation-testing.md | | Killed-mutant list; baseline score table (69.95 %) | R | A point-in-time result from the original branch; it drifts and is regenerated by `npm run mutation:pilot`. |
| docs/property-and-mutation-testing.md | | Survivor classes 1-4 and "check new survivors against them first" | J | Triage judgment. Not in AGENTS (f). Keep 4 lines in `stryker.pilot.json` `_comment` or the config header if kept. |
| docs/property-and-mutation-testing.md | | Pitfalls: `.stryker-tmp` exclusion, gitignore, modest `numRuns` | E | `vite.config.ts:72` exclude exists. Possible test: assert the exclude glob in the vitest config. |

## docs/riester-spouse-funding.md

| File | Bytes | Section / claim | Class (R/E/J) | Replacement check or deletion rationale |
|---|---|---|---|---|
| docs/riester-spouse-funding.md | 3317 | Ownership: `riesterHousehold.ts`, `buildPortfolioFunding`, `solveRiesterOwnFromNet`, recommender sizes on household cash | R | `calculateRiesterHouseholdFunding` docstring `riesterHousehold.ts:92`; functions exist. |
| docs/riester-spouse-funding.md | | Rule bullets: per-saver ceiling, indirect minimum, refund allocation, payments above ceiling kept, `fundedAnnual` = deductible amount, readiness blocks on conflicting facts, prior-year income | R | `riesterSpouse.test.ts` pins them. `riesterHouseholdInputIssues` → readiness. `fundedAnnual` field in `workspace.ts:188`. Baseline-change note is git history. |
| docs/riester-spouse-funding.md | | Sources §10a(3)-(4), §79, §86 EStG; BMF 5.10.2023 Rn. 100-120; 1 700/110 example | R (legal source) | Cited in `riesterHousehold.ts:92`. Example pinned at `riesterSpouse.test.ts:128`. Preserved. |
| docs/riester-spouse-funding.md | | Remaining limitations (legacy only; payroll approximation; compare shows one contract; no funded/unfunded payout split; children to one person; interim UI note) | J (model limits) | Not preserved elsewhere. The UI note is `RiesterFundingLimitation.tsx`. Move the limits to `docs/model-decisions.md`. "Peter's handoff" is stale 24. |

## docs/user-scenarios.md

| File | Bytes | Section / claim | Class (R/E/J) | Replacement check or deletion rationale |
|---|---|---|---|---|
| docs/user-scenarios.md | 52937 | Why this document exists (products interact; "next euro" framing) | R | A historical redesign brief. It became `.scratch/archive/scenario-led-portfolio/PRD.md` and the shipped combine mode. |
| docs/user-scenarios.md | | Cross-cutting capabilities 1-7 | R | All shipped: storage/share URL, inventory, baseline/what-if, combine, plan summary, recommender, PDF/CSV. |
| docs/user-scenarios.md | | Persona spread table | R | The personas live on as seeds/fixtures (`productPresentation.ts`, `recommender.test.ts`, `baselineLifecycle.test.ts`). |
| docs/user-scenarios.md | | Scenarios 1-12 (persona, path, desired end state, capabilities) | R (stale) | Product brief, not a rule. Embedded legal numbers duplicate `de2026.ts`. One legal misstatement (stale 22). Agents never need it to change code. |
| docs/user-scenarios.md | | Capability matrix | R | Mostly shipped. Remaining gaps belong in GitHub Issues. |
| docs/user-scenarios.md | | Suggested development sequencing 1-12 | R (stale) | Git history; stale 23. |
| docs/user-scenarios.md | | Open design questions | R (stale) | Resolved by compare/combine mode, `whatIfs` + baseline, `partner`, `src/content/triggers.ts`, `src/app/recommendations.ts` (stale 23). |
