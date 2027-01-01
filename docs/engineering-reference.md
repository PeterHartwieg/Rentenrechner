# Engineering Reference

On-demand reference for cross-cutting engine modeling choices, UI formatting and Recharts gotchas, CI behavior, and PR review scope. High-level invariants live in `AGENTS.md`; the module ownership map and glossary live in `CONTEXT.md`.

## Engine Modeling Notes & Gotchas

- **KV/PV proportional apportionment over BBG:** When aggregate retirement income exceeds the monthly KV/PV BBG, `calculateRetirementKvPv` scales contributions proportionally across sources. No statute mandates priority for single-member cases — this is a documented modeling choice.
- **Monthly payout BBG headroom stacking:** `calculateMonthlyRetirementPayout` (`src/engine/retirementPayout.ts`) stacks `otherMonthlyIncome + grvBaselineMonthly` for §240 SGB V freiwillig-GKV BBG headroom consistently across all four monthly channels (bAV, pAV, certified pension, Basisrente). Keep lump-sum helpers (`afterTaxBavLumpSum`, `insuranceLumpSumBreakdown`, `afterTaxCertifiedPensionLumpSum`) separate; do not fold them into the monthly primitive.
- **KVdR vs. freiwillig on bAV payouts:** `netBavPayout(..., kvdrMember)` applies the §226(2) Freibetrag under KVdR, whereas freiwillig (§240 SGB V) charges KV on the full amount. PV is identical in both.
- **bAV lump-sum tax routing:** `deriveBavLumpSumTaxMode` (`src/engine/bavPayout.ts`) is the single source of truth: §3 Nr. 63 → full marginal rate (no Fünftelregelung); §40b a.F. eligible → tax-free; Direktzusage / Unterstützungskasse → Fünftelregelung. KV/PV via §229 SGB V 1/120 spreading applies to all modes.
- **Private insurance monthly income classification:** `deriveInsuranceTaxMode(contractStartYear, runtimeYears, retirementAge)` yields `pre2005 | halbeinkuenfte | abgeltungsteuer`. `classifyInsuranceMonthlyIncome` (`src/engine/insurancePayout.ts`) owns the effective monthly classification across both compare and combine modes: Ertragsanteil override for `payoutMode === 'leibrente'` in all contract eras (including pre-2005), gain ratio with loss floor otherwise, and `taxableAnnual: 0` for pre-2005 capital payouts.
- **Vorsorgepauschale & PKV salary deduction:** `SalaryResult.vorsorgepauschale` deducts RV + GKV + PV only (not AV). The PKV branch uses actual `pkvMonthlyPremium` + `pPVMonthlyPremium` as Teilbeträge and deducts net PKV cost (premium − §257 subsidy) from `annualNet`.
- **bAV two-pass funding:** `calculateBavFunding` (`src/engine/salary.ts`) estimates employer subsidy, computes total bAV against §3 Nr. 63 / §1 SvEV limits, and reruns salary with corrected effective limits via iterative fixed-point (≤20 iterations).
- **Fee model split:** `FeeModel` splits `wrapperAssetFee` (Versicherungsmantel) and `fundAssetFee` (TER); `projectAccumulation` uses their sum. `pensionPayoutFeePct` deducts from gross monthly Leibrente/Zeitrente before tax/KV/PV (bAV + pAV only). `accumulationRiy` on `ProductResult` is a decimal (`0.012` = 1.2 % p.a.), not percentage points.
- **Beitragsdynamik convention:** When `contributionGrowth.annualRate > 0`, `acquisitionCostPct` is computed off the geometric-sum Beitragssumme `c × 12 × ((1+r)^Y − 1) / r`. For bAV, the §3 Nr. 63 / §1 SvEV cap and statutory subsidy are computed from year-1 inputs and held constant (documented approximation).
- **Payout modes:** bAV and pAV support `leibrente` / `zeitrente` / `kapitalverzehr`. ETF is fixed to `kapitalverzehr`. Basisrente prohibits capital payout (`afterTaxLumpSum = null`; only `leibrente` / `zeitrente`). Net tax + KV/PV pipeline is identical across modes; only the gross figure differs.
- **Fair-comparison numerical postcondition:** In `{ kind: 'avd-own' }`, `syncMonthlyContributions` derives the shared net-cost anchor by fixed-point iteration on every call (never cache it). Equality is a numerical postcondition with a measured worst-case residual of 0.0933 EUR/month at the pension BBG (pinned in `src/utils/syncContributions.test.ts`).
- **`capitalInjections` vs. `costBasisInjections`:** `capitalInjections` grows the pot without implying cost basis; `costBasisInjections` extends tracked cost basis without injecting capital. `projectAccumulation` sums both into `totalContributionsBeforeFees`, so populating both with the same proceeds double-counts basis. Certified inbound transfers omit `costBasisInjections` (guarded in `src/engine/portfolioTransfer.test.ts`).
- **`BaseProductResult` field propagation:** When adding a field to `BaseProductResult` (`src/domain/results.ts`), update: (1) `src/domain/results.ts`, (2) `src/engine/buildResult.ts`, (3) downstream consumers such as `src/engine/portfolioCombine.ts`, (4) `synthesizeProductResult` in `src/app/recommenderCandidates/types.ts` (uses `as ProductResult`, so `npx tsc --noEmit` misses missing fields and downstream gain-ratio math silently yields `NaN`; `tsc -b` catches it), and (5) manual `ProductResult` test fixtures.
- **`returnScenarios[0]` ordering:** `defaultAssumptions.returnScenarios` is ordered `[konservativ, basis, optimistisch]`. Always resolve `basis` by id (`find(s => s.id === 'basis') ?? returnScenarios[0]`; see `pickBasisScenario` in `src/app/recommender.ts`). `simulateContractDecision` in `src/app/optimiereVorsorge.ts` pairs baseline and applied on the same scenario.

## UI Display & Chart Gotchas

### UI rounding boundary

| Surface | Rule |
|---|---|
| `<NumberField>` (`src/ui/NumberField.tsx`) | Use for numeric inputs bound to engine output. Decimals default from `step`; pass `decimals={n}` to override. Do not bind raw floats to hand-rolled `<input>`. |
| Currency in JSX | `formatCurrency(value, decimals=0)` (`src/utils/format.ts`). Use 2 decimals only when cents matter (oracles, fee deltas). |
| Percent in JSX | `formatPercent(value, decimals=1)`. Pass the ratio (`0.024`), not the multiplied value. |
| `<ResultMetric>` | Caller pre-formats values. |
| Chart axis ticks | Recharts `tickFormatter` (typically `formatCurrency` rounded to 1k). |

Fix raw-float UI leaks at the display formatter, not inside the engine.

### Recharts & QA-target `tsc -b` conventions

Use `src/features/results/BreakEvenChart.tsx` as the canonical Recharts template (and `src/ui/charts/useChartDensity.ts` for viewport density tokens). Three recurring `tsc -b` errors to avoid:

1. Import `TooltipContentProps` (not `TooltipProps`) from `recharts/types/component/Tooltip`.
2. Pass Recharts tooltips as render props (`content={(props) => <MyTooltip {...props} />}`), not JSX elements.
3. Call `useFeedbackTarget` with an object `{ id, label, precision }` (not a bare string) and spread `{ targetProps }` onto the host element.

### Product availability copy mirror

In `src/content/productAvailabilityCopy.ts`, `AvailabilityEntry.label` should not start with `"ab "` — both `src/features/vergleich-detail/VergleichDetailCard.tsx` and its `src/features/results/PrintReport.tsx` mirror prepend `"Verfügbar ab "` (and the print mirror uses separate CSS classes that need updating alongside the web card).

## CI Working Mode

- **PR checks (`.github/workflows/pr-verify.yml`):** Required `verify` job runs `npm run verify:focused` against the PR base SHA plus `npm audit --omit=dev --audit-level=high` under read-only permissions (safe for untrusted forks). Manual `workflow_dispatch` supports `suite: focused|full` (default `full`). Automatic escalation rules live in `scripts/ci-focused.mjs`.
- **Main & scheduled runs (`.github/workflows/main-verify.yml`, `property-sweep.yml`):** Pushes to `main` and scheduled runs (11:17 / 23:17 UTC) execute full `npm run verify` and both audits; scheduled runs skip when the current SHA already has a green full run. Weekly property/mutation sweeps skip unchanged `main` relative to the last green scheduled run. Scenario artifacts come from `main` full runs. Failed `main` full runs open or comment on an assigned `ci-red` issue and close it on the next green run.
- **Production deploy gate:** Cloudflare Workers Builds (configured in the Cloudflare dashboard, not in this repo) runs `npm run verify` before `npx wrangler deploy` on `main`. Non-production branch builds run `npm run build` + `wrangler versions upload`.

## PR Review Scope

P0 (merge-blocking) and P1 (strong objection) invariants are defined in `AGENTS.md`. Out of scope for blocking review:

- Style nits, formatting preferences, and naming bikesheds.
- Test additions for already-passing behavior (suggest, do not block).
- Refactoring opportunities in unrelated code (comment, do not block).
- Documentation phrasing (unless it violates a P0 brand or disclaimer rule).
