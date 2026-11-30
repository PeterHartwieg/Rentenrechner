// @vitest-environment jsdom
/**
 * #495: `rentenwertGrowthRate` is real growth above inflation. Plans saved
 * before that change stored a nominal rate; the load path converts it once so
 * the statutory pension in today's euros keeps the value it had.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { defaultAssumptions, defaultProfile } from './data/defaultScenario'
import { buildWorkspaceJson, defaultWorkspace, migrateAndValidateState, parseWorkspaceJson } from './storage'
import { buildShareUrl, readUrlState, toBase64Url } from './utils/urlShare'
import { projectStatutoryPension } from './engine/grv'
import { realDeflator } from './engine/moneyBasis'
import { de2026Rules } from './rules/de2026'

function legacyAssumptions(rentenwertGrowthRate: number, inflationRate: number) {
  const { rentenwertGrowthBasis: _drop, ...sp } = defaultAssumptions.statutoryPension
  void _drop
  return { ...defaultAssumptions, inflationRate, statutoryPension: { ...sp, rentenwertGrowthRate } }
}

describe('legacy nominal Rentenwert growth', () => {
  afterEach(() => window.history.replaceState(null, '', '/'))

  it('converts a saved nominal rate to the real rate with the plan\'s inflation', () => {
    const raw = legacyAssumptions(0.028, 0.02)
    const state = migrateAndValidateState(defaultProfile, raw)!
    expect(state.assumptions.statutoryPension.rentenwertGrowthBasis).toBe('real')
    expect(state.assumptions.statutoryPension.rentenwertGrowthRate).toBeCloseTo(1.028 / 1.02 - 1, 12)
    // The caller's object is not mutated.
    expect(raw.statutoryPension.rentenwertGrowthRate).toBe(0.028)
  })

  it('keeps the old projection in today\'s euros', () => {
    const state = migrateAndValidateState(defaultProfile, legacyAssumptions(0.028, 0.02))!
    const years = defaultProfile.retirementAge - defaultProfile.age
    const year = de2026Rules.year + years
    const legacySp = { ...state.assumptions.statutoryPension, rentenwertGrowthRate: 0.028 }
    const nominalBefore = projectStatutoryPension(defaultProfile, de2026Rules, legacySp, 0, year).grossMonthlyPension
    const todayAfter = projectStatutoryPension(
      defaultProfile, de2026Rules, state.assumptions.statutoryPension, 0, year,
    ).grossMonthlyPension
    expect(todayAfter).toBeCloseTo(nominalBefore * realDeflator(0.02, years), 6)
  })

  it('keeps the exact real equivalent when it falls outside the input range', () => {
    // −4 % nominal at 2 % inflation is −5.88 % real, below the −5 % input floor.
    const state = migrateAndValidateState(defaultProfile, legacyAssumptions(-0.04, 0.02))!
    const sp = state.assumptions.statutoryPension
    expect(sp.rentenwertGrowthRate).toBeCloseTo(0.96 / 1.02 - 1, 12)
    expect(sp.rentenwertGrowthRate!).toBeLessThan(-0.05)
    const years = defaultProfile.retirementAge - defaultProfile.age
    const year = de2026Rules.year + years
    const nominalBefore = projectStatutoryPension(
      defaultProfile, de2026Rules, { ...sp, rentenwertGrowthRate: -0.04 }, 0, year,
    ).grossMonthlyPension
    const todayAfter = projectStatutoryPension(defaultProfile, de2026Rules, sp, 0, year).grossMonthlyPension
    expect(todayAfter).toBeCloseTo(nominalBefore * realDeflator(0.02, years), 6)
    // Extremes of the legacy input × inflation ranges still load.
    expect(migrateAndValidateState(defaultProfile, legacyAssumptions(-0.05, 0.2))).not.toBeNull()
    expect(migrateAndValidateState(defaultProfile, legacyAssumptions(0.1, -0.1))).not.toBeNull()
  })

  it('leaves a zero rate, zero inflation and an already marked rate alone', () => {
    expect(migrateAndValidateState(defaultProfile, legacyAssumptions(0, 0.02))!
      .assumptions.statutoryPension.rentenwertGrowthRate).toBe(0)
    expect(migrateAndValidateState(defaultProfile, legacyAssumptions(0.028, 0))!
      .assumptions.statutoryPension.rentenwertGrowthRate).toBe(0.028)
    const marked = { ...defaultAssumptions, inflationRate: 0.02,
      statutoryPension: { ...defaultAssumptions.statutoryPension, rentenwertGrowthRate: 0.01 } }
    expect(migrateAndValidateState(defaultProfile, marked)!
      .assumptions.statutoryPension.rentenwertGrowthRate).toBe(0.01)
  })

  it('converts every scenario of a saved v2 workspace once', () => {
    const ws = structuredClone(defaultWorkspace)
    ws.baseline.assumptions.inflationRate = 0.02
    ws.baseline.assumptions.statutoryPension = { ...ws.baseline.assumptions.statutoryPension, rentenwertGrowthRate: 0.028 }
    delete ws.baseline.assumptions.statutoryPension.rentenwertGrowthBasis
    const loaded = parseWorkspaceJson(buildWorkspaceJson(ws))!
    const sp = loaded.baseline.assumptions.statutoryPension
    expect(sp.rentenwertGrowthBasis).toBe('real')
    expect(sp.rentenwertGrowthRate).toBeCloseTo(1.028 / 1.02 - 1, 12)
    // A second load does not convert again.
    const again = parseWorkspaceJson(buildWorkspaceJson(loaded))!
    expect(again.baseline.assumptions.statutoryPension.rentenwertGrowthRate).toBeCloseTo(1.028 / 1.02 - 1, 12)
  })

  it('converts old compact share links and round-trips new ones unchanged', () => {
    const oldLink = {
      version: 1, encoding: 'sparse-defaults-v1', defaultsVersion: 'de2026-2026-05-27',
      profile: {}, assumptions: { inflationRate: 0.02, statutoryPension: { rentenwertGrowthRate: 0.028 } },
    }
    window.history.replaceState(null, '', `/?s=${toBase64Url(JSON.stringify(oldLink))}`)
    const old = readUrlState()
    expect(old.kind).toBe('valid')
    if (old.kind === 'valid') {
      expect(old.state.assumptions.statutoryPension.rentenwertGrowthRate).toBeCloseTo(1.028 / 1.02 - 1, 12)
    }

    const assumptions = { ...defaultAssumptions, inflationRate: 0.02,
      statutoryPension: { ...defaultAssumptions.statutoryPension, rentenwertGrowthRate: 0.01 } }
    window.history.replaceState(null, '', new URL(buildShareUrl(defaultProfile, assumptions)).search)
    const fresh = readUrlState()
    expect(fresh.kind).toBe('valid')
    if (fresh.kind === 'valid') {
      expect(fresh.state.assumptions.statutoryPension.rentenwertGrowthRate).toBe(0.01)
    }
  })
})
