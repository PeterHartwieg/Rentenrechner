# RentenWiki.de (repo: Rentenrechner)

German retirement calculator comparing ETF, bAV, private insurance, Basisrente,
Altersvorsorgedepot and Riester. React + TypeScript + Vite, frontend-only
(localStorage + share URLs). Compare mode = one singleton scenario; combine mode
= a workspace of per-product contract instances.

## Commands

- `npm run verify:focused`: the PR check (lint, `tsc -b`, related tests) against `origin/main`.
- `npm run verify`: full suite, before deploy or broad changes.
- `npx vitest run <file>`; type-check with `npx tsc -b` (stricter than `--noEmit`).

Lints and tests already enforce: no positional `returnScenarios[0]`, saved state
only through `src/storage.ts`, no frontend network/cookie/beacon calls, no money
rounding or React/app imports in `src/engine`, product simulators fed by
`buildContext`, disclaimer placement, brand in public copy. If a check fires,
fix the code; do not add an exception without saying why in the PR.

## Judgment rules (not machine-checked; reviewers treat 1–4 as merge-blocking)

1. **Not advice.** Output is an illustration. Never weaken the disclaimer
   (session-collapsible only; first block of every PDF/CSV export; README notice).
2. **Backend boundary.** Only the ADR-sanctioned backends (`docs/adr/`) may be
   called. Any new endpoint, PII, analytics, cookie or persisted identifier needs
   a GDPR-by-design ADR first.
3. **Brand.** User-visible copy says `RentenWiki.de` (`RentenWiki` in tight UI);
   "Rentenrechner" stays only in internal identifiers, paths and design docs.
4. **Statutory values live in `src/rules/`.** Year-specific values go in the
   `deYYYY.ts` rule set, cross-year constants in `legalConstants.ts`. A statutory
   literal in `src/engine`, `src/app` or `src/features` is a bug.
5. **One pipeline per concern; extend, never bypass.** Retirement income tax:
   `calculateRetirementTax`. Monthly retirement payouts (bAV, pAV, AVD/Riester,
   Basisrente): `calculateMonthlyRetirementPayout`; lump sums stay separate.
   Statutory pension and KV/PV routing for combine mode and the recommender:
   `buildCombineContext`. Cross-instance caps: `portfolioFunding.ts`. Product
   identity: `PRODUCT_REGISTRY`. New accumulation behaviour: `AccumulationPolicy`.
6. **Engine precision.** The engine returns full-precision floats; round only
   where the law requires it, and format in `src/utils/format.ts` / `<NumberField>`.
7. **Fair comparison (compare mode).** Every product invests the same net cost as
   bAV (`bavFunding.monthlyNetCost`). Combine mode honours each contract's own
   contribution instead.
8. **Oracles and baselines.** Do not update external-oracle snapshots
   (`simulate.integration.test.ts`, golden fixtures) unless the issue says the old
   oracle was wrong; a fix that breaks an oracle is wrong. Scenario baselines
   change only via `npm run scenario:update -- --reason "..."`.
9. **License posture.** Flag features that mainly help commercial users (bulk
   export, white-label, batch runs) in the PR; the default is free.
10. **Wrong-number fixes.** The PR body names the invariant kept, one affected
    surface (UI metric, CSV column, PDF row) and the regression test. Combine-mode
    fixes also test the compare-mode singleton path; export fixes assert the
    exported cell.

## Working copy

`npm run build` regenerates `public/og/*.png` and test runs on Windows flip
`.snap` line endings; do not commit either.

Issues live in GitHub Issues for `PeterHartwieg/Rentenrechner`.
