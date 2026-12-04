/**
 * Plan-summary selector tests (state contract §4).
 *
 * Semantics pinned here:
 *   - the total is the engine's aggregate, never a re-sum of product headlines;
 *   - one money basis drives the total, every row and the Wunschrente target:
 *     the statutory pension is already in today's euros (today's Rentenwert)
 *     and is never deflated; contract payouts are nominal and deflated once
 *     (#495);
 *   - payout duration comes from the real payout mode, including the shared
 *     drawdown horizon and its `sharedWith` list;
 *   - the gap is emitted only against an explicit target and a showable total.
 */

import { describe, expect, it } from 'vitest'
import { defaultAssumptions, defaultProfile } from '../data/defaultScenario'
import { de2026Rules } from '../rules/de2026'
import { migrateV1ToV2 } from '../storage'
import type { Workspace } from '../domain/workspace'
import { runCombineSimulation } from './useCombineSimulation'
import {
  durationOfInstance,
  householdMonthlyReal,
  realDeflator,
  rebasePlanSummary,
  selectPlanSummary,
} from './planSummary'
import type { AnyWorkspaceInstance } from './resultReadiness'

function makeWorkspace(): Workspace {
  const v1 = {
    ...defaultAssumptions,
    bav: { ...defaultAssumptions.bav, monthlyGrossConversion: 200 },
  }
  return migrateV1ToV2(
    defaultProfile as unknown as Record<string, unknown>,
    v1 as unknown as Record<string, unknown>,
  )
}

function instance(overrides: Partial<AnyWorkspaceInstance>): AnyWorkspaceInstance {
  return {
    instanceId: 'x-1',
    label: 'X',
    status: 'active',
    contractStartYear: 2020,
    evidenceMap: {},
    ...overrides,
  }
}

describe('realDeflator', () => {
  it('discounts by the inflation rate over the remaining years', () => {
    expect(realDeflator(0.02, 10)).toBeCloseTo(1.02 ** -10, 12)
  })

  it('is 1 at retirement and for a user past retirement age', () => {
    expect(realDeflator(0.02, 0)).toBe(1)
    expect(realDeflator(0.02, -3)).toBe(1)
  })

  it('covers the validated inflation range like the product real balances', () => {
    // Same function as `accumulation.realBalance`: deflation is honoured
    // within the validated range, values outside it are clamped.
    expect(realDeflator(-0.05, 10)).toBeCloseTo(0.95 ** -10, 12)
    expect(realDeflator(-0.5, 10)).toBeCloseTo(0.9 ** -10, 12)
    expect(realDeflator(0.5, 10)).toBeCloseTo(1.2 ** -10, 12)
    expect(realDeflator(Number.NaN, 10)).toBe(1)
  })
})

describe('durationOfInstance', () => {
  it('Basisrente is lifelong regardless of the stored mode', () => {
    expect(durationOfInstance('basisrente', instance({}), 67, 90)).toEqual({ kind: 'lifelong' })
  })

  it('bAV / private insurance follow their payout mode', () => {
    expect(durationOfInstance('bav', instance({ payoutMode: 'leibrente' }), 67, 90)).toEqual({
      kind: 'lifelong',
    })
    expect(
      durationOfInstance(
        'versicherung',
        instance({ payoutMode: 'zeitrente', zeitrenteYears: 15 }),
        67,
        90,
      ),
    ).toEqual({ kind: 'fixed-term', endAge: 82, years: 15 })
    expect(
      durationOfInstance('bav', instance({ payoutMode: 'kapitalverzehr' }), 67, 90),
    ).toEqual({ kind: 'drawdown-shared-horizon', endAge: 90, sharedWith: [] })
  })

  it('ETF always uses the shared drawdown horizon', () => {
    expect(durationOfInstance('etf', instance({}), 67, 88)).toEqual({
      kind: 'drawdown-shared-horizon',
      endAge: 88,
      sharedWith: [],
    })
  })

  it('AVD payout plan never ends before the statutory minimum end age', () => {
    const min = de2026Rules.altersvorsorgedepot.payoutPlanMinEndAge
    expect(
      durationOfInstance(
        'altersvorsorgedepot',
        instance({ payoutMode: 'certified_payout_plan', payoutPlanEndAge: 80 }),
        67,
        90,
      ),
    ).toEqual({ kind: 'avd-plan', endAge: min })
    expect(
      durationOfInstance(
        'altersvorsorgedepot',
        instance({ payoutMode: 'certified_payout_plan', payoutPlanEndAge: 92 }),
        67,
        90,
      ),
    ).toEqual({ kind: 'avd-plan', endAge: 92 })
    expect(
      durationOfInstance(
        'altersvorsorgedepot',
        instance({ payoutMode: 'lifelong_annuity' }),
        67,
        90,
      ),
    ).toEqual({ kind: 'lifelong' })
  })

  it('AVD hybrid_80_annuity is a finite plan, never "Lebenslang" (gh#63)', () => {
    // The mode is no longer selectable, but legacy workspaces carry it. The
    // engine drains the pot over `payoutPlanEndAge`; reporting it as lifelong
    // would promise an income the model stops paying.
    expect(
      durationOfInstance(
        'altersvorsorgedepot',
        instance({ payoutMode: 'hybrid_80_annuity', payoutPlanEndAge: 85 }),
        67,
        90,
      ),
    ).toEqual({ kind: 'avd-plan', endAge: 85 })
    expect(
      durationOfInstance(
        'altersvorsorgedepot',
        instance({ payoutMode: 'hybrid_80_annuity', payoutPlanEndAge: 92 }),
        67,
        90,
      ),
    ).not.toEqual({ kind: 'lifelong' })
  })
})

describe('selectPlanSummary', () => {
  it('takes the total from the engine aggregate and the rows from byInstance', () => {
    const ws = makeWorkspace()
    const bundle = runCombineSimulation(ws, de2026Rules)
    const summary = selectPlanSummary(ws, bundle, 'basis')
    const combined = bundle.combinedByScenarioId.basis

    expect(summary.netMonthlyTotalNominal).toBe(combined.monthlyNetIncome)
    const statutoryRow = summary.rows.find((r) => r.key === 'statutory')
    expect(statutoryRow?.netMonthlyNominal).toBe(combined.statutoryPensionMonthlyNet)
    expect(statutoryRow?.duration).toEqual({ kind: 'lifelong' })

    const bavId = ws.baseline.assumptions.bav[0].instanceId
    const bavRow = summary.rows.find((r) => r.instanceId === bavId)
    expect(bavRow?.netMonthlyNominal).toBe(combined.byInstance[bavId].monthlyNet)

    // Rows reconcile with the aggregate (the engine's own <1 ct invariant).
    const rowSum = summary.rows.reduce((s, r) => s + r.netMonthlyNominal, 0)
    expect(rowSum).toBeCloseTo(summary.netMonthlyTotalNominal, 2)
  })

  it('with inflation off, nominal and real coincide and the total is the engine aggregate', () => {
    const ws = makeWorkspace()
    ws.baseline.assumptions.inflationRate = 0
    const bundle = runCombineSimulation(ws, de2026Rules)
    const summary = selectPlanSummary(ws, bundle, 'basis')
    const combined = bundle.combinedByScenarioId.basis
    expect(summary.deflator).toBe(1)
    expect(summary.netMonthlyTotalReal).toBe(summary.netMonthlyTotalNominal)
    expect(summary.netMonthlyTotalNominal).toBeCloseTo(combined.monthlyNetIncome, 9)
    // The split names which part is in today's euros, so the UI can label it.
    expect(summary.householdSplit?.todayMonthly).toBeCloseTo(
      combined.statutoryPensionMonthlyNet - combined.pkvRetirementMonthlyCost,
      9,
    )
    expect(summary.rows.find((r) => r.key === 'statutory')?.amountBasis).toBe('today')
    for (const row of summary.rows.filter((r) => r.key !== 'statutory')) {
      expect(row.amountBasis).toBe('retirement-year')
    }
  })

  it('applies one deflator consistently to the total and every row', () => {
    const ws = makeWorkspace()
    const bundle = runCombineSimulation(ws, de2026Rules)
    const summary = selectPlanSummary(ws, bundle, 'basis')
    const expected = realDeflator(
      ws.baseline.assumptions.inflationRate,
      ws.baseline.profile.retirementAge - ws.baseline.profile.age,
    )
    expect(summary.deflator).toBeCloseTo(expected, 12)
    for (const row of summary.rows) {
      expect(row.netMonthlyReal).toBeCloseTo(row.netMonthlyNominal * summary.deflator, 9)
    }
  })


  it('labels the shared drawdown horizon with the other affected contracts', () => {
    const ws = makeWorkspace()
    const bundle = runCombineSimulation(ws, de2026Rules)
    const summary = selectPlanSummary(ws, bundle, 'basis')
    const etfId = ws.baseline.assumptions.etf[0].instanceId
    const etfRow = summary.rows.find((r) => r.instanceId === etfId)
    expect(etfRow?.duration.kind).toBe('drawdown-shared-horizon')
    if (etfRow?.duration.kind === 'drawdown-shared-horizon') {
      expect(etfRow.duration.endAge).toBe(ws.baseline.assumptions.retirementEndAge)
      expect(etfRow.duration.sharedWith).not.toContain(etfId)
    }
  })

  it('carries the worst input status of a row', () => {
    const ws = makeWorkspace()
    const inst = ws.baseline.assumptions.etf[0]
    inst.inputStatus = { currentValueEUR: 'document', monthlyContribution: 'assumed' }
    const bundle = runCombineSimulation(ws, de2026Rules)
    const summary = selectPlanSummary(ws, bundle, 'basis')
    expect(summary.rows.find((r) => r.instanceId === inst.instanceId)?.status).toBe('assumed')

    inst.inputStatus = { currentValueEUR: 'document', monthlyContribution: 'unknown' }
    const summary2 = selectPlanSummary(ws, runCombineSimulation(ws, de2026Rules), 'basis')
    expect(summary2.rows.find((r) => r.instanceId === inst.instanceId)?.status).toBe('unknown')
  })

  it('carries each contract\'s own contribution field, status and product label', () => {
    const ws = makeWorkspace()
    const etf = ws.baseline.assumptions.etf[0]
    etf.monthlyContribution = 250
    etf.inputStatus = { currentValueEUR: 'entered', monthlyContribution: 'document' }
    const bav = ws.baseline.assumptions.bav[0]
    bav.monthlyGrossConversion = 200
    const summary = selectPlanSummary(ws, runCombineSimulation(ws, de2026Rules), 'basis')

    const etfRow = summary.rows.find((r) => r.instanceId === etf.instanceId)
    expect(etfRow?.contributionMonthly).toBe(250)
    expect(etfRow?.contributionStatus).toBe('document')
    expect(etfRow?.contributionLabel).toBe('Sparrate')
    expect(etfRow?.provenanceLabel).toBe('Von dir angegeben') // worst status wins

    // Product-specific field and wording, not a generic "Beitrag".
    const bavRow = summary.rows.find((r) => r.instanceId === bav.instanceId)
    expect(bavRow?.contributionMonthly).toBe(200)
    expect(bavRow?.contributionLabel).toBe('Bruttobeitrag')
  })

  it('reports no contribution for a beitragsfreier Vertrag or the statutory row', () => {
    const ws = makeWorkspace()
    const etf = ws.baseline.assumptions.etf[0]
    etf.status = 'paid_up'
    const summary = selectPlanSummary(ws, runCombineSimulation(ws, de2026Rules), 'basis')

    const etfRow = summary.rows.find((r) => r.instanceId === etf.instanceId)
    expect(etfRow?.contributionMonthly).toBeNull()
    expect(etfRow?.contributionStatus).toBeNull()

    const statutory = summary.rows.find((r) => r.key === 'statutory')
    expect(statutory?.contributionMonthly).toBeNull()
    expect(statutory?.contributionStatus).toBeNull()
    expect(statutory?.contributionLabel).toBe('')
  })

  it('derives the statutory provenance line from how the pension was entered', () => {
    const ws = makeWorkspace()
    const sp = ws.baseline.assumptions.statutoryPension
    const provenance = (): string | undefined =>
      selectPlanSummary(ws, runCombineSimulation(ws, de2026Rules), 'basis').rows.find(
        (r) => r.key === 'statutory',
      )?.provenanceLabel

    sp.pensionEntryMethod = { kind: 'career', careerStartAge: 22, pauseYears: 0 }
    expect(provenance()).toBe('Grob aus Berufsstart geschätzt')
    sp.pensionEntryMethod = { kind: 'document', monthlyGrossEUR: 1400 }
    expect(provenance()).toBe('lt. Renteninformation')
    sp.pensionEntryMethod = { kind: 'years', contributionYears: 30 }
    expect(provenance()).toBe('Beitragsjahre angegeben')
    sp.pensionEntryMethod = { kind: 'points', entgeltpunkte: 30 }
    expect(provenance()).toBe('Entgeltpunkte angegeben')
    sp.pensionEntryMethod = { kind: 'projected-gross', monthlyGrossEUR: 1400 }
    expect(provenance()).toBe('Prognose angegeben')
    sp.pensionEntryMethod = { kind: 'skipped' }
    expect(provenance()).toBe('Noch offen')
  })

  it('states a contract row\'s provenance in plain German, worst status first', () => {
    const ws = makeWorkspace()
    const etf = ws.baseline.assumptions.etf[0]
    const label = (): string | undefined =>
      selectPlanSummary(ws, runCombineSimulation(ws, de2026Rules), 'basis').rows.find(
        (r) => r.instanceId === etf.instanceId,
      )?.provenanceLabel

    etf.inputStatus = { currentValueEUR: 'document', monthlyContribution: 'document' }
    expect(label()).toBe('lt. Beleg')
    etf.inputStatus = { currentValueEUR: 'document', monthlyContribution: 'assumed' }
    expect(label()).toBe('Angenommen')
    etf.inputStatus = { currentValueEUR: 'unknown', monthlyContribution: 'entered' }
    expect(label()).toBe('Unbekannt')
  })

  it('routes contract rows to the editor and the statutory row to /eingaben', () => {
    const ws = makeWorkspace()
    const bundle = runCombineSimulation(ws, de2026Rules)
    const summary = selectPlanSummary(ws, bundle, 'basis')

    // The row's accessible name says "bearbeiten", so it must open the editor,
    // not the read-only detail view.
    const etfId = ws.baseline.assumptions.etf[0].instanceId
    expect(summary.rows.find((r) => r.instanceId === etfId)?.target).toEqual({
      kind: 'vertrag-bearbeiten',
      instanceId: etfId,
    })
    for (const row of summary.rows.filter((r) => r.instanceId)) {
      expect(row.target).toEqual({ kind: 'vertrag-bearbeiten', instanceId: row.instanceId })
    }
    // The statutory baseline has no contract editor — it stays on /eingaben.
    expect(summary.rows.find((r) => r.key === 'statutory')?.target).toEqual({ kind: 'eingaben' })
  })

  it('emits the Wunschrente gap only for an explicit target and a showable total', () => {
    const ws = makeWorkspace()
    const bundle = runCombineSimulation(ws, de2026Rules)
    expect(selectPlanSummary(ws, bundle, 'basis').gap).toBeUndefined()

    ws.baseline.profile = { ...ws.baseline.profile, desiredNetMonthlyPension: 2500 }
    const withTarget = selectPlanSummary(ws, runCombineSimulation(ws, de2026Rules), 'basis')
    expect(withTarget.gap?.targetMonthly).toBe(2500)
    // Real gap compares like with like: today's euros on both sides.
    expect(withTarget.gap?.gapReal).toBeCloseTo(2500 - withTarget.netMonthlyTotalReal, 6)

    // A blocked total suppresses the gap rather than comparing against a
    // number the user is not allowed to see.
    ws.baseline.assumptions.inputStatus = {
      'statutoryPension.currentEntgeltpunkte': 'unknown',
    }
    const blocked = selectPlanSummary(ws, runCombineSimulation(ws, de2026Rules), 'basis')
    expect(blocked.readiness.canShowHouseholdTotal).toBe(false)
    expect(blocked.gap).toBeUndefined()
  })

  it('returns zeroed figures for an unknown scenario id instead of another scenario', () => {
    const ws = makeWorkspace()
    const bundle = runCombineSimulation(ws, de2026Rules)
    const summary = selectPlanSummary(ws, bundle, 'gibt-es-nicht')
    expect(summary.netMonthlyTotalNominal).toBe(0)
    expect(summary.rows.every((r) => r.netMonthlyNominal === 0)).toBe(true)
  })
})


describe('selectPlanSummary — Rentenbeginn before the earliest GRV claiming age (QA-08)', () => {
  function workspaceRetiringAt(retirementAge: number): Workspace {
    const ws = makeWorkspace()
    ws.baseline.profile = { ...ws.baseline.profile, age: 45, grossSalaryYear: 50_000, retirementAge }
    return ws
  }

  it.each([61, 46])('flags the statutory row as not payable at %i instead of a lifelong 0', (retirementAge) => {
    const ws = workspaceRetiringAt(retirementAge)
    const bundle = runCombineSimulation(ws, de2026Rules)
    // Engine truth: no GRV before 63 (§236 SGB VI), the number itself stays 0.
    expect(bundle.statutoryPension.grvClaim?.claimable).toBe(false)
    const statutoryRow = selectPlanSummary(ws, bundle, 'basis').rows.find((r) => r.key === 'statutory')
    expect(statutoryRow?.netMonthlyReal).toBe(0)
    expect(statutoryRow?.notPayableAtRetirement).toEqual({
      earliestClaimAgeYears: 63,
      regelaltersgrenzeMonths: bundle.statutoryPension.grvClaim?.regelaltersgrenzeMonths,
    })
  })

  it('leaves a claimable statutory pension unflagged (63 with Abschlag, 67)', () => {
    for (const retirementAge of [63, 67]) {
      const ws = workspaceRetiringAt(retirementAge)
      const bundle = runCombineSimulation(ws, de2026Rules)
      const statutoryRow = selectPlanSummary(ws, bundle, 'basis').rows.find((r) => r.key === 'statutory')
      expect(statutoryRow?.notPayableAtRetirement).toBeUndefined()
      expect(statutoryRow?.netMonthlyReal).toBeGreaterThan(0)
    }
  })
})

describe('plan monthly saving cost', () => {
  it('uses net funding cost for bAV and excludes unsigned and paid-up direct savings', () => {
    const ws = makeWorkspace()
    const a = ws.baseline.assumptions
    a.basisrente = []; a.altersvorsorgedepot = []; a.riester = []
    a.insurance = []
    a.etf[0].monthlyContribution = 270
    a.etf.push({ ...a.etf[0], instanceId: 'unsigned', status: 'offered', monthlyContribution: 500 })
    a.etf.push({ ...a.etf[0], instanceId: 'paid-up', status: 'paid_up', monthlyContribution: 900 })
    const bundle = runCombineSimulation(ws, de2026Rules)
    const cost = selectPlanSummary(ws, bundle, 'basis').monthlyNetSavingCost
    expect(cost).toBeCloseTo(270 + bundle.portfolioFunding.headroom!.bav.monthlyNetCost, 8)
    expect(cost).toBeLessThan(270 + a.bav[0].monthlyGrossConversion)
  })
})

describe('selectPlanSummary — money basis with inflation on (#495)', () => {
  function inflatedWorkspace(): Workspace {
    const ws = makeWorkspace()
    ws.baseline.assumptions.inflationRate = 0.02
    return ws
  }

  it('does not deflate the statutory pension twice', () => {
    const ws = inflatedWorkspace()
    const bundle = runCombineSimulation(ws, de2026Rules)
    const summary = selectPlanSummary(ws, bundle, 'basis')
    const combined = bundle.combinedByScenarioId.basis
    const years = ws.baseline.profile.retirementAge - ws.baseline.profile.age
    expect(years).toBeGreaterThan(0)
    expect(summary.deflator).toBeLessThan(1)

    // The engine values the pension at today's Rentenwert (growth default 0),
    // so its figure is already in today's euros.
    expect(ws.baseline.assumptions.statutoryPension.rentenwertGrowthRate ?? 0).toBe(0)
    const grv = bundle.statutoryPension
    expect(grv.grossMonthlyPension).toBeCloseTo(
      grv.projectedEntgeltpunkte * de2026Rules.socialSecurity.aktuellerRentenwert
        * (grv.grvClaim?.zugangsfaktor ?? 1),
      6,
    )

    const statutory = summary.rows.find((r) => r.key === 'statutory')!
    expect(statutory.netMonthlyReal).toBeCloseTo(combined.statutoryPensionMonthlyNet, 9)
    expect(statutory.netMonthlyReal).not.toBeCloseTo(
      combined.statutoryPensionMonthlyNet * summary.deflator,
      0,
    )
    // The nominal view re-inflates it once.
    expect(statutory.netMonthlyNominal).toBeCloseTo(
      combined.statutoryPensionMonthlyNet / summary.deflator,
      9,
    )
  })

  it('deflates contract payouts once and builds the total from the same parts', () => {
    const ws = inflatedWorkspace()
    const bundle = runCombineSimulation(ws, de2026Rules)
    const summary = selectPlanSummary(ws, bundle, 'basis')
    const combined = bundle.combinedByScenarioId.basis
    const contracts = summary.rows.filter((r) => r.key !== 'statutory')
    expect(contracts.length).toBeGreaterThan(0)
    for (const row of contracts) {
      expect(row.netMonthlyNominal).toBeCloseTo(combined.byInstance[row.instanceId!].monthlyNet, 9)
      expect(row.netMonthlyReal).toBeCloseTo(row.netMonthlyNominal * summary.deflator, 9)
    }
    // Rows reconcile with the total on both bases.
    const realSum = summary.rows.reduce((s, r) => s + r.netMonthlyReal, 0)
    const nominalSum = summary.rows.reduce((s, r) => s + r.netMonthlyNominal, 0)
    expect(realSum - combined.pkvRetirementMonthlyCost).toBeCloseTo(summary.netMonthlyTotalReal, 2)
    expect(nominalSum - combined.pkvRetirementMonthlyCost / summary.deflator)
      .toBeCloseTo(summary.netMonthlyTotalNominal, 2)
    // One helper for every plan-level figure (recommender, target solver).
    expect(householdMonthlyReal(combined, summary.deflator)).toBeCloseTo(summary.netMonthlyTotalReal, 9)
    // Not the old mixed figure: engine aggregate × deflator.
    expect(summary.netMonthlyTotalReal).toBeGreaterThan(combined.monthlyNetIncome * summary.deflator + 1)
  })

  it('compares the Wunschrente on the same basis as the total', () => {
    const ws = inflatedWorkspace()
    ws.baseline.profile.desiredNetMonthlyPension = 4000
    const bundle = runCombineSimulation(ws, de2026Rules)
    const summary = selectPlanSummary(ws, bundle, 'basis')
    expect(summary.gap).toBeDefined()
    const gap = summary.gap!
    expect(gap.gapReal).toBeCloseTo(4000 - summary.netMonthlyTotalReal, 9)
    expect(gap.gapNominal).toBeCloseTo(4000 / summary.deflator - summary.netMonthlyTotalNominal, 9)
    // Same gap, two units: converting one into the other is a single deflation.
    expect(gap.gapNominal * summary.deflator).toBeCloseTo(gap.gapReal, 6)
  })

  it('re-bases a summary without moving the statutory pension in today\'s euros', () => {
    const ws = inflatedWorkspace()
    const summary = selectPlanSummary(ws, runCombineSimulation(ws, de2026Rules), 'basis')
    const rebased = rebasePlanSummary(summary, summary.deflator)
    expect(rebased.netMonthlyTotalReal).toBeCloseTo(summary.netMonthlyTotalReal, 9)
    expect(rebased.netMonthlyTotalNominal).toBeCloseTo(summary.netMonthlyTotalNominal, 9)

    const other = rebasePlanSummary(summary, 0.5)
    const statutory = (s: typeof summary) => s.rows.find((r) => r.key === 'statutory')!
    expect(statutory(other).netMonthlyReal).toBeCloseTo(statutory(summary).netMonthlyReal, 9)
    expect(statutory(other).netMonthlyNominal).toBeCloseTo(statutory(summary).netMonthlyReal / 0.5, 9)
    const contract = summary.rows.find((r) => r.key !== 'statutory')!
    const contractOther = other.rows.find((r) => r.key === contract.key)!
    expect(contractOther.netMonthlyNominal).toBeCloseTo(contract.netMonthlyNominal, 9)
    expect(contractOther.netMonthlyReal).toBeCloseTo(contract.netMonthlyNominal * 0.5, 9)
  })
})
