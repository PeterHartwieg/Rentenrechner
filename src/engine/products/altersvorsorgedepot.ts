import type { AltersvorsorgedepotProductResult, ReturnScenario } from '../../domain'
import {
  guaranteePrincipalAfterTransfers,
  type SimulationContext,
} from '../simulationContext'
import {
  buildProductResult,
} from '../buildResult'
import {
  afterTaxAvdLumpSum,
  avdFirstContributionYearIndex,
  calculateAvdFunding,
  computeAvdGlidepathReturn,
} from '../altersvorsorgedepot'
import { netCertifiedPensionPayoutFull } from '../certifiedPensionPayout'
import {
  avdContributionSplit,
  buildCertifiedContributionLedger,
  certifiedLumpSumTaxableAmount,
  classifyCertifiedMonthlyIncome,
} from '../certifiedPensionTaxSplit'
import { monthlyPayoutFromCapital } from '../payoutMath'
import { calculateLeibrenteBreakEvenAge } from '../productPayout'
import { marketReturnAt, mergeInstanceCapitalPolicy } from '../marketReturns'

export const metadata = {
  id: 'altersvorsorgedepot' as const,
  label: 'Altersvorsorgedepot (ab 2027)',
  shortLabel: 'AV-Depot',
  color: '#0e7490',
  order: 4,
  lockedCapital: true,
  hasFees: true,
  hasEmployerContribution: false,
}

export function simulate(ctx: SimulationContext, scenario: ReturnScenario): AltersvorsorgedepotProductResult {
  const { profile, assumptions, rules, altersvorsorgedepotFunding, payoutYear, yearsToRetirement } = ctx
  const avd = assumptions.altersvorsorgedepot
  const guaranteePct =
    avd.subtype === 'guarantee_80'
      ? 0.8
      : avd.subtype === 'guarantee_100'
        ? 1
        : 0

  // Total monthly contribution into the depot:
  //   regulated contract inflow = own contribution (capped at the AltZertG
  //   ceiling of 6 840 EUR/year) plus Zulagen on top. The tax refund is retained
  //   by the household and already reduces monthlyNetCost; it is not reinvested.
  // Above the cap, the excess own contribution is simply not paid into the contract
  // (Anbieter would refuse it) — the funding helper exposes `cappedAtContractMax`
  // for the UI warning and comparison-card badge.
  const avdMonthlyContribution =
    altersvorsorgedepotFunding.totalContractContributionAnnual / 12
  const fundingCache = new Map<number, ReturnType<typeof calculateAvdFunding>>()
  const fundingForYear = (yearIndex: number) => {
    const scheduled = ctx.altersvorsorgedepotFundingSchedule?.[yearIndex]
    if (scheduled) return scheduled
    const cached = fundingCache.get(yearIndex)
    if (cached) return cached

    // Years before the product start (2026) carry no AVD cash flow; the
    // first contribution year is the product start.
    const funding = calculateAvdFunding(
      rules,
      ctx.salaryForOtherFunding,
      avd,
      {
        profile,
        contributionYear: rules.year + yearIndex,
        isFirstContributionYear:
          yearIndex === avdFirstContributionYearIndex(rules) &&
          !avd.eligibility.careerStarterBonusUsed,
      },
    )
    fundingCache.set(yearIndex, funding)
    return funding
  }
  const yearlySavings = Array.from({ length: yearsToRetirement }).reduce<number>(
    (sum, _, yearIndex) => {
      const funding = fundingForYear(yearIndex)
      return sum + funding.totalAllowanceAnnual + funding.guenstigerpruefungBenefitAnnual
    },
    0,
  )

  // Blended return for current scenario based on allocation.
  // For Standarddepot: glidepath overrides via policy.yearlyReturn; otherwise use constant blend.
  const blendedReturn =
    avd.riskAllocationPct * scenario.annualReturn +
    (1 - avd.riskAllocationPct) * avd.lowRiskAnnualReturn

  const yearlyReturn =
    avd.subtype === 'standarddepot'
      ? (yearIndex: number) =>
          computeAvdGlidepathReturn(
            yearIndex,
            yearsToRetirement,
            marketReturnAt(ctx, scenario, yearIndex),
            avd.lowRiskAnnualReturn,
            avd.riskAllocationPct,
            rules,
          )
      : ctx.marketReturnPath
        ? (yearIndex: number) =>
            avd.riskAllocationPct * marketReturnAt(ctx, scenario, yearIndex) +
            (1 - avd.riskAllocationPct) * avd.lowRiskAnnualReturn
        : undefined

  // Standarddepot: policy.yearlyReturn drives returns; pass scenario.annualReturn as the base
  // so projectAccumulation picks it up via the function. Non-Standarddepot: constant blend.
  const baseReturn = avd.subtype === 'standarddepot' ? scenario.annualReturn : blendedReturn

  // #71: When riesterTransferCapital > 0, the AVD starts with the transferred Riester
  // capital (minus transfer costs) instead of zero. Not a taxable sale (AltZertG transfer).
  const transferInitialCapital =
    avd.riesterTransferCapital > 0
      ? Math.max(0, avd.riesterTransferCapital - avd.transferCostEUR)
      : undefined
  // The transfer can only land once the AV-Depot exists (product start, 2027).
  // A projection anchored earlier injects it at the start of the first AVD
  // year, so it earns no AV-Depot return and pays no AV-Depot fee before then.
  // It stays in the guarantee basis below either way.
  const firstAvdYearIndex = avdFirstContributionYearIndex(rules)
  const injectTransferLater =
    transferInitialCapital !== undefined && firstAvdYearIndex > 0 && firstAvdYearIndex < yearsToRetirement
  const transferInjection = injectTransferLater
    ? [{ year: firstAvdYearIndex + 1, amount: transferInitialCapital }]
    : []

  const policy = mergeInstanceCapitalPolicy(ctx, {
    yearlyReturn,
    initialCapital: injectTransferLater ? undefined : transferInitialCapital,
    ...(transferInjection.length > 0 ? { capitalInjections: transferInjection } : {}),
    yearlyContributions: (yearIndex) => {
      const funding = fundingForYear(yearIndex)
      return {
        monthlyUserCost: funding.monthlyNetCost,
        monthlyProductContribution:
          funding.totalContractContributionAnnual / 12,
      }
    },
  })

  // Contract conclusion: the first year with an AVD cash flow (never before
  // the product start). Drives the §20 Abs. 1 Nr. 6 Satz 2 twelve-year test.
  const firstFundedYearIndex = Array.from({ length: yearsToRetirement })
    .findIndex((_, yearIndex) => fundingForYear(yearIndex).totalContractContributionAnnual > 0)
  const contractStartYear = rules.year + (firstFundedYearIndex >= 0 ? firstFundedYearIndex : firstAvdYearIndex)

  return buildProductResult({
    productId: 'altersvorsorgedepot',
    label: avd.riesterTransferCapital > 0
      ? 'Altersvorsorgedepot (Riester-Übertrag)'
      : metadata.label,
    scenario: { ...scenario, annualReturn: baseReturn },
    profile,
    rules,
    assumptions,
    monthlyUserCost: altersvorsorgedepotFunding.monthlyNetCost,
    monthlyProductContribution: avdMonthlyContribution,
    monthlyEmployerContribution: 0,
    fees: avd.fees,
    guarantee:
      guaranteePct > 0
        ? {
            label: `${Math.round(guaranteePct * 100)}% Garantie`,
            floorCapital: (projection) =>
              guaranteePrincipalAfterTransfers(
                projection.totalProductContributions + (transferInitialCapital ?? 0),
                ctx.instanceCapitalPolicy,
                projection,
              ) * guaranteePct,
          }
        : undefined,
    policy,
    taxAndSvSavings: yearlySavings,
    buildPayout: ({ projection, payoutReturn }) => {
      const partialPct = Math.min(avd.partialCapitalPct, rules.altersvorsorgedepot.partialCapitalMaxPct)
      const monthlyCapital = projection.capital * (1 - partialPct)
      const payoutPlanEndAge = Math.max(avd.payoutPlanEndAge, rules.altersvorsorgedepot.payoutPlanMinEndAge)
      const payoutPlanYears = payoutPlanEndAge - profile.retirementAge

      // TODO(gh#63): hybrid_80_annuity payout mode requires post-payoutEndAge lifelong residual
      //   support in BaseProductResult before it can be re-exposed in the UI. See
      //   `AVD_UI_SELECTABLE_PAYOUT_MODES` in altersvorsorgedepot.validation.ts.
      const grossMonthlyPayout =
        avd.payoutMode === 'lifelong_annuity'
          ? (monthlyCapital / 10_000) * avd.rentenfaktor
          : monthlyPayoutFromCapital(monthlyCapital, payoutReturn, payoutPlanYears)
      // transferCostEUR is a one-time entry cost already deducted from the initial
      // transfer capital at line 96–98 (transferInitialCapital). Do NOT subtract it
      // again here — doing so double-counts it for any AVD with partialCapitalPct > 0.
      // See gh#64.
      const partialCapital = projection.capital * partialPct
      const otherAnnual = avd.monthlyOtherRetirementIncome * 12

      // §22 Nr. 5 EStG split (#498): the part of the payout resting on own
      // payments above the §10a ceiling (or on payments of a saver without
      // subsidy) is not fully taxable.
      const ledger = buildCertifiedContributionLedger({
        rows: projection.rows,
        unsubsidisedContributionShare: (yearIndex) => {
          const split = avdContributionSplit(fundingForYear(yearIndex))
          const total = split.subsidisedAnnual + split.unsubsidisedAnnual
          return total > 0 ? split.unsubsidisedAnnual / total : 0
        },
        initialCapital: policy?.initialCapital,
        capitalInjections: policy?.capitalInjections,
        capitalWithdrawals: policy?.capitalWithdrawals,
        costBasisInjections: policy?.costBasisInjections,
      })
      const unsubsidisedShare = ledger.capital > 0 ? ledger.unsubsidisedCapital / ledger.capital : 0
      const monthlyIncome = classifyCertifiedMonthlyIncome({
        grossMonthlyPayout,
        unsubsidisedShare,
        unsubsidisedContributions: ledger.unsubsidisedContributions * (1 - partialPct),
        lifelongAnnuity: avd.payoutMode === 'lifelong_annuity',
        retirementAge: profile.retirementAge,
        payoutYear,
        contractStartYear,
        payoutYears: payoutPlanYears,
      })
      const lumpSumTaxableAmount = partialPct > 0
        ? certifiedLumpSumTaxableAmount({
            amount: Math.max(0, partialCapital),
            unsubsidisedShare,
            unsubsidisedContributions: ledger.unsubsidisedContributions * partialPct,
            ageAtPayout: profile.retirementAge,
            payoutYear,
            contractStartYear,
          })
        : 0

      const avdPayout = netCertifiedPensionPayoutFull(
        grossMonthlyPayout,
        profile,
        rules,
        avd.monthlyOtherRetirementIncome,
        payoutYear,
        ctx.grvGrossMonthlyPension,
        ctx.retirementHealthStatus,
        ctx.assumptions.statutoryPension.pensionBaselineType ?? 'grv',
        monthlyIncome.taxableAnnual,
      )
      return {
        afterTaxLumpSum: partialPct > 0
          ? afterTaxAvdLumpSum(
              Math.max(0, partialCapital),
              profile,
              rules,
              otherAnnual,
              payoutYear,
              ctx.grvGrossMonthlyPension,
              ctx.retirementHealthStatus,
              ctx.assumptions.statutoryPension.pensionBaselineType ?? 'grv',
              lumpSumTaxableAmount,
            )
          : null,
        grossMonthlyPayout,
        netMonthlyPayout: avdPayout.netMonthly,
        kvPvMonthly: avdPayout.kvPvMonthly,
        leibrenteBreakEvenAge: calculateLeibrenteBreakEvenAge(
          profile.retirementAge,
          projection.capital,
          grossMonthlyPayout,
          avd.payoutMode === 'lifelong_annuity',
        ),
        payoutEndAge:
          avd.payoutMode === 'certified_payout_plan'
            ? payoutPlanEndAge
            : undefined,
        certifiedPayoutTaxSplit: {
          unsubsidisedCapitalShare: unsubsidisedShare,
          unsubsidisedContributions: ledger.unsubsidisedContributions,
          monthlyTaxableShare: grossMonthlyPayout > 0
            ? monthlyIncome.taxableAnnual / (grossMonthlyPayout * 12)
            : 1,
          monthlyTaxableAnnual: monthlyIncome.taxableAnnual,
          unsubsidisedRule: monthlyIncome.rule,
          lumpSumTaxableAmount,
          assumedSubsidisedTransferCapital: ledger.assumedSubsidisedTransferCapital,
        },
      }
    },
  })
}
