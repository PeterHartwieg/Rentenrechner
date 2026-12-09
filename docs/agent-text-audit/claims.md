# Claim-level classification of the root instructions (#510)

Source: `CLAUDE.md` on `main` at `26a4e1e` (49 385 bytes). `AGENTS.md`
(37 761 bytes) is a drifted copy of the same text for Codex: it lacks the
agent-PR guardrails and still describes the QA Worker as the only backend, so
every claim below applies to both. `CONTEXT.md` and `docs/context/*` repeat most
of the architecture claims; their sections are classified at the end.

Classes: **R** restates code, types, tests, config or another doc (delete).
**E** mechanically enforceable (converted to a check, prose deleted).
**J** irreducible judgment call (kept only if concise; the number is its rule in the new `AGENTS.md`).

## CLAUDE.md

| Section / claim | Class | Where it lives now |
|---|---|---|
| Intro: stack, frontend-only, backend planned | R | 2 lines in `AGENTS.md` (orientation) |
| "First-read map: CONTEXT.md" | — | decided by the ablation (domain set) |
| About: free tool, donations, `docs/donation-setup.md`, `support.ts` | R | `README.md`, `docs/donation-setup.md` |
| About: PolyForm NC licence, commercial licence contact | R | `LICENSE.md`, `COMMERCIAL_LICENSE.md`, `README.md` |
| About: public brand `RentenWiki.de`, ASCII filenames | E + J | `src/seo/brandSurface.test.ts` (shell + every public route head), copy catalog `brand-drift` check; J3 |
| About: internal name "Rentenrechner" stays in code | J | J3 |
| Guardrail 1: not advice, disclaimer session-collapsible, first in PDF/CSV, README | E + J | eslint `no-restricted-globals` on `DisclaimerBanner.tsx` (no `localStorage`), `csvExport.test.ts` (section 0), `Calculator.readiness-export.test.tsx` / `PrintReport.test.tsx` (first child); J1 for "never weaken" |
| Guardrail 1: licence obliges brokers to indemnify | R | `COMMERCIAL_LICENSE.md` |
| Guardrail 2: licence posture shapes features | J | J9 |
| Guardrail 3: no PII without backend story | E + J | eslint: `fetch`/`XMLHttpRequest`/`WebSocket`/`EventSource`, `new Image()`, `sendBeacon`, `document.cookie` outside `workerSubmit.ts`; J2 |
| Agent-PR guardrail 1: wrong-number-fix PR body | J | J10 |
| Agent-PR guardrail 2: paired compare/combine and export-cell tests | J | J10 |
| Agent-PR guardrail 3: oracle snapshots | J | J8 (a CI check would need the issue body; not mechanical) |
| Agent-PR guardrail 4: name an invariant for polish fixes | J (low value) | dropped: ceremony with no reader; the ablation found no use (see REPORT) |
| Backend boundary: no backend, no accounts/telemetry/cookies | E | eslint network/cookie rules |
| Backend boundary: QA Worker, Simulate API details | R | ADR-0001, ADR-0002 |
| Backend boundary: OCR upload planned | R | `BACKLOG.md` / GitHub issue scope |
| Backend boundary: stack, offline, GDPR constraints | J | J2 |
| Review P0: disclaimer, network, PII, brand | E | as above |
| Review P0: statutory values only in `src/rules/` | J | J4 (literal detection has too many false positives to lint) |
| Review P1: engine rounding | E | eslint `Math.round`/`toFixed`/`Intl` in `src/engine` (5 sanctioned disables with reasons) |
| Review P1: fair comparison | E + J | `src/utils/syncContributions.test.ts`; J7 |
| Review P1: `calculateRetirementTax`, `calculateMonthlyRetirementPayout`, `buildCombineContext`, `AccumulationPolicy` single pipelines | J | J5 |
| Review P1: `PRODUCT_REGISTRY`, `ProductId` derived | R | the type is derived from registry literals |
| Review P1: simulators must not call funding helpers | E | eslint `no-restricted-imports` in `src/engine/products/**`; 2 pre-existing exceptions, finding F1 |
| Review P1: storage only via `migrateAndValidateState` | E | eslint `localStorage`/`sessionStorage` access outside the owner list |
| Review: out of scope list | R | reviewer default behaviour |
| Commands list | R | `package.json`; 3 lines kept |
| Scenario baselines deliberate | E + J | `scenario:update` refuses a dirty tree and requires `--reason`; J8 |
| `public/og` PNG side effect | J | "Working copy" line |
| CI working mode (focused vs full, schedules, deploy gate) | R | `scripts/ci-focused.mjs`, `.github/workflows/*.yml` |
| Quick navigation (37 rows) | R | file tree; module docstrings |
| Key files (33 rows) | R | file tree; module docstrings |
| UI rounding boundary (`NumberField`, `formatCurrency`, `formatPercent`) | R + J | J6 |
| Chart conventions: lifecycle, fee-drag, Monte Carlo semantics | R | component docstrings in `BreakEvenChart.tsx`, `FeeDragChart.tsx`, `MonteCarloPanel.tsx` |
| Chart conventions: Recharts `TooltipContentProps`, render-prop, `useFeedbackTarget` object | R | `tsc -b` already fails on all three, and `verify:focused` runs `tsc -b` |
| Non-obvious: retirement tax pipeline, payout cascade, KV/PV apportionment, Vorsorgepauschale, bAV two-pass | R | docstrings in `retirementTax.ts`, `retirementPayout.ts`, `salary.ts`; J5 for "do not bypass" |
| Non-obvious: `getProductMeta` returns `undefined` | R | its return type |
| Non-obvious: empty `visibleProducts` survives reload | R | `storage` tests |
| Non-obvious: fee model split, RIY is a decimal | R | `FeeModel` / `ProductResult` types and docstrings |
| Non-obvious: `capitalInjections` vs `costBasisInjections` | R | `portfolioTransfer.test.ts` guard |
| Non-obvious: Beitragsdynamik geometric sum | R | `accumulation.ts` |
| Non-obvious: payout modes per product | R | types; Basisrente `afterTaxLumpSum = null` |
| Non-obvious: external oracle goldens | J | J8 |
| Non-obvious: `returnScenarios[0]` is not basis | E | eslint `no-restricted-syntax` + `pickReturnScenario()` (11 call sites migrated) |
| Non-obvious: `ProductResult` shape gap (`as ProductResult` cast) | E | `synthesizeProductResult` now uses `satisfies`; tsc flags a missing field |
| Non-obvious: `BavFundingResult` synthesized in `recommenderCandidates/bav.ts` | R (stale) | the code no longer does this |
| Product gotchas: bAV lump-sum routing, insurance classification, KVdR vs freiwillig | R | `deriveBavLumpSumTaxMode`, `classifyInsuranceMonthlyIncome`, `netBavPayout` docstrings |
| `AvailabilityEntry.label` must not start with "ab " | E | `vergleichDetailAvailability.test.ts` |
| Current state (launch, features shipped) | R | git history, `README.md` |
| Agent skills: issue tracker, labels, domain docs | — | decided by the ablation (process set) |

## CONTEXT.md and docs/context

| Section | Class |
|---|---|
| CONTEXT: project at a glance | R (duplicate of the root intro) |
| CONTEXT: domain glossary (compare/combine mode, baseline/what-if, instance, transfer event, evidence state, combine context) | J (vocabulary) |
| CONTEXT: module ownership map, where to start | R (file tree, docstrings) |
| CONTEXT: cross-cutting invariants | R (duplicate of CLAUDE.md) + J5–J8 |
| CONTEXT: out of scope, PKV/freiwillig GKV modelling notes | J (modelling decisions; also in issue #390/#400/#484 threads) |
| products.md: routing table, engine helpers, adding a product | R (`PRODUCT_REGISTRY`, `src/engine/products/README.md`) |
| products.md: research sources | R (pointers to root research records) |
| rules-and-tax.md: rule files, engine files by legal area | R |
| rules-and-tax.md: corrected values, bAV classification audit, KV/PV Sonderausgaben | R (history; the values are in `src/rules/` with tests) |
| ui.md: routing, layout, component map, hooks | R (`useRoute.ts`, file tree) |
| ui.md: disclaimer guardrail | E (see above) |
