import { describe, expect, it } from 'vitest'
import type { ScenarioAssumptions } from '../../domain'
import { defaultAssumptions } from '../../data/defaultScenario'
import { answerManualMonthlyGross, leaveManualMonthlyGross } from './grvManualAmount'
import { estimateEntgeltpunkteForMethod } from '../inventory/pensionEstimate'

function withPension(
  sp: Partial<ScenarioAssumptions['statutoryPension']>,
  inputStatus: ScenarioAssumptions['inputStatus'] = {},
): ScenarioAssumptions {
  return { ...defaultAssumptions, statutoryPension: { ...defaultAssumptions.statutoryPension, ...sp }, inputStatus }
}
const typed = (a: ScenarioAssumptions, gross: number) =>
  answerManualMonthlyGross({ ...a, statutoryPension: { ...a.statutoryPension, manualMonthlyGross: gross } })
const backToPoints = (a: ScenarioAssumptions) =>
  leaveManualMonthlyGross({ ...a, statutoryPension: { ...a.statutoryPension, manualMonthlyGross: null } })

const deferred = withPension({ pensionEntryMethod: { kind: 'skipped' }, manualMonthlyGross: 0 }, {
  'statutoryPension.currentEntgeltpunkte': 'unknown',
  'statutoryPension.manualMonthlyGross': 'unknown',
})

describe('manual GRV amount (#506 review)', () => {
  it('Sol-r2-2: an explicitly typed 0 answers a deferred pension', () => {
    const next = typed(deferred, 0)
    expect(next.statutoryPension.pensionEntryMethod).toEqual({ kind: 'projected-gross', monthlyGrossEUR: 0 })
    expect(next.inputStatus?.['statutoryPension.manualMonthlyGross']).toBe('entered')
    expect(next.inputStatus?.['statutoryPension.currentEntgeltpunkte']).toBeUndefined()
  })

  it('Sol-r2-2: changing 1.500 € to 0 € updates the entry method too', () => {
    const next = typed(typed(deferred, 1_500), 0)
    expect(next.statutoryPension.manualMonthlyGross).toBe(0)
    expect(next.statutoryPension.pensionEntryMethod).toEqual({ kind: 'projected-gross', monthlyGrossEUR: 0 })
  })

  it('Sol-r2-1: an override keeps a career estimate and removing it restores the estimate', () => {
    const career = withPension(
      { pensionEntryMethod: { kind: 'career', careerStartAge: 22, pauseYears: 0 }, currentEntgeltpunkte: 17.5, manualMonthlyGross: null },
      { 'statutoryPension.currentEntgeltpunkte': 'assumed' },
    )
    const overridden = typed(career, 1_500)
    expect(overridden.statutoryPension.pensionEntryMethod).toEqual(career.statutoryPension.pensionEntryMethod)
    expect(overridden.inputStatus?.['statutoryPension.manualMonthlyGross']).toBe('entered')

    const restored = backToPoints(overridden)
    expect(restored.statutoryPension.pensionEntryMethod).toEqual({ kind: 'career', careerStartAge: 22, pauseYears: 0 })
    expect(restored.statutoryPension.currentEntgeltpunkte).toBe(17.5)
    expect(restored.inputStatus?.['statutoryPension.currentEntgeltpunkte']).toBe('assumed')
    expect(restored.inputStatus?.['statutoryPension.manualMonthlyGross']).toBeUndefined()
  })

  it('reopens the pension only when no estimate is there to restore', () => {
    const restored = backToPoints(typed(deferred, 1_500))
    expect(restored.statutoryPension.pensionEntryMethod).toEqual({ kind: 'skipped' })
    expect(restored.inputStatus?.['statutoryPension.currentEntgeltpunkte']).toBe('unknown')
  })

  it('a career method without usable points is a deferral the override replaces', () => {
    const noSalary = withPension(
      { pensionEntryMethod: { kind: 'career', careerStartAge: 22, pauseYears: 0 }, manualMonthlyGross: null },
      { 'statutoryPension.currentEntgeltpunkte': 'unknown' },
    )
    expect(typed(noSalary, 1_200).statutoryPension.pensionEntryMethod).toEqual({ kind: 'projected-gross', monthlyGrossEUR: 1_200 })
  })
})

describe('manual GRV amount, round 3 (#506 review)', () => {
  const careerMethod = { kind: 'career' as const, careerStartAge: 22, pauseYears: 0 }

  it('Sol-r3-2: removing an override re-estimates a career estimate against the current profile', () => {
    const career = withPension(
      { pensionEntryMethod: careerMethod, currentEntgeltpunkte: 22.14, manualMonthlyGross: 1_500 },
      { 'statutoryPension.currentEntgeltpunkte': 'assumed', 'statutoryPension.manualMonthlyGross': 'entered' },
    )
    const profile = { age: 45, grossSalaryYear: 55_000 }
    const restored = leaveManualMonthlyGross(
      { ...career, statutoryPension: { ...career.statutoryPension, manualMonthlyGross: null } },
      profile,
    )
    expect(restored.statutoryPension.currentEntgeltpunkte)
      .toBeCloseTo(estimateEntgeltpunkteForMethod(careerMethod, profile)!, 10)
    expect(restored.statutoryPension.currentEntgeltpunkte).not.toBeCloseTo(22.14, 2)
    expect(restored.statutoryPension.pensionEntryMethod).toEqual(careerMethod)
  })

  it('Sol-r3-2: typed points stay as saved', () => {
    const points = withPension(
      { pensionEntryMethod: { kind: 'points', entgeltpunkte: 12.3 }, currentEntgeltpunkte: 12.3, manualMonthlyGross: null },
      { 'statutoryPension.currentEntgeltpunkte': 'entered' },
    )
    const restored = leaveManualMonthlyGross(points, { age: 45, grossSalaryYear: 55_000 })
    expect(restored.statutoryPension.currentEntgeltpunkte).toBe(12.3)
  })

  it('gives back the estimate stored with a Renteninformation, also after the amount changed', () => {
    const amount = withPension(
      { pensionEntryMethod: { kind: 'document', monthlyGrossEUR: 1_500, estimate: careerMethod }, currentEntgeltpunkte: 17.5, manualMonthlyGross: 1_500 },
      { 'statutoryPension.manualMonthlyGross': 'document' },
    )
    const changed = typed(amount, 1_600)
    expect(changed.statutoryPension.pensionEntryMethod).toEqual({ kind: 'document', monthlyGrossEUR: 1_600, estimate: careerMethod })
    expect(backToPoints(changed).statutoryPension.pensionEntryMethod).toEqual(careerMethod)
  })
})
