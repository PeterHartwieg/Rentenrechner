/**
 * Per-saver Altersvorsorge funding under the reformed law (from 2027).
 *
 * The Zulage (§§ 84–86 EStG), the § 10a EStG deduction (own contributions up
 * to 1 800 EUR plus Zulage) and the Günstigerprüfung belong to the saver, not
 * to the contract. A saver with several subsidised contracts therefore gets
 * one 50 %/25 % tier ladder, one 540 EUR Grundzulage ceiling, one Kinderzulage
 * per child and one 1 800 EUR § 10a base. The personal entitlement is then
 * split across the contracts in proportion to the contributions paid into
 * them (§ 87 EStG).
 *
 * Which contracts take part:
 *   - Next to old contracts, at most two further new Altersvorsorgeverträge
 *     are subsidised (`maxSubsidisedNewContracts`). New contracts are ranked
 *     by conclusion date (`contractStartYear`, then input order); later new
 *     contracts receive no Zulage and no § 10a deduction.
 *   - Old Riester contracts join the pool once the saver has switched to the
 *     new system (see `portfolioFunding.ts`): concluding a new contract, or an
 *     election for the existing contract, ends the old-law Bestandsschutz and
 *     the old contract is subsidised under the new rules. There is no way back.
 *
 * The AltZertG ceiling (6 840 EUR/year) limits each new contract's own
 * payments only; it is applied per contract before pooling and does not
 * reduce the Zulage.
 *
 * Sources: Altersvorsorgereformgesetz (BGBl. 2026 I Nr. 156); BMF FAQ
 * "Reform der privaten Altersvorsorge", Stand 25.11.2026.
 */

import type {
  AltersvorsorgedepotAssumptions,
  AltersvorsorgedepotFundingResult,
  GermanRules,
  PersonalProfile,
  RiesterFundingResult,
  SalaryResult,
} from '../domain'
import type { AltersvorsorgedepotInstance, RiesterInstance } from '../domain/instances'
import {
  avdFirstContributionYearIndex,
  calculateAvdFunding,
  maxAvdMonthlyOwnContribution,
  zeroAvdFunding,
} from './altersvorsorgedepot'

type Owner = 'self' | 'partner'
const ownerOf = (instance: { ownedBy?: Owner }): Owner => instance.ownedBy ?? 'self'

/** One contract taking part in a saver's new-law funding pool. */
export interface AvdPoolContract {
  instanceId: string
  /** Own contribution the saver wants to pay (EUR/month). */
  requestedMonthlyOwnContribution: number
  /** New contracts are bounded by the AltZertG ceiling; old Riester contracts are not. */
  appliesContractCeiling: boolean
  /** False for a new contract beyond the subsidised-contract limit. */
  subsidised: boolean
}

export interface AvdPoolOptions {
  contributionYear: number
  isFirstContributionYear: boolean
  profile?: PersonalProfile
  filingStatus?: 'single' | 'married'
}

/**
 * Rank new contracts by conclusion date and mark which of them are
 * subsidised. Input order breaks ties within one start year.
 */
export function rankNewContractsByConclusion<T extends { instanceId: string; contractStartYear: number }>(
  contracts: readonly T[],
  rules: GermanRules,
): { contract: T; subsidised: boolean }[] {
  return contracts
    .map((contract, index) => ({ contract, index }))
    .sort((a, b) => a.contract.contractStartYear - b.contract.contractStartYear || a.index - b.index)
    .map(({ contract }, rank) => ({
      contract,
      subsidised: rank < rules.altersvorsorgedepot.maxSubsidisedNewContracts,
    }))
}

/**
 * The saver's eligibility for the personal new-law entitlement.
 *
 * Person facts come from the earliest subsidised new contract. The
 * career-starter bonus enters the pool only when the household recipient is
 * one of the saver's new contracts; a Riester recipient is paid under the old
 * law in its first year. Without a new contract (election only), the facts of
 * the saver's first switched Riester contract are used.
 */
export function newLawPersonEligibility(
  rankedNewContracts: readonly { contract: AltersvorsorgedepotInstance; subsidised: boolean }[],
  switchedRiester: readonly RiesterInstance[],
  careerStarterRecipientId: string | undefined,
): AltersvorsorgedepotAssumptions['eligibility'] | undefined {
  const subsidised = rankedNewContracts.filter(r => r.subsidised).map(r => r.contract)
  const person = subsidised[0]
  const recipient = subsidised.find(c => c.instanceId === careerStarterRecipientId)
  // Which parent receives the Kinderzulage is a fact about the person: the
  // saver claims it when any of their pooled contracts records the claim.
  const claimsChildAllowance = [...subsidised, ...switchedRiester]
    .some(c => c.eligibility.claimsChildAllowance !== false)
  if (person) {
    return {
      ...person.eligibility,
      claimsChildAllowance,
      ageAtContractStart: (recipient ?? person).eligibility.ageAtContractStart,
      careerStarterBonusUsed: recipient === undefined,
    }
  }
  const riester = switchedRiester[0]
  if (!riester) return undefined
  return {
    directlyEligible: riester.eligibility.directlyEligible,
    indirectSpouseEligible: riester.eligibility.indirectSpouseEligible === true,
    // Replaced by the profile's child birth years inside the funding helper.
    eligibleChildren: 0,
    claimsChildAllowance,
    ageAtContractStart: riester.eligibility.ageAtContractStart,
    careerStarterBonusUsed: true,
  }
}

/**
 * Compute one personal new-law entitlement for a saver and allocate it to the
 * pool contracts. Every result describes accepted cash for its contract.
 *
 * With a single contract the result is exactly `calculateAvdFunding` for that
 * contract, so the compare-mode singleton path is unchanged.
 *
 * @param personEligibility - The saver's eligibility (direct / mittelbar,
 *   children, career-starter state) used for the personal entitlement.
 */
export function calculateAvdSaverFunding(
  rules: GermanRules,
  salaryResult: SalaryResult,
  personEligibility: AltersvorsorgedepotAssumptions['eligibility'],
  contracts: readonly AvdPoolContract[],
  options: AvdPoolOptions,
): Record<string, AltersvorsorgedepotFundingResult> {
  if (options.contributionYear < rules.altersvorsorgedepot.productStartYear) {
    return Object.fromEntries(contracts.map(c => [c.instanceId, zeroAvdFunding()]))
  }
  const ceilingAnnual = maxAvdMonthlyOwnContribution(rules) * 12
  const accepted = contracts.map((c) => {
    const requestedAnnual = Math.max(0, c.requestedMonthlyOwnContribution * 12)
    const ownAnnual = c.appliesContractCeiling ? Math.min(requestedAnnual, ceilingAnnual) : requestedAnnual
    return { contract: c, requestedAnnual, ownAnnual }
  })
  const pooledOwnAnnual = accepted
    .filter(a => a.contract.subsidised)
    .reduce((sum, a) => sum + a.ownAnnual, 0)

  // The personal entitlement. Allowances and the § 10a base saturate at
  // 1 800 EUR own contribution, far below the per-contract ceiling, so passing
  // the pooled amount through the single-contract helper is exact.
  const person = calculateAvdFunding(
    rules,
    salaryResult,
    { eligibility: personEligibility, monthlyOwnContribution: Math.min(pooledOwnAnnual, ceilingAnnual) / 12 },
    {
      contributionYear: options.contributionYear,
      isFirstContributionYear: options.isFirstContributionYear,
      profile: options.profile,
      filingStatus: options.filingStatus,
    },
  )

  return Object.fromEntries(accepted.map(({ contract, requestedAnnual, ownAnnual }) => {
    const share = contract.subsidised && pooledOwnAnnual > 0 ? ownAnnual / pooledOwnAnnual : 0
    const totalAllowanceAnnual = person.totalAllowanceAnnual * share
    const guenstigerpruefungBenefitAnnual = person.guenstigerpruefungBenefitAnnual * share
    const result: AltersvorsorgedepotFundingResult = {
      monthlyOwnContribution: ownAnnual / 12,
      annualOwnContribution: ownAnnual,
      basicAllowanceAnnual: person.basicAllowanceAnnual * share,
      childAllowanceAnnual: person.childAllowanceAnnual * share,
      careerStarterBonusAnnual: person.careerStarterBonusAnnual * share,
      indirectSpouseAllowanceAnnual: person.indirectSpouseAllowanceAnnual * share,
      totalAllowanceAnnual,
      totalContractContributionAnnual: ownAnnual + totalAllowanceAnnual,
      cappedAtContractMax: contract.appliesContractCeiling && requestedAnnual > ceilingAnnual,
      specialExpenseBaseAnnual: person.specialExpenseBaseAnnual * share,
      guenstigerpruefungBenefitAnnual,
      monthlyNetCost: Math.max(0, ownAnnual / 12 - guenstigerpruefungBenefitAnnual / 12),
    }
    return [contract.instanceId, result]
  }))
}

/**
 * Express a switched old Riester contract's new-law funding in the Riester
 * result shape consumed by the Riester simulator and the headroom snapshot.
 */
export function riesterResultFromNewLawFunding(
  funding: AltersvorsorgedepotFundingResult,
  rules: GermanRules,
  pooledOwnAnnual: number,
  share: number,
  base: RiesterFundingResult,
): RiesterFundingResult {
  const included = share > 0
  const meetsMinimum = pooledOwnAnnual >= rules.altersvorsorgedepot.minimumOwnContributionAnnual
  return {
    ...base,
    section10aEligible: funding.specialExpenseBaseAnnual > 0,
    monthlyOwnContribution: funding.monthlyOwnContribution,
    annualOwnContribution: funding.annualOwnContribution,
    grundzulageAnnual: funding.basicAllowanceAnnual + funding.indirectSpouseAllowanceAnnual,
    childAllowanceAnnual: funding.childAllowanceAnnual,
    careerStarterBonusAnnual: funding.careerStarterBonusAnnual,
    totalAllowanceAnnual: funding.totalAllowanceAnnual,
    // New law: a flat 120 EUR Mindesteigenbeitrag replaces the 4 % rule; below
    // it there is no Zulage at all (no proration).
    minEigenbeitragAnnual: rules.altersvorsorgedepot.minimumOwnContributionAnnual,
    meetsMinContribution: included && meetsMinimum,
    prorationFactor: included && meetsMinimum ? 1 : 0,
    specialExpenseDeductibleAnnual: funding.specialExpenseBaseAnnual,
    guenstigerpruefungBenefitAnnual: funding.guenstigerpruefungBenefitAnnual,
    monthlyNetCost: funding.monthlyNetCost,
    receivesPortfolioAllowance: included && funding.totalAllowanceAnnual > 0,
    portfolioTaxBenefitShare: share,
    portfolioHouseholdOwnContributionMonthly: pooledOwnAnnual / 12,
  }
}

/**
 * Savers who have left the old Riester regime: they concluded an AV-Depot
 * (any status but `offered` — a paid-up or surrendered contract was still
 * concluded, and there is no way back) or elected the new subsidy for an
 * existing contract (§ 52 Abs. 50a EStG i.d.F. Altersvorsorgereformgesetz).
 */
export function reformRegimeOwners(
  avd: readonly AltersvorsorgedepotInstance[],
  riester: readonly RiesterInstance[],
): Owner[] {
  return [...new Set([
    ...avd.filter(a => a.status !== 'offered').map(ownerOf),
    ...riester.filter(r => r.status !== 'offered' && r.reformRegimeElected === true).map(ownerOf),
  ])]
}

export interface NewLawPoolInput {
  rules: GermanRules
  profile: PersonalProfile
  /** The household's held AV-Depots (active and paid-up). */
  heldAvd: readonly AltersvorsorgedepotInstance[]
  activeRiester: readonly RiesterInstance[]
  /** Owners in the new regime, see `reformRegimeOwners`. */
  switchedOwners: readonly Owner[]
  careerStarterRecipientId: string | undefined
  salaryFor: (owner: Owner) => SalaryResult
  /** Projection year indices to evaluate (0 = `rules.year`). */
  yearIndices: readonly number[]
}

export interface NewLawPool {
  avdIds: string[]
  riesterIds: string[]
  /** One result map per entry of `yearIndices`. */
  years: Record<string, AltersvorsorgedepotFundingResult>[]
  /** Subsidised own contribution of the saver per entry of `yearIndices`. */
  pooledOwnAnnual: number[]
}

/**
 * One new-law funding pool per switched saver: their active AV-Depots plus
 * their fundable Riester contracts. Shared by the funding pass and marginal
 * evaluators so both apply the same per-saver entitlement.
 */
export function buildNewLawPools(input: NewLawPoolInput): NewLawPool[] {
  const { rules, profile } = input
  const firstYearIndex = avdFirstContributionYearIndex(rules)
  return input.switchedOwners.flatMap((owner) => {
    // Held new contracts take the subsidised slots in conclusion order; a
    // paid-up contract keeps its slot but contributes nothing.
    const ranked = rankNewContractsByConclusion(input.heldAvd.filter(a => ownerOf(a) === owner), rules)
      .filter(({ contract }) => contract.status === 'active')
    const switchedRiester = input.activeRiester
      .filter(r => ownerOf(r) === owner && r.fundingEligible !== false)
    const personEligibility = newLawPersonEligibility(ranked, switchedRiester, input.careerStarterRecipientId)
    if (!personEligibility) return []
    const contracts: AvdPoolContract[] = [
      ...ranked.map(({ contract, subsidised }) => ({
        instanceId: contract.instanceId,
        requestedMonthlyOwnContribution: contract.monthlyOwnContribution,
        appliesContractCeiling: true,
        subsidised,
      })),
      ...switchedRiester.map(contract => ({
        instanceId: contract.instanceId,
        requestedMonthlyOwnContribution: contract.monthlyOwnContribution,
        appliesContractCeiling: false,
        subsidised: true,
      })),
    ]
    const salary = input.salaryFor(owner)
    const years = input.yearIndices.map(yearIndex =>
      calculateAvdSaverFunding(rules, salary, personEligibility, contracts, {
        profile,
        contributionYear: rules.year + yearIndex,
        isFirstContributionYear:
          yearIndex === firstYearIndex && !personEligibility.careerStarterBonusUsed,
      }),
    )
    return [{
      avdIds: ranked.map(({ contract }) => contract.instanceId),
      riesterIds: switchedRiester.map(r => r.instanceId),
      years,
      pooledOwnAnnual: years.map(year => contracts.reduce(
        (sum, c) => sum + (c.subsidised ? year[c.instanceId].annualOwnContribution : 0), 0)),
    }]
  })
}
