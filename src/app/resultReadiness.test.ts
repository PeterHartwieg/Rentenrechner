/**
 * Result-readiness policy tests (state contract §3).
 *
 * Semantics pinned here:
 *   - an explicit "weiß ich nicht" on a core input blocks the household total;
 *   - `pensionBaselineType: 'none'` is an answer, not a reason;
 *   - a thrown simulation is an error state, never a plausible zero;
 *   - `canShowHouseholdTotal` is false exactly for `incomplete` and `error`.
 */

import { describe, expect, it } from 'vitest'
import { defaultAssumptions, defaultProfile } from '../data/defaultScenario'
import { de2026Rules } from '../rules/de2026'
import { defaultWorkspace, migrateV1ToV2 } from '../storage'
import type { EtfInstance } from '../domain/instances'
import type { Workspace } from '../domain/workspace'
import { runCombineSimulation, type CombineSimulationBundle } from './useCombineSimulation'
import { householdTotalBlockedLabels, selectResultReadiness } from './resultReadiness'
import { ROUTES } from './useRoute'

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

/** Strip every contract so only the statutory baseline remains. */
function clearContracts(ws: Workspace): void {
  const a = ws.baseline.assumptions
  a.bav = []
  a.etf = []
  a.insurance = []
  a.basisrente = []
  a.altersvorsorgedepot = []
  a.riester = []
}

function bundleFor(ws: Workspace): CombineSimulationBundle {
  return runCombineSimulation(ws, de2026Rules)
}

it('blocks household totals when a Riester partner contract has no partner facts', () => {
  const ws = makeWorkspace()
  ws.baseline.assumptions.riester[0].ownedBy = 'partner'
  const readiness = selectResultReadiness(ws, bundleFor(ws))
  expect(readiness.canShowHouseholdTotal).toBe(false)
  expect(readiness.blocking.some(r => r.code === 'riester-household-incomplete')).toBe(true)
  expect(readiness.blocking.find(r => r.code === 'riester-household-incomplete')?.target.route).toBe(ROUTES.eingabenProdukte)
})

/** One ETF contract with every readiness-relevant input marked as entered. */
function enteredEtfInstance(): EtfInstance {
  return {
    instanceId: 'etf-entered',
    label: 'ETF-Depot',
    status: 'active',
    contractStartYear: new Date().getFullYear(),
    currentValueEUR: 25000,
    historicalCostBasisEUR: 20000,
    historicalVorabpauschaleEUR: 0,
    monthlyContribution: 200,
    annualAssetFee: 0.002,
    equityPartialExemption: defaultAssumptions.etf.equityPartialExemption,
    annualContributionGrowthRate: 0,
    evidenceMap: {},
    // `fees` is the derived fee key stamped by the contract editor.
    inputStatus: {
      currentValueEUR: 'entered',
      monthlyContribution: 'entered',
      fees: 'entered',
    },
  }
}

describe('selectResultReadiness', () => {
  it('reports estimated (not available) for a workspace whose contract costs are model values', () => {
    const ws = makeWorkspace()
    const readiness = selectResultReadiness(ws, bundleFor(ws))
    expect(readiness.status).toBe('estimated')
    expect(readiness.blocking).toHaveLength(0)
    expect(readiness.assumptions.map((r) => r.code)).toContain('assumed-fees')
    expect(readiness.canShowHouseholdTotal).toBe(true)
  })

  it('is available when nothing is assumed and nothing blocks', () => {
    const ws = makeWorkspace()
    clearContracts(ws)
    const readiness = selectResultReadiness(ws, bundleFor(ws))
    expect(readiness.status).toBe('available')
    expect(readiness.reasons).toHaveLength(0)
    expect(readiness.canShowHouseholdTotal).toBe(true)
  })

  it('blocks on an explicitly unknown gross salary', () => {
    // The edit surface lets the user decline the salary; onboarding does not.
    // The declined value still drives future Entgeltpunkte, the payroll pass
    // and the Schicht-1 / Riester caps, so the total must not be presented as
    // complete — same treatment as an unknown PKV premium.
    const ws = makeWorkspace()
    clearContracts(ws)
    ws.baseline.assumptions.inputStatus = { 'profile.grossSalaryYear': 'unknown' }
    const readiness = selectResultReadiness(ws, bundleFor(ws))
    expect(readiness.status).toBe('incomplete')
    expect(readiness.blocking.map((r) => r.code)).toContain('salary-unknown')
    expect(readiness.canShowHouseholdTotal).toBe(false)
    const reason = readiness.blocking.find((r) => r.code === 'salary-unknown')!
    expect(reason.label).toBe('Dein Einkommen ist noch offen.')
    expect(reason.target.route).toEqual(ROUTES.eingaben)
  })

  it('does not block on a salary the user actually entered', () => {
    const ws = makeWorkspace()
    clearContracts(ws)
    ws.baseline.assumptions.inputStatus = { 'profile.grossSalaryYear': 'entered' }
    const readiness = selectResultReadiness(ws, bundleFor(ws))
    expect(readiness.blocking.map((r) => r.code)).not.toContain('salary-unknown')
  })

  it('blocks on an explicitly unknown statutory-pension figure', () => {
    const ws = makeWorkspace()
    ws.baseline.assumptions.inputStatus = {
      'statutoryPension.currentEntgeltpunkte': 'unknown',
    }
    const readiness = selectResultReadiness(ws, bundleFor(ws))
    expect(readiness.status).toBe('incomplete')
    expect(readiness.blocking.map((r) => r.code)).toContain('statutory-pension-unknown')
    expect(readiness.canShowHouseholdTotal).toBe(false)
  })

  it('blocks when the pension step was skipped', () => {
    const ws = makeWorkspace()
    ws.baseline.assumptions.statutoryPension = {
      ...ws.baseline.assumptions.statutoryPension,
      pensionEntryMethod: { kind: 'skipped' },
    }
    const readiness = selectResultReadiness(ws, bundleFor(ws))
    expect(readiness.blocking.map((r) => r.code)).toContain('pension-entry-skipped')
  })

  it('treats pensionBaselineType "none" as an answer, never a reason', () => {
    const ws = makeWorkspace()
    clearContracts(ws)
    ws.baseline.assumptions.statutoryPension = {
      ...ws.baseline.assumptions.statutoryPension,
      pensionBaselineType: 'none',
      // Even an unknown marker on the pension fields must not surface once the
      // user has said there is no mandatory pension at all.
      pensionEntryMethod: { kind: 'skipped' },
    }
    ws.baseline.assumptions.inputStatus = {
      'statutoryPension.currentEntgeltpunkte': 'unknown',
    }
    const readiness = selectResultReadiness(ws, bundleFor(ws))
    expect(readiness.reasons.map((r) => r.code)).not.toContain('statutory-pension-unknown')
    expect(readiness.reasons.map((r) => r.code)).not.toContain('pension-entry-skipped')
    expect(readiness.status).toBe('available')
  })

  it('never reports an assumed payout mode for ETF — the field does not exist there', () => {
    const ws = makeWorkspace()
    clearContracts(ws)
    ws.baseline.assumptions.etf.push(enteredEtfInstance())
    ws.baseline.assumptions.statutoryPension = {
      ...ws.baseline.assumptions.statutoryPension,
      pensionBaselineType: 'none',
      pensionEntryMethod: { kind: 'skipped' },
    }
    const readiness = selectResultReadiness(ws, bundleFor(ws))
    // An assumption reason must name a field the user could actually enter;
    // ETF has no payout-mode input, so the reason must not appear. The shared
    // Entnahmeende stays — the user really can edit it in the editor.
    expect(readiness.reasons.map((r) => r.code)).not.toContain('assumed-payout-mode')
    expect(readiness.assumptions.map((r) => r.code)).toEqual(['shared-drawdown-horizon'])
    // `estimated`, not `available`: the Entnahmeende is still an assumption.
    // A fully entered ETF plan must stop failing readiness over a field it
    // does not have — it does not become assumption-free altogether.
    expect(readiness.status).toBe('estimated')
  })

  it('still reports an assumed payout mode for a contract that has the field', () => {
    const ws = makeWorkspace()
    const inst = ws.baseline.assumptions.bav[0]
    inst.inputStatus = { ...inst.inputStatus, payoutMode: 'assumed' }
    const readiness = selectResultReadiness(ws, bundleFor(ws))
    expect(readiness.assumptions.map((r) => r.code)).toContain('assumed-payout-mode')
    expect(readiness.status).toBe('estimated')
  })

  it('blocks on an unknown contract value and links to that contract editor', () => {
    const ws = makeWorkspace()
    const inst = ws.baseline.assumptions.bav[0]
    inst.inputStatus = { currentValueEUR: 'unknown' }
    const readiness = selectResultReadiness(ws, bundleFor(ws))
    const reason = readiness.blocking.find((r) => r.code === 'instance-capital-unknown')
    expect(reason).toBeDefined()
    expect(reason?.instanceId).toBe(inst.instanceId)
    expect(reason?.target.route).toEqual({
      kind: 'vertrag-bearbeiten',
      instanceId: inst.instanceId,
    })
    expect(readiness.canShowHouseholdTotal).toBe(false)
  })

  it('links an unknown contribution to the contract editor as well', () => {
    const ws = makeWorkspace()
    const inst = ws.baseline.assumptions.bav[0]
    inst.inputStatus = { monthlyGrossConversion: 'unknown' }
    const reason = selectResultReadiness(ws, bundleFor(ws)).blocking.find(
      (r) => r.code === 'instance-contribution-unknown',
    )
    expect(reason?.target.route).toEqual({
      kind: 'vertrag-bearbeiten',
      instanceId: inst.instanceId,
    })
  })

  it('blocks on an unknown PKV premium only for privately insured users', () => {
    const ws = makeWorkspace()
    ws.baseline.assumptions.inputStatus = { 'profile.pkvMonthlyPremium': 'unknown' }
    expect(
      selectResultReadiness(ws, bundleFor(ws)).reasons.map((r) => r.code),
    ).not.toContain('pkv-premium-unknown')

    ws.baseline.profile = { ...ws.baseline.profile, publicHealthInsurance: false }
    expect(
      selectResultReadiness(ws, bundleFor(ws)).blocking.map((r) => r.code),
    ).toContain('pkv-premium-unknown')
  })

  it('marks untouched PKV premiums as an assumption instead of a complete result', () => {
    const ws = makeWorkspace()
    clearContracts(ws)
    ws.baseline.profile.publicHealthInsurance = false
    const readiness = selectResultReadiness(ws, bundleFor(ws))
    expect(readiness.status).toBe('estimated')
    expect(readiness.assumptions.map((r) => r.code)).toContain('pkv-retirement-premium-assumed')
  })

  it('returns error — never a zero total — when the simulation threw', () => {
    const ws = makeWorkspace()
    const readiness = selectResultReadiness(ws, null, new Error('boom'))
    expect(readiness.status).toBe('error')
    expect(readiness.blocking.map((r) => r.code)).toContain('simulation-error')
    expect(readiness.canShowHouseholdTotal).toBe(false)
  })

  it('allows entered PKV premiums to be available', () => {
    const ws = makeWorkspace()
    clearContracts(ws)
    ws.baseline.profile.publicHealthInsurance = false
    ws.baseline.profile.pkvMonthlyPremium = 450
    ws.baseline.profile.pPVMonthlyPremium = 120
    ws.baseline.assumptions.inputStatus = {
      'profile.pkvMonthlyPremium': 'entered', 'profile.pPVMonthlyPremium': 'entered',
    }
    const readiness = selectResultReadiness(ws, bundleFor(ws))
    expect(readiness.status).toBe('available')
    expect(readiness.assumptions.map((r) => r.code)).not.toContain('pkv-retirement-premium-assumed')
  })

  it('returns error when the headline is non-finite', () => {
    const ws = makeWorkspace()
    const bundle = bundleFor(ws)
    bundle.combinedByScenarioId.basis.monthlyNetIncome = Number.NaN
    expect(selectResultReadiness(ws, bundle).status).toBe('error')
  })

  it('surfaces the shared drawdown horizon as an assumption, not a blocker', () => {
    const ws = makeWorkspace()
    const readiness = selectResultReadiness(ws, bundleFor(ws))
    const shared = readiness.assumptions.find((r) => r.code === 'shared-drawdown-horizon')
    expect(shared).toBeDefined()
    expect(shared?.label).toContain(String(ws.baseline.assumptions.retirementEndAge))
  })

  it('householdTotalBlockedLabels lists blocking labels only when the total is suppressed', () => {
    const ws = makeWorkspace()
    expect(householdTotalBlockedLabels(selectResultReadiness(ws, bundleFor(ws)))).toEqual([])
    const blocked = selectResultReadiness(ws, null, new Error('boom'))
    expect(householdTotalBlockedLabels(blocked)).toHaveLength(1)
  })
})

describe('selectResultReadiness — transfer shortfall (audit C1)', () => {
  it('discloses a transfer that exceeds the source balance as an assumption', () => {
    const ws = makeWorkspace()
    clearContracts(ws)
    const template = makeWorkspace().baseline.assumptions.bav[0]
    const event = {
      type: 'certified' as const,
      year: de2026Rules.year,
      sourceInstanceId: 'bav-src',
      targetInstanceId: 'bav-tgt',
      amountEUR: 10_000,
    }
    ws.baseline.assumptions.bav = [
      { ...template, instanceId: 'bav-src', label: 'Alte bAV', status: 'paid_up', currentValueEUR: 1_000, transferEvents: [event] },
      { ...template, instanceId: 'bav-tgt', label: 'Neue bAV', status: 'paid_up', currentValueEUR: 0, transferEvents: [event] },
    ]
    const readiness = selectResultReadiness(ws, bundleFor(ws))
    const reasons = readiness.reasons.filter((r) => r.code === 'transfer-shortfall')
    expect(reasons).toHaveLength(1)
    expect(reasons[0].severity).toBe('assumption')
    expect(reasons[0].instanceId).toBe('bav-src')
    expect(reasons[0].label).toContain('Alte bAV')
    expect(reasons[0].target.route).toEqual(ROUTES.vertragBearbeiten('bav-src'))
  })

  it('stays silent when the source covers the transfer', () => {
    const ws = makeWorkspace()
    clearContracts(ws)
    const template = makeWorkspace().baseline.assumptions.bav[0]
    const event = {
      type: 'certified' as const,
      year: de2026Rules.year,
      sourceInstanceId: 'bav-src',
      targetInstanceId: 'bav-tgt',
      amountEUR: 500,
    }
    ws.baseline.assumptions.bav = [
      { ...template, instanceId: 'bav-src', status: 'paid_up', currentValueEUR: 1_000, transferEvents: [event] },
      { ...template, instanceId: 'bav-tgt', status: 'paid_up', currentValueEUR: 0, transferEvents: [event] },
    ]
    const readiness = selectResultReadiness(ws, bundleFor(ws))
    expect(readiness.reasons.some((r) => r.code === 'transfer-shortfall')).toBe(false)
  })
})

describe('#494 age-specific GRV statement (Sol-r4-2)', () => {
  it('blocks the household total when the statement cannot be converted to the selected Rentenbeginn', () => {
    const ws: Workspace = JSON.parse(JSON.stringify(defaultWorkspace))
    ws.baseline.profile = { ...ws.baseline.profile, age: 40, retirementAge: 67 }
    ws.baseline.assumptions.statutoryPension = {
      ...ws.baseline.assumptions.statutoryPension,
      pensionBaselineType: 'grv',
      manualMonthlyGross: 1600,
      manualMonthlyGrossBasis: 'rentenbeginn',
      manualMonthlyGrossClaimAge: 65,
    }
    const readiness = selectResultReadiness(ws, runCombineSimulation(ws, de2026Rules))
    expect(readiness.canShowHouseholdTotal).toBe(false)
    expect(readiness.blocking.map((r) => r.code)).toContain('statutory-pension-statement-age')

    // At the statement's own claiming age the total is shown.
    ws.baseline.profile = { ...ws.baseline.profile, retirementAge: 65 }
    const ok = selectResultReadiness(ws, runCombineSimulation(ws, de2026Rules))
    expect(ok.blocking.map((r) => r.code)).not.toContain('statutory-pension-statement-age')
  })
})
