import type {
  BavAssumptions,
  BavDurchfuehrungsweg,
  BavLumpSumTaxMode,
  GermanRules,
  PensionBaselineType,
  PersonalProfile,
  RetirementIncomeComponents,
} from '../domain'
import { legalConstants } from '../rules/legalConstants'
import { classifyInsuranceMonthlyIncome } from './insurancePayout'
import type { LumpSumDeductionBreakdown } from './lumpSumBreakdown'
import {
  addRetirementIncome,
  calculateMarginalRetirementTax,
  calculateMonthlyRetirementPayout,
  calculateProfileRetirementKvPv,
  healthStatusFromKvdrFlag,
  householdRetirementKvPvDeductibleAnnual,
  retirementIncomeBase,
  retirementKvPvSources,
} from './retirementPayout'
import { calculateRetirementTax } from './retirementTax'
import { calculateIncomeTax2026, calculateSolidarityTax } from './tax'

/** Monthly tax classification shared by compare and combine; KV/PV stays §229.
 * §22 Nr. 5 Satz 1: §3 Nr. 63 funded insurance pensions are fully taxable.
 * Satz 2 a/b: unpromoted §40b annuities use Ertragsanteil, other insurance
 * benefits use §20 Abs. 1 Nr. 6. §19 applies to direct employer commitments.
 * The narrow Satz 11 grandfather rule for already-paying §3 Nr. 66 transfers
 * into Pensionsfonds is not represented by pensionsfonds_3_63.
 * Sources and model limits: docs/context/rules-and-tax.md → bAV monthly classification.
 */
export function classifyBavMonthlyIncome(input: {
  grossMonthlyPayout: number
  retirementAge: number
  bav: Pick<BavAssumptions, 'durchfuehrungsweg' | 'payoutMode' | 'pre2005EligibleTaxFree'>
  capital: number
  totalContributions: number
}): {
  taxChannel: 'bav_pension' | 'other'
  taxableAnnual: number
} {
  const { grossMonthlyPayout, retirementAge, bav, capital, totalContributions } = input
  if (bav.durchfuehrungsweg === 'direktzusage' || bav.durchfuehrungsweg === 'unterstuetzungskasse') {
    return { taxChannel: 'bav_pension', taxableAnnual: grossMonthlyPayout * 12 }
  }
  if (bav.durchfuehrungsweg === 'direktversicherung_40b_alt') {
    const classified = classifyInsuranceMonthlyIncome({
      grossMonthlyPayout, capital, totalContributions, retirementAge,
      payoutMode: bav.payoutMode,
      // Only reuse the taxable-base computation; its tax mode is not propagated.
      contractTaxMode: bav.pre2005EligibleTaxFree ? 'pre2005' : 'abgeltungsteuer',
    })
    return {
      // §22 income uses the personal tariff, never §32d Abgeltungsteuer.
      taxChannel: 'other',
      taxableAnnual: classified.taxableAnnual,
    }
  }
  return { taxChannel: 'other', taxableAnnual: grossMonthlyPayout * 12 }
}

type BavMonthlyTaxContext = Pick<Parameters<typeof classifyBavMonthlyIncome>[0],
  'bav' | 'capital' | 'totalContributions'>
const defaultMonthlyTaxContext: BavMonthlyTaxContext = {
  bav: { durchfuehrungsweg: 'direktversicherung_3_63', payoutMode: 'leibrente', pre2005EligibleTaxFree: false },
  capital: 0,
  totalContributions: 0,
}

/**
 * Derives the income-tax mode for a bAV capital payout (Kapitalabfindung) from the
 * Durchführungsweg and (where relevant) the pre-2005 eligibility flag. (#48)
 */
export function deriveBavLumpSumTaxMode(
  durchfuehrungsweg: BavDurchfuehrungsweg,
  pre2005EligibleTaxFree: boolean,
): BavLumpSumTaxMode {
  if (durchfuehrungsweg === 'direktversicherung_40b_alt') {
    return pre2005EligibleTaxFree ? 'pre2005_steuerfrei' : 'voll_versorgungsbezug'
  }
  if (durchfuehrungsweg === 'direktzusage' || durchfuehrungsweg === 'unterstuetzungskasse') {
    return 'fuenftelregelung'
  }
  // All *_3_63 Durchführungswege → full marginal rate (no Fünftelregelung).
  return 'voll_versorgungsbezug'
}

/**
 * §229 SGB V 1/120: after-tax bAV capital payout (Kapitalabfindung). (#6, #19, #46, #47, #48)
 *
 * Income tax routing is determined by `taxMode` (derived via `deriveBavLumpSumTaxMode`):
 * - pre2005_steuerfrei: income tax = 0, KV/PV via §229 still applies.
 * - fuenftelregelung: 5 × (tax(other + lumpSum/5) − tax(other)).
 * - voll_versorgungsbezug: full marginal-rate computation in the payout year.
 */
export function afterTaxBavLumpSum(
  lumpSum: number,
  profile: PersonalProfile,
  rules: GermanRules,
  otherAnnualIncome = 0,
  kvdrMember = true,
  retirementYear = rules.year,
  taxMode: BavLumpSumTaxMode = 'fuenftelregelung',
  grvBaselineMonthly = 0,
  pensionBaselineType: PensionBaselineType = 'grv',
): number {
  return bavLumpSumBreakdown(
    lumpSum,
    profile,
    rules,
    otherAnnualIncome,
    kvdrMember,
    retirementYear,
    taxMode,
    grvBaselineMonthly,
    pensionBaselineType,
  ).net
}

export function bavLumpSumBreakdown(
  lumpSum: number,
  profile: PersonalProfile,
  rules: GermanRules,
  otherAnnualIncome = 0,
  kvdrMember = true,
  retirementYear = rules.year,
  taxMode: BavLumpSumTaxMode = 'fuenftelregelung',
  /** Gross GRV monthly pension. Stacked into both income-tax and KV/PV bases. */
  grvBaselineMonthly = 0,
  /** Baseline pension type — KV/PV routing for the §10 Abs. 1 Nr. 3 EStG deduction. */
  pensionBaselineType: PensionBaselineType = 'grv',
): LumpSumDeductionBreakdown {
  if (lumpSum <= 0) return { net: 0, incomeTax: 0, kvPv: 0 }

  const spreadingMonths = legalConstants.bav.versorgungsbezugSpreadingMonths
  const monthlyBase = lumpSum / spreadingMonths

  // KV/PV first, from one routing shared by the cash charge and the
  // deduction (baseline pension by type; KVdR other income only stacks BBG
  // headroom). The bAV's cash charge is its own line in the with-payout
  // calculation; the deduction is the household increase.
  const monthlyOtherIncome = otherAnnualIncome / 12
  const healthStatus = healthStatusFromKvdrFlag(profile, kvdrMember)
  let kvPvTotal = 0
  let householdIncreaseMonthly = 0
  if (profile.publicHealthInsurance) {
    const sourceInput = {
      healthStatus,
      grvBaselineMonthly,
      otherMonthlyIncome: monthlyOtherIncome,
      pensionBaselineType,
      kvdrOtherConsumesHeadroom: true,
    }
    const kvPv = calculateProfileRetirementKvPv(profile, rules, retirementYear,
      retirementKvPvSources({ ...sourceInput, addedBavMonthly: monthlyBase }))
    const kvPvWithout = calculateProfileRetirementKvPv(profile, rules, retirementYear,
      retirementKvPvSources(sourceInput))
    kvPvTotal = (kvPv.bavKvMonthly + kvPv.bavPvMonthly) * spreadingMonths
    householdIncreaseMonthly =
      kvPv.totalKvMonthly + kvPv.totalPvMonthly - (kvPvWithout.totalKvMonthly + kvPvWithout.totalPvMonthly)
  }

  // §10 Abs. 1 Nr. 3 a/b with §11 Abs. 2 EStG: the household's basic KV/PV
  // paid in the payout year is deductible — the baseline plus the first
  // twelve months of the §229 SGB V 1/120 spread. Later years' contributions
  // stay out of the payout-year tax base.
  const deductibleWithout = householdRetirementKvPvDeductibleAnnual({
    profile,
    rules,
    retirementYear,
    healthStatus,
    grvBaselineMonthly,
    otherMonthlyIncome: monthlyOtherIncome,
    pensionBaselineType,
  })
  const deductibleWith = deductibleWithout + householdIncreaseMonthly * 12

  let incomeTax: number
  if (taxMode === 'pre2005_steuerfrei') {
    incomeTax = 0
  } else if (taxMode === 'fuenftelregelung') {
    // §34 Abs. 1 EStG: the payout-year deduction lowers the remaining zvE;
    // ESt = ESt(rest) + 5 × (ESt(rest + E/5) − ESt(rest)). Satz 3: when the
    // remaining zvE is negative (the deduction exceeds the ordinary income),
    // ESt = 5 × ESt(zvE / 5) on the whole zvE. Soli is assessed on the annual
    // ESt after §34 (§3 SolzG), then compared with the baseline tax.
    const fuenftel = legalConstants.bav.fuenftelregelungDivisor
    const baseline = retirementIncomeBase(retirementYear, {
      grvBaselineMonthly,
      otherTaxableAnnual: otherAnnualIncome,
      deductibleKvPvAnnual: deductibleWithout,
    })
    const baselineTax = calculateRetirementTax(baseline, rules, 'single').totalTaxAnnual
    const restBeforeKvPv = calculateRetirementTax(
      { ...baseline, deductibleKvPvAnnual: 0 },
      rules,
      'single',
    ).zuVersteuerndesEinkommen
    const rest: RetirementIncomeComponents = { ...baseline, deductibleKvPvAnnual: deductibleWith }
    let einkommensteuer: number
    if (restBeforeKvPv - deductibleWith < 0) {
      // Whole zvE (all Pauschbeträge and the payout-year deduction) from the
      // shared pipeline.
      const wholeZvE = calculateRetirementTax(
        addRetirementIncome(rest, { bavPensionAnnual: lumpSum, bavIsLumpSum: true }),
        rules,
        'single',
      ).zuVersteuerndesEinkommen
      einkommensteuer = fuenftel * calculateIncomeTax2026(wholeZvE / fuenftel, rules)
    } else {
      const restEst = calculateRetirementTax(rest, rules, 'single').einkommensteuer
      const fifthEst = calculateRetirementTax(
        addRetirementIncome(rest, { bavPensionAnnual: lumpSum / fuenftel, bavIsLumpSum: true }),
        rules,
        'single',
      ).einkommensteuer
      einkommensteuer = restEst + fuenftel * (fifthEst - restEst)
    }
    const totalTax = einkommensteuer + calculateSolidarityTax(einkommensteuer, rules, 'single')
    incomeTax = Math.max(0, totalTax - baselineTax)
  } else {
    // Preserve the existing routing for §22 Nr. 5 full-rate bAV lump sums:
    // user-entered other income is treated as bavPensionAnnual context, while GRV
    // remains in the statutory-pension channel.
    incomeTax = Math.max(0, calculateMarginalRetirementTax(
      rules,
      {
        bavPensionAnnual: otherAnnualIncome,
        bavIsLumpSum: true,
        statutoryPensionAnnual: grvBaselineMonthly * 12,
        privateInsuranceTaxableAnnual: 0,
        privateInsuranceTaxMode: 'abgeltungsteuer',
        otherTaxableAnnual: 0,
        deductibleKvPvAnnual: deductibleWithout,
        retirementYear,
      },
      {
        bavPensionAnnual: lumpSum,
        bavIsLumpSum: true,
        deductibleKvPvAnnual: deductibleWith - deductibleWithout,
      },
    ))
  }

  return {
    net: Math.max(0, lumpSum - incomeTax - kvPvTotal),
    incomeTax,
    kvPv: kvPvTotal,
  }
}

// #6/#47: marginal-tax approach — income tax on (bAV + other) minus tax on (other alone).
// kvdrMember: true = KVdR (KV Freibetrag §226(2) SGB V); false = freiwillig versichert (no Freibetrag, §240 SGB V).
export function netBavPayout(
  grossMonthlyPayout: number,
  profile: PersonalProfile,
  rules: GermanRules,
  otherMonthlyIncome = 0,
  kvdrMember = true,
  retirementYear = rules.year,
  /** Gross GRV monthly pension. Stacked into the marginal-tax base via
   *  statutoryPensionAnnual (Besteuerungsanteil applied) and into KV/PV. */
  grvBaselineMonthly = 0,
  taxContext: BavMonthlyTaxContext = defaultMonthlyTaxContext,
  pensionBaselineType: PensionBaselineType = 'grv',
): number {
  return netBavPayoutFull(grossMonthlyPayout, profile, rules, otherMonthlyIncome,
    kvdrMember, retirementYear, grvBaselineMonthly, taxContext, pensionBaselineType).netMonthly
}

/** Like netBavPayout but returns both netMonthly and kvPvMonthly. Used by the product
 *  simulator to populate BaseProductResult.kvPvMonthly for the KV/PV-Last panel. */
export function netBavPayoutFull(
  grossMonthlyPayout: number,
  profile: PersonalProfile,
  rules: GermanRules,
  otherMonthlyIncome = 0,
  kvdrMember = true,
  retirementYear = rules.year,
  grvBaselineMonthly = 0,
  taxContext: BavMonthlyTaxContext = defaultMonthlyTaxContext,
  /** Baseline pension type — KV/PV routing for the §10 Abs. 1 Nr. 3 EStG deduction. */
  pensionBaselineType: PensionBaselineType = 'grv',
): { netMonthly: number; kvPvMonthly: number } {
  const classification = classifyBavMonthlyIncome({
    ...taxContext, grossMonthlyPayout, retirementAge: profile.retirementAge,
  })
  const r = calculateMonthlyRetirementPayout({
    rules,
    retirementYear,
    grvBaselineMonthly,
    otherMonthlyIncome,
    grossMonthlyPayout,
    taxChannel: classification.taxChannel,
    taxableAnnualOverride: classification.taxableAnnual,
    kvPvChannel: 'bav_versorgungsbezug',
    profile,
    healthStatus: kvdrMember ? 'kvdr' : 'freiwillig_gkv',
    pensionBaselineType,
  })
  return { netMonthly: r.netMonthly, kvPvMonthly: r.kvPvMonthly }
}
