import { describe, expect, it } from 'vitest'
import { de2026Rules as rules } from '../rules/de2026'
import { defaultWorkspace } from '../storage'
import type { Scenario } from '../domain/workspace'
import { calculateSalaryResult } from '../engine/salary'
import { selectNetIncomeToday, selectPlanTarget, SUGGESTED_TARGET_SHARE } from './planTarget'

function scenario(patch: (scenario: Scenario) => void = () => {}): Scenario {
  const base = structuredClone(defaultWorkspace.baseline)
  base.profile.grossSalaryYear = 60_000
  base.profile.desiredNetMonthlyPension = 0
  patch(base)
  return base
}

describe('selectNetIncomeToday', () => {
  it('is the payroll net of the profile', () => {
    const base = scenario()
    expect(selectNetIncomeToday(base, rules)).toBeCloseTo(calculateSalaryResult(base.profile, rules).annualNet / 12, 9)
  })

  it.each<[string, (s: Scenario) => void]>([
    ['an unknown salary', (s) => { s.assumptions.inputStatus = { 'profile.grossSalaryYear': 'unknown' } }],
    ['no salary', (s) => { s.profile.grossSalaryYear = 0 }],
    ['an unknown private premium', (s) => {
      s.profile.publicHealthInsurance = false
      s.assumptions.inputStatus = { 'profile.pkvMonthlyPremium': 'unknown' }
    }],
    ['a pension system without employee payroll', (s) => { s.assumptions.statutoryPension.pensionBaselineType = 'beamtenpension' }],
  ])('stays open for %s', (_name, patch) => {
    expect(selectNetIncomeToday(scenario(patch), rules)).toBeNull()
  })
})

describe('selectPlanTarget', () => {
  it('prefers the own Wunschrente', () => {
    expect(selectPlanTarget(scenario((s) => { s.profile.desiredNetMonthlyPension = 2345 }), 3000)).toEqual({ monthly: 2345, suggested: false })
  })

  it('suggests a rounded share of today\'s net, marked as a suggestion', () => {
    expect(selectPlanTarget(scenario(), 3123)).toEqual({ monthly: Math.round((3123 * SUGGESTED_TARGET_SHARE) / 50) * 50, suggested: true })
  })

  it('suggests nothing when today\'s net is unknown', () => {
    expect(selectPlanTarget(scenario(), null)).toBeNull()
  })
})
