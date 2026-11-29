import type { AltersvorsorgedepotFundingResult, GermanRules } from '../domain'
import type { PortfolioFunding } from '../domain/workspace'
import { selectPortfolioCareerStarterRecipient } from './portfolioCareerStarter'
import { calculateRiesterHouseholdFunding } from './riesterHousehold'
import { avdFirstContributionYearIndex } from './altersvorsorgedepot'
import { buildNewLawPools, riesterResultFromNewLawFunding } from './avdSaverFunding'

/** Recompute only contribution-dependent funding, retaining prepared payroll. */
export function evaluateRiesterTopUp(
  context: NonNullable<PortfolioFunding['riesterFundingContext']>, rules: GermanRules,
  targetId: string, additionalMonthly: number,
  options: { includeAvdFunding?: boolean } = {},
) {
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
    { jointTaxableIncome: context.jointTaxableIncome })
  // AVD rows are the first-AVD-year headline from the same per-saver pools
  // as the funding pass, so a switched saver's Riester top-up changes the
  // shared new-law entitlement exactly as the simulation will. Headroom needs
  // allocation effects on Riester, but not the competing AVD rows.
  const firstAvdYearIndex = avdFirstContributionYearIndex(rules)
  const needsPools = options.includeAvdFunding !== false || firstAvdYearIndex === 0
  const pools = needsPools ? buildNewLawPools({
    rules,
    profile: context.people.self.profile,
    heldAvd: context.heldAvd,
    activeRiester,
    switchedOwners: context.switchedOwners,
    careerStarterRecipientId: recipient,
    salaryFor: owner => owner === 'partner' && context.partnerSalary
      ? context.partnerSalary : context.salaryAfterBasisrenteDeduction,
    yearIndices: [firstAvdYearIndex],
  }) : []
  const avd: Record<string, AltersvorsorgedepotFundingResult> = {}
  for (const pool of pools) {
    if (options.includeAvdFunding !== false) {
      for (const instanceId of pool.avdIds) avd[instanceId] = pool.years[0][instanceId]
    }
    // Riester rows describe the current year; once that is a reform year, a
    // switched saver's contracts carry the new-law result, as in the funding pass.
    if (firstAvdYearIndex === 0) {
      for (const instanceId of pool.riesterIds) {
        const funding = pool.years[0][instanceId]
        const pooledOwnAnnual = pool.pooledOwnAnnual[0]
        riester[instanceId] = riesterResultFromNewLawFunding(funding, rules, pooledOwnAnnual,
          pooledOwnAnnual > 0 ? funding.annualOwnContribution / pooledOwnAnnual : 0, riester[instanceId])
      }
    }
  }
  return { riester, avd }
}
