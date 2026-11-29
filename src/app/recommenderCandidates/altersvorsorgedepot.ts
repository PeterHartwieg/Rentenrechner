/**
 * Altersvorsorgedepot (AVD) candidate generator.
 *
 * Always generates a NEW-instance candidate. The marginal budget is sized
 * directly to the gross (no tax-phase deduction during accumulation), clamped
 * to the AltZertG per-contract ceiling on own payments. The contract starts in
 * the first AV-Depot year (2027), so a 2026 rule year adds no inflow.
 *
 * AVD is a §22 Nr. 5 EStG certified pension product: at most 30 % of capital
 * may be taken as a partial lump sum; the remainder must be annuitised. To
 * avoid misleading the ranking, `afterTaxLumpSum` is null and the candidate
 * is flagged `payoutOnly` — the UI surfaces the contractual value with the
 * "annuitisiert" label.
 */

import type { AltersvorsorgedepotInstance } from '../../domain/instances'
import { defaultAssumptions } from '../../data/defaultScenario'
import { monthlyPayoutFromCapital } from '../../engine/payoutMath'
import {
  avdFirstContributionYear,
  avdFirstContributionYearIndex,
  maxAvdMonthlyOwnContribution,
} from '../../engine/altersvorsorgedepot'
import { childBirthYearsUnder25InYear } from '../../engine/childEligibility'
import { hasUsedCareerStarterBonus } from '../../engine/portfolioFunding'
import { newInstanceId } from '../workspaceIdentity'
import {
  type CandidateDraft,
  type GeneratorContext,
  projectMonthlyContributionFV,
  synthesizeProductResult,
} from './types'

export function makeAvdCandidate(g: GeneratorContext): CandidateDraft | null {
  const profile = g.workspace.baseline.profile
  const wsa = g.workspace.baseline.assumptions
  const gross = g.marginalMonthlyEUR
  if (gross <= 0) return null
  const baseAvd = defaultAssumptions.altersvorsorgedepot
  // An AV-Depot can only be concluded from the product start (2027); the
  // candidate starts there, not in an earlier rule year.
  const startYear = avdFirstContributionYear(g.rules)
  const contributionYears = Math.max(0, g.yearsToRetirement - avdFirstContributionYearIndex(g.rules))
  const careerStarterBonusAlreadyUsed = hasUsedCareerStarterBonus(wsa, g.rules)
  const effectiveEligibility = {
    ...baseAvd.eligibility,
    claimsChildAllowance: ![...wsa.riester, ...wsa.altersvorsorgedepot].some(
      (instance) => instance.status !== 'surrendered' && instance.status !== 'offered' &&
        instance.eligibility.claimsChildAllowance !== false,
    ),
    ageAtContractStart: profile.age + (startYear - g.rules.year),
    careerStarterBonusUsed: careerStarterBonusAlreadyUsed,
    eligibleChildren: childBirthYearsUnder25InYear(
      profile.childBirthYears,
      startYear,
    ).length,
  }
  const newInstanceIdStr = newInstanceId('altersvorsorgedepot')
  const makeNewInstance = (monthlyOwnContribution: number): AltersvorsorgedepotInstance => ({
    instanceId: newInstanceIdStr,
    label: 'Neues Altersvorsorgedepot',
    status: 'active',
    contractStartYear: startYear,
    evidenceMap: {},
    ...baseAvd,
    eligibility: effectiveEligibility,
    monthlyOwnContribution,
  })
  // The AltZertG ceiling bounds own payments only; Zulagen come on top, so
  // the career-starter bonus cannot be absorbed by the ceiling.
  const capMonthly = maxAvdMonthlyOwnContribution(g.rules)
  const cappedToRemaining = gross > capMonthly
  const sized = Math.min(gross, capMonthly)
  if (sized <= 0) return null

  const fees = (baseAvd.fees.wrapperAssetFee ?? 0) + (baseAvd.fees.fundAssetFee ?? 0)
  const netReturn = Math.max(-0.5, g.basis.annualReturn - fees)
  const capital = projectMonthlyContributionFV(sized, netReturn, contributionYears)
  const totalContributions = sized * 12 * contributionYears
  const payoutYears = Math.max(1, wsa.retirementEndAge - profile.retirementAge)
  const grossPayout = monthlyPayoutFromCapital(capital, netReturn, payoutYears)

  // Net capital — issue 67. AVD is a §22 Nr. 5 EStG certified pension: at
  // most ~30 % of capital is permissible as a partial lump sum (the rest must
  // be annuitised). Representing the full capital as a net lump sum would
  // mislead the ranking, so the candidate is payoutOnly: the UI surfaces the
  // contractual value with the "annuitisiert" label.
  const candidateResult = synthesizeProductResult({
    productId: 'altersvorsorgedepot',
    instanceId: newInstanceIdStr,
    scenarioId: g.basis.scenarioId,
    scenarioLabel: 'Basis',
    annualReturn: g.basis.annualReturn,
    grossMonthlyPayout: grossPayout,
    capitalAtRetirement: capital,
    totalProductContributions: totalContributions,
    afterTaxLumpSum: null,
    label: 'Neues Altersvorsorgedepot',
  })

  const newInstance = makeNewInstance(sized)

  return {
    id: 'new_avd',
    label: 'Neues Altersvorsorgedepot',
    productId: 'altersvorsorgedepot',
    isNewInstance: true,
    grossMonthlyEUR: sized,
    netCashOutEUR: sized,
    cappedToRemaining,
    candidateResult,
    newInstance,
    mcInputs: { monthlyContribution: sized, totalFeeDecimal: fees },
  }
}
