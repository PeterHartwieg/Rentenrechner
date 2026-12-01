import type {
  AltersvorsorgedepotFundingResult,
  BasisrenteFundingResult,
  BavFundingResult,
  BavLumpSumTaxMode,
  EtfAssumptions,
  GermanRules,
  PersonalProfile,
  RiesterFundingResult,
  SalaryResult,
  ScenarioAssumptions,
  StatutoryPensionResult,
} from '../domain'
import type { AccumulationResult } from './accumulation'
import { calculateBasisrenteFunding } from './basisrente'
import { calculateAvdFunding } from './altersvorsorgedepot'
import { calculateRiesterFunding } from './riester'
import { calculateBavFunding, } from './salary'
import { deriveBavLumpSumTaxMode } from './bavPayout'
import { deriveInsuranceTaxMode } from './insurancePayout'
import { projectStatutoryPension } from './grv'

export interface SimulationContext {
  profile: PersonalProfile
  assumptions: ScenarioAssumptions
  rules: GermanRules
  /** Calendar year when the user reaches retirementAge. Used for cohort-table lookups. */
  payoutYear: number
  yearsToRetirement: number
  bavFunding: BavFundingResult
  /** Salary result after all active bAV instances; singleton path uses bavFunding.salaryWithBav. */
  salaryForOtherFunding: SalaryResult
  bavLumpSumTaxMode: BavLumpSumTaxMode
  /** Derived from contract start year, runtime, and retirement age — excludes 'ertragsanteil'
   *  (that mode is set internally by netInsurancePayout when payoutMode === 'leibrente'). */
  insuranceTaxMode: 'pre2005' | 'halbeinkuenfte' | 'abgeltungsteuer'
  basisrenteFunding: BasisrenteFundingResult
  altersvorsorgedepotFunding: AltersvorsorgedepotFundingResult
  /** Combine-mode per-year AVD funding after household bonus allocation. */
  altersvorsorgedepotFundingSchedule?: readonly AltersvorsorgedepotFundingResult[]
  riesterFunding: RiesterFundingResult
  /**
   * Combine-mode per-year Riester funding schedule, owned by
   * `buildPortfolioFunding`. Singleton compare mode leaves this undefined and
   * derives each year from its single assumption block.
   */
  riesterFundingSchedule?: readonly RiesterFundingResult[]
  statutoryPension: StatutoryPensionResult
  /**
   * Gross GRV pension at retirement (EUR/month). Threaded into every product's
   * standalone marginal-tax pipeline as `statutoryPensionAnnual` so the bracket
   * the product income lands in reflects the realistic combined retirement
   * income — not just the product taxed alone below the Grundfreibetrag.
   * Per-product user-input `monthlyOtherRetirementIncome` (= manual extra,
   * fully taxable) stacks ON TOP of this.
   */
  grvGrossMonthlyPension: number
  /**
   * Shared retirement health-insurance status — drives KV/PV treatment for AVD,
   * Riester, and Basisrente payouts. KVdR Pflichtversicherte owe no KV/PV on
   * sonstige-Einkünfte payouts; freiwillig_gkv pay the full §240 SGB V rate; PKV
   * never pays statutory KV/PV. Defaults to 'kvdr' when not set.
   */
  retirementHealthStatus: 'kvdr' | 'freiwillig_gkv' | 'pkv'
  /**
   * Optional stochastic high-risk market path for Monte Carlo runs. Each entry is
   * one accumulation-year gross return. Product-specific fees, wrappers, tax
   * treatment, and AVD glidepath allocation still apply on top.
   */
  marketReturnPath?: readonly number[]
  /**
   * Per-instance capital policy assembled by `simulatePortfolio` from the active
   * instance's `currentValueEUR` and inbound/outbound `transferEvents`. Built by
   * `buildInstanceCapitalPolicy` in `portfolioTransfer.ts`.
   *
   * Product simulators forward these fields into their `BuildProductPolicy` so
   * `projectAccumulation` honors them. Singleton compare-mode and the legacy
   * `simulateRetirementComparison` path leave this `undefined` and behaviour
   * matches existing oracle goldens byte-identically.
   */
  instanceCapitalPolicy?: InstanceCapitalPolicy
  /** See `BuildContextOverrides.certifiedContractStartYear`. */
  certifiedContractStartYear?: number
  /**
   * Combine-mode ETF per-instance monthly user cost. When set, the ETF simulator
   * uses this instead of `bavFunding.monthlyNetCost` for both `monthlyUserCost`
   * and `monthlyProductContribution`. Leaving `undefined` preserves the
   * compare-mode fair-comparison invariant.
   */
  etfMonthlyUserCostOverride?: number
  /**
   * Insurance per-instance monthly user cost override (combine-mode only).
   *
   * Set by `simulatePortfolio` from `InsuranceInstance.monthlyContribution`,
   * mirroring the ETF pattern. Leaving `undefined` preserves the compare-mode
   * fair-comparison invariant (insurance follows `bavFunding.monthlyNetCost`).
   */
  insuranceMonthlyUserCostOverride?: number
  /**
   * Combine-mode shared §20 Abs. 9 EStG Sparerpauschbetrag (allocation owned by
   * `portfolioAllowance.ts`).
   *
   * When set, the ETF simulator forwards `(yearIndex)` lookups to both
   * (a) the accumulation Vorabpauschale tax pass and (b) the payout-phase
   * Abgeltungsteuer cascade. `yearIndex` is 0-based — for accumulation it
   * counts contract years from the first projection year; for payout it
   * counts retirement years from age `retirementAge`. The two phases share the
   * same yearly seed but exercise different ranges, so callers pre-compute a
   * dense per-instance schedule covering both spans.
   *
   * Compare-mode and length-1 portfolios leave this `undefined`; the engine
   * falls back to `rules.capitalGains.saverAllowance` per call (legacy
   * single-allowance-per-account behaviour).
   */
  etfSaverAllowanceOverride?: (yearIndex: number) => number
}

/**
 * Per-instance capital policy derived from `InstanceCommon.currentValueEUR` and
 * cross-instance `transferEvents` — see `portfolioTransfer.ts`.
 *
 * Year numbering matches `AccumulationPolicy` — year 1 = first projection year
 * (which corresponds to calendar year `rules.year + 0`). The adapter converts
 * absolute calendar years on `TransferEvent.year` into 1-based contract years
 * when populating these arrays.
 */
export interface InstanceCapitalPolicy {
  initialCapital?: number
  /** Remove the same fraction of basis as capital on each withdrawal. */
  proportionalCostBasisWithdrawals?: boolean
  initialCostBasis?: number
  initialVorabpauschale?: number
  capitalInjections?: { year: number; amount: number }[]
  capitalWithdrawals?: { year: number; amount: number }[]
  costBasisInjections?: { year: number; amount: number }[]
  /**
   * Known §22 Nr. 5 split of certified inflows from AV-Depot / Riester
   * sources (#498). Read by the certified-contract ledger only; the capital
   * itself moves through `capitalInjections`.
   */
  certifiedInjectionComponents?: {
    year: number
    amount: number
    unsubsidisedCapital: number
    unsubsidisedContributions: number
    /** Calendar year the transferred Satz 2 tranche counts from. */
    startYear?: number
  }[]
}

/**
 * Adjust a product's guaranteed principal for capital moved by transfer events.
 * The source must not keep guaranteeing principal it transferred away, while a
 * guaranteed target contract inherits the injected principal.
 *
 * With the accumulation `projection`, each withdrawal reduces the guarantee
 * base by the FRACTION of the balance it disposes (withdrawal ÷ capital
 * available at that year start): a full transfer after losses clears the
 * guarantee on the transferred holdings instead of leaving the euro gap
 * guaranteed. Without a projection (or when the available capital was not
 * recorded) the legacy euro-for-euro reduction applies.
 */
export function guaranteePrincipalAfterTransfers(
  basePrincipal: number,
  policy?: InstanceCapitalPolicy,
  projection?: Pick<AccumulationResult, 'totalProductContributions' | 'rows'>,
): number {
  const injections = policy?.capitalInjections ?? []
  const withdrawals = policy?.capitalWithdrawals ?? []
  const sumAt = (entries: readonly { year: number; amount: number }[], year?: number) =>
    entries.reduce((sum, entry) => (year === undefined || entry.year === year ? sum + entry.amount : sum), 0)
  if (!projection || withdrawals.length === 0) {
    return Math.max(0, basePrincipal + sumAt(injections) - sumAt(withdrawals))
  }
  // Principal not stemming from in-horizon product contributions (existing
  // capital, initial transfer capital).
  const existingPrincipal = basePrincipal - projection.totalProductContributions
  const years = [...new Set([...injections, ...withdrawals].map((entry) => entry.year))].sort((a, b) => a - b)
  let transferAdjustment = 0
  for (const year of years) {
    // Accumulation applies same-year injections before withdrawals.
    transferAdjustment += sumAt(injections, year)
    const withdrawn = sumAt(withdrawals, year)
    if (withdrawn <= 0) continue
    const capitalBefore = projection.rows[year - 1]?.capitalBeforeTransferWithdrawals
    const contributionsBefore = year >= 2
      ? projection.rows[year - 2]?.cumulativeProductContributions ?? 0
      : 0
    const principalBefore = Math.max(0, existingPrincipal + contributionsBefore + transferAdjustment)
    if (capitalBefore === undefined) {
      transferAdjustment -= withdrawn
    } else if (capitalBefore > 0) {
      transferAdjustment -= principalBefore * Math.min(1, withdrawn / capitalBefore)
    }
  }
  return Math.max(0, basePrincipal + transferAdjustment)
}

/**
 * Optional overrides for buildContext (Group G issue 03 — additive only).
 *
 * Used by `simulatePortfolio` to inject pre-computed funding shares for the
 * active per-product instance, so cross-instance caps (bAV §3 Nr. 63 + §1 SvEV,
 * Basisrente §10 Abs. 3, Riester §10a / §86) can be applied at the workspace
 * level before per-instance simulation.
 *
 * Existing callers (simulateRetirementComparison, every test, every direct
 * call) pass nothing and behave identically. The legacy path is preserved.
 */
export interface BuildContextOverrides {
  /**
   * Pre-computed bAV funding for the active bAV instance. When provided,
   * replaces the bAV funding that buildContext would otherwise calculate from
   * `assumptions.bav`. Used so the fair-comparison invariant (ETF + pAV invest
   * `bavFunding.monthlyNetCost`) reflects the cross-instance cap apportionment.
   */
  bavFundingOverride?: BavFundingResult
  /**
   * Pre-computed Basisrente funding for the active instance. Similar shape.
   * Optional — when missing, buildContext falls back to deriving from
   * `assumptions.basisrente`.
   */
  basisrenteFundingOverride?: BasisrenteFundingResult
  /** Pre-computed Altersvorsorgedepot funding for the active instance. */
  altersvorsorgedepotFundingOverride?: AltersvorsorgedepotFundingResult
  /** Portfolio-owned per-year AVD funding for the active instance. */
  altersvorsorgedepotFundingScheduleOverride?: readonly AltersvorsorgedepotFundingResult[]
  /** Pre-computed Riester funding for the active instance. */
  riesterFundingOverride?: RiesterFundingResult
  /** Portfolio-owned per-year Riester funding for the active instance. */
  riesterFundingScheduleOverride?: readonly RiesterFundingResult[]
  /** Aggregate post-bAV salary baseline for combine-mode downstream funding. */
  salaryForOtherFundingOverride?: SalaryResult
  /**
   * Combine mode: recorded conclusion year of the active certified contract
   * (Riester). Drives the §20 Abs. 1 Nr. 6 Satz 2 half rule of the §22 Nr. 5
   * Satz 2 split (#498).
   */
  certifiedContractStartYear?: number
  /**
   * Per-instance starting capital + transfer-event injections / withdrawals.
   * Built by `buildInstanceCapitalPolicy` in `portfolioTransfer.ts` and forwarded
   * onto `SimulationContext.instanceCapitalPolicy` for each product simulator to
   * apply via `BuildProductPolicy`.
   */
  instanceCapitalPolicy?: InstanceCapitalPolicy
  /**
   * Per-instance ETF monthly user cost (combine-mode only).
   *
   * In compare-mode the fair-comparison invariant ties ETF gross to
   * `bavFunding.monthlyNetCost` (see CLAUDE.md "Non-obvious architecture").
   * In combine-mode each ETF instance can carry its own `monthlyContribution`
   * because the user is modeling actual independent contracts; the adapter sets
   * this override and the ETF simulator prefers it over `bavFunding.monthlyNetCost`.
   * Leaving this `undefined` (every legacy caller does) preserves byte-identical
   * compare-mode oracle goldens.
   */
  etfMonthlyUserCostOverride?: number
  /**
   * Insurance per-instance monthly user cost override (combine-mode only).
   *
   * Set by `simulatePortfolio` from `InsuranceInstance.monthlyContribution`.
   * Leaving this `undefined` (every legacy caller does) preserves byte-identical
   * compare-mode oracle goldens (insurance follows `bavFunding.monthlyNetCost`).
   */
  insuranceMonthlyUserCostOverride?: number
  /**
   * Combine-mode shared Sparerpauschbetrag schedule for the active ETF instance
   * (allocation owned by `portfolioAllowance.ts`). See
   * `SimulationContext.etfSaverAllowanceOverride`. Compare-mode never sets this
   * and falls back to the per-call full allowance.
   */
  etfSaverAllowanceOverride?: (yearIndex: number) => number
}

export function buildContext(
  profile: PersonalProfile,
  assumptions: ScenarioAssumptions,
  rules: GermanRules,
  overrides?: BuildContextOverrides,
): SimulationContext {
  const bavFunding = overrides?.bavFundingOverride
    ?? calculateBavFunding(
      profile,
      rules,
      assumptions.bav,
      1,
      assumptions.statutoryPension,
    )
  const salaryForOtherFunding =
    overrides?.salaryForOtherFundingOverride ?? bavFunding.salaryWithBav
  const payoutYear = rules.year + (profile.retirementAge - profile.age)
  const contractRuntimeYears = payoutYear - assumptions.insurance.contractStartYear
  const insuranceTaxMode = deriveInsuranceTaxMode(
    assumptions.insurance.contractStartYear,
    contractRuntimeYears,
    profile.retirementAge,
    assumptions.insurance.oldContractTaxFreeEligible,
  )
  const bavLumpSumTaxMode = deriveBavLumpSumTaxMode(
    assumptions.bav.durchfuehrungsweg,
    assumptions.bav.pre2005EligibleTaxFree,
  )
  // Schicht-1 cap: when the user is in a Versorgungswerk, their VW contributions (not GRV)
  // count toward the §10 Abs. 3 EStG cap. For Beamtenpension/none: no pension contributions.
  const { pensionBaselineType, versorgungswerkMonthlyContribution, versorgungswerkEmployerMonthly } =
    assumptions.statutoryPension
  let pensionSystemAnnualContributionOverride: number | undefined
  if (pensionBaselineType === 'versorgungswerk') {
    pensionSystemAnnualContributionOverride =
      ((versorgungswerkMonthlyContribution ?? 0) + (versorgungswerkEmployerMonthly ?? 0)) * 12
  } else if (pensionBaselineType === 'beamtenpension' || pensionBaselineType === 'none') {
    pensionSystemAnnualContributionOverride = 0
  }
  // All three Schicht-2/-1 funding calculations share the same salary zvE base from bavFunding.
  const basisrenteFunding = overrides?.basisrenteFundingOverride
    ?? calculateBasisrenteFunding(
      rules,
      salaryForOtherFunding,
      assumptions.basisrente,
      pensionSystemAnnualContributionOverride,
    )
  const altersvorsorgedepotFunding = overrides?.altersvorsorgedepotFundingOverride
    ?? calculateAvdFunding(
      rules,
      salaryForOtherFunding,
      assumptions.altersvorsorgedepot,
      { profile },
    )
  const riesterFunding = overrides?.riesterFundingOverride
    ?? calculateRiesterFunding(rules, salaryForOtherFunding, assumptions.riester, profile)

  const grvProjection = projectStatutoryPension(
    profile,
    rules,
    assumptions.statutoryPension,
    bavFunding.estimatedMonthlyGrvReduction,
    payoutYear,
  )

  return {
    profile,
    assumptions,
    rules,
    payoutYear,
    yearsToRetirement: profile.retirementAge - profile.age,
    bavFunding,
    salaryForOtherFunding,
    bavLumpSumTaxMode,
    insuranceTaxMode,
    basisrenteFunding,
    altersvorsorgedepotFunding,
    altersvorsorgedepotFundingSchedule:
      overrides?.altersvorsorgedepotFundingScheduleOverride,
    riesterFunding,
    riesterFundingSchedule: overrides?.riesterFundingScheduleOverride,
    statutoryPension: grvProjection,
    grvGrossMonthlyPension: grvProjection.grossMonthlyPension,
    retirementHealthStatus: assumptions.statutoryPension.retirementHealthStatus ?? 'kvdr',
    instanceCapitalPolicy: overrides?.instanceCapitalPolicy,
    certifiedContractStartYear: overrides?.certifiedContractStartYear,
    etfMonthlyUserCostOverride: overrides?.etfMonthlyUserCostOverride,
    insuranceMonthlyUserCostOverride: overrides?.insuranceMonthlyUserCostOverride,
    etfSaverAllowanceOverride: overrides?.etfSaverAllowanceOverride,
  }
}

// ---------------------------------------------------------------------------
// Narrow per-product calculation context — ETF (issue #380)
// ---------------------------------------------------------------------------

/**
 * Assumption slice the ETF simulator actually reads. `ScenarioAssumptions`
 * satisfies this structurally, so the compare-mode adapter can forward the
 * full object without copying; the combine-mode adapter passes exactly the
 * three fields the simulator consumes (no neutralised bAV / Basisrente /
 * AVD / Riester / insurance / statutory-pension inputs).
 */
export interface EtfCalculationAssumptions {
  etf: EtfAssumptions
  inflationRate: number
  retirementEndAge: number
}

/**
 * Narrow typed calculation context for the ETF simulator — first product
 * migrated off the six-product `SimulationContext` (issue #380).
 *
 * The interface is the complete, closed set of inputs the ETF calculation
 * consumes: profile (ages), rules, the ETF assumption slice, the payout
 * horizon, an explicit monthly net user cost, and the three per-instance
 * add-ons (market path, capital policy, shared saver allowance). Everything
 * else `buildContext` computes — bAV two-pass funding, Basisrente / AVD /
 * Riester funding, GRV projection, lump-sum tax modes — is irrelevant to the
 * ETF math and is deliberately absent, so the combine-mode per-instance path
 * no longer has to fabricate neutralised unrelated-product inputs to reach it.
 *
 * Build via `buildEtfCalculationContext` (explicit inputs, combine path) or
 * `etfContextFrom` (adapter over the full compare-mode context). Both
 * converge on the same shape; the ETF simulator accepts nothing else.
 */
export interface EtfCalculationContext {
  profile: PersonalProfile
  rules: GermanRules
  assumptions: EtfCalculationAssumptions
  /** Calendar years from today to `profile.retirementAge`. Derived, not passed. */
  yearsToRetirement: number
  /**
   * Monthly net cash the user pays into THIS ETF contract (EUR/month).
   * Compare mode: the fair-comparison anchor `bavFunding.monthlyNetCost`.
   * Combine mode: the instance's own `monthlyContribution` (0 when paid-up or
   * unset — matching the previous neutralised-bAV fallback, which was 0).
   */
  monthlyUserCost: number
  /** Stochastic Monte-Carlo market path (see `SimulationContext.marketReturnPath`). */
  marketReturnPath?: readonly number[]
  /** Per-instance transfer/capital policy (see `SimulationContext.instanceCapitalPolicy`). */
  instanceCapitalPolicy?: InstanceCapitalPolicy
  /** Per-year §20 Abs. 9 EStG shared allowance (see `SimulationContext.etfSaverAllowanceOverride`). */
  saverAllowanceOverride?: (yearIndex: number) => number
}

export interface BuildEtfCalculationContextInput {
  profile: PersonalProfile
  rules: GermanRules
  assumptions: EtfCalculationAssumptions
  monthlyUserCost: number
  marketReturnPath?: readonly number[]
  instanceCapitalPolicy?: InstanceCapitalPolicy
  saverAllowanceOverride?: (yearIndex: number) => number
}

/**
 * Build the narrow ETF context from explicit inputs — the combine-mode entry.
 *
 * `yearsToRetirement` is derived here from the profile with the same formula
 * `buildContext` uses, so the two adapters cannot drift.
 */
export function buildEtfCalculationContext(
  input: BuildEtfCalculationContextInput,
): EtfCalculationContext {
  return {
    profile: input.profile,
    rules: input.rules,
    assumptions: input.assumptions,
    yearsToRetirement: input.profile.retirementAge - input.profile.age,
    monthlyUserCost: input.monthlyUserCost,
    marketReturnPath: input.marketReturnPath,
    instanceCapitalPolicy: input.instanceCapitalPolicy,
    saverAllowanceOverride: input.saverAllowanceOverride,
  }
}

/**
 * Compare-mode adapter: extract the narrow ETF context from a full
 * `SimulationContext`.
 *
 * This is the single place the fair-comparison invariant is expressed for the
 * ETF: absent a combine-mode override, ETF invests the bAV net-cost anchor.
 * Compare mode never sets `etfMonthlyUserCostOverride`, so the fallback keeps
 * the invariant; combine mode passes its real per-instance amount via
 * `buildEtfCalculationContext` instead.
 */
export function etfContextFrom(ctx: SimulationContext): EtfCalculationContext {
  return buildEtfCalculationContext({
    profile: ctx.profile,
    rules: ctx.rules,
    assumptions: ctx.assumptions,
    monthlyUserCost: ctx.etfMonthlyUserCostOverride ?? ctx.bavFunding.monthlyNetCost,
    marketReturnPath: ctx.marketReturnPath,
    instanceCapitalPolicy: ctx.instanceCapitalPolicy,
    saverAllowanceOverride: ctx.etfSaverAllowanceOverride,
  })
}
