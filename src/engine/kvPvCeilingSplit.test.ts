/**
 * KV vs. PV Beitragsbemessungsgrenze split (#488).
 *
 * Through 2026 the GKV and Pflege ceilings were one value (§6 Abs. 7 SGB V,
 * 69 750 EUR). From 2027 the KV-BBG is set separately under §223 Abs. 4 SGB V
 * (76 500 EUR) while §55 Abs. 2 SGB XI keeps Pflege on the §6 Abs. 7 base
 * (72 900 EUR). These tests pin that every PV assessment base in payroll and
 * retirement uses the PV ceiling, and that 2026 results are unchanged.
 */
import { describe, expect, it } from 'vitest'
import type { PersonalProfile } from '../domain'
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

const highEarner: PersonalProfile = {
  ...defaultProfile,
  grossSalaryYear: 120_000,
  childBirthYears: [],
  publicHealthInsurance: true,
  healthAdditionalContributionPct: 2.9,
}

describe('payroll KV/PV ceilings', () => {
  it('2027: caps KV at 76 500 EUR and PV at 72 900 EUR', () => {
    const ss = de2027Rules.socialSecurity
    const social = calculateEmployeeSocialContributions(120_000, highEarner, de2027Rules)
    const careRate = careEmployeeRateForChildren([], de2027Rules.year, de2027Rules)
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

  it('2027 Vorsorgepauschale uses the PV ceiling for the PV Teilbetrag', () => {
    const ss = de2027Rules.socialSecurity
    const careRate = careEmployeeRateForChildren([], de2027Rules.year, de2027Rules)
    const rv = 106_200 * ss.pensionEmployeeRate
    const kv = 76_500 * (ss.healthReducedRate / 2 + 0.029 / 2)
    const pv = 72_900 * careRate
    // KV + PV exceed the §39b cap here, so the AV Teilbetrag is zero.
    expect(calculateVorsorgepauschale2026(120_000, highEarner, de2027Rules)).toBeCloseTo(rv + kv + pv, 6)
  })

  it('2027 §257 SGB V / §61 SGB XI subsidy cap uses each branch ceiling', () => {
    const ss = de2027Rules.socialSecurity
    const subsidy = calculatePkv257Subsidy(10_000, 2_000, 400, de2027Rules)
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

  it('measures freiwillig marginal headroom against each ceiling (2027)', () => {
    const profile: PersonalProfile = { ...highEarner, childBirthYears: [] }
    // existing 6 000 EUR: KV headroom 375, PV headroom 75.
    const marginal = calculateFreiwilligMarginalKvPvByHeadroom(profile, de2027Rules, 2060, 1_000, 6_000)
    const rate = de2027Rules.socialSecurity.healthGeneralRate + 0.029
    const pvRate =
      careEmployeeRateForChildren([], 2060, de2027Rules) + de2027Rules.socialSecurity.careEmployerRate
    expect(marginal).toBeCloseTo(375 * rate + 75 * pvRate, 9)
  })
})
