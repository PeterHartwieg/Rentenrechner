import type { AltersvorsorgedepotFundingResult, GermanRules } from '../domain'
import type { PortfolioFunding } from '../domain/workspace'
import { selectPortfolioCareerStarterRecipient } from './portfolioCareerStarter'
import { calculateRiesterHouseholdFunding } from './riesterHousehold'
import { buildNewLawPools, riesterResultFromNewLawFunding } from './avdSaverFunding'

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
  const recipient = selectPortfolioCareerStarterRecipient(context.activeAvd, activeRiester,
    context.careerStarterBonusAlreadyUsed, context.people.self.profile,
    context.salaryAfterBasisrenteDeduction, rules)
  const entries = context.entries.map(entry => {
    const raw = activeRiester.find(contract => contract.instanceId === entry.instanceId)!
    return { ...entry, contract: { ...entry.contract, monthlyOwnContribution: raw.monthlyOwnContribution,
      eligibility: entry.ownedBy === 'partner' ? entry.contract.eligibility : {
        ...raw.eligibility, careerStarterBonusUsed: raw.eligibility.careerStarterBonusUsed || entry.instanceId !== recipient,
      } } }
  })
  const riester = calculateRiesterHouseholdFunding(entries, context.people, rules,
    { yearIndex, jointTaxableIncome: context.jointTaxableIncome })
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
    careerStarterRecipientId: recipient,
    salaryFor: owner => owner === 'partner' && context.partnerSalary
      ? context.partnerSalary : context.salaryAfterBasisrenteDeduction,
    yearIndices: [yearIndex],
  })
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
  return { riester, avd }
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
