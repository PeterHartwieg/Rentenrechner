/**
 * QA-10: adding a basic ETF (current value + monthly contribution, no tax
 * history) blocks the household total, but must not hide what can already be
 * calculated. The partial view is the same combine run without that contract.
 */
import { describe, expect, it } from 'vitest'
import { defaultAssumptions, defaultProfile } from '../data/defaultScenario'
import { migrateV1ToV2 } from '../storage'
import { de2026Rules } from '../rules/de2026'
import type { Workspace } from '../domain/workspace'
import { runCombineSimulation } from './useCombineSimulation'
import { selectPlanSummary } from './planSummary'
import { selectPartialPlanSummary } from './partialPlanSummary'

function planWithEtf(etf: Record<string, unknown> | null): Workspace {
  const workspace = migrateV1ToV2(
    { ...defaultProfile, age: 45, retirementAge: 67, grossSalaryYear: 50_000 },
    defaultAssumptions as unknown as Record<string, unknown>,
  )
  const wsa = workspace.baseline.assumptions
  wsa.bav = []
  wsa.insurance = []
  wsa.etf = etf === null ? [] : [{ ...wsa.etf[0], label: 'ETF-Depot', status: 'active', currentValueEUR: 10_000, monthlyContribution: 150, ...etf }]
  return workspace
}
const summaryOf = (ws: Workspace) => selectPlanSummary(ws, runCombineSimulation(ws, de2026Rules), 'basis', { rules: de2026Rules })
const partialOf = (ws: Workspace) => selectPartialPlanSummary(ws, runCombineSimulation(ws, de2026Rules), 'basis', { rules: de2026Rules })

describe('selectPartialPlanSummary (QA-10)', () => {
  it('keeps the statutory pension calculable while the ETF tax history is missing', () => {
    const ws = planWithEtf({ historicalCostBasisEUR: undefined, historicalVorabpauschaleEUR: undefined })
    const blocked = summaryOf(ws)
    expect(blocked.readiness.canShowHouseholdTotal).toBe(false)
    expect(blocked.readiness.blocking.map((reason) => reason.code)).toEqual(['instance-tax-basis-unknown'])

    const partial = partialOf(ws)!
    expect(partial).not.toBeNull()
    expect(partial.excluded).toEqual([expect.objectContaining({ label: 'ETF-Depot' })])
    expect(partial.excluded[0].reasons[0]).toMatch(/Anschaffungskosten/)
    // The partial view is the plan without the ETF, number for number.
    const withoutEtf = summaryOf(planWithEtf(null))
    expect(partial.summary.netMonthlyTotalReal).toBeCloseTo(withoutEtf.netMonthlyTotalReal, 8)
    const statutory = partial.summary.rows.find((row) => row.key === 'statutory')!
    expect(statutory.netMonthlyReal).toBeGreaterThan(0)
    expect(statutory.netMonthlyReal).toBeCloseTo(withoutEtf.rows.find((row) => row.key === 'statutory')!.netMonthlyReal, 8)
    // Nothing is invented for the ETF.
    expect(partial.summary.rows.some((row) => row.instanceId === ws.baseline.assumptions.etf[0].instanceId)).toBe(false)
  })

  it('is not offered once the ETF data is complete, or when a non-contract input is missing', () => {
    expect(partialOf(planWithEtf({ historicalCostBasisEUR: 8_000, historicalVorabpauschaleEUR: 0 }))).toBeNull()
    const salaryUnknown = planWithEtf({ historicalCostBasisEUR: undefined, historicalVorabpauschaleEUR: undefined })
    salaryUnknown.baseline.assumptions.inputStatus = { ...salaryUnknown.baseline.assumptions.inputStatus, 'profile.grossSalaryYear': 'unknown' }
    expect(partialOf(salaryUnknown)).toBeNull()
  })
})
