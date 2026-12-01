import type { BavProductResult, ReturnScenario } from '../../domain'
import type { SimulationContext } from '../simulationContext'
import {
  buildProductResult,
} from '../buildResult'
import {
  bavLumpSumBreakdown,
  netBavPayoutFull,
} from '../bavPayout'
import {
  calculateLeibrenteBreakEvenAge,
  computeFeeAdjustedGrossMonthlyPayout,
} from '../productPayout'
import { withMarketReturnPolicy } from '../marketReturns'
import { amountAtRetirementNominal, realDeflator } from '../moneyBasis'

export const metadata = {
  id: 'bav' as const,
  label: 'Betriebliche Altersvorsorge (bAV)',
  shortLabel: 'bAV',
  color: '#0f766e',
  order: 1,
  lockedCapital: true,
  hasFees: true,
  hasEmployerContribution: true,
}

export function simulate(ctx: SimulationContext, scenario: ReturnScenario): BavProductResult {
  const { profile, assumptions, rules, bavFunding, bavLumpSumTaxMode, payoutYear } = ctx
  let grvReductionMonthly = 0
  const result = buildProductResult({
    productId: 'bav',
    label: metadata.label,
    scenario,
    profile,
    rules,
    assumptions,
    monthlyUserCost: bavFunding.monthlyNetCost,
    monthlyProductContribution:
      bavFunding.monthlyGrossConversion + bavFunding.monthlyEmployerContribution,
    monthlyEmployerContribution: bavFunding.monthlyEmployerContribution,
    fees: assumptions.bav.fees,
    taxAndSvSavings: bavFunding.annualTaxAndSvSavings * ctx.yearsToRetirement,
    policy: withMarketReturnPolicy(
      ctx,
      scenario,
      assumptions.bav.annualContributionGrowthRate
        ? { contributionGrowth: { annualRate: assumptions.bav.annualContributionGrowthRate } }
        : undefined,
    ),
    buildPayout: ({ projection, payoutYears, payoutReturn }) => {
      const bav = assumptions.bav
      const grossMonthlyPayout = computeFeeAdjustedGrossMonthlyPayout(
        projection.capital,
        {
          mode: bav.payoutMode,
          rentenfaktor: bav.rentenfaktor,
          zeitrenteYears: bav.zeitrenteYears,
          kapitalverzehrYears: payoutYears,
          payoutReturn,
        },
        bav.fees,
      )
      const lumpSum = bavLumpSumBreakdown(
        projection.capital,
        profile,
        rules,
        bav.monthlyOtherRetirementIncome * 12,
        bav.kvdrMember,
        payoutYear,
        bavLumpSumTaxMode,
        ctx.grvGrossMonthlyPension,
        ctx.assumptions.statutoryPension.pensionBaselineType ?? 'grv',
      )
      const bavPayout = netBavPayoutFull(
        grossMonthlyPayout,
        profile,
        rules,
        bav.monthlyOtherRetirementIncome,
        bav.kvdrMember,
        payoutYear,
        ctx.grvGrossMonthlyPension,
        { bav, capital: projection.capital, totalContributions: projection.totalContributionsBeforeFees },
        ctx.assumptions.statutoryPension.pensionBaselineType ?? 'grv',
      )
      let netMonthlyPayout = bavPayout.netMonthly
      if (bav.includeGrvReduction) {
        // The GRV loss is in today's euros (like the statutory pension); the
        // payout is nominal at retirement, so restate the loss there first.
        // Floored at 0: only the part of the loss the payout covers is applied.
        grvReductionMonthly = Math.min(Math.max(0, netMonthlyPayout), bavGrvReductionAtRetirement(ctx))
        netMonthlyPayout -= grvReductionMonthly
      }

      return {
        afterTaxLumpSum: lumpSum.net,
        lumpSumDeductions: { incomeTax: lumpSum.incomeTax, kvPv: lumpSum.kvPv },
        grossMonthlyPayout,
        netMonthlyPayout,
        kvPvMonthly: bavPayout.kvPvMonthly,
        leibrenteBreakEvenAge: calculateLeibrenteBreakEvenAge(
          profile.retirementAge,
          projection.capital,
          grossMonthlyPayout,
          bav.payoutMode === 'leibrente',
        ),
        payoutEndAge:
          bav.payoutMode === 'leibrente'
            ? undefined
            : bav.payoutMode === 'zeitrente'
              ? profile.retirementAge + bav.zeitrenteYears
              : assumptions.retirementEndAge,
      }
    },
  })
  return { ...result, grvReductionMonthly }
}

/**
 * bAV GRV loss (`estimatedMonthlyGrvReduction`, today's euros) restated in
 * nominal euros of the retirement year, the unit of the bAV payout it is
 * subtracted from. Vergleich then deflates the whole payout once (#496).
 */
export function bavGrvReductionAtRetirement(
  ctx: Pick<SimulationContext, 'bavFunding' | 'assumptions' | 'yearsToRetirement'>,
): number {
  return amountAtRetirementNominal(
    ctx.bavFunding.estimatedMonthlyGrvReduction,
    'today',
    realDeflator(ctx.assumptions.inflationRate, ctx.yearsToRetirement),
  )
}
