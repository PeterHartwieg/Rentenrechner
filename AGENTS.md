# RentenWiki.de (`Rentenrechner`)

German retirement calculator comparing ETF, bAV, private insurance, Basisrente, Altersvorsorgedepot, and Riester against GRV (React, TypeScript, Vite; frontend-only plus two Cloudflare Workers under `workers/`).

## Commands & Verification

```bash
npm run verify:focused  # PR default: changed-file lint, tsc -b, related/changed tests, conditional route/worker/build checks
npm run verify          # Full suite (lint, vitest, route-coverage, worker typecheck/test, build, check:dist); gates main deploy
npm run scenario:report # Frozen scenario regression suite -> artifacts/ (update only via `npm run scenario:update -- --reason "..."`)
```

- `npm run verify:focused` auto-escalates to `npm run verify` on >40 files, `src/rules/**`, `src/domain/**`, `src/test/**`, configs/lockfiles, `.github/workflows/**`, or the `full-ci` PR label; docs-only diffs skip checks after `npm audit`. Production deploys on `main` run `npm run verify` before `wrangler deploy` via Cloudflare Workers Builds.
- `npm run build` / `npm run verify` regenerates `public/og/*.png` via `prebuild`. Run `git checkout -- public/og/` before staging unless OG images were intentionally changed.
- `tsc -b` (run by `verify` / `verify:focused`) catches errors `npx tsc --noEmit` misses — notably `synthesizeProductResult` (`src/app/recommenderCandidates/types.ts`, which uses `as ProductResult`) and Recharts tooltip types.

## Compliance & Product Guardrails

PR reviewers treat violations in this section as merge-blocking (P0):

- **Public brand:** Use `RentenWiki.de` (or `RentenWiki` in tight UI copy) across all user-visible surfaces (titles, copy, OG tags, share-URL slugs, PDF/CSV headers) and ASCII filenames (`rentenwiki-export.csv`). Keep `Rentenrechner` in code symbols, npm package, paths, and historical docs.
- **Disclaimer:** `DisclaimerBanner` (`src/features/workspace/DisclaimerBanner.tsx`) uses `sessionStorage`, not `localStorage`. Keep the disclaimer as the first child of `#print-report` (`src/features/results/PrintReport.tsx`), the first section of `buildExportCsv` (`src/utils/csvExport.ts`), and present in `README.md`.
- **Backend boundary & no PII:** The calculator stays offline-capable with state in localStorage and share-URLs. Do not add network calls, auth, cookies, analytics, telemetry, or PII collection outside the three sanctioned triggers: `qa.rentenwiki.de` (ADR-0001), `api.rentenwiki.de/simulate` (ADR-0002), and planned ephemeral OCR upload. Any new endpoint requires an ADR and GDPR-by-design.
- **Statutory values:** Keep year-specific values in `src/rules/de2026.ts` and cross-year statutory constants in `src/rules/legalConstants.ts`. Do not hardcode statutory literals in `src/engine/`, `src/app/`, or `src/features/`.
- **License:** PolyForm Noncommercial 1.0.0 (`LICENSE.md`, `COMMERCIAL_LICENSE.md`); default new features to free unless intentionally commercial-gated.

## Core Calculation & Architecture Invariants

PR reviewers treat violations here as strong objections (P1):

- **UI rounding boundary:** Engine code returns full-precision floats; apply statutory rounding (e.g. `floorEuro(zvE)`) only where law requires it. Round for display in `<NumberField>` (`src/ui/NumberField.tsx`), `formatCurrency`/`formatPercent` (`src/utils/format.ts`), or chart `tickFormatter`.
- **Fair-comparison invariant (compare mode only):** Compare-mode ETF and private insurance always invest `bavFunding.monthlyNetCost`; `ScenarioAssumptions.contributionInput` only changes which quantity the user types (`syncMonthlyContributions` re-derives the shared anchor every call, pinned by `src/utils/syncContributions.test.ts`). Combine mode intentionally honors per-instance `monthlyContribution` via `BuildContextOverrides` and optional per-instance `expectedReturn`.
- **Single tax & payout pipelines:** Route all retirement-phase taxable income through `calculateRetirementTax` (`src/engine/retirementTax.ts`, `retirementYear` required); route monthly net payouts (bAV, pAV, certified pension, Basisrente) through `calculateMonthlyRetirementPayout` (`src/engine/retirementPayout.ts`, keeping lump-sum helpers separate); share private-insurance monthly classification via `classifyInsuranceMonthlyIncome` (`src/engine/insurancePayout.ts`) and bAV lump-sum routing via `deriveBavLumpSumTaxMode` (`src/engine/bavPayout.ts`) across compare and combine modes.
- **Shared contexts & registries:** Product simulators consume `ctx` from `buildContext` (`src/engine/simulationContext.ts`) or a sanctioned narrow context defined there (ADR-0003) rather than calling funding helpers directly. Combine and recommender share `buildCombineContext` (`src/engine/combineContext.ts`) and `portfolioFunding.ts`. `PRODUCT_REGISTRY` (`src/engine/productRegistry.ts`) is the single source of truth (`ProductId` derived from `metadata.id`; null-guard `getProductMeta(id)` in UI); keep `src/engine/` React-free.
- **Extension & storage boundaries:** Add new accumulation behavior to `AccumulationPolicy`, not top-level `ScenarioAssumptions`. Route saved state and scenario-library loads through `migrateAndValidateState` (`src/storage.ts`); `mergeDeep` intentionally preserves explicit empty `visibleProducts: []`.
- **Subtle traps:**
  - `returnScenarios[0]` is `konservativ` (3 %), not `basis` (5 %) — look up `find(s => s.id === 'basis') ?? returnScenarios[0]`.
  - `projectAccumulation` sums both `capitalInjections` and `costBasisInjections` into `totalContributionsBeforeFees`; do not populate both with the same proceeds (certified inbound transfers omit `costBasisInjections`).
  - Do not update external oracle snapshots (`simulate.integration.test.ts` and dedicated oracle tests) unless the issue explicitly establishes that the old oracle was wrong. For combine-mode bugs, add paired tests covering both compare-mode singleton and combine-mode multi-instance/transfer paths; for CSV/PDF bugs, assert exported cells/blanks directly.

## Documentation Map

Read these on demand rather than scanning the tree:

| When working on… | Read |
|---|---|
| Glossary, module ownership, combine/compare overview | `CONTEXT.md` |
| Product simulators, validators, historical tax basis | `docs/context/products.md`, `src/engine/products/README.md` |
| Tax, social-security, bAV/KV/PV rules & research map | `docs/context/rules-and-tax.md`, `docs/rules-versioning.md` |
| Routes, UI components, readiness, chart conventions | `docs/context/ui.md` |
| Deep engine modeling notes, UI rounding table, Recharts/type gotchas, CI & review scope | `docs/engineering-reference.md` |
| Scenario regression baselines & oracle coverage | `docs/scenario-reports.md`, `docs/golden-coverage-audit.md`, `docs/validation.md` |
| Property/mutation testing or yearly SEO rule updates | `docs/property-and-mutation-testing.md`, `docs/seo/yearly-update-checklist.md` |
| Architecture decisions & schema history | `docs/adr/`, `docs/portfolio-schema-design.md` |

## Agent skills

- Issue tracker: GitHub Issues (`PeterHartwieg/Rentenrechner`) — see `docs/agents/issue-tracker.md`.
- Triage labels: default vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`) — see `docs/agents/triage-labels.md`.
- Domain docs: single-context (`CONTEXT.md` + `docs/adr/`) — see `docs/agents/domain.md`.
