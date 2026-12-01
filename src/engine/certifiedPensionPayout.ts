import type { GermanRules, PensionBaselineType, PersonalProfile } from '../domain'
import {
  baselineRetirementKvPvDeductibleAnnual,
  calculateMarginalRetirementTax,
  calculateMonthlyRetirementPayout,
  retirementIncomeBase,
  type RetirementHealthStatus,
} from './retirementPayout'

/**
 * Net monthly payout for certified §22 Nr. 5 EStG products such as Riester
 * and Altersvorsorgedepot.
 *
 * These payouts are fully taxable as sonstige Einkünfte, with no GRV
 * Besteuerungsanteil and no bAV Versorgungsfreibetrag. They are also not
 * Versorgungsbezüge under §229 SGB V, so KV/PV applies only for freiwillig
 * gesetzlich Versicherte via the broad §240 SGB V assessment base.
 *
 * Bug-fix vs. pre-Wave-3 behaviour: `otherMonthlyIncome` now occupies BBG
 * headroom in the §240 SGB V freiwillig path (previously it only entered the
 * marginal-tax base). This unifies the certified-pension and Basisrente paths.
 */
export function netCertifiedPensionPayout(
  grossMonthlyPayout: number,
  profile: PersonalProfile,
  rules: GermanRules,
  otherMonthlyIncome = 0,
  retirementYear = rules.year,
  /** Gross GRV monthly pension. Stacked into the marginal-tax base via
   *  statutoryPensionAnnual and into the §240 KV/PV freiwillig assessment base. */
  grvBaselineMonthly = 0,
  retirementHealthStatus: RetirementHealthStatus = 'freiwillig_gkv',
  /** Baseline pension type — KV/PV routing for the §10 Abs. 1 Nr. 3 EStG deduction. */
  pensionBaselineType: PensionBaselineType = 'grv',
): number {
  return calculateMonthlyRetirementPayout({
    rules,
    retirementYear,
    grvBaselineMonthly,
    otherMonthlyIncome,
    grossMonthlyPayout,
    taxChannel: 'other',
    kvPvChannel: 'freiwillig_other',
    profile,
    healthStatus: retirementHealthStatus,
    pensionBaselineType,
  }).netMonthly
}

/** Like netCertifiedPensionPayout but returns both netMonthly and kvPvMonthly. */
export function netCertifiedPensionPayoutFull(
  grossMonthlyPayout: number,
  profile: PersonalProfile,
  rules: GermanRules,
  otherMonthlyIncome = 0,
  retirementYear = rules.year,
  grvBaselineMonthly = 0,
  retirementHealthStatus: RetirementHealthStatus = 'freiwillig_gkv',
  pensionBaselineType: PensionBaselineType = 'grv',
  /**
   * Annual amount entering the tax base when only part of the payout is
   * taxable (§22 Nr. 5 Satz 2 split for unsubsidised contributions, see
   * `certifiedPensionTaxSplit.ts`). Default: the full gross (Satz 1).
   * KV/PV keeps assessing the full gross payout.
   */
  taxableAnnual?: number,
): { netMonthly: number; kvPvMonthly: number } {
  const r = calculateMonthlyRetirementPayout({
    rules,
    retirementYear,
    grvBaselineMonthly,
    otherMonthlyIncome,
    grossMonthlyPayout,
    taxableAnnualOverride: taxableAnnual,
    taxChannel: 'other',
    kvPvChannel: 'freiwillig_other',
    profile,
    healthStatus: retirementHealthStatus,
    pensionBaselineType,
  })
  return { netMonthly: r.netMonthly, kvPvMonthly: r.kvPvMonthly }
}

/**
 * After-tax value of a certified §22 Nr. 5 partial capital payout.
 *
 * AVD and Riester tax these lump sums as ordinary income in the payout year,
 * as far as they are taxable (`taxableAmount`). No Fünftelregelung and no
 * §229 1/120 spreading is applied.
 */
export function afterTaxCertifiedPensionLumpSum(
  partialCapital: number,
  rules: GermanRules,
  otherAnnualIncome: number,
  retirementYear = rules.year,
  /** Gross GRV monthly pension stacked into the marginal-tax base. */
  grvBaselineMonthly = 0,
  /**
   * Retiree health context. When given, the baseline basic KV/PV is deducted
   * on both sides of the marginal comparison (§10 Abs. 1 Nr. 3 a/b EStG).
   */
  kvPvContext?: {
    profile: PersonalProfile
    healthStatus: RetirementHealthStatus
    pensionBaselineType?: PensionBaselineType
  },
  /**
   * Taxable part of the lump sum (§22 Nr. 5 Satz 2 c split for unsubsidised
   * contributions). Default: the full lump sum (Satz 1).
   */
  taxableAmount = partialCapital,
): number {
  if (partialCapital <= 0) return 0

  const lumpSumTax = calculateMarginalRetirementTax(
    rules,
    retirementIncomeBase(retirementYear, {
      grvBaselineMonthly,
      otherTaxableAnnual: otherAnnualIncome,
      deductibleKvPvAnnual: kvPvContext
        ? baselineRetirementKvPvDeductibleAnnual({
            profile: kvPvContext.profile,
            rules,
            retirementYear,
            healthStatus: kvPvContext.healthStatus,
            pensionBaselineType: kvPvContext.pensionBaselineType,
            grvBaselineMonthly,
            otherMonthlyIncome: otherAnnualIncome / 12,
          })
        : 0,
    }),
    {
      otherTaxableAnnual: Math.max(0, taxableAmount),
    },
  )
  return Math.max(0, partialCapital - lumpSumTax)
}
