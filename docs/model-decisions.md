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
