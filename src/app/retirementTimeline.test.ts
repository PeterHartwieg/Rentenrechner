// @vitest-environment node
/**
 * Household income by age: engine projection plus its app wiring, end to end
 * over `runCombineSimulation`.
 */
import { describe, expect, it } from 'vitest'
import { defaultAssumptions, defaultProfile } from '../data/defaultScenario'
import type { Workspace } from '../domain/workspace'
import { realDeflator } from '../engine/moneyBasis'
import {
  TIMELINE_MIN_HORIZON_AGE,
  firstAgeBelowTarget,
  retirementIncomeAt,
} from '../engine/retirementIncomeTimeline'
import { de2026Rules } from '../rules/de2026'
import { migrateV1ToV2 } from '../storage'
import { buildCombinePortfolioCsv } from '../utils/csvExport'
import { selectPlanSummary } from './planSummary'
import { selectRetirementTimelines } from './retirementTimeline'
import { runCombineSimulation } from './useCombineSimulation'

type Mutate = (ws: Workspace) => void

/** bAV Zeitrente (20 years), ETF drawdown to 90, lifelong private pension. */
function workspace(mutate: Mutate = () => {}): Workspace {
  const ws = migrateV1ToV2(
    defaultProfile as unknown as Record<string, unknown>,
    {
      ...defaultAssumptions,
      retirementEndAge: 90,
      inflationRate: 0,
      bav: { ...defaultAssumptions.bav, monthlyGrossConversion: 300, payoutMode: 'zeitrente', zeitrenteYears: 20 },
      insurance: { ...defaultAssumptions.insurance, payoutMode: 'leibrente' },
    } as unknown as Record<string, unknown>,
  )
  for (const key of ['basisrente', 'altersvorsorgedepot', 'riester'] as const) ws.baseline.assumptions[key] = []
  ws.baseline.assumptions.etf[0].monthlyContribution = 200
  ws.baseline.assumptions.insurance[0].monthlyContribution = 200
  mutate(ws)
  return ws
}

function run(ws: Workspace) {
  const bundle = runCombineSimulation(ws, de2026Rules)
  const timelines = selectRetirementTimelines(ws, bundle, de2026Rules)
  if (!timelines) throw new Error('expected a timeline')
  return { bundle, timelines, timeline: timelines.basis, combined: bundle.combinedByScenarioId.basis }
}

const without = (ws: Workspace, keys: Array<'bav' | 'etf' | 'insurance'>): Workspace => {
  const copy = structuredClone(ws)
  for (const key of keys) copy.baseline.assumptions[key] = []
  return copy
}

describe('household income timeline', () => {
  it.each([0, 0.02])('starts at the Mein Plan headline on both money bases (inflation %s)', (inflation) => {
    const ws = workspace((w) => { w.baseline.assumptions.inflationRate = inflation })
    const { bundle, timelines } = run(ws)
    for (const { id } of ws.baseline.assumptions.returnScenarios) {
      const summary = selectPlanSummary(ws, bundle, id)
      const [first] = timelines[id].points
      expect(first.age).toBe(ws.baseline.profile.retirementAge)
      expect(first.netMonthlyReal).toBeCloseTo(summary.netMonthlyTotalReal, 8)
      expect(first.netMonthlyNominal).toBeCloseTo(summary.netMonthlyTotalNominal, 8)
    }
  })

  it('drops each contract at its own end age and covers every year up to 100', () => {
    const ws = workspace()
    const { timeline } = run(ws)
    const { retirementAge } = ws.baseline.profile
    const [bav, etf, insurance] = (['bav', 'etf', 'insurance'] as const)
      .map((key) => ws.baseline.assumptions[key][0].instanceId)
    const payers = (age: number) => [...retirementIncomeAt(timeline, age)!.payingInstanceIds].sort()
    expect(payers(retirementAge + 19)).toEqual([bav, etf, insurance].sort())
    expect(payers(retirementAge + 20)).toEqual([etf, insurance].sort())
    expect(payers(89)).toEqual([etf, insurance].sort())
    expect(payers(90)).toEqual([insurance])
    expect(timeline.horizonAge).toBe(TIMELINE_MIN_HORIZON_AGE)
    expect(timeline.points).toHaveLength(TIMELINE_MIN_HORIZON_AGE - retirementAge + 1)
    expect(retirementIncomeAt(timeline, 101)).toBeUndefined()
    expect(retirementIncomeAt(timeline, retirementAge - 1)).toBeUndefined()
  })

  it('re-taxes the remaining income instead of subtracting the ended row', () => {
    const ws = workspace((w) => { w.baseline.assumptions.etf = [] })
    const { timeline, combined, bundle } = run(ws)
    const [bav] = ws.baseline.assumptions.bav
    const endAge = ws.baseline.profile.retirementAge + 20
    const after = retirementIncomeAt(timeline, endAge)!.netMonthlyReal

    // Independent route: a household that never had the bAV, but whose GRV is
    // already reduced by it. Its headline is what must remain.
    const noBav = without(ws, ['bav'])
    noBav.baseline.assumptions.statutoryPension.manualMonthlyGross = bundle.statutoryPension.grossMonthlyPension
    noBav.baseline.assumptions.statutoryPension.manualMonthlyGrossBasis = 'rentenbeginn'
    noBav.baseline.assumptions.statutoryPension.manualMonthlyGrossClaimAge = ws.baseline.profile.retirementAge
    const reference = runCombineSimulation(noBav, de2026Rules)
    expect(reference.statutoryPension.grossMonthlyPension)
      .toBeCloseTo(bundle.statutoryPension.grossMonthlyPension, 8)
    expect(after).toBeCloseTo(reference.combinedByScenarioId.basis.monthlyNetIncome, 6)

    expect(after).toBeLessThan(combined.monthlyNetIncome)
    expect(after).toBeGreaterThan(0)
    // The bAV gross is taxed at the household margin, so the drop is smaller
    // than the gross that ends.
    expect(combined.monthlyNetIncome - after).toBeLessThan(combined.byInstance[bav.instanceId].monthlyGross)
  })

  it('leaves the statutory pension alone once every contract has ended', () => {
    const ws = workspace((w) => { w.baseline.assumptions.insurance = [] })
    const { timeline, bundle } = run(ws)
    const last = timeline.points.at(-1)!
    expect(last.payingInstanceIds).toEqual([])
    expect(last.contractsNetMonthlyReal).toBeCloseTo(0, 8)
    expect(last.netMonthlyReal).toBeCloseTo(bundle.statutoryPension.netMonthlyPension, 6)
  })

  it('follows the ETF payout schedule year by year', () => {
    const ws = without(workspace(), ['bav', 'insurance'])
    const { timeline, bundle } = run(ws)
    const result = Object.values(bundle.perInstance)[0].find((r) => r.scenarioId === 'basis')!
    if (result.productId !== 'etf') throw new Error('expected the ETF result')
    expect(result.etfPayoutRows.at(-1)!.netMonthlyPayout).toBeLessThan(result.etfPayoutRows[0].netMonthlyPayout)
    for (const row of result.etfPayoutRows) {
      expect(retirementIncomeAt(timeline, row.age)!.contractsNetMonthlyReal).toBeCloseTo(row.netMonthlyPayout, 6)
    }
  })

  it('keeps eroding level contract payouts after retirement, but not the statutory pension', () => {
    const ws = without(workspace((w) => { w.baseline.assumptions.inflationRate = 0.02 }), ['bav', 'etf'])
    const { retirementAge, age } = ws.baseline.profile
    const { timeline } = run(ws)
    const first = timeline.points[0]
    const later = retirementIncomeAt(timeline, retirementAge + 20)!
    expect(first.contractsNetMonthlyReal).toBeGreaterThan(50)
    expect(later.statutoryNetMonthlyReal).toBeCloseTo(first.statutoryNetMonthlyReal, 8)
    expect(later.contractsNetMonthlyReal).toBeCloseTo(first.contractsNetMonthlyReal / 1.02 ** 20, 6)
    expect(later.netMonthlyNominal * realDeflator(0.02, retirementAge + 20 - age)).toBeCloseTo(later.netMonthlyReal, 6)
  })

  it('frees contribution-ceiling headroom for freiwillig insured households', () => {
    // Above the BBG every source shares one capped contribution. When the bAV
    // ends, the private pension must be recharged, not keep its scaled share.
    const ws = workspace((w) => {
      w.baseline.assumptions.etf = []
      w.baseline.assumptions.statutoryPension.retirementHealthStatus = 'freiwillig_gkv'
      w.baseline.assumptions.bav[0].currentValueEUR = 400_000
      w.baseline.assumptions.insurance[0].currentValueEUR = 200_000
    })
    const { timeline, combined } = run(ws)
    const [bav] = ws.baseline.assumptions.bav
    expect(Object.values(combined.monthlyGrossPayouts).reduce((a, b) => a + b, 0)).toBeGreaterThan(5_812.5)
    const after = retirementIncomeAt(timeline, ws.baseline.profile.retirementAge + 20)!.netMonthlyReal
    const naive = combined.monthlyNetIncome - combined.byInstance[bav.instanceId].monthlyNet
    expect(Math.abs(after - naive)).toBeGreaterThan(1)
  })

  it('deducts the PKV cost for life', () => {
    const ws = workspace((w) => {
      w.baseline.profile.publicHealthInsurance = false
      w.baseline.profile.pkvMonthlyPremium = 600
      w.baseline.assumptions.insurance = []
    })
    const { timeline, bundle } = run(ws)
    expect(timeline.points.at(-1)!.netMonthlyReal).toBeCloseTo(bundle.statutoryPension.netMonthlyPension, 6)
  })

  it('ends exactly the contracts the plan rows mark as ended, for every AVD payout mode', () => {
    for (const payoutMode of ['certified_payout_plan', 'lifelong_annuity', 'hybrid_80_annuity'] as const) {
      const ws = migrateV1ToV2(
        defaultProfile as unknown as Record<string, unknown>,
        {
          ...defaultAssumptions,
          altersvorsorgedepot: { ...defaultAssumptions.altersvorsorgedepot, monthlyOwnContribution: 100, payoutMode },
        } as unknown as Record<string, unknown>,
      )
      const { timeline, bundle } = run(ws)
      const id = ws.baseline.assumptions.altersvorsorgedepot[0].instanceId
      const { duration } = selectPlanSummary(ws, bundle, 'basis').rows.find((r) => r.instanceId === id)!
      const paidAges = timeline.points.filter((p) => p.payingInstanceIds.includes(id)).map((p) => p.age)
      expect(paidAges.at(-1)).toBe(duration.kind === 'lifelong' ? timeline.horizonAge : duration.endAge - 1)
    }
  })

  it('finds the first age below a target', () => {
    const { timeline } = run(workspace())
    const { netMonthlyReal } = timeline.points[0]
    const floor = Math.min(...timeline.points.map((p) => p.netMonthlyReal))
    expect(firstAgeBelowTarget(timeline, netMonthlyReal + 1)).toBe(timeline.retirementAge)
    expect(firstAgeBelowTarget(timeline, floor)).toBeNull()
    expect(firstAgeBelowTarget(timeline, retirementIncomeAt(timeline, 89)!.netMonthlyReal - 1)).toBe(90)
  })

  it('gives no timeline while the statutory pension is not payable at the Rentenbeginn', () => {
    const early: Mutate = (w) => { w.baseline.profile.retirementAge = 61 }
    const ws = workspace(early)
    expect(selectRetirementTimelines(ws, runCombineSimulation(ws, de2026Rules), de2026Rules)).toBeUndefined()
    const none = workspace((w) => {
      early(w)
      w.baseline.assumptions.statutoryPension.pensionBaselineType = 'none'
    })
    expect(run(none).timelines).toBeDefined()
  })
})

describe('combine CSV: Haushaltseinkommen nach Alter', () => {
  function csvSection(ws: Workspace, blocked?: { reasonLabels: string[] }): string[][] {
    const { bundle, timelines } = run(ws)
    const csv = buildCombinePortfolioCsv({
      assumptions: ws.baseline.assumptions,
      ...bundle,
      scenarioLabels: Object.fromEntries(ws.baseline.assumptions.returnScenarios.map((s) => [s.id, s.id])),
      rules: de2026Rules,
      profile: ws.baseline.profile,
      inflationRate: ws.baseline.assumptions.inflationRate,
      incomeTimelineByScenarioId: timelines,
      householdTotalBlocked: blocked,
    })
    expect(csv.startsWith('Hinweis\n')).toBe(true)
    return csv.split('Haushaltseinkommen nach Alter\n')[1].split('\n').slice(2).map((line) => line.split(','))
  }

  const withTarget: Mutate = (w) => {
    w.baseline.profile.desiredNetMonthlyPension = 10_000
    w.baseline.assumptions.inflationRate = 0.02
  }

  it('exports one row per scenario and age with the engine values', () => {
    const ws = workspace(withTarget)
    const { timeline, timelines } = run(ws)
    const rows = csvSection(ws)
    expect(rows).toHaveLength(Object.values(timelines).reduce((sum, t) => sum + t.points.length, 0))
    const point = retirementIncomeAt(timeline, 90)!
    expect(rows.find(([scenario, age]) => scenario === 'basis' && age === '90')).toEqual([
      'basis', '90',
      point.netMonthlyNominal.toFixed(2),
      point.netMonthlyReal.toFixed(2),
      point.statutoryNetMonthlyReal.toFixed(2),
      point.contractsNetMonthlyReal.toFixed(2),
      '10000.00',
      (10_000 - point.netMonthlyReal).toFixed(2),
      point.payingInstanceIds.join('; '),
    ])
  })

  it('leaves every computed cell blank while the household total is blocked', () => {
    for (const cells of csvSection(workspace(withTarget), { reasonLabels: ['Alter'] })) {
      expect([...cells.slice(2, 6), cells[7]]).toEqual(['', '', '', '', ''])
    }
  })

  it('leaves target columns blank without a target', () => {
    const [row] = csvSection(workspace((w) => { w.baseline.profile.desiredNetMonthlyPension = undefined }))
    expect(row.slice(6, 8)).toEqual(['', ''])
  })
})
