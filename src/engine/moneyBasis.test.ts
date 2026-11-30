/**
 * One money basis (#495, Codex M11): product real balances and household
 * totals share `realDeflator`; the household split keeps the statutory
 * pension in today's euros.
 */
import { describe, expect, it } from 'vitest'
import { defaultAssumptions, defaultProfile } from '../data/defaultScenario'
import { de2026Rules } from '../rules/de2026'
import { simulateRetirementComparison } from './simulate'
import {
  householdMonthlyAtRetirementNominal,
  householdMonthlyInTodaysEuros,
  realDeflator,
  splitHouseholdMonthly,
} from './moneyBasis'

describe('compare mode real values use the shared deflator', () => {
  it.each([0.02, -0.01])('inflation %s: realBalance = balance × realDeflator(year)', (inflationRate) => {
    const sim = simulateRetirementComparison(
      defaultProfile,
      { ...defaultAssumptions, inflationRate },
      de2026Rules,
    )
    expect(sim.products.length).toBeGreaterThan(0)
    for (const product of sim.products) {
      for (const row of product.rows) {
        expect(row.realBalance).toBeCloseTo(row.balance * realDeflator(inflationRate, row.year), 6)
      }
    }
  })
})

describe('household split', () => {
  const combined = { monthlyNetIncome: 2600, statutoryPensionMonthlyNet: 2000, pkvRetirementMonthlyCost: 100 }

  it('keeps the statutory pension and PKV cost in today\'s euros', () => {
    const split = splitHouseholdMonthly(combined)
    expect(split).toEqual({ todayMonthly: 1900, retirementYearMonthly: 700 })
    expect(householdMonthlyInTodaysEuros(split, 0.5)).toBe(1900 + 350)
    expect(householdMonthlyAtRetirementNominal(split, 0.5)).toBe(3800 + 700)
  })

  it('is the engine aggregate on both bases when there is no inflation', () => {
    const split = splitHouseholdMonthly(combined)
    expect(householdMonthlyInTodaysEuros(split, 1)).toBe(2600)
    expect(householdMonthlyAtRetirementNominal(split, 1)).toBe(2600)
  })
})
