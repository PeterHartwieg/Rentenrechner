import type { GermanRules, PersonalProfile, SalaryResult, AltersvorsorgedepotAssumptions, RiesterAssumptions } from '../domain'
import type { AltersvorsorgedepotInstance, RiesterInstance } from '../domain/instances'
import { avdFirstContributionYear, calculateAvdFunding } from './altersvorsorgedepot'
import { calculateRiesterFunding } from './riester'
import { stripInstanceCommonKeys } from './portfolioProjection'

type Owner = 'self' | 'partner'

/** Numerical resolution (EUR/year) for comparing benefits; not a statutory value. */
const BENEFIT_RESOLUTION_ANNUAL = 1e-6
/**
 * Comparison key for a benefit that is a difference of two funding results.
 * The bonus often only replaces an equal tax refund, so the exact difference is
 * zero and float cancellation can leave about -1e-13. Used to filter and rank
 * candidates only; no returned amount is rounded.
 */
const benefitKey = (benefitAnnual: number) => Math.round(benefitAnnual / BENEFIT_RESOLUTION_ANNUAL)

/** The bonus recipient's instance id per saver; absent when the saver gets none. */
export type CareerStarterRecipients = Partial<Record<Owner, string>>

/**
 * The career-starter bonus belongs to the person (§ 84 Satz 2 EStG): each
 * spouse has an own once-per-lifetime entitlement and history, and at most one
 * recipient among their own contracts. Shared by the funding pass and the
 * top-up evaluator.
 */
export function selectCareerStarterRecipients(input: {
  activeAvd: readonly AltersvorsorgedepotInstance[]
  activeRiester: readonly RiesterInstance[]
  alreadyUsed: Record<Owner, boolean>
  profile: PersonalProfile
  partner?: PersonalProfile
  salaryFor: (owner: Owner) => SalaryResult
  rules: GermanRules
}): CareerStarterRecipients {
  const recipientOf = (owner: Owner) => selectOwnerRecipient(
    input.activeAvd.filter(a => (a.ownedBy ?? 'self') === owner),
    input.activeRiester.filter(r => (r.ownedBy ?? 'self') === owner),
    input.alreadyUsed[owner],
    // The children are a household fact kept on the main profile.
    owner === 'partner' && input.partner
      ? { ...input.partner, childBirthYears: input.profile.childBirthYears } : input.profile,
    input.salaryFor(owner),
    input.rules,
  )
  return { self: recipientOf('self'), partner: recipientOf('partner') }
}

/** Contribution-dependent allocation within one saver's contracts. */
function selectOwnerRecipient(
  activeAvd: AltersvorsorgedepotInstance[], activeRiester: RiesterInstance[],
  careerStarterBonusAlreadyUsed: boolean, profile: PersonalProfile,
  salaryAfterBasisrenteDeduction: SalaryResult, rules: GermanRules,
): string | undefined {
  const ownerRiesterOwnMonthly = activeRiester.filter(instance => instance.fundingEligible !== false && instance.eligibility.directlyEligible).reduce(
    (sum, instance) => sum + instance.monthlyOwnContribution,
    0,
  )
  const careerStarterCandidates = careerStarterBonusAlreadyUsed
    ? []
    : [
        ...activeAvd
          .map((instance) => {
            const singleton = stripInstanceCommonKeys(
              instance as unknown as Record<string, unknown>,
            ) as unknown as AltersvorsorgedepotAssumptions
            const withBonus = calculateAvdFunding(
              rules,
              salaryAfterBasisrenteDeduction,
              singleton,
              {
                profile,
                // An AV-Depot's first contribution year is the product start.
                contributionYear: avdFirstContributionYear(rules),
                isFirstContributionYear: true,
              },
            )
            const withoutBonus = calculateAvdFunding(
              rules,
              salaryAfterBasisrenteDeduction,
              singleton,
              {
                profile,
                contributionYear: avdFirstContributionYear(rules),
                isFirstContributionYear: false,
              },
            )
            return {
              instanceId: instance.instanceId,
              contractStartYear: instance.contractStartYear,
              paying: instance.monthlyOwnContribution > 0 ? 1 : 0,
              allowanceClaimAnnual: withBonus.totalAllowanceAnnual,
              careerStarterBonusAnnual: withBonus.careerStarterBonusAnnual,
              realisedBenefitAnnual:
                withBonus.totalContractContributionAnnual +
                withBonus.guenstigerpruefungBenefitAnnual -
                withoutBonus.totalContractContributionAnnual -
                withoutBonus.guenstigerpruefungBenefitAnnual,
            }
          })
          .filter(
            (candidate) =>
              candidate.careerStarterBonusAnnual > 0 &&
              benefitKey(candidate.realisedBenefitAnnual) >= 0,
          ),
        ...activeRiester.filter(instance => instance.fundingEligible !== false && instance.eligibility.directlyEligible)
          .map((instance) => {
            const singleton = stripInstanceCommonKeys(
              instance as unknown as Record<string, unknown>,
            ) as unknown as RiesterAssumptions
            const withBonus = calculateRiesterFunding(
              rules,
              salaryAfterBasisrenteDeduction,
              {
                ...singleton,
                monthlyOwnContribution: ownerRiesterOwnMonthly,
              },
              profile,
              {
                contributionYear: rules.year,
                isFirstContributionYear: true,
              },
            )
            const withoutBonus = calculateRiesterFunding(
              rules,
              salaryAfterBasisrenteDeduction,
              {
                ...singleton,
                monthlyOwnContribution: ownerRiesterOwnMonthly,
              },
              profile,
              {
                contributionYear: rules.year,
                isFirstContributionYear: false,
              },
            )
            return {
              instanceId: instance.instanceId,
              contractStartYear: instance.contractStartYear,
              paying: instance.monthlyOwnContribution > 0 ? 1 : 0,
              allowanceClaimAnnual: withBonus.totalAllowanceAnnual,
              careerStarterBonusAnnual: withBonus.careerStarterBonusAnnual,
              realisedBenefitAnnual:
                withBonus.annualOwnContribution +
                withBonus.totalAllowanceAnnual +
                withBonus.guenstigerpruefungBenefitAnnual -
                withoutBonus.annualOwnContribution -
                withoutBonus.totalAllowanceAnnual -
                withoutBonus.guenstigerpruefungBenefitAnnual,
            }
          })
          .filter(
            (candidate) =>
              candidate.careerStarterBonusAnnual > 0 &&
              benefitKey(candidate.realisedBenefitAnnual) >= 0,
          ),
      ].sort(
        (left, right) =>
          benefitKey(right.realisedBenefitAnnual) - benefitKey(left.realisedBenefitAnnual) ||
          right.allowanceClaimAnnual - left.allowanceClaimAnnual ||
          // Riester candidates share the pooled contribution, so an empty and a
          // paying contract tie above. Follow the allowance destination (R2-2).
          // This key also orders an AVD candidate against a Riester candidate
          // when both claims tie; equal benefit and claim leave amounts unchanged.
          right.paying - left.paying ||
          left.contractStartYear - right.contractStartYear ||
          left.instanceId.localeCompare(right.instanceId),
      )
  return careerStarterCandidates[0]?.instanceId
}
