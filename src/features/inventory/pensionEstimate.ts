import type {
  GermanRules,
  InputStatusMap,
  PensionEntryMethod,
  PersonalProfile,
  StatutoryPensionAssumptions,
} from '../../domain'
import { de2026Rules } from '../../rules/de2026'
import { resolveInputStatus } from '../results/provenanceHelpers'
import { estimateCareerPension, estimateEpFromYears } from './inventoryHelpers'

const EP_INPUT_STATUS_KEY = 'statutoryPension.currentEntgeltpunkte'

/**
 * Entgeltpunkte the rough-estimate methods (`career`, `years`) derive from the
 * given answers, or `null` when the method stores its own value or the answers
 * are incomplete.
 *
 * Single home for this derivation: the onboarding/edit wizard
 * (`applyOnboardingToScenario`) and the "Alle Eingaben" page
 * (`refreshEstimatedEntgeltpunkte`) both call it, so the same saved answers
 * always yield the same Entgeltpunkte (QA-07).
 */
export function estimateEntgeltpunkteForMethod(
  method: PensionEntryMethod | undefined,
  answers: { age: number | null; grossSalaryYear: number | null },
  rules: GermanRules = de2026Rules,
): number | null {
  const { age, grossSalaryYear: salary } = answers
  // No salary and a zero salary are the same case: the preview
  // (`estimateFromPensionDraft`) answers both with "no-salary", so neither
  // path derives points from them and the stored points stay as they were.
  if (salary === null || !(salary > 0)) return null
  if (method?.kind === 'career') {
    if (age === null) return null
    const result = estimateCareerPension(
      {
        currentAge: age,
        careerStartAge: method.careerStartAge,
        pauseYears: method.pauseYears,
        grossSalaryYear: salary,
      },
      rules,
    )
    return result.ok ? result.entgeltpunkte : null
  }
  if (method?.kind === 'years') {
    return estimateEpFromYears(method.contributionYears, salary, rules)
  }
  return null
}

/**
 * Re-derive estimated Entgeltpunkte after a profile edit outside the wizard.
 *
 * A `career` / `years` estimate assumes today's salary for every past year, so
 * the stored Entgeltpunkte are a function of age and salary. Editing either
 * on "Alle Eingaben" must refresh them exactly like the wizard does; keeping
 * the old figure made the same saved answers produce two different totals.
 *
 * Only a model value (`assumed` status) is refreshed. Entgeltpunkte the user
 * typed or read off a document, a manual gross amount, and every other method
 * stay untouched. Returns the input object unchanged when nothing moves.
 */
export function refreshEstimatedEntgeltpunkte(
  statutoryPension: StatutoryPensionAssumptions,
  profile: Pick<PersonalProfile, 'age' | 'grossSalaryYear'>,
  inputStatus: InputStatusMap | undefined,
  rules: GermanRules = de2026Rules,
): StatutoryPensionAssumptions {
  if ((statutoryPension.pensionBaselineType ?? 'grv') !== 'grv') return statutoryPension
  if (statutoryPension.manualMonthlyGross !== null) return statutoryPension
  if (resolveInputStatus(inputStatus, undefined, EP_INPUT_STATUS_KEY) !== 'assumed') {
    return statutoryPension
  }
  const ep = estimateEntgeltpunkteForMethod(
    statutoryPension.pensionEntryMethod,
    { age: profile.age, grossSalaryYear: profile.grossSalaryYear },
    rules,
  )
  if (ep === null || ep === statutoryPension.currentEntgeltpunkte) return statutoryPension
  return { ...statutoryPension, currentEntgeltpunkte: ep }
}
