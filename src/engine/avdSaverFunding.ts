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
 * Which contracts take part, per contribution year:
 *   - A new contract takes part from the later of the product start and its
 *     conclusion year (`contractStartYear`).
 *   - Next to old contracts, at most two further new Altersvorsorgeverträge
 *     are funded (§ 82 Abs. 5 EStG, `maxSubsidisedNewContracts`). New
 *     contracts are ranked by conclusion date (`contractStartYear`, then input
 *     order); later new contracts receive no Zulage and no § 10a deduction.
 *   - Old Riester contracts join the pool from the saver's switch year (see
 *     `reformSwitchYears`): concluding a new contract, or an election for the
 *     existing contract, ends the old-law Bestandsschutz and the old contract
 *     is subsidised under the new rules. There is no way back.
 *   - Separately, the Zulage goes to at most two contracts per contribution
 *     year (§ 87 Abs. 1, § 89 Abs. 1 Satz 3 EStG): the two with the highest own
 *     contributions. All funded contracts still count for § 10a. A mittelbar
 *     saver's Zulage goes to one contract only (§ 87 Abs. 2 EStG).
 *
 * Household level (`buildNewLawPools`): a mittelbar saver's Zulagen follow
 * the directly eligible spouse's funded payments, and their own payments are
 * deductible only within the spouse's ceiling raised by 120 EUR (§ 10a Abs. 3
 * EStG). On a joint return one Günstigerprüfung covers both savers.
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
  calculateAvdFunding,
  maxAvdMonthlyOwnContribution,
  zeroAvdFunding,
} from './altersvorsorgedepot'
import type { CareerStarterRecipients } from './portfolioCareerStarter'
import { calculateAllowanceExcessBenefit, calculateSalaryPhaseTaxDelta } from './salaryPhaseFunding'

type Owner = 'self' | 'partner'
const ownerOf = (instance: { ownedBy?: Owner }): Owner => instance.ownedBy ?? 'self'
const otherOwner = (owner: Owner): Owner => owner === 'self' ? 'partner' : 'self'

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
  /** A mittelbar saver's Grundzulage basis: the direct spouse's funded own contributions. */
  indirectAllowanceBaseAnnual?: number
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
 * career-starter bonus enters the pool when the saver's recipient is one of
 * the saver's new contracts, or `riesterBonusRecipient`: a Riester recipient
 * that is already switched in its bonus year. Otherwise a Riester recipient is
 * paid under the old law. Without a new contract (election only), the facts of
 * the saver's first switched Riester contract are used. `undefined` when the
 * pool holds no funded contract.
 */
export function newLawPersonEligibility(
  rankedNewContracts: readonly { contract: AltersvorsorgedepotInstance; subsidised: boolean }[],
  switchedRiester: readonly RiesterInstance[],
  careerStarterRecipientId: string | undefined,
  riesterBonusRecipient?: RiesterInstance,
): AltersvorsorgedepotAssumptions['eligibility'] | undefined {
  const subsidised = rankedNewContracts.filter(r => r.subsidised).map(r => r.contract)
  const person = subsidised[0]
  const recipient = subsidised.find(c => c.instanceId === careerStarterRecipientId) ?? riesterBonusRecipient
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
    ageAtContractStart: (riesterBonusRecipient ?? riester).eligibility.ageAtContractStart,
    careerStarterBonusUsed: riesterBonusRecipient === undefined,
  }
}

/**
 * The Zulage recipients among the funded contracts: the
 * `maxAllowanceRecipientContracts` contracts with the highest own payments in
 * the contribution year (§ 89 Abs. 1 Satz 3 EStG). Input order breaks ties.
 *
 * A mittelbar saver claims the Zulage for one contract only (§ 87 Abs. 2
 * EStG). Without claim data the first funded contract in conclusion order
 * that meets the minimum own payment is assumed (else the first one).
 */
function selectAllowanceRecipients<T extends { ownAnnual: number }>(
  funded: readonly T[],
  rules: GermanRules,
  indirectOnly: boolean,
): Set<T> {
  if (indirectOnly) {
    const recipient = funded.find(e => e.ownAnnual >= rules.altersvorsorgedepot.minimumOwnContributionAnnual) ??
      funded[0]
    return new Set(recipient ? [recipient] : [])
  }
  return new Set(funded
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => b.entry.ownAnnual - a.entry.ownAnnual || a.index - b.index)
    .slice(0, rules.altersvorsorgedepot.maxAllowanceRecipientContracts)
    .map(({ entry }) => entry))
}

/**
 * Compute one personal new-law entitlement for a saver and allocate it to the
 * pool contracts. Every result describes accepted cash for its contract.
 *
 * Zulagen are split by own contribution across the Zulage recipients; the
 * § 10a base and the Günstigerprüfung refund across all funded contracts.
 * With a single contract the result is exactly `calculateAvdFunding` for that
 * contract, so the compare-mode singleton path is unchanged.
 *
 * @param personEligibility - The saver's eligibility (direct / mittelbar,
 *   children, career-starter state) used for the personal entitlement.
 *   `undefined` when no contract in the pool is funded: every contract then
 *   keeps its own payments without Zulage or deduction.
 */
export function calculateAvdSaverFunding(
  rules: GermanRules,
  salaryResult: SalaryResult,
  personEligibility: AltersvorsorgedepotAssumptions['eligibility'] | undefined,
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
  const funded = personEligibility ? accepted.filter(a => a.contract.subsidised) : []
  const recipients = selectAllowanceRecipients(funded, rules,
    personEligibility !== undefined && !personEligibility.directlyEligible &&
      personEligibility.indirectSpouseEligible === true)
  const pooledOwnAnnual = funded.reduce((sum, a) => sum + a.ownAnnual, 0)
  const recipientOwnAnnual = [...recipients].reduce((sum, a) => sum + a.ownAnnual, 0)

  // The personal entitlement. Allowances and the § 10a base saturate at
  // 1 800 EUR own contribution, far below the per-contract ceiling, so passing
  // the pooled amount through the single-contract helper is exact.
  const person = personEligibility && funded.length > 0
    ? calculateAvdFunding(
        rules,
        salaryResult,
        { eligibility: personEligibility, monthlyOwnContribution: Math.min(pooledOwnAnnual, ceilingAnnual) / 12 },
        {
          contributionYear: options.contributionYear,
          isFirstContributionYear: options.isFirstContributionYear,
          profile: options.profile,
          filingStatus: options.filingStatus,
          allowanceOwnContributionAnnual: recipientOwnAnnual,
          indirectAllowanceBaseAnnual: options.indirectAllowanceBaseAnnual,
        },
      )
    : zeroAvdFunding()

  return Object.fromEntries(accepted.map((entry) => {
    const { contract, requestedAnnual, ownAnnual } = entry
    const deductionShare = funded.includes(entry) && pooledOwnAnnual > 0 ? ownAnnual / pooledOwnAnnual : 0
    const allowanceShare = recipients.has(entry) && recipientOwnAnnual > 0 ? ownAnnual / recipientOwnAnnual : 0
    const totalAllowanceAnnual = person.totalAllowanceAnnual * allowanceShare
    const guenstigerpruefungBenefitAnnual = person.guenstigerpruefungBenefitAnnual * deductionShare
    const result: AltersvorsorgedepotFundingResult = {
      monthlyOwnContribution: ownAnnual / 12,
      annualOwnContribution: ownAnnual,
      basicAllowanceAnnual: person.basicAllowanceAnnual * allowanceShare,
      childAllowanceAnnual: person.childAllowanceAnnual * allowanceShare,
      careerStarterBonusAnnual: person.careerStarterBonusAnnual * allowanceShare,
      indirectSpouseAllowanceAnnual: person.indirectSpouseAllowanceAnnual * allowanceShare,
      totalAllowanceAnnual,
      totalContractContributionAnnual: ownAnnual + totalAllowanceAnnual,
      cappedAtContractMax: contract.appliesContractCeiling && requestedAnnual > ceilingAnnual,
      specialExpenseBaseAnnual: person.specialExpenseBaseAnnual * deductionShare,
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

/** First calendar year in which each saver is in the new regime. */
export type ReformSwitchYears = Partial<Record<Owner, number>>

/**
 * A saver whose contracts are all mittelbar (indirectly) eligible. Their
 * claim derives from the directly eligible spouse.
 */
function isIndirectOnlySaver(
  owner: Owner,
  contracts: readonly { ownedBy?: Owner; eligibility: { directlyEligible: boolean; indirectSpouseEligible?: boolean } }[],
): boolean {
  const owned = contracts.filter(c => ownerOf(c) === owner)
  return owned.length > 0 &&
    !owned.some(c => c.eligibility.directlyEligible) &&
    owned.some(c => c.eligibility.indirectSpouseEligible === true)
}

/**
 * The first contribution year in the new regime per saver (§ 52 Abs. 50a
 * EStG i.d.F. Altersvorsorgereformgesetz). A saver switches in the year they
 * conclude an AV-Depot (any status but `offered` — a paid-up or surrendered
 * contract was still concluded, and there is no way back), or from the
 * product start when they elect the new subsidy for an existing contract.
 * An indirectly eligible spouse follows the directly eligible spouse's switch
 * (§ 52 Abs. 50a Satz 8 EStG n.F.). Savers without a trigger are absent.
 */
export function reformSwitchYears(
  avd: readonly AltersvorsorgedepotInstance[],
  riester: readonly RiesterInstance[],
  rules: GermanRules,
): ReformSwitchYears {
  const productStart = rules.altersvorsorgedepot.productStartYear
  const own: ReformSwitchYears = {}
  const note = (owner: Owner, year: number) => {
    own[owner] = Math.min(own[owner] ?? Infinity, year)
  }
  for (const a of avd) {
    if (a.status !== 'offered') note(ownerOf(a), Math.max(productStart, a.contractStartYear))
  }
  for (const r of riester) {
    if (r.status !== 'offered' && r.reformRegimeElected === true) note(ownerOf(r), productStart)
  }
  const held = [
    ...avd.filter(a => a.status !== 'offered' && a.status !== 'surrendered'),
    ...riester.filter(r => r.status !== 'offered' && r.status !== 'surrendered'),
  ]
  const result: ReformSwitchYears = { ...own }
  for (const owner of ['self', 'partner'] as const) {
    const spouseYear = own[otherOwner(owner)]
    if (spouseYear !== undefined && isIndirectOnlySaver(owner, held)) {
      result[owner] = Math.min(own[owner] ?? Infinity, spouseYear)
    }
  }
  return result
}

export interface NewLawPoolInput {
  rules: GermanRules
  profile: PersonalProfile
  /** The household's held AV-Depots (active and paid-up). */
  heldAvd: readonly AltersvorsorgedepotInstance[]
  activeRiester: readonly RiesterInstance[]
  /** Per-saver switch years, see `reformSwitchYears`. */
  switchYears: ReformSwitchYears
  /** Each saver's own bonus recipient (`selectCareerStarterRecipients`). */
  careerStarterRecipients: CareerStarterRecipients
  salaryFor: (owner: Owner) => SalaryResult
  /**
   * Joint-return taxable income when the spouses are assessed jointly: one
   * Günstigerprüfung then covers both savers' § 10a bases.
   */
  jointTaxableIncome?: number
  /** Projection year indices to evaluate (0 = `rules.year`). */
  yearIndices: readonly number[]
}

export interface NewLawPool {
  owner: Owner
  /** First new-regime contribution year of the saver. */
  switchYear: number
  /** The saver's claim derives from the directly eligible spouse. */
  indirect: boolean
  avdIds: string[]
  riesterIds: string[]
  /**
   * One result map per entry of `yearIndices`. Active AV-Depots always have a
   * row (zero before their conclusion year). Switched Riester contracts have a
   * row only from the saver's switch year; before it they keep the old law.
   */
  years: Record<string, AltersvorsorgedepotFundingResult>[]
  /** Funded own contribution of the saver per entry of `yearIndices`. */
  pooledOwnAnnual: number[]
  /**
   * Considered own payments (§ 10a Abs. 4 EStG) per contract and entry of
   * `yearIndices`; the refund is allocated by them.
   */
  consideredOwnAnnual: Record<string, number>[]
}

/**
 * One new-law funding pool per switched saver: their active AV-Depots plus
 * their fundable Riester contracts. Shared by the funding pass and marginal
 * evaluators so both apply the same per-saver entitlement.
 */
export function buildNewLawPools(input: NewLawPoolInput): NewLawPool[] {
  const { rules, profile } = input
  const productStart = rules.altersvorsorgedepot.productStartYear
  const firstYearOf = (contract: AltersvorsorgedepotInstance) =>
    Math.max(productStart, contract.contractStartYear)
  const poolContracts = (owner: Owner) => ({
    // Held new contracts take the funded slots in conclusion order; a paid-up
    // contract keeps its slot but contributes nothing.
    ranked: rankNewContractsByConclusion(input.heldAvd.filter(a => ownerOf(a) === owner), rules)
      .filter(({ contract }) => contract.status === 'active'),
    switchedRiester: input.activeRiester.filter(r => ownerOf(r) === owner && r.fundingEligible !== false),
  })
  const indirectOnly = (owner: Owner) => {
    const { ranked, switchedRiester } = poolContracts(owner)
    return isIndirectOnlySaver(owner, [...ranked.map(r => r.contract), ...switchedRiester])
  }
  // A mittelbar spouse's Grundzulage is computed on the direct spouse's funded
  // contributions, so direct pools are evaluated first.
  const owners = (['self', 'partner'] as const)
    .filter(owner => input.switchYears[owner] !== undefined)
    .sort((a, b) => Number(indirectOnly(a)) - Number(indirectOnly(b)))
  const pools: NewLawPool[] = []
  for (const owner of owners) {
    const switchYear = input.switchYears[owner]!
    const { ranked, switchedRiester } = poolContracts(owner)
    const salary = input.salaryFor(owner)
    const careerStarterRecipientId = input.careerStarterRecipients[owner]
    const spousePool = indirectOnly(owner) ? pools.find(p => p.owner === otherOwner(owner)) : undefined
    const pooledOwnAnnual: number[] = []
    const years = input.yearIndices.map((yearIndex, i) => {
      const year = rules.year + yearIndex
      const members = ranked.filter(({ contract }) => year >= firstYearOf(contract))
      const riesterMembers = year >= switchYear ? switchedRiester : []
      // A Riester recipient gets the bonus in projection year 0. The old law
      // pays it unless the saver is already switched in that year, which is
      // possible once `rules.year` has reached the product start.
      const riesterBonusRecipient = yearIndex === 0
        ? riesterMembers.find(contract => contract.instanceId === careerStarterRecipientId)
        : undefined
      const personEligibility = newLawPersonEligibility(
        members, riesterMembers, careerStarterRecipientId, riesterBonusRecipient)
      const recipient = members.find(({ contract }) => contract.instanceId === careerStarterRecipientId)
      const contracts: AvdPoolContract[] = [
        ...members.map(({ contract, subsidised }) => ({
          instanceId: contract.instanceId,
          requestedMonthlyOwnContribution: contract.monthlyOwnContribution,
          appliesContractCeiling: true,
          subsidised,
        })),
        ...riesterMembers.map(contract => ({
          instanceId: contract.instanceId,
          requestedMonthlyOwnContribution: contract.monthlyOwnContribution,
          appliesContractCeiling: false,
          subsidised: true,
        })),
      ]
      // A mittelbar saver's Zulagen are computed on the direct spouse's funded
      // payments. Zero (explicit, or because the spouse stays under the old
      // law, § 90 Abs. 2 EStG n.F.) means no new-law Zulage.
      const spouseBase = indirectOnly(owner) ? spousePool?.pooledOwnAnnual[i] ?? 0 : undefined
      const rows = calculateAvdSaverFunding(rules, salary, personEligibility, contracts, {
        profile,
        contributionYear: year,
        isFirstContributionYear: personEligibility?.careerStarterBonusUsed === false &&
          (riesterBonusRecipient !== undefined ||
            (recipient !== undefined && year === firstYearOf(recipient.contract))),
        indirectAllowanceBaseAnnual: spouseBase,
      })
      pooledOwnAnnual.push(personEligibility
        ? contracts.reduce((sum, c) => sum + (c.subsidised ? rows[c.instanceId].annualOwnContribution : 0), 0)
        : 0)
      // Contracts not yet concluded carry no cash flow in this year.
      for (const { contract } of ranked) rows[contract.instanceId] ??= zeroAvdFunding()
      return rows
    })
    pools.push({
      owner,
      switchYear,
      indirect: indirectOnly(owner),
      avdIds: ranked.map(({ contract }) => contract.instanceId),
      riesterIds: switchedRiester.map(r => r.instanceId),
      years,
      pooledOwnAnnual,
      consideredOwnAnnual: input.yearIndices.map(() => ({})),
    })
  }
  applyHouseholdDeduction(pools, input)
  return pools
}

/**
 * Household § 10a step across the savers' new-law pools, per year:
 *   - a mittelbar saver's own payments are deductible only within the direct
 *     spouse's own-contribution ceiling raised by
 *     `indirectSpouseDeductionIncreaseAnnual` (§ 10a Abs. 3 EStG n.F.); unless
 *     the direct spouse is in the new regime in that year, they are not
 *     deductible;
 *   - a mittelbar saver's base is assessed with the direct spouse, and on a
 *     joint return one Günstigerprüfung covers all bases and Zulagen.
 * The refund is allocated by considered own payments (§ 10a Abs. 4 EStG), not
 * by bases that include Zulagen. A single direct saver without joint
 * assessment keeps the pool result unchanged.
 */
function applyHouseholdDeduction(pools: NewLawPool[], input: NewLawPoolInput): void {
  const { rules } = input
  const avdRules = rules.altersvorsorgedepot
  const adjust = input.jointTaxableIncome !== undefined || pools.some(p => p.indirect)
  input.yearIndices.forEach((yearIndex, i) => {
    const year = rules.year + yearIndex
    // The direct spouse supports the mittelbar claim only once switched.
    const spouseOf = (pool: NewLawPool) => pools.find(p => p.owner === otherOwner(pool.owner) && !p.indirect &&
      p.switchYear <= year)
    const rowsOf = (pool: NewLawPool) => Object.values(pool.years[i])
    const sumOf = (pool: NewLawPool, field: 'specialExpenseBaseAnnual' | 'totalAllowanceAnnual') =>
      rowsOf(pool).reduce((sum, row) => sum + row[field], 0)
    const ownConsidered = new Map<NewLawPool, number>()
    for (const pool of pools) {
      const base = sumOf(pool, 'specialExpenseBaseAnnual')
      ownConsidered.set(pool, base > 0 ? Math.max(0, base - sumOf(pool, 'totalAllowanceAnnual')) : 0)
    }
    if (adjust) {
      for (const pool of pools.filter(p => p.indirect)) {
        const spouse = spouseOf(pool)
        const room = spouse
          ? Math.max(0, avdRules.specialExpenseOwnContributionCap +
              avdRules.indirectSpouseDeductionIncreaseAnnual - (ownConsidered.get(spouse) ?? 0))
          : 0
        const own = Math.min(ownConsidered.get(pool) ?? 0, room)
        ownConsidered.set(pool, own)
        const oldBase = sumOf(pool, 'specialExpenseBaseAnnual')
        const newBase = oldBase > 0 && (own > 0 || spouse) ? own + sumOf(pool, 'totalAllowanceAnnual') : 0
        for (const row of rowsOf(pool)) {
          row.specialExpenseBaseAnnual = oldBase > 0 ? row.specialExpenseBaseAnnual * newBase / oldBase : 0
        }
      }
    }
    // Considered own payments per contract: the pool's considered amount
    // split by own contribution across its deductible contracts.
    for (const pool of pools) {
      const deductible = Object.entries(pool.years[i]).filter(([, row]) => row.specialExpenseBaseAnnual > 0)
      const own = deductible.reduce((sum, [, row]) => sum + row.annualOwnContribution, 0)
      const considered = ownConsidered.get(pool) ?? 0
      pool.consideredOwnAnnual[i] = Object.fromEntries(Object.keys(pool.years[i]).map(id => [id, 0]))
      for (const [id, row] of deductible) {
        pool.consideredOwnAnnual[i][id] = own > 0 ? considered * row.annualOwnContribution / own : 0
      }
    }
    if (!adjust) return
    const groups: { pools: NewLawPool[]; taxableIncome: number; filingStatus: 'single' | 'married' }[] = []
    if (input.jointTaxableIncome !== undefined) {
      groups.push({ pools, taxableIncome: input.jointTaxableIncome, filingStatus: 'married' })
    } else {
      for (const pool of pools) {
        if (pool.indirect && spouseOf(pool)) continue
        const salary = input.salaryFor(pool.owner)
        groups.push({
          pools: [pool, ...pools.filter(p => p.indirect && spouseOf(p) === pool)],
          taxableIncome: salary.taxableIncomeForDeductions ?? salary.taxableIncome,
          filingStatus: salary.deductionFilingStatus ?? 'single',
        })
      }
    }
    for (const group of groups) {
      const rows = group.pools.flatMap(pool => Object.entries(pool.years[i])
        .map(([id, row]) => ({ row, considered: pool.consideredOwnAnnual[i][id] })))
      const base = rows.reduce((sum, { row }) => sum + row.specialExpenseBaseAnnual, 0)
      const allowance = rows.reduce((sum, { row }) => sum + row.totalAllowanceAnnual, 0)
      const considered = rows.reduce((sum, entry) => sum + entry.considered, 0)
      const { taxSavingAnnual } = calculateSalaryPhaseTaxDelta(rules, group.taxableIncome, base, group.filingStatus)
      const refund = calculateAllowanceExcessBenefit(taxSavingAnnual, allowance)
      for (const entry of rows) {
        entry.row.guenstigerpruefungBenefitAnnual = considered > 0 ? refund * entry.considered / considered : 0
        entry.row.monthlyNetCost = Math.max(0, entry.row.monthlyOwnContribution - entry.row.guenstigerpruefungBenefitAnnual / 12)
      }
    }
  })
}

/**
 * Riester contracts funded by a new-law pool in entry `i` of the pools'
 * `yearIndices`. The legacy household pass must not see them in that year,
 * or their allowances and payments would leak into the old-law spouse's
 * minimum, deduction cap and refund.
 */
export function switchedRiesterIds(pools: readonly NewLawPool[], i: number): Set<string> {
  return new Set(pools.flatMap(pool => pool.riesterIds.filter(id => pool.years[i][id])))
}

/**
 * Run the legacy household pass on the contracts that are still old-law in
 * the year; switched contracts keep the full pass only as the shape their
 * new-law overlay is built on.
 */
export function legacyRiesterByRegime<T extends { instanceId: string }>(
  entries: readonly T[],
  switched: ReadonlySet<string>,
  calculate: (entries: T[]) => Record<string, RiesterFundingResult>,
): Record<string, RiesterFundingResult> {
  const full = calculate([...entries])
  if (switched.size === 0) return full
  const legacy = entries.filter(entry => !switched.has(entry.instanceId))
  return { ...full, ...(legacy.length > 0 ? calculate(legacy) : {}) }
}

/**
 * Apply `applyJointMixedRegimeGuenstigerpruefung` to entry `i` of the pools'
 * `yearIndices`. `riester` holds that year's Riester rows after switched
 * contracts were replaced by their new-law result. Shared by the funding pass
 * and the top-up evaluator.
 */
export function applyJointGuenstigerpruefungAcrossRegimes(
  rules: GermanRules,
  jointTaxableIncome: number | undefined,
  pools: readonly NewLawPool[],
  i: number,
  /** Calendar contribution year of entry `i`. */
  year: number,
  riester: Record<string, RiesterFundingResult>,
): void {
  if (jointTaxableIncome === undefined) return
  const newLawRiesterIds = switchedRiesterIds(pools, i)
  const newLaw = pools.filter(pool => pool.switchYear <= year).flatMap(pool => [
    ...pool.avdIds.map(id => ({ row: pool.years[i][id], consideredOwnAnnual: pool.consideredOwnAnnual[i][id] ?? 0 })),
    ...pool.riesterIds.filter(id => pool.years[i][id] && riester[id])
      .map(id => ({ row: riester[id], consideredOwnAnnual: pool.consideredOwnAnnual[i][id] ?? 0 })),
  ])
  const oldLaw = Object.entries(riester).filter(([id]) => !newLawRiesterIds.has(id)).map(([, row]) => row)
  applyJointMixedRegimeGuenstigerpruefung(rules, jointTaxableIncome, oldLaw, newLaw)
}

/**
 * One joint-return Günstigerprüfung when the spouses are in different regimes
 * in a contribution year (§ 10a Abs. 3 EStG): old-law Riester rows and
 * new-law rows enter one comparison of the tax saving on all deduction bases
 * against all Zulagen. The refund is allocated by considered own payments.
 * Old-law considered payments are the deductible amount minus the Zulage.
 * Years with only one regime keep the result of their own pipeline.
 * Rows are updated in place.
 */
export function applyJointMixedRegimeGuenstigerpruefung(
  rules: GermanRules,
  jointTaxableIncome: number | undefined,
  oldLawRiester: readonly RiesterFundingResult[],
  newLaw: readonly { row: AltersvorsorgedepotFundingResult | RiesterFundingResult; consideredOwnAnnual: number }[],
): void {
  if (jointTaxableIncome === undefined) return
  const oldRows = oldLawRiester.filter(row => row.section10aEligible && row.specialExpenseDeductibleAnnual > 0)
  // A switched spouse with a zero base still takes part: their rows then
  // receive no refund, and the old-law rows get the refund of the final bases.
  const newRows = newLaw
  if (oldRows.length === 0 || newRows.length === 0) return
  const baseOf = (row: AltersvorsorgedepotFundingResult | RiesterFundingResult) =>
    'specialExpenseBaseAnnual' in row ? row.specialExpenseBaseAnnual : row.specialExpenseDeductibleAnnual
  const entries = [
    ...oldRows.map(row => ({ row, considered: Math.max(0, row.specialExpenseDeductibleAnnual - row.totalAllowanceAnnual) })),
    ...newRows.map(entry => ({ row: entry.row, considered: entry.consideredOwnAnnual })),
  ]
  const base = entries.reduce((sum, entry) => sum + baseOf(entry.row), 0)
  const allowance = entries.reduce((sum, entry) => sum + entry.row.totalAllowanceAnnual, 0)
  const considered = entries.reduce((sum, entry) => sum + entry.considered, 0)
  const { taxSavingAnnual } = calculateSalaryPhaseTaxDelta(rules, jointTaxableIncome, base, 'married')
  const refund = calculateAllowanceExcessBenefit(taxSavingAnnual, allowance)
  for (const entry of entries) {
    const share = considered > 0 ? refund * entry.considered / considered : 0
    entry.row.guenstigerpruefungBenefitAnnual = share
    entry.row.monthlyNetCost = oldRows.includes(entry.row as RiesterFundingResult)
      ? entry.row.monthlyOwnContribution - share / 12
      : Math.max(0, entry.row.monthlyOwnContribution - share / 12)
  }
}
