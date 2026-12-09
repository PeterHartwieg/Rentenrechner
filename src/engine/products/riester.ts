import type { RiesterProductResult, ReturnScenario } from '../../domain'
import {
  guaranteePrincipalAfterTransfers,
  type SimulationContext,
} from '../simulationContext'
import {
  buildProductResult,
} from '../buildResult'
import {
  afterTaxRiesterLumpSum,
  // eslint-disable-next-line no-restricted-imports -- known exception: per-year fallback when ctx has no funding schedule (docs/agent-text-audit/REPORT.md, finding F1)
  calculateRiesterFunding,
} from '../riester'
import { netCertifiedPensionPayoutFull } from '../certifiedPensionPayout'
import {
  buildCertifiedContributionLedger,
  certifiedPayoutTaxSplit,
  riesterContributionSplit,
  unsubsidisedShareOf,
} from '../certifiedPensionTaxSplit'
import { computeGrossMonthlyPayout } from '../payoutMath'
import { calculateLeibrenteBreakEvenAge } from '../productPayout'
import { withMarketReturnPolicy } from '../marketReturns'

export const metadata = {
  id: 'riester' as const,
  label: 'Riester-Rente',
  shortLabel: 'Riester',
  color: '#be185d',
  order: 5,
  lockedCapital: true,
  hasFees: true,
  hasEmployerContribution: false,
}

export function simulate(ctx: SimulationContext, scenario: ReturnScenario): RiesterProductResult {
  const { profile, assumptions, rules, riesterFunding, payoutYear, yearsToRetirement } = ctx
  const riester = assumptions.riester
  const guaranteePct = riester.capitalGuarantee.enabled
    ? riester.capitalGuarantee.floorPctOfContributions
    : 0

  // Consume the authoritative funding schedule. Actual payments are retained
  // even above the deduction ceiling; only eligible considered payments earn
  // the allocated tax refund. Both paths supply the effective own contribution.
  const effectiveMonthlyOwnContribution = riesterFunding.monthlyOwnContribution

  // Build a patched assumption object that carries the capped contribution so
  // `fundingForYear` re-runs produce per-year allowances and Günstigerprüfung
  // on the correct (scaled) base — not the raw instance value.
  const scaledRiester: typeof riester = effectiveMonthlyOwnContribution === riester.monthlyOwnContribution
    ? riester
    : { ...riester, monthlyOwnContribution: effectiveMonthlyOwnContribution }

  // Total monthly contribution = actual Eigenbeitrag
  // + state allowances. The tax refund is retained by the household and already
  // reduces monthlyNetCost; investing it as well would count the refund twice.
  const totalMonthlyContribution =
    effectiveMonthlyOwnContribution +
    riesterFunding.totalAllowanceAnnual / 12
  const yearlyFundingCache = new Map<number, ReturnType<typeof calculateRiesterFunding>>()
  const calculateFundingForYear = (yearIndex: number) => {
    const scheduled = ctx.riesterFundingSchedule?.[yearIndex]
    if (scheduled) return scheduled

    return calculateRiesterFunding(
      rules,
      ctx.salaryForOtherFunding,
      scaledRiester,
      profile,
      {
        contributionYear: rules.year + yearIndex,
        isFirstContributionYear:
          yearIndex === 0 && !riester.eligibility.careerStarterBonusUsed,
      },
    )
  }
  const fundingForYear = (yearIndex: number) => {
    const cached = yearlyFundingCache.get(yearIndex)
    if (cached) return cached
    const funding = calculateFundingForYear(yearIndex)
    yearlyFundingCache.set(yearIndex, funding)
    return funding
  }
  const yearlySavings = Array.from({ length: yearsToRetirement }).reduce<number>(
    (sum, _, yearIndex) => {
      const funding = fundingForYear(yearIndex)
      return sum + funding.totalAllowanceAnnual + funding.guenstigerpruefungBenefitAnnual
    },
    0,
  )

  const policy = withMarketReturnPolicy(
    ctx,
    scenario,
    {
      ...(riester.existingCapital > 0
        ? { initialCapital: riester.existingCapital }
        : {}),
      yearlyContributions: (yearIndex) => {
        const funding = fundingForYear(yearIndex)
        return {
          monthlyUserCost: funding.monthlyNetCost,
          monthlyProductContribution:
            funding.monthlyOwnContribution +
            funding.totalAllowanceAnnual / 12,
        }
      },
    },
  )
  // Contract conclusion for the §20 Abs. 1 Nr. 6 Satz 2 test. Combine mode
  // passes the recorded inventory year. The compare-mode singleton carries
  // none, and old-law Riester contracts can no longer be concluded from 2027:
  // it is dated to the rule year at the latest, a documented lower bound (it
  // can only delay the half rule).
  const contractStartYear = ctx.certifiedContractStartYear ?? rules.year

  return buildProductResult({
    productId: 'riester',
    label: metadata.label,
    scenario,
    profile,
    rules,
    assumptions,
    monthlyUserCost: riesterFunding.monthlyNetCost,
    monthlyProductContribution: totalMonthlyContribution,
    monthlyEmployerContribution: 0,
    fees: riester.fees,
    guarantee:
      guaranteePct > 0
        ? {
            // eslint-disable-next-line no-restricted-syntax -- display label for a guarantee percentage
            label: `${Math.round(guaranteePct * 100)}% Beitragsgarantie`,
            floorCapital: (projection) =>
              guaranteePrincipalAfterTransfers(
                projection.totalProductContributions + riester.existingCapital,
                ctx.instanceCapitalPolicy,
                projection,
              ) * guaranteePct,
          }
        : undefined,
    policy,
    taxAndSvSavings: yearlySavings,
    buildPayout: ({ projection, payoutYears, payoutReturn }) => {
      const partialPct = Math.min(riester.partialCapitalPct, 0.30)
      const partialCapital = projection.capital * partialPct
      const monthlyCapital = projection.capital - partialCapital
      const grossMonthlyPayout = computeGrossMonthlyPayout(monthlyCapital, {
        mode: riester.payoutMode,
        rentenfaktor: riester.rentenfaktor,
        zeitrenteYears: riester.zeitrenteYears,
        kapitalverzehrYears: payoutYears,
        payoutReturn,
      })
      const otherAnnual = riester.monthlyOtherRetirementIncome * 12

      // §22 Nr. 5 EStG split (#498): own payments above the §10a ceiling are
      // unsubsidised. Existing capital has an unknown history and counts as
      // subsidised (documented estimate).
      const ledger = buildCertifiedContributionLedger({
        rows: projection.rows,
        unsubsidisedContributionShare: (yearIndex) =>
          unsubsidisedShareOf(riesterContributionSplit(fundingForYear(yearIndex))),
        initialCapital: policy?.initialCapital,
        capitalInjections: policy?.capitalInjections,
        capitalWithdrawals: policy?.capitalWithdrawals,
        costBasisInjections: policy?.costBasisInjections,
        certifiedInjectionComponents: ctx.instanceCapitalPolicy?.certifiedInjectionComponents,
      })
      const taxSplit = certifiedPayoutTaxSplit({
        ledger,
        partialPct,
        grossMonthlyPayout,
        lifelongAnnuity: riester.payoutMode === 'leibrente',
        retirementAge: profile.retirementAge,
        payoutYear,
        contractStartYear,
        payoutReturn,
        payoutYears: riester.zeitrenteYears,
      })

      const riesterPayout = netCertifiedPensionPayoutFull(
        grossMonthlyPayout,
        profile,
        rules,
        riester.monthlyOtherRetirementIncome,
        payoutYear,
        ctx.grvGrossMonthlyPension,
        ctx.retirementHealthStatus,
        ctx.assumptions.statutoryPension.pensionBaselineType ?? 'grv',
        taxSplit.monthlyTaxableAnnual,
      )
      return {
        afterTaxLumpSum: partialPct > 0
          ? afterTaxRiesterLumpSum(
              partialCapital,
              profile,
              rules,
              otherAnnual,
              payoutYear,
              ctx.grvGrossMonthlyPension,
              ctx.retirementHealthStatus,
              ctx.assumptions.statutoryPension.pensionBaselineType ?? 'grv',
              taxSplit.split.lumpSumTaxableAmount,
            )
          : null,
        grossMonthlyPayout,
        netMonthlyPayout: riesterPayout.netMonthly,
        kvPvMonthly: riesterPayout.kvPvMonthly,
        leibrenteBreakEvenAge: calculateLeibrenteBreakEvenAge(
          profile.retirementAge,
          // The lump sum is already returned at retirement; only the capital
          // exchanged for the annuity remains to be recovered by monthly payments.
          monthlyCapital,
          grossMonthlyPayout,
          riester.payoutMode === 'leibrente',
        ),
        payoutEndAge:
          riester.payoutMode === 'leibrente'
            ? undefined
            : profile.retirementAge + riester.zeitrenteYears,
        certifiedPayoutTaxSplit: taxSplit.split,
      }
    },
  })
}
