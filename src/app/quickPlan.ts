/**
 * The two shortcuts behind the calculator's fast path: a first plan from age
 * and income, and a new contract with one click. Pure and React-free.
 *
 * Neither invents answers. Everything the visitor did not type keeps the
 * status `assumed`, and both go through the same drafts, validators and
 * adapters as the full forms.
 */

import type { Scenario, Workspace } from '../domain/workspace'
import {
  applyOnboardingToScenario,
  pensionDraftFromScenario,
  profileDraftFromScenario,
  setDraftFieldValue,
  validatePensionDraft,
  validateProfileDraft,
  type PensionDraft,
  type ProfileDraft,
} from '../features/inventory/onboardingDraft'
import {
  contributionFieldId,
  draftToNewInstance,
  newDraftFromWorkspace,
  patchDraftField,
  setDraftOwnership,
} from '../features/inventory/contractDraft'
import type { AnyInstance, MultiInstanceProductId } from './portfolioState'
import { ASSUMED_CAREER_START_AGE, type QuickStartAnswers } from './quickStart'

const PENSION_SYSTEM_KEY = 'statutoryPension.pensionBaselineType'

type Drafts = readonly [ProfileDraft, PensionDraft]

/**
 * Apply an edit of the profile and pension drafts to a scenario. Returns the
 * first validation message instead when the result would not be a valid plan.
 */
export function editScenario(
  scenario: Scenario,
  edit: (profile: ProfileDraft, pension: PensionDraft) => Drafts,
): { scenario: Scenario } | { error: string } {
  const currentPension = pensionDraftFromScenario(scenario)
  const [profile, pension] = edit(profileDraftFromScenario(scenario), currentPension)
  const errors = [
    ...Object.values(validateProfileDraft(profile, { retirementEndAge: scenario.assumptions.retirementEndAge })),
    ...Object.values(validatePensionDraft(pension, profile)),
  ].filter((message): message is string => Boolean(message))
  if (errors.length > 0) return { error: errors[0] }
  const next = applyOnboardingToScenario(scenario, profile, pension)
  // The complete form asks for the pension system and stores it as entered.
  // Here nobody did, unless the edit changed it.
  const inputStatus = pension.system === currentPension.system
    ? { ...next.assumptions.inputStatus, [PENSION_SYSTEM_KEY]: scenario.assumptions.inputStatus?.[PENSION_SYSTEM_KEY] ?? 'assumed' }
    : next.assumptions.inputStatus
  return { scenario: { ...next, assumptions: { ...next.assumptions, inputStatus }, lastEditedAt: Date.now() } }
}

/** A first plan from two answers; the pension is estimated from an assumed career start. */
export function quickStartScenario(
  base: Scenario,
  { age, grossSalaryYear }: QuickStartAnswers,
): { scenario: Scenario } | { error: string } {
  return editScenario(base, (profile, pension) => {
    let nextProfile = setDraftFieldValue(profile, 'age', Math.floor(age))
    nextProfile = setDraftFieldValue(nextProfile, 'grossSalaryYear', grossSalaryYear)
    // Someone past the usual start still gets a result: retirement next year.
    if (nextProfile.retirementAge.value !== null && nextProfile.retirementAge.value <= age) {
      nextProfile = setDraftFieldValue(nextProfile, 'retirementAge', Math.floor(age) + 1, 'assumed')
    }
    // A pension amount or Entgeltpunkte given on the Angaben pages stay.
    const status = base.assumptions.inputStatus ?? {}
    const pensionGiven = base.assumptions.statutoryPension.manualMonthlyGross != null
      || status['statutoryPension.currentEntgeltpunkte'] === 'entered'
      || pension.system !== 'grv'
    if (pensionGiven) return [nextProfile, pension]
    return [nextProfile, {
      ...setDraftFieldValue(pension, 'careerStartAge', Math.min(ASSUMED_CAREER_START_AGE, Math.floor(age)), 'assumed'),
      method: 'career',
    }]
  })
}

/** Monthly contribution a one-click contract starts with. */
export const QUICK_CONTRACT_CONTRIBUTION_EUR = 100

/** A new contract that starts at 0 € with an assumed contribution. */
export function quickContract(productId: MultiInstanceProductId, workspace: Workspace): AnyInstance {
  const draft = patchDraftField(
    setDraftOwnership(newDraftFromWorkspace(productId, workspace), 'new', 'assumed'),
    contributionFieldId(productId), QUICK_CONTRACT_CONTRIBUTION_EUR, 'assumed')
  return draftToNewInstance(draft) as unknown as AnyInstance
}
