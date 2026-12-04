# Model decisions and legal sources

Records moved out of the agent context maps (`docs/context/rules-and-tax.md`,
`CONTEXT.md`) when those were pruned in #510. They hold statute links, fetch
dates, model limits and reproduction numbers that the code docstrings cite; the
text is unchanged. Further model limits are in `LEGAL_REVIEW.md`.

## bAV monthly classification (math audit, October 2026)

`classifyBavMonthlyIncome` in `bavPayout.ts` is shared by the compare simulator
and `portfolioCombine.ts`. §3 Nr. 63 Direktversicherung, Pensionskasse and
Pensionsfonds payments enter the fully taxable §22 Nr. 5 channel, for every
mode. Direktzusage and Unterstützungskasse retain the §19 channel and its
Versorgungsfreibetrag. KV/PV classification remains independently §229 SGB V.

For §40b old contracts, lifelong pensions use the retirement-age Ertragsanteil,
even when the capital-payout eligibility flag is true. Nonlife payments reuse
the existing insurance gain-ratio base (with a zero loss floor); a confirmed
`pre2005EligibleTaxFree` flag makes that base zero. These amounts enter the
personal tariff as §22 income, never the §32d flat tax.

Primary sources checked on 2026-10-14:

- [§22 Nr. 5 EStG, DRV legal text](https://rvrecht.deutsche-rentenversicherung.de/SharedDocs/rvRecht/05_Normen_und_Vertraege/02_C-K/EStG/0022/0022_2025_01_01.html):
  Satz 1 (funded benefits), Satz 2 a/b (unfunded lifetime/other benefits),
  Satz 11 (narrow Pensionsfonds grandfather exception).
- [BMF EStH 2025, Anhang 1a I](https://amtliche-handbuecher.bundesfinanzministerium.de/esth/2025/B-Anhaenge/Anhang-01a/I/inhalt.html):
  Rn. 128 excludes Abgeltungsteuer for §22 Nr. 5; Rn. 145–147 distinguish
  lifetime Ertragsanteil from other insurance benefits and old-contract
  capital-payout eligibility.

Model limits: the schema does not represent mixed funded/unfunded portions or
already-paying §3 Nr. 66 commitments transferred into Pensionsfonds (Satz 11).
`pensionsfonds_3_63` is an ordinary funded contract, not that exception. For
nonqualifying old-contract nonlife benefits the existing proportional positive
gain model is retained; no vintage-specific interest ledger or loss deduction
is added. The tax pipeline's existing §22 Werbungskosten scope is outside this
classification correction. (Retirement KV/PV income-tax deductions were added
later by #486; see "Retirement KV/PV as Sonderausgaben" below.)

Reproduction: GRV €2,000/month plus funded bAV €1,000/month, retirement 2027,
single filing, active 2026 tariff: annual aggregate tax €4,452 → €4,828
(+€376); bAV marginal net before KV/PV €762.75 → €731.4166667/month.
Internal default-profile bAV net snapshots fall by €32/year (€2.6666667/month)
in each return scenario; capital, funding and lump-sum results stay unchanged.
The two-bAV combine example's aggregate tax is €8,931 → €8,965 (+€34/year).
External §19 tax oracle fixtures are unchanged. Tax formula model metadata is
unchanged because this fixes payout classification, outside its narrow scope.

The frozen scenario suite changes 19 of 27 cases, exclusively 306 tax stages
and 174 net stages (480 of 5,872 total); funding, accumulation, KV/PV and all
external anchors are unchanged. For example `combine-single-bav/single-conversion`
annual aggregate tax rises €59/€66/€76 in conservative/baseline/optimistic
returns; household net falls €4.9166667/€5.5/€6.3333333 per month. These are
intentional internal regression re-pins caused by removing §19 allowances.

## Retirement KV/PV as Sonderausgaben (#486, November 2026)

Basic KV and PV contributions the retiree bears are deductible Sonderausgaben
under §10 Abs. 1 Nr. 3 a/b EStG, beyond the §10 Abs. 4 Höchstbetrag
(https://www.gesetze-im-internet.de/estg/__10.html, fetched 2026-11-29).
`calculateRetirementTax` deducts `RetirementIncomeComponents.deductibleKvPvAnnual`
in addition to the §10c Pauschbetrag and reports it as
`vorsorgeaufwendungenKvPv`. The pipeline does not derive the amount; callers
compute KV/PV first:

- `projectStatutoryPension` (`grv.ts`): the pension's own KV/PV (KVdR half
  rate, or freiwillig §240 net of the §106 SGB VI Zuschuss) plus the PKV
  premium net of the same Zuschuss.
- `calculateMonthlyRetirementPayout`: household KV/PV from
  `householdRetirementKvPvDeductibleAnnual`, computed independently without
  and with the payout (BBG displacement is not double-counted), routed by
  `pensionBaselineType`. The marginal tax is signed.
- Lump-sum helpers: baseline KV/PV plus the KV/PV paid in the payout year
  (12 months of the bAV §229 spread; for freiwillig versicherte 12 months of
  the pAV capital's 1/120 spread, §5 Abs. 4 Beitragsverfahrensgrundsätze
  Selbstzahler). Cash charges and deductions share `retirementKvPvSources`.
  Fünftelregelung with a negative remaining zvE uses §34 Abs. 1 Satz 3 EStG;
  Soli is assessed on the annual ESt after §34.
- `combinePortfolio`: aggregate household KV/PV plus PKV cost; the statutory
  pension's standalone tax uses its standalone KV/PV (matching compare mode);
  each instance's "without" side recomputes household KV/PV with the instance
  removed. Signed instance tax shares; mixed signs keep each instance's own
  marginal and spread the residual by magnitude.

Reproduction (single, childless, KVdR, Zusatzbeitrag 2.9 %, €24,000 GRV, 2026
cohort): KV/PV €259/month, ESt €1,576 → €829/year, net €1,609.67 →
€1,671.92/month. Default-profile compare snapshots rise accordingly (bAV basis
net €372 → €418/month; AVD, Riester, Basisrente and pAV nets and the bAV/pAV
lump sums also rise). Model limits are listed in `LEGAL_REVIEW.md`.

## Private health insurance in retirement (#390, #400)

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

## Freiwillig GKV in retirement (#484)

`calculateRetirementKvPv` charges freiwillig members the full §240 SGB V rate
on the GRV and nets out the §106 Abs. 1/2 SGB VI Zuschuss (half of
allgemeiner + kassenindividueller Zusatzbeitragssatz on the pension), reported
as `statutoryPensionKvSubsidyMonthly`. Below the BBG the net KV burden on the
GRV therefore equals the KVdR half rate; above it the BBG caps the
contribution, not the subsidy (no §106 Abs. 3 ceiling for GKV members), and
compare and combine mode agree; PV on the GRV is not
subsidised (§59 SGB XI) and every other income source keeps the full §240 rate.

## From `docs/context/products.md`

### Existing ETF and private-insurance tax basis

`InstanceCommon.historicalCostBasisEUR` records acquisition costs of the current
ETF holdings or premiums already paid into an insurance contract. It is optional
for old saved workspaces, nonnegative, and may exceed current market value.
`historicalVorabpauschaleEUR` records the ETF holding's previously assessed
Vorabpauschalen before partial exemption, not tax paid; an explicit zero is valid.
The contract editor exposes both inputs with unknown handling. Missing historical
inputs block dependent plan net results through `selectResultReadiness`; insurance
Leibrente (Ertragsanteil) and tax-free old-contract capital payouts do not need
premium basis for monthly results. No basis is inferred from current market value.
The capital policy carries these amounts separately from initial capital and
transfer basis injections. Historical principal feeds tax basis only, never
reported new user contributions. Historical Vorabpauschalen enter the cumulative
credit once, then newly assessed amounts accumulate normally.

The engine's numeric result types retain their existing incomplete-input
placeholders; callers consuming raw `simulatePortfolio` results must also consume
readiness rather than publish a net value from missing historical tax inputs.
The public Simulate API accepts compare-mode inputs, which do not include these
combine-only current holdings. Current-year insurance surrender allocates historical premium basis in the same
proportion as gross contract capital disposed, removes that basis from the source,
and reinvests only proceeds after haircut and tax. Repeated withdrawals consume
remaining capital and basis in source-array order. The target receives a new
basis equal to its after-tax injection, not the source's historical principal.
See [BMF EStH 2025, Anhang 22a I, Rn. 61–64](https://stberh.bundesfinanzministerium.de/esth/2025/B-Anhaenge/Anhang-22a/I/inhalt.html).

Future-dated insurance surrender is explicitly incomplete and blocks dependent
net results. Its tax basis cannot currently be valued consistently for every
return scenario / Monte Carlo path; no separate baseline-return projection is
invented. The raw engine retains its legacy numeric estimate for compatibility, without
claiming forecast-valued basis; readiness prevents publishing that estimate. Current-year surrender and annuity baselines without surrender remain
supported. Applied decision previews check both baseline and applied readiness;
unavailable results carry a null delta and reason through the cache and UI.


Yearly historical-basis outputs use `YearlyProjection.cumulativeTaxBasis`: the
basis at that specific row, after opening principal, transfer injections and
proportional disposals. An absent field means it equals that row's cumulative
new product contributions, preserving old result/fixture compatibility. The
cashflow table and both export projection modes consume this row basis rather
than a final-horizon basis or the new-contribution total alone.

Combine CSV yearly ETF net capital is a hypothetical full liquidation for each
scenario/year. Its allowance is apportioned from the actual row's liquidation
demand (basis and VP credit included), independently of future payout demand.
The caller supplies joint filing explicitly from `workspace.baseline.partner`.
Readiness-blocked CSVs keep dependent yearly net capital and ETF payout gain,
allowance, tax and net cells blank. The remaining-allowance recommendation uses
current accumulation-year taxable VP, excluding historical credits and applying
partial exemption; future payout rows are used only after accumulation ends.


Monthly readiness and capital-tax readiness are distinct. The shared
`capitalTaxReadinessForInstance` uses the same input-status resolution and
insurance tax classifier as monthly readiness, but ignores monthly payout mode:
an Ertragsanteil annuity can show its monthly net while its hypothetical capital
liquidation stays unavailable without historical premiums. Explicit zero basis
is valid; opening zero and tax-free pre-2005 capital need no historical basis.
Combine details and export projection apply this per-metric check. A household
block also hides monthly tax tooltips and dependent break-even notes.

## From `docs/riester-spouse-funding.md`

### Remaining limitations

This is legacy Riester only. AVD's regime and its statutory values are unchanged.
The income-tax base still uses the existing payroll approximation. Compare mode
accepts the second person's taxable income explicitly and displays only the
selected contract's allocated support; use combine mode for both contracts.
Without spouse facts, the legacy single-person compare approximation remains
and the visible interim note applies.

The retirement model still does not distinguish funded and unfunded Riester
payout components. Child attribution remains all entered children to one
person. These product questions are recorded in Peter's handoff, not decided
by this funding patch. The interim UI note remains in a removable component.

## From `docs/golden-coverage-audit.md`

### Real coverage gaps?

> **Conclusion: none that warranted adding a black-box case before the schema migration, and none that warrant adding one now.**

Below is the conservative reasoning, item by item, against the temptation to
"top up" the goldens prophylactically.

| Candidate gap | Decision | Reasoning |
|---|---|---|
| Literal numbers for Basisrente / AVD / Riester in the default-profile end-to-end block | **Skip.** | Already locked in `simulate.integration.test.ts.snap` (committed). A drift would surface as a snapshot diff in the PR. Adding literal duplicates would be cosmetic and counts as "tidying" — out of scope. |
| Other bAV `Durchführungsweg` branches (`direktzusage`, `unterstuetzungskasse`, `40b_alt`, `pensionskasse_3_63`, `pensionsfonds_3_63`) | **Skip.** | `deriveBavLumpSumTaxMode` is unit-tested per branch in `bav.test.ts`. End-to-end coverage uses `direktversicherung_3_63` (the default). Adding new branches as oracles requires a calculator that distinguishes routes (Bayerisches LfSt does not). The unit-test net is sufficient. |
| `calculateRetirementKvPv` against an external KV/PV calculator | **Skip.** | No widely-available oracle covers multi-source retirement-phase KV/PV with BBG-proportional scaling. The proportional apportionment is a documented modeling choice (see `LEGAL_REVIEW.md`); unit tests exercise the branches. An "oracle" here would have to be a homegrown spreadsheet, which would not add information. |
| AVD / Riester payout (§22 Nr. 5 EStG) against an external oracle | **Skip.** | No public calculator exposes §22 Nr. 5 routing for AVD or Riester payouts cleanly. Funding-side coverage is strong (ZfA-Rechner). Payout side is unit-tested and locked end-to-end via the snapshot file. |
| Working-phase Splittingtarif (married Steuerklasse III) | **Skip.** | The salary engine models Steuerklasse I (single). Splittingtarif is exercised end-to-end at retirement only, where it is covered (Bayerisches LfSt rows). |
| Below-Sockelbetrag Riester proration | **Skip.** | The ZfA-Rechner does not accept inputs that fail the Sockelbetrag, so an external oracle is not available. Documented as a modeling choice and unit-tested. |
| Pre-2005 private insurance lump-sum tax-free path | **Skip.** | Branching is unit-tested (`insurance.test.ts`). End-to-end is locked via integration snapshots when the contract-vintage flag is set. The Bayern oracle covers Ertragsanteil, which is the more impactful branch. |
| Negative-return ETF payout schedule (#45 fix) | **Skip.** | Unit-tested in `etfPayout.test.ts`. Integration snapshots cover positive-return scenarios; negative-return is a guard, not a default. |
| Per-product `valueMultipleOnUserCost` | **Skip.** | Not pinned in literal numbers, but trivially derivable from the locked numerator/denominator. Adding a separate oracle line would be circular. |

