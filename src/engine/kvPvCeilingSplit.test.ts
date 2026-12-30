/**
 * KV vs. PV Beitragsbemessungsgrenze (#488, #563).
 *
 * KV (§223 Abs. 4 SGB V) and Pflege (§55 Abs. 2 SGB XI) ceilings are separate
 * rule fields. 2026 (69 750 EUR) and 2027 (76 500 EUR, Pflege raised to the KV
 * level by the Pflegeneuordnungsgesetz) use one value for both, so a synthetic
 * rule set with diverging ceilings keeps proving that every PV assessment base
 * in payroll and retirement reads the PV field.
 */
import { describe, expect, it } from 'vitest'
import type { GermanRules, PersonalProfile } from '../domain'
import { defaultProfile } from '../data/defaultScenario'
import { de2026Rules } from '../rules/de2026'
import { de2027Rules } from '../rules/de2027'
import { calculateFreiwilligMarginalKvPvByHeadroom } from './retirementPayout'
import { calculateRetirementKvPv } from './retirementTax'
import {
  calculateEmployeeSocialContributions,
  calculatePkv257Subsidy,
  calculateVorsorgepauschale2026,
  careEmployeeRateForChildren,
} from './salary'

/** Synthetic: 2027 rules with the Pflege ceiling below the KV ceiling. Not a legal value set. */
const splitRules: GermanRules = {
  ...de2027Rules,
  socialSecurity: { ...de2027Rules.socialSecurity, careCapYear: 72_900, careCapMonth: 6_075 },
}

const highEarner: PersonalProfile = {
  ...defaultProfile,
  grossSalaryYear: 120_000,
  childBirthYears: [],
  publicHealthInsurance: true,
  healthAdditionalContributionPct: 2.9,
}

describe('payroll KV/PV ceilings', () => {
  it('caps KV and PV at their own ceilings when they diverge', () => {
    const ss = splitRules.socialSecurity
    const social = calculateEmployeeSocialContributions(120_000, highEarner, splitRules)
    const careRate = careEmployeeRateForChildren([], splitRules.year, splitRules)
    expect(social.health).toBeCloseTo(76_500 * (ss.healthGeneralRate / 2 + 0.029 / 2), 9)
    expect(social.care).toBeCloseTo(72_900 * careRate, 9)
  })

  it('2026: KV and PV still share the 69 750 EUR ceiling', () => {
    const ss = de2026Rules.socialSecurity
    const social = calculateEmployeeSocialContributions(120_000, highEarner, de2026Rules)
    const careRate = careEmployeeRateForChildren([], de2026Rules.year, de2026Rules)
    expect(ss.careCapYear).toBe(ss.healthCareCapYear)
    expect(social.health).toBe(69_750 * (ss.healthGeneralRate / 2 + 0.029 / 2))
    expect(social.care).toBe(69_750 * careRate)
  })

  it('2027: KV and PV share the 76 500 EUR ceiling (PNOG)', () => {
    const ss = de2027Rules.socialSecurity
    const social = calculateEmployeeSocialContributions(120_000, highEarner, de2027Rules)
    expect(ss.careCapYear).toBe(ss.healthCareCapYear)
    expect(social.health).toBeCloseTo(76_500 * (ss.healthGeneralRate / 2 + 0.029 / 2), 9)
    // Childless employee: 1.8 % + 0.9 points supplement.
    expect(social.care).toBeCloseTo(76_500 * 0.027, 9)
  })

  it('Vorsorgepauschale uses the PV ceiling for the PV Teilbetrag', () => {
    const ss = splitRules.socialSecurity
    const careRate = careEmployeeRateForChildren([], splitRules.year, splitRules)
    const rv = 106_200 * ss.pensionEmployeeRate
    const kv = 76_500 * (ss.healthReducedRate / 2 + 0.029 / 2)
    const pv = 72_900 * careRate
    // KV + PV exceed the §39b cap here, so the AV Teilbetrag is zero.
    expect(calculateVorsorgepauschale2026(120_000, highEarner, splitRules)).toBeCloseTo(rv + kv + pv, 6)
  })

  it('§257 SGB V / §61 SGB XI subsidy cap uses each branch ceiling', () => {
    const ss = splitRules.socialSecurity
    const subsidy = calculatePkv257Subsidy(10_000, 2_000, 400, splitRules)
    expect(subsidy).toBeCloseTo((ss.healthGeneralRate / 2) * 6_375 + ss.careEmployerRate * 6_075, 9)
  })
})

describe('retirement KV/PV ceilings', () => {
  const healthRate = 0.175
  const careRate = 0.042
  const freiwilligCtx = {
    bavMonthlyVersorgungsbezuege: 0,
    otherMonthlyVersorgungsbezuege: 0,
    monthlyStatutoryPension: 0,
    freiwilligOtherMonthlyIncome: 7_000,
    isFreiwilligVersichert: true,
    kvFreibetragVersorgungMonthly: 206.5,
    pvFreigrenzeVersorgungMonthly: 206.5,
    monthlyKvPvBbg: 6_375,
    healthRate,
    careRate,
  }

  it('caps PV at monthlyPvBbg when given', () => {
    const result = calculateRetirementKvPv({ ...freiwilligCtx, monthlyPvBbg: 6_075 })
    expect(result.totalKvMonthly).toBeCloseTo(6_375 * healthRate, 9)
    expect(result.totalPvMonthly).toBeCloseTo(6_075 * careRate, 9)
  })

  it('falls back to the shared ceiling when monthlyPvBbg is omitted (API / 2026 shape)', () => {
    const result = calculateRetirementKvPv(freiwilligCtx)
    expect(result.totalPvMonthly).toBeCloseTo(6_375 * careRate, 9)
  })

  it('measures freiwillig marginal headroom against each ceiling', () => {
    const profile: PersonalProfile = { ...highEarner, childBirthYears: [] }
    // existing 6 000 EUR: KV headroom 375, PV headroom 75.
    const marginal = calculateFreiwilligMarginalKvPvByHeadroom(profile, splitRules, 2060, 1_000, 6_000)
    const rate = splitRules.socialSecurity.healthGeneralRate + 0.029
    const pvRate =
      careEmployeeRateForChildren([], 2060, splitRules) + splitRules.socialSecurity.careEmployerRate
    expect(marginal).toBeCloseTo(375 * rate + 75 * pvRate, 9)
  })
})
