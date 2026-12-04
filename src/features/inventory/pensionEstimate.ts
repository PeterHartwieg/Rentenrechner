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
const SALARY_INPUT_STATUS_KEY = 'profile.grossSalaryYear'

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
 * Status of rough-estimate Entgeltpunkte, given what the estimator returned.
 *
 * Points are a model value (`assumed`) only when an estimate was actually
 * produced, including a valid 0. Whenever it was not — no usable salary
 * (declined, #504, or an explicit 0, matching the preview's "no-salary"), or
 * a career start after the current age — the stored points are a stale
 * default and must read as missing, which keeps the plan total open instead
 * of crediting placeholder points.
 */
export function estimatedPointsStatus(estimate: number | null): 'assumed' | 'unknown' {
  return estimate !== null ? 'assumed' : 'unknown'
}

/**
 * Re-derive estimated Entgeltpunkte after a profile edit outside the wizard.
 *
 * A `career` / `years` estimate assumes today's salary for every past year, so
 * the stored Entgeltpunkte are a function of age and salary. Editing either
 * on "Alle Eingaben" must refresh them exactly like the wizard's commit
 * (`applyOnboardingToScenario`) does: same points, same status.
 *
 * Only derived points (`assumed`, or `unknown` because no salary was usable)
 * are touched. Entgeltpunkte the user typed or read off a document, a manual
 * gross amount, and every other method stay as they are. Returns the inputs
 * unchanged (same references) when nothing moves.
 */
export function refreshEstimatedEntgeltpunkte(
  statutoryPension: StatutoryPensionAssumptions,
  profile: Pick<PersonalProfile, 'age' | 'grossSalaryYear'>,
  inputStatus: InputStatusMap | undefined,
  rules: GermanRules = de2026Rules,
): { statutoryPension: StatutoryPensionAssumptions; inputStatus: InputStatusMap | undefined } {
  const unchanged = { statutoryPension, inputStatus }
  const kind = statutoryPension.pensionEntryMethod?.kind
  if (kind !== 'career' && kind !== 'years') return unchanged
  if ((statutoryPension.pensionBaselineType ?? 'grv') !== 'grv') return unchanged
  if (statutoryPension.manualMonthlyGross !== null) return unchanged
  const epStatus = resolveInputStatus(inputStatus, undefined, EP_INPUT_STATUS_KEY)
  if (epStatus !== 'assumed' && epStatus !== 'unknown') return unchanged
  // A declined salary (#504) stays declined until the wizard records a new one.
  const salary = resolveInputStatus(inputStatus, undefined, SALARY_INPUT_STATUS_KEY) === 'unknown'
    ? null : profile.grossSalaryYear
  const ep = estimateEntgeltpunkteForMethod(
    statutoryPension.pensionEntryMethod,
    { age: profile.age, grossSalaryYear: salary },
    rules,
  )
  const nextStatus = estimatedPointsStatus(ep)
  const pointsMove = ep !== null && ep !== statutoryPension.currentEntgeltpunkte
  if (!pointsMove && nextStatus === epStatus) return unchanged
  return {
    statutoryPension: pointsMove ? { ...statutoryPension, currentEntgeltpunkte: ep } : statutoryPension,
    inputStatus: { ...inputStatus, [EP_INPUT_STATUS_KEY]: nextStatus },
  }
}
