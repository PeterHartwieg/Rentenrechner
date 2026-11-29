import type {
  GermanRules,
  InsuranceTaxMode,
  PayoutMode,
  PensionBaselineType,
  PersonalProfile,
} from '../domain'
import { ertragsanteilByAge, halbeinkuenfteMinAgeForContractStartYear, legalConstants } from '../rules/legalConstants'
import type { LumpSumDeductionBreakdown } from './lumpSumBreakdown'
import {
  baselineRetirementKvPvDeductibleAnnual,
  calculateMarginalRetirementTax,
  calculateMonthlyRetirementPayout,
  calculateProfileRetirementKvPv,
  healthStatusFromKvdrFlag,
  retirementIncomeBase,
  retirementKvPvSources,
} from './retirementPayout'

/**
 * Calendar years from `contractStartYear` to the payout year.
 * Mirrors simulationContext.ts: payoutYear = currentYear + (retirementAge - currentAge).
 * Used by both the simulation context and the rules engine — single source so they
 * can never drift.
 */
export function computeRuntimeYearsAtRetirement(
  contractStartYear: number,
  currentYear: number,
  currentAge: number,
  retirementAge: number,
): number {
  const payoutYear = currentYear + (retirementAge - currentAge)
  return payoutYear - contractStartYear
}

// Derives the private-insurance tax treatment from the contract year, accumulation period, and retirement age.
// pre2005: §52 Abs. 28 EStG a.F. — payout is tax-free. Requires contractStartYear < 2005,
//   oldContractTaxFreeEligible = true (user-confirmed: ≥5 annual premiums, capital payout),
//   AND contractRuntimeYears ≥ 12.
// halbeinkuenfte: §20 Abs. 1 Nr. 6 EStG — ≥12-year contract, payout at the age
// threshold for the contract year (60 for pre-2012 contracts, 62 from 2012):
// only half the gain taxable at personal income tax rate.
// abgeltungsteuer: §20 Abs. 2 EStG — all other post-2004 contracts: full gain at 25% Abgeltungsteuer.
export function deriveInsuranceTaxMode(
  contractStartYear: number,
  contractRuntimeYears: number,
  retirementAge: number,
  oldContractTaxFreeEligible = true,
): 'pre2005' | 'halbeinkuenfte' | 'abgeltungsteuer' {
  const { pre2005YearBoundary, halbeinkuenfteMinRuntimeYears } = legalConstants.insurance
  const halbeinkuenfteMinAge = halbeinkuenfteMinAgeForContractStartYear(contractStartYear)
  if (
    contractStartYear < pre2005YearBoundary &&
    oldContractTaxFreeEligible &&
    contractRuntimeYears >= halbeinkuenfteMinRuntimeYears
  ) {
    return 'pre2005'
  }
  if (contractRuntimeYears >= halbeinkuenfteMinRuntimeYears && retirementAge >= halbeinkuenfteMinAge) {
    return 'halbeinkuenfte'
  }
  return 'abgeltungsteuer'
}

/**
 * Effective tax mode + annual taxable amount of one private-insurance MONTHLY
 * payout. This classification is the single owner shared by compare mode
 * (`netInsurancePayout` / `netInsurancePayoutFull`) and combine mode
 * (`portfolioCombine`) so identical contracts classify identically in both
 * modes.
 */
export interface InsuranceMonthlyIncomeClassification {
  /**
   * Tax mode entering `calculateRetirementTax`. `'ertragsanteil'` for every
   * lifelong payout (§22 Nr. 1 Satz 3 Buchst. a Doppelbuchst. bb EStG — applies to ALL contract eras,
   * even pre-2005); otherwise the resolved contract tax mode.
   */
  effectiveTaxMode: InsuranceTaxMode
  /**
   * Annual taxable amount accompanying `effectiveTaxMode`. Ertragsanteil:
   * gross × 12 × age fraction. Capital-payout modes: gross × 12 × gain ratio,
   * loss-floored at zero gain. pre-2005 capital payout: 0 — the payout is
   * entirely tax-free (§52 Abs. 28 EStG a.F.), nothing enters either base.
   */
  taxableAnnual: number
}

/**
 * Classify one private-insurance MONTHLY payout: effective tax mode + annual
 * taxable amount, derived from the gross payout, the capital/cost-basis pair
 * (cost basis includes transferred principal from inbound transfers), the
 * payout mode/age, and the resolved contract tax mode.
 *
 * - `payoutMode === 'leibrente'` (#59): §22 Nr. 1 Satz 3 Buchst. a Doppelbuchst. bb EStG Ertragsanteil
 *   method — `effectiveTaxMode: 'ertragsanteil'`, taxable = gross × 12 ×
 *   `ertragsanteilByAge(age)`. Overrides the contract tax mode in every era.
 * - `contractTaxMode === 'pre2005'` otherwise: the payout is tax-free —
 *   `taxableAnnual: 0`. The gain-ratio amount is never read by a tax consumer:
 *   `calculateRetirementTax` short-circuits pre-2005 before reading the amount.
 * - Otherwise (halbeinkuenfte / abgeltungsteuer): gain-ratio method with the
 *   loss floor at zero gain.
 *
 * The halbeinkuenfte factor itself is applied downstream by
 * `calculateRetirementTax` (exactly once), never here.
 */
export function classifyInsuranceMonthlyIncome(input: {
  grossMonthlyPayout: number
  capital: number
  /** Cost basis — regular contributions + injected transfer principal. */
  totalContributions: number
  /** Contract tax mode resolved from vintage/runtime/age (capital-payout era). */
  contractTaxMode: InsuranceTaxMode
  payoutMode?: PayoutMode
  retirementAge?: number
}): InsuranceMonthlyIncomeClassification {
  const {
    grossMonthlyPayout,
    capital,
    totalContributions,
    contractTaxMode,
    payoutMode,
    retirementAge,
  } = input
  // #59: Leibrente → Ertragsanteil method (§22 EStG), ignoring capital-payout tax mode.
  if (payoutMode === 'leibrente' && retirementAge !== undefined) {
    return {
      effectiveTaxMode: 'ertragsanteil',
      taxableAnnual: grossMonthlyPayout * 12 * ertragsanteilByAge(retirementAge),
    }
  }
  // pre2005 capital payout → entirely tax-free; nothing enters either base.
  // (Leibrente on a pre-2005 contract returns above — Ertragsanteil applies.)
  if (contractTaxMode === 'pre2005') {
    return { effectiveTaxMode: 'pre2005', taxableAnnual: 0 }
  }
  const gainRatio = capital > 0 ? Math.max(0, capital - totalContributions) / capital : 0
  return { effectiveTaxMode: contractTaxMode, taxableAnnual: grossMonthlyPayout * 12 * gainRatio }
}

// Net monthly insurance payout after tax and KV/PV where applicable. (#46, #47, #59)
// Classification (effective tax mode + taxable base) is owned by
// `classifyInsuranceMonthlyIncome` — the same pure helper combine mode uses.
// For payoutMode === 'leibrente' (#59): §22 Nr. 1 Satz 3 Buchst. a Doppelbuchst. bb EStG Ertragsanteil method.
// For other payout modes: gain-ratio method — capital-payout tax modes (halbeinkuenfte / abgeltungsteuer / pre2005).
// Routed through calculateRetirementTax so retirement deductions are applied before computing the marginal rate. (#46)
export function netInsurancePayout(
  grossMonthlyPayout: number,
  capital: number,
  totalContributions: number,
  taxMode: InsuranceTaxMode,
  rules: GermanRules,
  otherMonthlyIncome = 0,
  retirementYear = rules.year,
  profile?: PersonalProfile,
  kvdrMember = true,
  payoutMode?: PayoutMode,
  retirementAge?: number,
  /** Gross GRV monthly pension. Stacked into the marginal-tax base via
   *  statutoryPensionAnnual and into KV/PV (freiwillig path). */
  grvBaselineMonthly = 0,
  pensionBaselineType: PensionBaselineType = 'grv',
): number {
  return netInsurancePayoutFull(
    grossMonthlyPayout,
    capital,
    totalContributions,
    taxMode,
    rules,
    otherMonthlyIncome,
    retirementYear,
    profile,
    kvdrMember,
    payoutMode,
    retirementAge,
    grvBaselineMonthly,
    pensionBaselineType,
  ).netMonthly
}

/** Like netInsurancePayout but returns both netMonthly and kvPvMonthly. Used by the
 *  product simulator to populate BaseProductResult.kvPvMonthly for the KV/PV-Last panel. */
export function netInsurancePayoutFull(
  grossMonthlyPayout: number,
  capital: number,
  totalContributions: number,
  taxMode: InsuranceTaxMode,
  rules: GermanRules,
  otherMonthlyIncome = 0,
  retirementYear = rules.year,
  profile?: PersonalProfile,
  kvdrMember = true,
  payoutMode?: PayoutMode,
  retirementAge?: number,
  grvBaselineMonthly = 0,
  /** Baseline pension type — KV/PV routing for the §10 Abs. 1 Nr. 3 EStG deduction. */
  pensionBaselineType: PensionBaselineType = 'grv',
): { netMonthly: number; kvPvMonthly: number } {
  const { effectiveTaxMode, taxableAnnual: annualGain } = classifyInsuranceMonthlyIncome({
    grossMonthlyPayout,
    capital,
    totalContributions,
    contractTaxMode: taxMode,
    payoutMode,
    retirementAge,
  })

  // pre2005 + KVdR (or PKV / no profile) → entirely pass-through.
  // pre2005 + freiwillig versichert still owes KV/PV via §240 SGB V — fall through
  // to the shared primitive, which short-circuits the income-tax calc on pre2005.
  if (
    effectiveTaxMode === 'pre2005' &&
    (!profile?.publicHealthInsurance || kvdrMember || !profile)
  ) {
    return { netMonthly: grossMonthlyPayout, kvPvMonthly: 0 }
  }

  // No profile → no KV/PV (legacy contract for direct callers without retiree
  // context). Compute marginal tax only and skip the shared primitive (it requires
  // a real profile for the children-adjusted PV rate).
  if (!profile) {
    const marginalTax = calculateMarginalRetirementTax(
      rules,
      retirementIncomeBase(retirementYear, {
        grvBaselineMonthly,
        otherTaxableAnnual: otherMonthlyIncome * 12,
        privateInsuranceTaxMode: effectiveTaxMode,
      }),
      { privateInsuranceTaxableAnnual: annualGain },
    )
    return { netMonthly: Math.max(0, grossMonthlyPayout - marginalTax / 12), kvPvMonthly: 0 }
  }

  const kvPvChannel = profile.publicHealthInsurance && !kvdrMember ? 'freiwillig_other' : 'none'
  const r = calculateMonthlyRetirementPayout({
    rules,
    retirementYear,
    grvBaselineMonthly,
    otherMonthlyIncome,
    grossMonthlyPayout,
    // Tax base uses the gain (pre-multiplied by Ertragsanteil for Leibrente, gain ratio otherwise).
    taxableAnnualOverride: annualGain,
    taxChannel: 'private_insurance',
    privateInsuranceTaxMode: effectiveTaxMode,
    kvPvChannel,
    profile,
    healthStatus: kvdrMember ? 'kvdr' : 'freiwillig_gkv',
    pensionBaselineType,
  })
  return { netMonthly: r.netMonthly, kvPvMonthly: r.kvPvMonthly }
}

// After-tax lump-sum insurance capital. (#46, #47)
// otherAnnualIncome is only used for the Halbeinkünfteverfahren marginal-tax calculation.
export function afterTaxInsuranceLumpSum(
  capital: number,
  totalContributions: number,
  taxMode: InsuranceTaxMode,
  rules: GermanRules,
  otherAnnualIncome = 0,
  retirementYear = rules.year,
  profile?: PersonalProfile,
  kvdrMember = true,
  grvBaselineMonthly = 0,
  pensionBaselineType: PensionBaselineType = 'grv',
): number {
  return insuranceLumpSumBreakdown(
    capital,
    totalContributions,
    taxMode,
    rules,
    otherAnnualIncome,
    retirementYear,
    profile,
    kvdrMember,
    grvBaselineMonthly,
    pensionBaselineType,
  ).net
}

export function insuranceLumpSumBreakdown(
  capital: number,
  totalContributions: number,
  taxMode: InsuranceTaxMode,
  rules: GermanRules,
  otherAnnualIncome = 0,
  retirementYear = rules.year,
  profile?: PersonalProfile,
  kvdrMember = true,
  /** Gross GRV monthly pension. Stacked into both income-tax and KV/PV bases. */
  grvBaselineMonthly = 0,
  /** Baseline pension type — KV/PV routing for the §10 Abs. 1 Nr. 3 EStG deduction. */
  pensionBaselineType: PensionBaselineType = 'grv',
): LumpSumDeductionBreakdown {
  const gain = Math.max(0, capital - totalContributions)

  if (taxMode === 'pre2005') {
    if (!profile?.publicHealthInsurance || kvdrMember || !profile) {
      return { net: capital, incomeTax: 0, kvPv: 0 }
    }
    // freiwillig versichert: apply KV/PV below (marginalTax = 0).
  }

  // KV/PV for freiwillig Versicherte (#47): private insurance is not a Versorgungsbezug,
  // but a capital payment from an insurer for old-age provision is assessed at
  // 1/120 a month for 120 months from the month after payout (§5 Abs. 4
  // Beitragsverfahrensgrundsätze Selbstzahler, GKV-Spitzenverband). Cash: the
  // capital's share of the §240 line, ×120. Deduction (§10 Abs. 1 Nr. 3 with
  // §11 Abs. 2 EStG): the household increase for the twelve installments the
  // model places in the payout year (full-year convention, as for the bAV).
  let kvPvBurden = 0
  let payoutYearDeductionIncrease = 0
  if (profile?.publicHealthInsurance && !kvdrMember) {
    const spreadingMonths = legalConstants.bav.versorgungsbezugSpreadingMonths
    const monthlyCapital = capital / spreadingMonths
    const otherMonthlyIncome = Math.max(0, otherAnnualIncome / 12)
    const sourceInput = {
      healthStatus: 'freiwillig_gkv' as const,
      grvBaselineMonthly,
      otherMonthlyIncome,
      pensionBaselineType,
    }
    const kvPv = calculateProfileRetirementKvPv(profile, rules, retirementYear,
      retirementKvPvSources({ ...sourceInput, addedFreiwilligOtherMonthly: monthlyCapital }))
    const kvPvWithout = calculateProfileRetirementKvPv(profile, rules, retirementYear,
      retirementKvPvSources(sourceInput))
    const capitalShare = monthlyCapital > 0 ? monthlyCapital / (otherMonthlyIncome + monthlyCapital) : 0
    kvPvBurden =
      (kvPv.freiwilligOtherKvMonthly + kvPv.freiwilligOtherPvMonthly) * capitalShare * spreadingMonths
    payoutYearDeductionIncrease =
      (kvPv.totalKvMonthly + kvPv.totalPvMonthly - (kvPvWithout.totalKvMonthly + kvPvWithout.totalPvMonthly)) * 12
  }

  let marginalTax = 0
  if (taxMode !== 'pre2005') {
    marginalTax = Math.max(0, calculateMarginalRetirementTax(
      rules,
      retirementIncomeBase(retirementYear, {
        grvBaselineMonthly,
        otherTaxableAnnual: otherAnnualIncome,
        privateInsuranceTaxMode: taxMode,
        // §10 Abs. 1 Nr. 3 a/b EStG: baseline basic KV/PV on both sides.
        deductibleKvPvAnnual: profile
          ? baselineRetirementKvPvDeductibleAnnual({
              profile,
              rules,
              retirementYear,
              healthStatus: healthStatusFromKvdrFlag(profile, kvdrMember),
              grvBaselineMonthly,
              otherMonthlyIncome: otherAnnualIncome / 12,
              pensionBaselineType,
            })
          : 0,
      }),
      {
        privateInsuranceTaxableAnnual: gain,
        deductibleKvPvAnnual: payoutYearDeductionIncrease,
      },
    ))
  }

  return {
    net: Math.max(0, capital - marginalTax - kvPvBurden),
    incomeTax: marginalTax,
    kvPv: kvPvBurden,
  }
}
