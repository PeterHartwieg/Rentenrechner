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
  wageIndexedPensionCap,
} from './entgeltpunkte'
import { projectGrvContributionTimeline, projectStatutoryPension } from './grv'
import { grvClaimInfoForProfile } from './grvZugangsfaktor'
import { buildPortfolioFunding } from './portfolioFunding'
import { calculateBavFunding } from './salary'
import { buildContext } from './simulationContext'
import { simulate as simulateBav } from './products/bav'
import { realDeflator } from './moneyBasis'
import { buildVergleichDetailCardData } from '../features/vergleich-detail/vergleichDetailRows'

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
    expect(projectedEp(0.2)).toBeLessThanOrEqual(
      BBG / DE + (years - 1) * de2027Rules.socialSecurity.pensionCapYear / de2027Rules.socialSecurity.durchschnittsentgelt + 1e-9,
    )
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
    const flat = calculateBavFunding(nearBbg, rules, bav, 1, { annualSalaryGrowthRate: 0 })
    const rising = calculateBavFunding(nearBbg, rules, bav, 1, { annualSalaryGrowthRate: 0.03 })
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
    const expected = calculateBavFunding(nearBbg, rules, bav, 1, { annualSalaryGrowthRate: 0.03 }).estimatedMonthlyGrvReduction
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
    const singleton = calculateBavFunding(nearBbg, rules, bav, 1, { annualSalaryGrowthRate: 0.03 }).estimatedMonthlyGrvReduction
    expect(total).toBeCloseTo(singleton, 8)
    const flat = calculateBavFunding(nearBbg, rules, bav, 1, { annualSalaryGrowthRate: 0 }).estimatedMonthlyGrvReduction
    expect(total).toBeLessThan(flat / 2)
  })
})

describe('announced 2027 BBG and Durchschnittsentgelt (review Sol-r1-2)', () => {
  const DE_2027 = de2027Rules.socialSecurity.durchschnittsentgelt
  const BBG_2027 = de2027Rules.socialSecurity.pensionCapYear
  // 2027 BBG at 2026 wage level: 106,200 × 51,944 / 53,452.
  const cap2027 = BBG_2027 * DE / DE_2027

  it('uses the 2026 BBG for 2026 and the announced 2027 ratio from 2027 on', () => {
    expect(wageIndexedPensionCap(0, rules)).toBe(BBG)
    expect(wageIndexedPensionCap(1, rules)).toBeCloseTo(cap2027, 8)
    expect(wageIndexedPensionCap(30, rules)).toBeCloseTo(cap2027, 8)
  })

  it('caps EP of each year at that year\'s BBG / Durchschnittsentgelt', () => {
    const high: PersonalProfile = { ...profile, grossSalaryYear: 104_000 }
    const ep = projectedEp(0, high)
    expect(ep).toBeCloseTo(BBG / DE + 38 * BBG_2027 / DE_2027, 8)
  })

  it('a conversion that dips below the 2027 BBG costs EP from 2027 on', () => {
    // 104,000 − 2,400 = 101,600: above the 2026 BBG, below the 2027 one.
    const lost = projectLostEntgeltpunkte(104_000, 0, 39, 2_400, rules)
    expect(lost).toBeCloseTo(38 * (cap2027 - 101_600) / DE, 8)
    expect((cap2027 - 101_600) / DE).toBeCloseTo(0.031, 3)
  })
})

describe('GRV contribution timeline with bAV conversion (review Sol-r1-1)', () => {
  const nearBbg: PersonalProfile = { ...profile, grossSalaryYear: 95_000 }
  const growth = sp(0.03)

  it('subtracts the SV-free conversion from pay, not the pension loss', () => {
    const funding = calculateBavFunding(nearBbg, rules, { ...defaultAssumptions.bav, monthlyGrossConversion: 200 })
    expect(funding.svFreeEmployeeConversionAnnual).toBe(2_400)
    const timeline = projectGrvContributionTimeline(nearBbg, rules, growth, funding.svFreeEmployeeConversionAnnual)
    expect(timeline[0].employeeAnnualEUR).toBeCloseTo(92_600 * rules.socialSecurity.pensionEmployeeRate, 8)
    expect(timeline[0].employeeAnnualEUR).toBeCloseTo(8_611.8, 2)
  })

  it('stops reducing contributions once pay after conversion is above the BBG', () => {
    const without = projectGrvContributionTimeline(nearBbg, rules, growth)
    const withBav = projectGrvContributionTimeline(nearBbg, rules, growth, 2_400)
    const last = withBav.length - 1
    expect(withBav[last].employeeAnnualEUR).toBe(without[last].employeeAnnualEUR)
  })

  it('combine mode: the per-contract SV-free conversions add up to the singleton one', () => {
    const ws = migrateV1ToV2(
      nearBbg as unknown as Record<string, unknown>,
      { ...defaultAssumptions, statutoryPension: growth } as unknown as Record<string, unknown>,
    )
    const [single] = ws.baseline.assumptions.bav
    ws.baseline.assumptions.bav = [
      { ...single, instanceId: 'bav-a', monthlyGrossConversion: 120 },
      { ...single, instanceId: 'bav-b', monthlyGrossConversion: 80 },
    ]
    const funding = buildPortfolioFunding(ws, rules)
    const total = funding.bavByInstanceId['bav-a'].svFreeEmployeeConversionAnnual
      + funding.bavByInstanceId['bav-b'].svFreeEmployeeConversionAnnual
    expect(total).toBeCloseTo(2_400, 8)
  })
})

describe('lost EP valued at the same Rentenwert as earned EP (review Sol-r1-3)', () => {
  const bav = { ...defaultAssumptions.bav, monthlyGrossConversion: 200 }
  const growth = { ...sp(0), rentenwertGrowthRate: 0.02, includeGrvReduction: true }

  it('scales the reduction by the real Rentenwert growth to retirement', () => {
    const today = calculateBavFunding(profile, rules, bav).estimatedMonthlyGrvReduction
    const atRetirement = calculateBavFunding(profile, rules, bav, 1, growth).estimatedMonthlyGrvReduction
    expect(today).toBeCloseTo(76.62, 2)
    expect(atRetirement).toBeCloseTo(today * Math.pow(1.02, 39), 8)
    expect(atRetirement).toBeCloseTo(165.86, 2)
  })

  it('compare mode: the GRV equals (earned EP − lost EP) × Rentenwert at retirement', () => {
    const ctx = buildContext(profile, { ...defaultAssumptions, bav, statutoryPension: growth }, rules)
    const lost = projectLostEntgeltpunkte(50_000, 0, 39, 2_400, rules)
    const rentenwert = rules.socialSecurity.aktuellerRentenwert * Math.pow(1.02, 39)
    const { zugangsfaktor } = grvClaimInfoForProfile(profile)
    expect(ctx.statutoryPension.grossMonthlyPension).toBeCloseTo(
      (projectedEp(0) - lost) * rentenwert * zugangsfaktor,
      8,
    )
  })
})

describe('fractional horizons prorate the last year (review Sol-r2-2)', () => {
  const ratio2027 = de2027Rules.socialSecurity.pensionCapYear / de2027Rules.socialSecurity.durchschnittsentgelt

  it('a capped salary from 65.5 to 67 earns one 2026 year and half a 2027 year', () => {
    const p: PersonalProfile = { ...profile, age: 65.5, retirementAge: 67, grossSalaryYear: 110_000 }
    expect(projectFutureEntgeltpunkte(110_000, 0, 1.5, rules)).toBeCloseTo(BBG / DE + 0.5 * ratio2027, 10)
    expect(projectFutureEntgeltpunkte(110_000, 0, 1.5, rules)).toBeCloseTo(2.946, 3)
    expect(projectStatutoryPension(p, rules, sp(0), 0, rules.year + 2).projectedEntgeltpunkte)
      .toBeCloseTo(BBG / DE + 0.5 * ratio2027, 10)
  })

  it('prorates lost bAV points the same way', () => {
    const cap2027 = ratio2027 * DE
    expect(projectLostEntgeltpunkte(104_000, 0, 1.5, 2_400, rules))
      .toBeCloseTo(0.5 * (cap2027 - 101_600) / DE, 10)
  })

  it('matches the uncapped constant-salary result for a fractional horizon', () => {
    expect(projectFutureEntgeltpunkte(50_000, 0.01, 1.5, rules))
      .toBeCloseTo(50_000 / DE + 0.5 * 50_500 / DE, 10)
  })
})

describe('bAV payout subtracts the GRV loss in retirement-year euros (review Sol-r2-1)', () => {
  const bav = { ...defaultAssumptions.bav, monthlyGrossConversion: 200, includeGrvReduction: true }
  const growth = { ...sp(0), rentenwertGrowthRate: 0.02 }

  function bavNet(inflationRate: number, includeGrvReduction: boolean, statutoryPension: StatutoryPensionAssumptions = growth) {
    const assumptions: ScenarioAssumptions = {
      ...defaultAssumptions,
      inflationRate,
      bav: { ...bav, includeGrvReduction },
      statutoryPension,
    }
    const ctx = buildContext(profile, assumptions, rules)
    const result = simulateBav(ctx, assumptions.returnScenarios[0])
    return { ctx, net: result.netMonthlyPayout }
  }

  it('deducts the real loss re-inflated to retirement, so deflating once gives the real loss', () => {
    const withLoss = bavNet(0.02, true)
    const without = bavNet(0.02, false)
    const realLoss = withLoss.ctx.bavFunding.estimatedMonthlyGrvReduction
    expect(realLoss).toBeCloseTo(165.86, 2)
    const nominalLoss = realLoss / realDeflator(0.02, 39)
    // 165.86 today ≈ 359.04 in euros of 2065; deflating once gives 165.86 back.
    expect(nominalLoss * realDeflator(0.02, 39)).toBeCloseTo(165.86, 2)
    expect(nominalLoss).toBeGreaterThan(realLoss)
    expect(withLoss.net).toBeCloseTo(Math.max(0, without.net - nominalLoss), 6)
    // Without inflation both units coincide.
    expect(bavNet(0, false).net - bavNet(0, true).net).toBeCloseTo(Math.min(realLoss, bavNet(0, false).net), 6)
  })

  it('unclamped case: the nominal deduction deflates back to the real loss', () => {
    const flat = sp(0)
    const withLoss = bavNet(0.02, true, flat)
    const without = bavNet(0.02, false, flat)
    const realLoss = withLoss.ctx.bavFunding.estimatedMonthlyGrvReduction
    expect(realLoss).toBeCloseTo(76.62, 2)
    expect(withLoss.net).toBeGreaterThan(0)
    expect((without.net - withLoss.net) * realDeflator(0.02, 39)).toBeCloseTo(realLoss, 6)
  })

  it('Vergleich detail shows the same nominal deduction', () => {
    const withLoss = bavNet(0.02, true)
    const result = simulateBav(withLoss.ctx, withLoss.ctx.assumptions.returnScenarios[0])
    const card = buildVergleichDetailCardData({
      result,
      retirementAge: 67,
      yearsToRetirement: 39,
      assumptions: withLoss.ctx.assumptions,
      bavFunding: withLoss.ctx.bavFunding,
    })!
    const row = card.sections.flatMap((s) => s.rows).find((r) => r.label === '− GRV-Reduktion')!
    // The payout is floored at 0 here, so the row shows the applied part only.
    expect(row.value).toBe(result.grvReductionMonthly)
    expect(row.value).toBeCloseTo(Math.min(
      withLoss.ctx.bavFunding.estimatedMonthlyGrvReduction / realDeflator(0.02, 39),
      bavNet(0.02, false).net,
    ), 6)
  })
})

describe('Vergleich detail uses the applied GRV deduction when the payout is exhausted (review Sol-r3-1)', () => {
  const bav = { ...defaultAssumptions.bav, monthlyGrossConversion: 200 }
  const growth: StatutoryPensionAssumptions = { ...sp(0), rentenwertGrowthRate: 0.02 }

  function card(includeGrvReduction: boolean) {
    const assumptions: ScenarioAssumptions = {
      ...defaultAssumptions,
      inflationRate: 0.02,
      bav: { ...bav, includeGrvReduction },
      statutoryPension: growth,
    }
    const ctx = buildContext(profile, assumptions, rules)
    const result = simulateBav(ctx, assumptions.returnScenarios[0])
    const data = buildVergleichDetailCardData({
      result, retirementAge: 67, yearsToRetirement: 39, assumptions, bavFunding: ctx.bavFunding,
    })!
    const payoutRows = data.sections[data.sections.length - 1].rows
    return { ctx, result, payoutRows }
  }

  it('applies only the part of the loss the payout covers', () => {
    const on = card(true)
    const off = card(false)
    const estimate = on.ctx.bavFunding.estimatedMonthlyGrvReduction / realDeflator(0.02, 39)
    expect(estimate).toBeGreaterThan(off.result.netMonthlyPayout)
    expect(on.result.netMonthlyPayout).toBe(0)
    expect(on.result.grvReductionMonthly).toBeCloseTo(off.result.netMonthlyPayout, 8)
    expect(off.result.grvReductionMonthly).toBe(0)
    const grvRow = on.payoutRows.find((r) => r.label === '− GRV-Reduktion')!
    expect(grvRow.value).toBeCloseTo(off.result.netMonthlyPayout, 8)
  })

  it('leaves the income-tax row unchanged when the GRV deduction is toggled', () => {
    const on = card(true)
    const off = card(false)
    // Brutto, tax, KV/PV come first in the payout section.
    expect(on.payoutRows[0].value).toBeCloseTo(off.payoutRows[0].value, 8)
    expect(on.payoutRows[1].label).toBe(off.payoutRows[1].label)
    expect(on.payoutRows[1].value).toBeCloseTo(off.payoutRows[1].value, 8)
    expect(on.payoutRows[2].value).toBeCloseTo(off.payoutRows[2].value, 8)
  })
})
