/**
 * Invariant ("Combine context is shared"): every stretch of the income chart is
 * an aggregate tax and KV/PV run of its own. Income after a payout ends is
 * never the total minus that contract's row.
 */
import { describe, expect, it } from 'vitest'
import { de2026Rules as rules } from '../rules/de2026'
import { defaultWorkspace } from '../storage'
import type { Workspace } from '../domain/workspace'
import type { MultiInstanceProductId } from './portfolioState'
import { addInstanceToWorkspace } from '../features/inventory/inventoryHelpers'
import { runCombineSimulation } from './useCombineSimulation'
import { selectPlanSummary } from './planSummary'
import { INCOME_CHART_MIN_END_AGE, isPayingAt, selectIncomeByAge } from './incomeByAge'

function plan(products: readonly MultiInstanceProductId[], patch: (workspace: Workspace) => void = () => {}): Workspace {
  let workspace: Workspace = { ...structuredClone(defaultWorkspace), mode: 'combine' }
  for (const product of products) workspace = addInstanceToWorkspace(workspace, product)
  workspace = structuredClone(workspace)
  workspace.baseline.assumptions.inflationRate = 0.02
  patch(workspace)
  return workspace
}

function run(workspace: Workspace) {
  const bundle = runCombineSimulation(workspace, rules)
  const summary = selectPlanSummary(workspace, bundle, 'basis', { rules })
  const income = selectIncomeByAge({
    workspace, bundle, summary, scenarioId: 'basis', retirementAge: workspace.baseline.profile.retirementAge, rules,
  })!
  return { bundle, summary, income }
}

const sum = (amounts: Record<string, number>) => Object.values(amounts).reduce((acc, value) => acc + value, 0)

describe('selectIncomeByAge', () => {
  it('starts with exactly the headline total and has one lifelong phase without contracts', () => {
    const { summary, income } = run(plan([]))
    expect(income.phases).toHaveLength(1)
    const [phase] = income.phases
    expect(phase.fromAge).toBe(67)
    expect(phase.toAge).toBeGreaterThan(INCOME_CHART_MIN_END_AGE)
    expect(phase.totalReal).toBeCloseTo(summary.netMonthlyTotalReal, 9)
    expect(Object.keys(phase.real)).toEqual(['statutory'])
  })

  it('starts a new phase when the shared drawdown ends, equal to the plan without that contract', () => {
    const { summary, income } = run(plan(['bav', 'etf']))
    const etf = summary.rows.find((row) => row.productId === 'etf')!
    const bav = summary.rows.find((row) => row.productId === 'bav')!
    expect(income.phases.map((phase) => phase.fromAge)).toEqual([67, etf.duration.kind === 'lifelong' ? NaN : etf.duration.endAge])
    const [start, later] = income.phases
    expect(start.toAge).toBe(later.fromAge)
    expect(start.totalReal).toBeCloseTo(summary.netMonthlyTotalReal, 9)
    expect(start.totalNominal).toBeCloseTo(summary.netMonthlyTotalNominal, 9)
    // An ended payout is absent, not 0.
    expect(later.real).not.toHaveProperty(etf.key)
    expect(later.real).toHaveProperty(bav.key)

    const { summary: withoutEtf } = run(plan(['bav']))
    expect(later.totalReal).toBeCloseTo(withoutEtf.netMonthlyTotalReal, 6)
  })

  it('splits every phase into sources that add up to its total, on both money bases', () => {
    for (const phase of run(plan(['bav', 'etf', 'versicherung'])).income.phases) {
      expect(sum(phase.real)).toBeCloseTo(phase.totalReal, 6)
      expect(sum(phase.nominal)).toBeCloseTo(phase.totalNominal, 6)
      expect(phase.totalNominal).toBeGreaterThan(phase.totalReal)
    }
  })

  it('shares the private health insurance cost out over the sources', () => {
    const { summary, income } = run(plan(['bav', 'etf'], (workspace) => {
      Object.assign(workspace.baseline.profile, { publicHealthInsurance: false, pkvMonthlyPremium: 600, pPVMonthlyPremium: 80 })
    }))
    expect(summary.pkvRetirementMonthlyCost).toBeGreaterThan(0)
    for (const phase of income.phases) expect(sum(phase.real)).toBeCloseTo(phase.totalReal, 6)
    expect(income.phases[0].totalReal).toBeCloseTo(summary.netMonthlyTotalReal, 9)
  })

  it('follows the engine\'s yearly ETF payouts instead of repeating the first one', () => {
    const { bundle, summary, income } = run(plan(['bav', 'etf'], (workspace) => {
      Object.assign(workspace.baseline.profile, { age: 35, grossSalaryYear: 60_000 })
      workspace.baseline.assumptions.etf[0].monthlyContribution = 500
    }))
    const etf = summary.rows.find((row) => row.productId === 'etf')!
    const result = bundle.perInstance[etf.key].find((r) => r.scenarioId === 'basis')!
    if (result.productId !== 'etf') throw new Error('ETF result expected')
    const rows = result.etfPayoutRows
    expect(rows.at(-1)!.netMonthlyPayout).toBeLessThan(rows[0].netMonthlyPayout - 50)
    for (const row of rows) {
      const year = income.years.find(({ age }) => age === row.age)!
      expect(year.nominal[etf.key]).toBeCloseTo(row.netMonthlyPayout, 6)
      expect(year.real[etf.key]).toBeCloseTo(row.netMonthlyPayout * summary.deflator, 6)
      expect(sum(year.real)).toBeCloseTo(year.totalReal, 6)
      // Taxes and contributions of the other sources do not move with the ETF.
      expect(year.real.statutory).toBeCloseTo(income.years[0].real.statutory, 9)
      expect(year.totalReal - year.real[etf.key]).toBeCloseTo(income.years[0].totalReal - income.years[0].real[etf.key], 6)
    }
    expect(income.years[0].totalReal).toBe(summary.netMonthlyTotalReal)
    expect(income.years.map(({ age }) => age)).toEqual(
      Array.from({ length: income.years.length }, (_, index) => 67 + index))
  })

  it('marks a statutory pension the model cannot start later, instead of calling it 0 € (QA-08)', () => {
    const early = run(plan(['etf'], (workspace) => { workspace.baseline.profile.retirementAge = 62 }))
    expect(early.income.statutoryNotCounted).toEqual({ earliestClaimAgeYears: 63 })
    expect(run(plan(['etf'])).income).not.toHaveProperty('statutoryNotCounted')
  })

  it('returns nothing for a scenario that was not simulated', () => {
    const workspace = plan([])
    const bundle = runCombineSimulation(workspace, rules)
    const summary = selectPlanSummary(workspace, bundle, 'basis', { rules })
    expect(selectIncomeByAge({ workspace, bundle, summary, scenarioId: 'gibt-es-nicht', retirementAge: 67, rules })).toBeNull()
  })
})

describe('isPayingAt', () => {
  it('ends a finite payout at its end age and never a lifelong one', () => {
    expect(isPayingAt({ kind: 'lifelong' }, 120)).toBe(true)
    expect(isPayingAt({ kind: 'fixed-term', endAge: 87, years: 20 }, 86)).toBe(true)
    expect(isPayingAt({ kind: 'fixed-term', endAge: 87, years: 20 }, 87)).toBe(false)
  })
})
