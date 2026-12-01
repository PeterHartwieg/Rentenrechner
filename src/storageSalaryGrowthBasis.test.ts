// @vitest-environment jsdom
/**
 * #496: `annualSalaryGrowthRate` is salary growth above average wages. Plans
 * saved before that change stored nominal salary growth, which the engine
 * divided by a frozen Durchschnittsentgelt; the load path converts it once
 * with the 2026 → 2027 average wage growth.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { defaultAssumptions, defaultProfile } from './data/defaultScenario'
import { buildWorkspaceJson, defaultWorkspace, migrateAndValidateState, parseWorkspaceJson } from './storage'
import { buildShareUrl, readUrlState, toBase64Url } from './utils/urlShare'
import { averageWageGrowthRate } from './engine/entgeltpunkte'
import { projectStatutoryPension } from './engine/grv'
import { de2026Rules } from './rules/de2026'
import { de2027Rules } from './rules/de2027'

const W = averageWageGrowthRate(de2026Rules, de2027Rules)
const converted = (nominal: number) => (1 + nominal) / (1 + W) - 1

function legacyAssumptions(annualSalaryGrowthRate: number) {
  const { salaryGrowthBasis: _drop, ...sp } = defaultAssumptions.statutoryPension
  void _drop
  return { ...defaultAssumptions, statutoryPension: { ...sp, annualSalaryGrowthRate } }
}

describe('legacy nominal salary growth', () => {
  afterEach(() => window.history.replaceState(null, '', '/'))

  it('converts a saved nominal rate to growth above average wages', () => {
    const raw = legacyAssumptions(0.03)
    const state = migrateAndValidateState(defaultProfile, raw)!
    const sp = state.assumptions.statutoryPension
    expect(sp.salaryGrowthBasis).toBe('aboveAverageWage')
    expect(sp.annualSalaryGrowthRate).toBeCloseTo(converted(0.03), 12)
    // The caller's object is not mutated.
    expect(raw.statutoryPension.annualSalaryGrowthRate).toBe(0.03)
  })

  it('stops the saved 3 % from inflating Entgeltpunkte (€50,000, 28 → 67)', () => {
    const profile = { ...defaultProfile, age: 28, retirementAge: 67, grossSalaryYear: 50_000 }
    const state = migrateAndValidateState(profile, legacyAssumptions(0.03))!
    const year = de2026Rules.year + 39
    const sp = { ...state.assumptions.statutoryPension, currentEntgeltpunkte: 0 }
    const ep = projectStatutoryPension(profile, de2026Rules, sp, 0, year).projectedEntgeltpunkte
    const flat = projectStatutoryPension(
      profile, de2026Rules, { ...sp, annualSalaryGrowthRate: 0 }, 0, year,
    ).projectedEntgeltpunkte
    expect(flat).toBeCloseTo(37.54, 2)
    // Was 62.42 EP before #496.
    expect(ep).toBeLessThan(40)
  })

  it('loads the extremes of the legacy input range', () => {
    const low = migrateAndValidateState(defaultProfile, legacyAssumptions(-0.1))
    expect(low).not.toBeNull()
    expect(low!.assumptions.statutoryPension.annualSalaryGrowthRate).toBeCloseTo(converted(-0.1), 12)
    expect(migrateAndValidateState(defaultProfile, legacyAssumptions(0.2))).not.toBeNull()
  })

  it('leaves a zero rate and an already marked rate alone', () => {
    expect(migrateAndValidateState(defaultProfile, legacyAssumptions(0))!
      .assumptions.statutoryPension.annualSalaryGrowthRate).toBe(0)
    const marked = { ...defaultAssumptions,
      statutoryPension: { ...defaultAssumptions.statutoryPension, annualSalaryGrowthRate: 0.01 } }
    expect(migrateAndValidateState(defaultProfile, marked)!
      .assumptions.statutoryPension.annualSalaryGrowthRate).toBe(0.01)
  })

  it('converts every scenario of a saved v2 workspace once', () => {
    const ws = structuredClone(defaultWorkspace)
    ws.baseline.assumptions.statutoryPension = {
      ...ws.baseline.assumptions.statutoryPension, annualSalaryGrowthRate: 0.03,
    }
    delete ws.baseline.assumptions.statutoryPension.salaryGrowthBasis
    const loaded = parseWorkspaceJson(buildWorkspaceJson(ws))!
    const sp = loaded.baseline.assumptions.statutoryPension
    expect(sp.salaryGrowthBasis).toBe('aboveAverageWage')
    expect(sp.annualSalaryGrowthRate).toBeCloseTo(converted(0.03), 12)
    const again = parseWorkspaceJson(buildWorkspaceJson(loaded))!
    expect(again.baseline.assumptions.statutoryPension.annualSalaryGrowthRate).toBeCloseTo(converted(0.03), 12)
  })

  it('converts old compact share links and round-trips new ones unchanged', () => {
    const oldLink = {
      version: 1, encoding: 'sparse-defaults-v1', defaultsVersion: 'de2026-2026-11-30',
      profile: {}, assumptions: { statutoryPension: { annualSalaryGrowthRate: 0.03 } },
    }
    window.history.replaceState(null, '', `/?s=${toBase64Url(JSON.stringify(oldLink))}`)
    const old = readUrlState()
    expect(old.kind).toBe('valid')
    if (old.kind === 'valid') {
      expect(old.state.assumptions.statutoryPension.annualSalaryGrowthRate).toBeCloseTo(converted(0.03), 12)
    }

    const assumptions = { ...defaultAssumptions,
      statutoryPension: { ...defaultAssumptions.statutoryPension, annualSalaryGrowthRate: 0.01 } }
    window.history.replaceState(null, '', new URL(buildShareUrl(defaultProfile, assumptions)).search)
    const fresh = readUrlState()
    expect(fresh.kind).toBe('valid')
    if (fresh.kind === 'valid') {
      expect(fresh.state.assumptions.statutoryPension.annualSalaryGrowthRate).toBe(0.01)
      expect(fresh.state.assumptions.statutoryPension.salaryGrowthBasis).toBe('aboveAverageWage')
    }
  })
})
