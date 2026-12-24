import type { AltersvorsorgedepotFundingResult, GermanRules } from '../domain'
import type { PortfolioFunding } from '../domain/workspace'
import { selectCareerStarterRecipients } from './portfolioCareerStarter'
import { calculateRiesterHouseholdFunding } from './riesterHousehold'
import {
  applyJointGuenstigerpruefungAcrossRegimes,
  buildNewLawPools,
  legacyRiesterByRegime,
  riesterResultFromNewLawFunding,
  switchedRiesterIds,
} from './avdSaverFunding'

/**
 * Recompute only contribution-dependent funding, retaining prepared payroll.
 *
 * Riester and AV-Depot rows describe one contribution year (`yearIndex`,
 * 0 = `rules.year`), taken from the same per-saver schedule as the funding
 * pass. A switched saver's Riester rows carry the new-law result in that year,
 * so a top-up changes the shared new-law entitlement exactly as the
 * simulation will.
 */
export function evaluateRiesterTopUp(
  context: NonNullable<PortfolioFunding['riesterFundingContext']>, rules: GermanRules,
  targetId: string, additionalMonthly: number,
  options: { includeAvdFunding?: boolean; yearIndex?: number } = {},
) {
  const yearIndex = options.yearIndex ?? 0
  const activeRiester = context.activeRiester.map(contract => contract.instanceId === targetId
    ? { ...contract, monthlyOwnContribution: contract.monthlyOwnContribution + additionalMonthly }
    : contract)
  const salaryFor = (owner: 'self' | 'partner') => owner === 'partner' && context.partnerSalary
    ? context.partnerSalary : context.salaryAfterBasisrenteDeduction
  const recipients = selectCareerStarterRecipients({
    activeAvd: context.activeAvd, activeRiester, alreadyUsed: context.careerStarterBonusAlreadyUsed,
    profile: context.people.self.profile, partner: context.people.partner?.profile, salaryFor, rules,
  })
  const entries = context.entries.map(entry => {
    const raw = activeRiester.find(contract => contract.instanceId === entry.instanceId)!
    return { ...entry, contract: { ...entry.contract, monthlyOwnContribution: raw.monthlyOwnContribution,
      eligibility: { ...raw.eligibility, careerStarterBonusUsed: raw.eligibility.careerStarterBonusUsed ||
        entry.instanceId !== recipients[entry.ownedBy ?? 'self'] } } }
  })
  // Headroom callers skip AVD rows; before any switch year the pools then
  // cannot change a Riester row either.
  const year = rules.year + yearIndex
  const needsPools = options.includeAvdFunding !== false ||
    Object.values(context.switchYears).some(switchYear => switchYear !== undefined && switchYear <= year)
  const pools = !needsPools ? [] : buildNewLawPools({
    rules,
    profile: context.people.self.profile,
    heldAvd: context.heldAvd,
    activeRiester,
    switchYears: context.switchYears,
    careerStarterRecipients: recipients,
    salaryFor,
    jointTaxableIncome: context.jointTaxableIncome,
    yearIndices: [yearIndex],
  })
  // The legacy pass sees only the contracts still under the old law.
  const riester = legacyRiesterByRegime(entries, switchedRiesterIds(pools, 0),
    subset => calculateRiesterHouseholdFunding(subset, context.people, rules,
      { yearIndex, jointTaxableIncome: context.jointTaxableIncome }))
  const avd: Record<string, AltersvorsorgedepotFundingResult> = {}
  for (const pool of pools) {
    if (options.includeAvdFunding !== false) {
      for (const instanceId of pool.avdIds) avd[instanceId] = pool.years[0][instanceId]
    }
    // From the saver's switch year their Riester contracts carry the new-law
    // result, as in the funding pass.
    const pooledOwnAnnual = pool.pooledOwnAnnual[0]
    for (const instanceId of pool.riesterIds) {
      const funding = pool.years[0][instanceId]
      if (!funding) continue
      riester[instanceId] = riesterResultFromNewLawFunding(funding, rules, pooledOwnAnnual,
        pooledOwnAnnual > 0 ? funding.annualOwnContribution / pooledOwnAnnual : 0, riester[instanceId])
    }
  }
  applyJointGuenstigerpruefungAcrossRegimes(rules, context.jointTaxableIncome, pools, 0, year, riester)
  return { riester, avd }
}

/** Tolerance (EUR/year) within which a top-up still fits the deduction base. */
const DEDUCTION_FIT_TOLERANCE_ANNUAL = 1e-8
/**
 * Float nudge (EUR/year) for probing a payment minimum; not a statutory value.
 * Far above the float error near 120 EUR (~1e-14) and below the fit
 * tolerance, so a minimum reached with exactly the remaining deduction room
 * still fits.
 */
const QUALIFYING_PROBE_EPSILON_ANNUAL = DEDUCTION_FIT_TOLERANCE_ANNUAL / 10

/**
 * Additional own payment (EUR/year) on `targetId` that is still fully
 * considered for § 10a in contribution year `yearIndex`: beyond it the
 * owner's requested inflow (own payments plus Zulagen) exceeds the considered
 * deduction base. Evaluated on the same funding schedule as the simulation,
 * so a saver who has switched by `yearIndex` is bounded by the new-law pool
 * (1 800 EUR own contributions), not by the old-law 2 100 EUR ceiling.
 *
 * @param capAnnual - Household old-law deduction ceiling; bounds the search.
 */
export function riesterTopUpHeadroomAnnual(
  context: NonNullable<PortfolioFunding['riesterFundingContext']>, rules: GermanRules,
  targetId: string, capAnnual: number, yearIndex = 0,
): number {
  const targetEntry = context.entries.find(entry => entry.instanceId === targetId)
  if (!targetEntry) return 0
  const target = targetEntry.contract
  if (target.fundingEligible === false ||
    !(target.eligibility.directlyEligible || target.eligibility.indirectSpouseEligible)) return 0
  const owner = targetEntry.ownedBy ?? 'self'
  const switchYear = context.switchYears[owner]
  const newLaw = switchYear !== undefined && switchYear <= rules.year + yearIndex
  const aggregateWithTopUp = (additionalOwnAnnual: number): number => {
    if (newLaw) {
      // The new-law § 10a base and the Zulage belong to the saver's whole pool,
      // whose rows allocate them differently (Zulage recipients vs. deduction
      // shares). Compare the pool's inflow with its deduction base.
      const evaluated = evaluateRiesterTopUp(context, rules, targetId, additionalOwnAnnual / 12, { yearIndex })
      const riesterRows = context.entries.filter(entry => (entry.ownedBy ?? 'self') === owner &&
        (entry.instanceId === targetId || (evaluated.riester[entry.instanceId].portfolioTaxBenefitShare ?? 0) > 0))
      const avdRows = context.heldAvd.filter(contract => (contract.ownedBy ?? 'self') === owner)
        .map(contract => evaluated.avd[contract.instanceId])
        .filter(row => row !== undefined && row.specialExpenseBaseAnnual > 0)
      const requested = riesterRows.reduce((sum, entry) => sum + entry.contract.monthlyOwnContribution * 12 +
        (entry.instanceId === targetId ? additionalOwnAnnual : 0) + evaluated.riester[entry.instanceId].totalAllowanceAnnual, 0) +
        avdRows.reduce((sum, row) => sum + row.annualOwnContribution + row.totalAllowanceAnnual, 0)
      const considered = riesterRows.reduce((sum, entry) => sum + evaluated.riester[entry.instanceId].specialExpenseDeductibleAnnual, 0) +
        avdRows.reduce((sum, row) => sum + row.specialExpenseBaseAnnual, 0)
      return requested - considered
    }
    const funding = evaluateRiesterTopUp(context, rules, targetId, additionalOwnAnnual / 12,
      { includeAvdFunding: false, yearIndex }).riester
    const owned = context.entries.filter(entry => (entry.ownedBy ?? 'self') === owner &&
      (funding[entry.instanceId].portfolioTaxBenefitShare ?? 0) > 0)
    if (owned.length === 0) return additionalOwnAnnual
    const requested = owned.reduce((sum, entry) => sum + entry.contract.monthlyOwnContribution * 12 +
      (entry.instanceId === targetId ? additionalOwnAnnual : 0) + funding[entry.instanceId].totalAllowanceAnnual, 0)
    const considered = owned.reduce((sum, entry) => sum + funding[entry.instanceId].specialExpenseDeductibleAnnual, 0)
    return requested - considered
  }
  // Below the indirect minimum the feasible interval is disconnected from
  // zero. Start at the qualifying payment instead of bisecting it away.
  // New law: the minimum applies to the saver's pooled payments, which other
  // contracts (an AV-Depot) may already meet. Old law: per contract.
  const existingQualifyingAnnual = newLaw
    ? (evaluateRiesterTopUp(context, rules, targetId, 0, { includeAvdFunding: false, yearIndex })
        .riester[targetId].portfolioHouseholdOwnContributionMonthly ?? 0) * 12
    : target.monthlyOwnContribution * 12
  const indirectMinimum = newLaw
    ? rules.altersvorsorgedepot.minimumOwnContributionAnnual
    : rules.riester.indirectEligibilityMinimumAnnual
  // New law: the pooled minimum is reached through float sums across
  // contracts (4.50 + 5.40 EUR/month topped up by exactly the deficit lands at
  // 119.99999999999999 EUR/year). Probe a hair above the deficit so the
  // qualifying interval is not missed. Old law keeps the exact contract minimum.
  const minimumDeficit = indirectMinimum - existingQualifyingAnnual
  const qualifyingTopUp = target.eligibility.directlyEligible || minimumDeficit <= 0
    ? 0 : minimumDeficit + (newLaw ? QUALIFYING_PROBE_EPSILON_ANNUAL : 0)
  let lo = qualifyingTopUp
  let hi = Math.max(capAnnual + rules.riester.indirectSpouseDeductionIncreaseAnnual,
    rules.altersvorsorgedepot.specialExpenseOwnContributionCap +
      rules.altersvorsorgedepot.indirectSpouseDeductionIncreaseAnnual)
  if (aggregateWithTopUp(lo) > DEDUCTION_FIT_TOLERANCE_ANNUAL) return 0
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2
    if (aggregateWithTopUp(mid) <= DEDUCTION_FIT_TOLERANCE_ANNUAL) lo = mid
    else hi = mid
  }
  return lo
}

/**
 * The contribution year a recurring top-up on `targetId` is sized in: the
 * owner's switch year when they enter the new regime during the projection
 * (the regime that holds for every later year), else the current year.
 */
export function riesterTopUpYearIndex(
  context: NonNullable<PortfolioFunding['riesterFundingContext']>, rules: GermanRules,
  targetId: string, yearsToRetirement: number,
): number {
  const target = context.activeRiester.find(contract => contract.instanceId === targetId)
  const switchYear = context.switchYears[target?.ownedBy ?? 'self']
  if (switchYear === undefined) return 0
  const index = Math.max(0, switchYear - rules.year)
  return index < yearsToRetirement ? index : 0
}
