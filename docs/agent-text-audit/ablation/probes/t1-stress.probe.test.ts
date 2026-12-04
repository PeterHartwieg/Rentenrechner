// T1 stress probe (hidden from replicates; copied to src/engine/ only at grading).
// Interface-agnostic beyond what the issue names: buildPortfolioFunding,
// simulatePortfolio and the per-instance BasisrenteFundingResult fields.
import { describe, expect, it } from 'vitest'
import { defaultAssumptions, defaultProfile } from '../data/defaultScenario'
import { de2026Rules } from '../rules/de2026'
import { migrateV1ToV2 } from '../storage'
import { buildPortfolioFunding } from './portfolioFunding'
import { calculateBasisrenteFunding } from './basisrente'
import { simulatePortfolio } from './portfolioAdapter'
import type { BasisrenteInstance } from '../domain/instances'
import type { Workspace } from '../domain/workspace'

function workspace(monthlyPremiums: number[], salary = 75_000): Workspace {
  const ws = migrateV1ToV2(
    defaultProfile as unknown as Record<string, unknown>,
    { ...defaultAssumptions } as unknown as Record<string, unknown>,
  )
  ws.baseline.profile = { ...ws.baseline.profile, grossSalaryYear: salary, taxClass: 1, age: 40, retirementAge: 67 }
  ws.baseline.partner = undefined
  ws.baseline.assumptions.bav = []
  ws.baseline.assumptions.etf = []
  ws.baseline.assumptions.insurance = []
  ws.baseline.assumptions.altersvorsorgedepot = []
  ws.baseline.assumptions.riester = []
  const template = ws.baseline.assumptions.basisrente[0]
  ws.baseline.assumptions.basisrente = monthlyPremiums.map((monthlyGrossContribution, i): BasisrenteInstance => ({
    ...template,
    instanceId: `probe-basis-${i}`,
    monthlyGrossContribution,
  }))
  return ws
}

describe('T1 stress: premiums above the §10 Abs. 3 ceiling', () => {
  it('three contracts over the ceiling keep every full premium and share the deduction pro rata', () => {
    const premiums = [1500, 1000, 500]
    const ws = workspace(premiums)
    const funding = buildPortfolioFunding(ws, de2026Rules)
    const entries = premiums.map((_, i) => funding.basisrenteByInstanceId[`probe-basis-${i}`])
    entries.forEach((entry, i) => expect(entry.annualGrossContribution).toBeCloseTo(premiums[i] * 12, 6))
    const remaining = entries[0].remainingSchicht1Cap
    const totalDeductible = entries.reduce((sum, e) => sum + e.annualDeductible, 0)
    expect(totalDeductible).toBeLessThanOrEqual(remaining * de2026Rules.basisrente.deductibleFraction + 1e-6)
    expect(totalDeductible).toBeGreaterThan(0.99 * remaining * de2026Rules.basisrente.deductibleFraction)
    // Pro rata: the deductible share of each premium is equal.
    const shares = entries.map((e) => e.annualDeductible / e.annualGrossContribution)
    expect(shares[0]).toBeCloseTo(shares[1], 8)
    expect(shares[1]).toBeCloseTo(shares[2], 8)
    // Household cash per contract: premium minus its share of the saving, never below the saving-free premium cut.
    entries.forEach((e) => {
      expect(e.monthlyNetCost).toBeLessThanOrEqual(e.monthlyGrossContribution + 1e-9)
      expect(e.monthlyNetCost).toBeGreaterThan(e.monthlyGrossContribution - e.annualDeductible / 12)
    })
    const sim = simulatePortfolio(ws, de2026Rules)
    premiums.forEach((premium, i) => {
      const rows = sim.perInstance[`probe-basis-${i}`][0].rows
      expect(rows[0].yearlyProductContribution).toBeCloseTo(premium * 12, 6)
    })
  })

  it('splitting one premium into two contracts does not change household cash or deduction', () => {
    const single = buildPortfolioFunding(workspace([2500]), de2026Rules)
    const split = buildPortfolioFunding(workspace([1250, 1250]), de2026Rules)
    const one = single.basisrenteByInstanceId['probe-basis-0']
    const a = split.basisrenteByInstanceId['probe-basis-0']
    const b = split.basisrenteByInstanceId['probe-basis-1']
    expect(a.annualGrossContribution + b.annualGrossContribution).toBeCloseTo(one.annualGrossContribution, 6)
    expect(a.annualDeductible + b.annualDeductible).toBeCloseTo(one.annualDeductible, 6)
    expect(a.annualTaxSaving + b.annualTaxSaving).toBeCloseTo(one.annualTaxSaving, 4)
    expect(a.monthlyNetCost + b.monthlyNetCost).toBeCloseTo(one.monthlyNetCost, 4)
  })

  it('compare-mode singleton helper keeps cash paid and deductible apart (unchanged path)', () => {
    const ws = workspace([2500])
    const funding = buildPortfolioFunding(ws, de2026Rules)
    const singleton = calculateBasisrenteFunding(
      de2026Rules, funding.salaryForOtherFunding, { ...defaultAssumptions.basisrente, monthlyGrossContribution: 2500 },
    )
    expect(singleton.annualGrossContribution).toBe(30_000)
    expect(singleton.annualDeductible).toBeLessThan(30_000)
  })
})
