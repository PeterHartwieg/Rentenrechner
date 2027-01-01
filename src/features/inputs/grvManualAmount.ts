import type { PersonalProfile, ScenarioAssumptions } from '../../domain'
import { pensionEstimateOf } from '../../domain/inputStatus'
import { refreshEstimatedEntgeltpunkte } from '../inventory/pensionEstimate'

/**
 * A typed gross amount answers the pension (#506 review). Called only from the
 * amount field, so every typed value counts, including an explicit 0; the 0
 * the "Manuell eingegeben" switch seeds never reaches here and stays pending.
 *
 * A deferral ("Später ergänzen" / "Weiß ich nicht") is replaced by a
 * projected-gross entry in the same update. A usable career / years / points
 * estimate is kept as the method underneath the override, so removing the
 * override restores it (`leaveManualMonthlyGross`).
 */
export function answerManualMonthlyGross(current: ScenarioAssumptions): ScenarioAssumptions {
  const sp = current.statutoryPension
  const gross = sp.manualMonthlyGross
  if (gross === null || gross === undefined || !Number.isFinite(gross)) return current
  const inputStatus = { ...(current.inputStatus ?? {}) }
  const priorKind = sp.pensionEntryMethod?.kind
  const estimateUsable = (priorKind === 'career' || priorKind === 'years' || priorKind === 'points') &&
    inputStatus['statutoryPension.currentEntgeltpunkte'] !== 'unknown'
  if (estimateUsable) {
    inputStatus['statutoryPension.manualMonthlyGross'] = 'entered'
    return { ...current, inputStatus }
  }
  const kind = priorKind === 'document' ? 'document' : 'projected-gross'
  inputStatus['statutoryPension.manualMonthlyGross'] = kind === 'document' ? 'document' : 'entered'
  if (inputStatus['statutoryPension.currentEntgeltpunkte'] === 'unknown') {
    delete inputStatus['statutoryPension.currentEntgeltpunkte']
  }
  // Changing an amount keeps the estimate stored with it.
  const prior = sp.pensionEntryMethod
  const estimate = prior?.kind === 'document' || prior?.kind === 'projected-gross' ? prior.estimate : undefined
  return {
    ...current,
    statutoryPension: { ...sp, pensionEntryMethod: { kind, monthlyGrossEUR: gross, ...(estimate && { estimate }) } },
    inputStatus,
  }
}

/**
 * Back from a manual amount to the Entgeltpunkte: the amount no longer answers
 * the pension. Points the user gave keep it answered; otherwise it is open
 * again ("Später ergänzen") instead of silently using the default points.
 */
export function leaveManualMonthlyGross(
  current: ScenarioAssumptions,
  profile?: Pick<PersonalProfile, 'age' | 'grossSalaryYear'>,
): ScenarioAssumptions {
  // An amount that replaced an estimate gives it back.
  const estimate = pensionEstimateOf(current.statutoryPension.pensionEntryMethod)
  const sp = estimate ? { ...current.statutoryPension, pensionEntryMethod: estimate } : current.statutoryPension
  const kind = sp.pensionEntryMethod?.kind
  const inputStatus = { ...(current.inputStatus ?? {}) }
  delete inputStatus['statutoryPension.manualMonthlyGross']
  // A career / years / points estimate kept underneath the override is back.
  // Profile edits skipped the re-estimate while the override was active, so a
  // career / years estimate is refreshed against today's profile with the
  // shared estimator; points the user typed stay as saved.
  if (kind !== 'document' && kind !== 'projected-gross') {
    if (kind === undefined || kind === 'skipped') return current
    if (!profile) return { ...current, statutoryPension: sp, inputStatus }
    const refreshed = refreshEstimatedEntgeltpunkte(sp, profile, inputStatus)
    return { ...current, statutoryPension: refreshed.statutoryPension, inputStatus: refreshed.inputStatus ?? inputStatus }
  }
  const epStatus = inputStatus['statutoryPension.currentEntgeltpunkte']
  if (epStatus === 'entered' || epStatus === 'document') {
    return {
      ...current,
      statutoryPension: { ...sp, pensionEntryMethod: { kind: 'points', entgeltpunkte: sp.currentEntgeltpunkte } },
      inputStatus,
    }
  }
  inputStatus['statutoryPension.currentEntgeltpunkte'] = 'unknown'
  inputStatus['statutoryPension.manualMonthlyGross'] = 'unknown'
  return { ...current, statutoryPension: { ...sp, pensionEntryMethod: { kind: 'skipped' } }, inputStatus }
}
