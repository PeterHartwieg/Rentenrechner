import { describe, expect, it } from 'vitest'
import { defaultAssumptions, defaultProfile } from '../data/defaultScenario'
import { defaultWorkspace } from '../storage'
import { selectResultReadiness } from './resultReadiness'
import { hasStartedPlan } from './portfolioState'
import { planScenarioFromComparison, startPlanFromComparison } from './angabenPlanHandoff'
import type { Workspace } from '../domain/workspace'

const NOW = new Date('2026-12-04T10:00:00.000Z')

describe('planScenarioFromComparison (QA-06)', () => {
  it('marks only values that differ from the model defaults as entered', () => {
    const scenario = planScenarioFromComparison(
      { ...defaultProfile, age: 40, grossSalaryYear: 50_000, taxClass: 4, childBirthYears: [2018, 2021] },
      defaultAssumptions,
      { deferMissingPension: false, now: NOW },
    )
    expect(scenario.profile).toMatchObject({ age: 40, grossSalaryYear: 50_000, taxClass: 4, childBirthYears: [2018, 2021] })
    expect(scenario.assumptions.inputStatus?.['profile.age']).toBe('entered')
    expect(scenario.assumptions.inputStatus?.['profile.grossSalaryYear']).toBe('entered')
    // Untouched: never confirmed on the visitor's behalf.
    expect(scenario.assumptions.inputStatus?.['profile.retirementAge']).toBeUndefined()
    // No contracts from the comparison slots.
    expect(scenario.assumptions.etf).toEqual([])
    expect(scenario.assumptions.statutoryPension.pensionEntryMethod).toBeUndefined()
  })

  it('defers a never-given pension, keeps a given one', () => {
    const deferred = planScenarioFromComparison(defaultProfile, defaultAssumptions, { deferMissingPension: true, now: NOW })
    expect(deferred.assumptions.statutoryPension.pensionEntryMethod).toEqual({ kind: 'skipped' })

    const given = planScenarioFromComparison(defaultProfile, {
      ...defaultAssumptions,
      statutoryPension: { ...defaultAssumptions.statutoryPension, manualMonthlyGross: 1_450 },
    }, { deferMissingPension: true, now: NOW })
    expect(given.assumptions.statutoryPension.pensionEntryMethod).toBeUndefined()
    expect(given.assumptions.statutoryPension.manualMonthlyGross).toBe(1_450)
    expect(given.assumptions.inputStatus?.['statutoryPension.manualMonthlyGross']).toBe('entered')
  })
})

describe('startPlanFromComparison (QA-06)', () => {
  it('starts a combine plan whose pension reads „Noch offen“', () => {
    const next = startPlanFromComparison(defaultWorkspace, { ...defaultProfile, age: 40 }, defaultAssumptions, NOW)!
    expect(next.mode).toBe('combine')
    expect(hasStartedPlan(next)).toBe(true)
    const readiness = selectResultReadiness(next, null)
    expect(readiness.blocking.map((r) => r.code)).toContain('pension-entry-skipped')
  })

  it('leaves an existing plan alone', () => {
    const started: Workspace = { ...defaultWorkspace, mode: 'combine', baseline: { ...defaultWorkspace.baseline, lastEditedAt: 1 } }
    expect(startPlanFromComparison(started, defaultProfile, defaultAssumptions, NOW)).toBeNull()
  })
})
