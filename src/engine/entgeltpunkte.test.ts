/**
 * #496: Gehaltswachstum must not double-count Entgeltpunkte.
 *
 * EP_t = min(Entgelt_t, BBG_t) / Durchschnittsentgelt_t (Anlage 1 SGB VI).
 * Durchschnittsentgelt and BBG move with wages, so `annualSalaryGrowthRate`
 * is the salary growth ABOVE average wages. Before the fix the input was
 * nominal growth divided by a frozen 2026 Durchschnittsentgelt: €50,000 from
 * age 28 to 67 earned 37.54 EP at 0 % and 62.42 EP at 3 % (+66 %).
 */
import { describe, expect, it } from 'vitest'
import { defaultAssumptions, defaultProfile } from '../data/defaultScenario'
import type { PersonalProfile, ScenarioAssumptions, StatutoryPensionAssumptions } from '../domain'
import { de2026Rules } from '../rules/de2026'
import { de2027Rules } from '../rules/de2027'
import { migrateV1ToV2 } from '../storage'
import {
  averageWageGrowthRate,
  projectFutureEntgeltpunkte,
  projectLostEntgeltpunkte,
} from './entgeltpunkte'
import { projectGrvContributionTimeline, projectStatutoryPension } from './grv'
import { grvClaimInfoForProfile } from './grvZugangsfaktor'
import { buildPortfolioFunding } from './portfolioFunding'
import { calculateBavFunding } from './salary'
import { buildContext } from './simulationContext'

const rules = de2026Rules
const DE = rules.socialSecurity.durchschnittsentgelt
const BBG = rules.socialSecurity.pensionCapYear
const WAGE_GROWTH = averageWageGrowthRate(de2026Rules, de2027Rules)

const profile: PersonalProfile = {
  ...defaultProfile,
  age: 28,
  retirementAge: 67,
  grossSalaryYear: 50_000,
}

function sp(annualSalaryGrowthRate: number): StatutoryPensionAssumptions {
  return {
    ...defaultAssumptions.statutoryPension,
    manualMonthlyGross: null,
    currentEntgeltpunkte: 0,
    includeGrvReduction: false,
    annualSalaryGrowthRate,
  }
}

function projectedEp(rate: number, p: PersonalProfile = profile): number {
  return projectStatutoryPension(p, rules, sp(rate), 0, rules.year + p.retirementAge - p.age)
    .projectedEntgeltpunkte
}

/** Reference: nominal salary path against a Durchschnittsentgelt and BBG that both grow with wages. */
function nominalReferenceEp(nominalSalaryGrowth: number, years: number): number {
  let ep = 0
  for (let t = 0; t < years; t++) {
    const wageIndex = Math.pow(1 + WAGE_GROWTH, t)
    const salary = profile.grossSalaryYear * Math.pow(1 + nominalSalaryGrowth, t)
    ep += Math.min(salary, BBG * wageIndex) / (DE * wageIndex)
  }
  return ep
}

describe('wage growth assumption from the official Durchschnittsentgelt series', () => {
  it('reads 2026 → 2027 (51,944 → 53,452 vorläufig) as about 2.9 %', () => {
    expect(de2027Rules.socialSecurity.durchschnittsentgelt).toBe(53_452)
    expect(WAGE_GROWTH).toBeCloseTo(53_452 / 51_944 - 1, 12)
    expect(WAGE_GROWTH).toBeCloseTo(0.029, 3)
  })

  it('keeps BBG / Durchschnittsentgelt nearly constant across years', () => {
    const ratio2026 = de2026Rules.socialSecurity.pensionCapYear / de2026Rules.socialSecurity.durchschnittsentgelt
    const ratio2027 = de2027Rules.socialSecurity.pensionCapYear / de2027Rules.socialSecurity.durchschnittsentgelt
    expect(Math.abs(ratio2027 / ratio2026 - 1)).toBeLessThan(0.02)
  })
})

describe('Entgeltpunkte projection — €50,000, age 28 to 67 (Claude H6)', () => {
  const years = 39

  it('earns 37.54 EP when the salary keeps pace with average wages', () => {
    expect(projectedEp(0)).toBeCloseTo(39 * 50_000 / DE, 10)
    expect(projectedEp(0)).toBeCloseTo(37.54, 2)
  })

  it('a salary rising 3 % a year nominal no longer inflates EP by ~66 %', () => {
    // 3 % nominal against average wages rising 2.9 % is ~0.1 % above wages.
    const relative = 1.03 / (1 + WAGE_GROWTH) - 1
    const ep = projectedEp(relative)
    expect(ep).toBeCloseTo(nominalReferenceEp(0.03, years), 8)
    expect(ep / projectedEp(0)).toBeLessThan(1.05)
    expect(ep).toBeLessThan(40)
  })

  it('a salary rising exactly with average wages earns the same EP as 0 %', () => {
    expect(nominalReferenceEp(WAGE_GROWTH, years)).toBeCloseTo(projectedEp(0), 8)
  })

  it('a stated premium over average wages raises EP, capped at the BBG', () => {
    const above = projectedEp(0.03)
    expect(above).toBeGreaterThan(projectedEp(0))
    expect(above).toBeCloseTo(projectFutureEntgeltpunkte(50_000, 0.03, years, rules), 10)
    expect(projectedEp(0.2)).toBeLessThanOrEqual(years * BBG / DE + 1e-9)
  })
})

describe('GRV contribution timeline uses the same salary path', () => {
  it('employee contributions / rate / Durchschnittsentgelt add up to the projected EP', () => {
    for (const rate of [0, 0.01, 0.05]) {
      const timeline = projectGrvContributionTimeline(profile, rules, sp(rate))
      expect(timeline).toHaveLength(39)
      const ep = timeline.reduce(
        (sum, row) => sum + row.employeeAnnualEUR / rules.socialSecurity.pensionEmployeeRate / DE,
        0,
      )
      expect(ep).toBeCloseTo(projectedEp(rate), 8)
    }
  })

  it('stays flat at 0 % (salary keeps pace with the moving BBG and wages)', () => {
    const timeline = projectGrvContributionTimeline(profile, rules, sp(0))
    expect(timeline[38].employeeAnnualEUR).toBeCloseTo(timeline[0].employeeAnnualEUR, 10)
  })
})

describe('bAV GRV reduction follows the same salary path', () => {
  // Close to the BBG: a salary growing faster than wages crosses it, after
  // which the SV-free conversion no longer lowers the pensionable pay.
  const nearBbg: PersonalProfile = { ...profile, grossSalaryYear: 95_000 }
  const bav = { ...defaultAssumptions.bav, monthlyGrossConversion: 200 }
  const years = nearBbg.retirementAge - nearBbg.age
  const { zugangsfaktor } = grvClaimInfoForProfile(nearBbg)

  it('is unchanged at 0 %: years × lost pensionable pay / Durchschnittsentgelt × Rentenwert', () => {
    const funding = calculateBavFunding(nearBbg, rules, bav)
    // 2,400 EUR/year conversion, inside the 4 % BBG SV-free limit.
    const svFree = 2_400
    expect(svFree).toBeLessThan(BBG * rules.bav.socialSecurityFreePctOfPensionCap)
    expect(funding.estimatedMonthlyGrvReduction).toBeCloseTo(
      years * (svFree / DE) * rules.socialSecurity.aktuellerRentenwert * zugangsfaktor,
      10,
    )
  })

  it('shrinks once the salary path crosses the BBG', () => {
    const flat = calculateBavFunding(nearBbg, rules, bav, 1, 0)
    const rising = calculateBavFunding(nearBbg, rules, bav, 1, 0.03)
    expect(rising.estimatedMonthlyGrvReduction).toBeLessThan(flat.estimatedMonthlyGrvReduction / 2)
    expect(rising.estimatedMonthlyGrvReduction).toBeCloseTo(
      projectLostEntgeltpunkte(95_000, 0.03, years, 2_400, rules)
        * rules.socialSecurity.aktuellerRentenwert * zugangsfaktor,
      10,
    )
    // The funding cash flows do not depend on the GRV estimate.
    expect(rising.monthlyNetCost).toBe(flat.monthlyNetCost)
  })

  it('compare mode: buildContext passes the salary growth into the bAV reduction', () => {
    const assumptions: ScenarioAssumptions = {
      ...defaultAssumptions,
      bav,
      statutoryPension: { ...sp(0.03), includeGrvReduction: true },
    }
    const ctx = buildContext(nearBbg, assumptions, rules)
    const expected = calculateBavFunding(nearBbg, rules, bav, 1, 0.03).estimatedMonthlyGrvReduction
    expect(ctx.bavFunding.estimatedMonthlyGrvReduction).toBeCloseTo(expected, 10)
    expect(ctx.statutoryPension.grvReductionApplied).toBeCloseTo(expected, 10)
  })

  it('combine mode: aggregate bAV funding uses the same salary path for two contracts', () => {
    const ws = migrateV1ToV2(
      nearBbg as unknown as Record<string, unknown>,
      {
        ...defaultAssumptions,
        bav,
        statutoryPension: { ...sp(0.03), includeGrvReduction: true },
      } as unknown as Record<string, unknown>,
    )
    const [single] = ws.baseline.assumptions.bav
    const first = { ...single, instanceId: 'bav-a', monthlyGrossConversion: 120 }
    const second = { ...single, instanceId: 'bav-b', monthlyGrossConversion: 80 }
    ws.baseline.assumptions.bav = [first, second]
    const funding = buildPortfolioFunding(ws, rules)
    const total = funding.bavByInstanceId['bav-a'].estimatedMonthlyGrvReduction
      + funding.bavByInstanceId['bav-b'].estimatedMonthlyGrvReduction
    const singleton = calculateBavFunding(nearBbg, rules, bav, 1, 0.03).estimatedMonthlyGrvReduction
    expect(total).toBeCloseTo(singleton, 8)
    const flat = calculateBavFunding(nearBbg, rules, bav, 1, 0).estimatedMonthlyGrvReduction
    expect(total).toBeLessThan(flat / 2)
  })
})
