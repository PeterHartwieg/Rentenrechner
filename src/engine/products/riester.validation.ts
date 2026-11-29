import type { RiesterAssumptions } from '../../domain'
import {
  inRange,
  intInRange,
  isFiniteNumber,
  validateCapitalGuarantee,
  validateFees,
} from '../../domain/validation/primitives'
import {
  AGE_AT_CONTRACT_START_BOUNDS,
  RENTENFAKTOR_BOUNDS,
  ZEITRENTE_YEARS_BOUNDS,
} from '../../domain/validation/bounds'

const VALID_RIESTER_PAYOUT_MODES: readonly string[] = ['leibrente', 'zeitrente']

export function validateRiester(r: RiesterAssumptions): boolean {
  if (r.spouse !== undefined) {
    const s = r.spouse
    if (!s || typeof s !== 'object' || typeof s.jointAssessment !== 'boolean') return false
    if (![s.grossSalaryYear, s.taxableIncomeAnnual, s.monthlyOwnContribution].every(v => isFiniteNumber(v) && v >= 0)) return false
    if (!validateRiester({ ...r, spouse: undefined, eligibility: s.eligibility })) return false
  }
  if (r.fundingEligible !== undefined && typeof r.fundingEligible !== 'boolean') return false
  if (r.reformRegimeElected !== undefined && typeof r.reformRegimeElected !== 'boolean') return false
  if (!isFiniteNumber(r.monthlyOwnContribution) || r.monthlyOwnContribution < 0) return false
  if (!isFiniteNumber(r.existingCapital) || r.existingCapital < 0) return false
  // eligibility
  const e = r.eligibility
  if (!e || typeof e !== 'object') return false
  if (e.priorYearRelevantIncome !== undefined && (!isFiniteNumber(e.priorYearRelevantIncome) || e.priorYearRelevantIncome < 0)) return false
  if (typeof e.directlyEligible !== 'boolean') return false
  // indirectSpouseEligible is optional for backwards compatibility; reject only
  // when present and of the wrong type.
  if (e.indirectSpouseEligible !== undefined && typeof e.indirectSpouseEligible !== 'boolean') return false
  // claimsChildAllowance is optional the same way; a truthy non-boolean ("false",
  // 0) would silently count as claiming under the engine's `!== false` check.
  if (e.claimsChildAllowance !== undefined && typeof e.claimsChildAllowance !== 'boolean') return false
  if (!intInRange(
      e.ageAtContractStart,
      AGE_AT_CONTRACT_START_BOUNDS.min,
      AGE_AT_CONTRACT_START_BOUNDS.max,
    )) return false
  if (typeof e.careerStarterBonusUsed !== 'boolean') return false
  if (!validateCapitalGuarantee(r.capitalGuarantee)) return false
  // payout
  if (!VALID_RIESTER_PAYOUT_MODES.includes(r.payoutMode)) return false
  if (!inRange(r.rentenfaktor, RENTENFAKTOR_BOUNDS.min, RENTENFAKTOR_BOUNDS.max)) return false
  if (typeof r.rentenfaktorConfirmed !== 'boolean') return false
  if (!intInRange(r.zeitrenteYears, ZEITRENTE_YEARS_BOUNDS.min, ZEITRENTE_YEARS_BOUNDS.max)) return false
  if (!inRange(r.partialCapitalPct, 0, 0.3)) return false
  if (!isFiniteNumber(r.monthlyOtherRetirementIncome) || r.monthlyOtherRetirementIncome < 0) return false
  if (!r.fees || typeof r.fees !== 'object') return false
  return validateFees(r.fees)
}
