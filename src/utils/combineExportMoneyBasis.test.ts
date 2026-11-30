/**
 * #495: the combine exports (CSV, PDF Zusammensetzung) state household
 * figures in euros of the retirement year. The statutory pension and PKV cost
 * are in today's euros in the engine and are restated once; contracts stay
 * nominal. At 0 % inflation the exported values equal the engine aggregate.
 */
import { describe, expect, it } from 'vitest'
import { defaultAssumptions, defaultProfile } from '../data/defaultScenario'
import { de2026Rules } from '../rules/de2026'
import { migrateV1ToV2 } from '../storage'
import type { Workspace } from '../domain/workspace'
import { runCombineSimulation } from '../app/useCombineSimulation'
import { planDeflator, selectPlanSummary } from '../app/planSummary'
import { buildCombinePortfolioCsv } from './csvExport'
import { buildPrintZusammenRows } from '../features/results/printReportRows'

function workspace(inflationRate: number): Workspace {
  const v1 = { ...defaultAssumptions, bav: { ...defaultAssumptions.bav, monthlyGrossConversion: 200 } }
  const ws = migrateV1ToV2(
    defaultProfile as unknown as Record<string, unknown>,
    v1 as unknown as Record<string, unknown>,
  )
  ws.baseline.assumptions.inflationRate = inflationRate
  return ws
}

function exportedHouseholdRow(ws: Workspace, scenarioId: string): number[] {
  const bundle = runCombineSimulation(ws, de2026Rules)
  const csv = buildCombinePortfolioCsv({
    assumptions: ws.baseline.assumptions,
    ...bundle,
    scenarioLabels: { [scenarioId]: 'Szenario-X' },
    rules: de2026Rules,
    profile: ws.baseline.profile,
    inflationRate: ws.baseline.assumptions.inflationRate,
  })
  const section = csv.split('Kombiniertes Renteneinkommen\n')[1].split('\n')
  expect(section[0]).toContain('Netto-Einkommen mtl. (EUR nominal)')
  const line = section.find((l) => l.startsWith('Szenario-X,'))!
  return line.split(',').slice(1).map(Number)
}

describe('combine CSV household section', () => {
  it('at 2 % inflation exports the Mein Plan nominal total and a nominal statutory pension', () => {
    const ws = workspace(0.02)
    const bundle = runCombineSimulation(ws, de2026Rules)
    const summary = selectPlanSummary(ws, bundle, 'basis')
    const combined = bundle.combinedByScenarioId.basis
    const deflator = planDeflator(ws)
    expect(deflator).toBeLessThan(0.99)
    const [total, statutory] = exportedHouseholdRow(ws, 'basis')
    expect(total).toBeCloseTo(summary.netMonthlyTotalNominal, 2)
    expect(statutory).toBeCloseTo(combined.statutoryPensionMonthlyNet / deflator, 2)
    // Not the old mixed aggregate.
    expect(total).toBeGreaterThan(combined.monthlyNetIncome + 1)
  })

  it('at 0 % inflation exports the engine aggregate unchanged', () => {
    const ws = workspace(0)
    const combined = runCombineSimulation(ws, de2026Rules).combinedByScenarioId.basis
    const [total, statutory] = exportedHouseholdRow(ws, 'basis')
    expect(total).toBeCloseTo(combined.monthlyNetIncome, 2)
    expect(statutory).toBeCloseTo(combined.statutoryPensionMonthlyNet, 2)
  })
})

describe('print Zusammensetzung rows', () => {
  it('restate the statutory row at retirement and add up to the nominal total', () => {
    const ws = workspace(0.02)
    const bundle = runCombineSimulation(ws, de2026Rules)
    const combined = bundle.combinedByScenarioId.basis
    const deflator = planDeflator(ws)
    const rows = buildPrintZusammenRows({ workspace: ws, combinedForScenario: combined, deflator })
    const statutory = rows.find((r) => r.key === 'statutory')!
    expect(statutory.monthlyNet).toBeCloseTo(combined.statutoryPensionMonthlyNet / deflator, 6)
    const sum = rows.reduce((s, r) => s + r.monthlyNet, 0)
    expect(sum).toBeCloseTo(selectPlanSummary(ws, bundle, 'basis').netMonthlyTotalNominal, 1)
  })
})
