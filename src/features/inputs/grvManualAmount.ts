import type { ScenarioAssumptions } from '../../domain'

/**
 * A typed gross amount answers the pension (#506 review): it replaces a
 * deferral ("Später ergänzen" / "Weiß ich nicht") or an estimate method in the
 * same update, so the plan no longer shows the pension as „Noch offen“. A 0 is
 * what the "Manuell eingegeben" switch seeds, not an answer, and is left alone.
 */
export function answerManualMonthlyGross(current: ScenarioAssumptions): ScenarioAssumptions {
  const sp = current.statutoryPension
  const gross = sp.manualMonthlyGross
  if (gross === null || gross === undefined || !(gross > 0)) return current
  const kind = sp.pensionEntryMethod?.kind === 'document' ? 'document' : 'projected-gross'
  const inputStatus = { ...(current.inputStatus ?? {}) }
  inputStatus['statutoryPension.manualMonthlyGross'] = kind === 'document' ? 'document' : 'entered'
  if (inputStatus['statutoryPension.currentEntgeltpunkte'] === 'unknown') {
    delete inputStatus['statutoryPension.currentEntgeltpunkte']
  }
  return {
    ...current,
    statutoryPension: { ...sp, pensionEntryMethod: { kind, monthlyGrossEUR: gross } },
    inputStatus,
  }
}

/**
 * Back from a manual amount to the Entgeltpunkte: the amount no longer answers
 * the pension. Points the user gave keep it answered; otherwise it is open
 * again ("Später ergänzen") instead of silently using the default points.
 */
export function leaveManualMonthlyGross(current: ScenarioAssumptions): ScenarioAssumptions {
  const sp = current.statutoryPension
  const kind = sp.pensionEntryMethod?.kind
  if (kind !== 'document' && kind !== 'projected-gross') return current
  const inputStatus = { ...(current.inputStatus ?? {}) }
  delete inputStatus['statutoryPension.manualMonthlyGross']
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
