/**
 * The two questions before the first result, and the defaults stated next to
 * them. Kept free of the engine and the contract model, so the landing page can
 * validate the answers without loading either. `quickPlan.ts` turns them into
 * a plan.
 */

import { defaultProfile } from '../data/defaultScenario'

export const MIN_AGE = 18
export const MAX_AGE = 80

/** Rentenbeginn a plan uses until the visitor sets one. */
export const ASSUMED_RETIREMENT_AGE = defaultProfile.retirementAge
/** Career start a plan uses until the visitor corrects it on the result page. */
export const ASSUMED_CAREER_START_AGE = 20

const MAX_SALARY_YEAR = 1_000_000

export interface QuickStartAnswers {
  age: number
  grossSalaryYear: number
}

export type QuickStartErrors = Partial<Record<keyof QuickStartAnswers, string>>

export function validateQuickStart(answers: { age: number | null; grossSalaryYear: number | null }): QuickStartErrors {
  const errors: QuickStartErrors = {}
  const { age, grossSalaryYear } = answers
  if (age === null || age < MIN_AGE || age > MAX_AGE) {
    errors.age = `Bitte ein Alter von ${MIN_AGE} bis ${MAX_AGE} eintragen.`
  }
  if (grossSalaryYear === null || !(grossSalaryYear > 0)) {
    errors.grossSalaryYear = 'Bitte dein Jahreseinkommen eintragen.'
  } else if (grossSalaryYear > MAX_SALARY_YEAR) {
    errors.grossSalaryYear = 'Bitte höchstens 1.000.000 € eintragen.'
  }
  return errors
}
