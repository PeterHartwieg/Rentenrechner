/**
 * Hand-off from the compare-mode "Deine Angaben" pages to the personal plan
 * (QA-06, #506).
 *
 * A first-time visitor who opens "Angaben" from the header edits the
 * compare-mode singleton (STORAGE_KEY_V1). Before this hand-off the plan on `/`
 * ignored that state: it landed on the empty start screen and the quick
 * estimate opened with empty fields. Both entry points now end in the same saved plan.
 *
 * Pure and React-free. What it carries and how it labels it:
 *
 *  - The whole personal profile (age, salary, Steuerklasse, children, …).
 *    A core value counts as `entered` when the visitor edited it on the
 *    Angaben pages (or it differs from the model default); an untouched
 *    default stays `assumed`, so nothing the visitor never gave is presented
 *    as their answer.
 *  - The workspace-level assumptions the Angaben pages edit (statutory pension
 *    parameters, Rentenbezugsende, return scenarios, Monte Carlo, inflation).
 *  - **No contracts.** Compare-mode product slots are a comparison, not
 *    contracts the visitor owns (see `loadInitialWorkspace`).
 *  - With `deferMissingPension`, a statutory pension that was never given is
 *    committed as the "Später ergänzen" skip, so the plan shows it as
 *    „Noch offen“ instead of computing on the default Entgeltpunkte.
 */

import type { PersonalProfile, ScenarioAssumptions } from '../domain'
import { childBirthYearStatusKey, type InputStatusMap } from '../domain/inputStatus'
import type { Scenario, Workspace } from '../domain/workspace'
import { defaultAssumptions, defaultProfile } from '../data/defaultScenario'
import { createFreshOnboardingScenario } from '../features/inventory/onboardingDraft'
import { hasStartedPlan } from './portfolioState'

/** Core profile fields whose provenance the plan tracks (reserved status keys). */
const TRACKED_PROFILE_FIELDS = [
  'age',
  'retirementAge',
  'grossSalaryYear',
  'publicHealthInsurance',
  'pkvMonthlyPremium',
  'pPVMonthlyPremium',
  'desiredNetMonthlyPension',
] as const satisfies readonly (keyof PersonalProfile)[]

/**
 * Search flag on `/` that opens the form at the pension question. "Deine
 * Angaben" sets it; `Calculator` honours it only while the pension is open.
 */
export const PENSION_PROMPT_SEARCH = '?rentenangabe=offen'

/**
 * `?von=vertraege` on the contract form: it was opened from the contracts page,
 * so leaving without a change goes back there. Saving still leads to the
 * result, where the effect shows (#534).
 */
export const FROM_CONTRACTS_SEARCH = '?von=vertraege'

export interface PlanHandoffOptions {
  /** Mark a never-given statutory pension as "Später ergänzen". */
  deferMissingPension: boolean
  now?: Date
}

/** `true` when the compare state carries a statutory-pension answer of its own. */
export function comparisonHasPensionAnswer(assumptions: ScenarioAssumptions): boolean {
  const sp = assumptions.statutoryPension
  const defaults = defaultAssumptions.statutoryPension
  if (sp.pensionEntryMethod !== undefined) return true
  if ((sp.pensionBaselineType ?? 'grv') === 'none') return true
  if (sp.manualMonthlyGross !== null && sp.manualMonthlyGross !== undefined) return true
  // Entgeltpunkte only matter as an answer for the GRV.
  return (sp.pensionBaselineType ?? 'grv') === 'grv' && sp.currentEntgeltpunkte !== defaults.currentEntgeltpunkte
}

/** Build a plan baseline from the compare-mode Angaben state. */
export function planScenarioFromComparison(
  profile: PersonalProfile,
  assumptions: ScenarioAssumptions,
  options: PlanHandoffOptions,
): Scenario {
  const fresh = createFreshOnboardingScenario(options.now)
  const status: InputStatusMap = { ...(fresh.assumptions.inputStatus ?? {}) }
  for (const key of TRACKED_PROFILE_FIELDS) {
    const statusKey = `profile.${key}`
    // Edited on the Angaben pages (recorded by `useAngabenState`), or — for
    // states that predate that record, e.g. a share link — a value other than
    // the model default. An untouched default stays `assumed`.
    const recorded = assumptions.inputStatus?.[statusKey] === 'entered'
    const given = profile[key] ?? defaultProfile[key]
    if (recorded || given !== defaultProfile[key]) status[statusKey] = 'entered'
  }

  // QA-11: birth years filled in from a children count stay "Angenommen",
  // per child.
  profile.childBirthYears.forEach((_, index) => {
    const key = childBirthYearStatusKey(index)
    const childStatus = assumptions.inputStatus?.[key]
    if (childStatus !== undefined) status[key] = childStatus
  })

  const statutoryPension = { ...assumptions.statutoryPension }
  if (comparisonHasPensionAnswer(assumptions)) {
    if ((statutoryPension.pensionBaselineType ?? 'grv') === 'none') {
      status['statutoryPension.pensionBaselineType'] = 'entered'
    } else if (statutoryPension.manualMonthlyGross !== null && statutoryPension.manualMonthlyGross !== undefined) {
      status['statutoryPension.manualMonthlyGross'] = 'entered'
    } else if (statutoryPension.currentEntgeltpunkte !== defaultAssumptions.statutoryPension.currentEntgeltpunkte) {
      status['statutoryPension.currentEntgeltpunkte'] = 'entered'
    }
  } else if (options.deferMissingPension) {
    statutoryPension.pensionEntryMethod = { kind: 'skipped' }
    status['statutoryPension.currentEntgeltpunkte'] = 'unknown'
    status['statutoryPension.manualMonthlyGross'] = 'unknown'
  }

  // Inflation: the compare default is 0, which a plan must not inherit as if
  // chosen. Only an edited rate replaces the fresh plan's stated assumption.
  const inflationEdited = assumptions.inflationRate !== defaultAssumptions.inflationRate
  if (inflationEdited) status['assumptions.inflationRate'] = 'entered'

  return {
    ...fresh,
    profile: { ...profile, childBirthYears: [...profile.childBirthYears] },
    assumptions: {
      ...fresh.assumptions,
      statutoryPension,
      inflationRate: inflationEdited ? assumptions.inflationRate : fresh.assumptions.inflationRate,
      retirementEndAge: assumptions.retirementEndAge,
      returnScenarios: assumptions.returnScenarios.map((s) => ({ ...s })),
      monteCarlo: { ...assumptions.monteCarlo },
      // Compare-only round-trip fields (the Netto-Beitrag anchor of
      // `/vergleich`); carried so the Angaben pages keep showing them.
      ...(assumptions.compareSubMode !== undefined ? { compareSubMode: assumptions.compareSubMode } : {}),
      ...(assumptions.equalInputAmountEUR !== undefined ? { equalInputAmountEUR: assumptions.equalInputAmountEUR } : {}),
      ...(assumptions.contributionInput !== undefined ? { contributionInput: assumptions.contributionInput } : {}),
      inputStatus: status,
    },
  }
}

/**
 * The workspace "Ergebnis anzeigen" on a compare-mode Angaben page commits, or
 * `null` when a plan already exists (its own edits stay authoritative).
 */
export function startPlanFromComparison(
  workspace: Workspace,
  profile: PersonalProfile,
  assumptions: ScenarioAssumptions,
  now: Date = new Date(),
): Workspace | null {
  if (hasStartedPlan(workspace)) return null
  const baseline = planScenarioFromComparison(profile, assumptions, { deferMissingPension: true, now })
  return {
    ...workspace,
    mode: 'combine',
    baseline: { ...baseline, lastEditedAt: now.getTime() },
  }
}
