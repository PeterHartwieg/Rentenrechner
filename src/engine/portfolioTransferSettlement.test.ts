/**
 * Transfer settlement regression tests (audit 2026-11-29, Codex C1 / #484).
 *
 * Invariant: a transfer event moves at most the capital its source holds at
 * the event's year start in the same scenario. Source debit and target credit
 * use one settled gross, so no transfer can increase household capital.
 */

import { describe, expect, it } from 'vitest'
import { de2026Rules } from '../rules/de2026'
import { defaultAssumptions, defaultProfile } from '../data/defaultScenario'
import { migrateV1ToV2 } from '../storage'
import { validateWorkspace } from '../utils/scenarioSchema'
import { simulatePortfolio } from './portfolioAdapter'
import { settleTransferEvents } from './portfolioTransfer'
import type { BavInstance, EtfInstance, InsuranceInstance, RiesterInstance, TransferEvent } from '../domain/instances'
import type { Workspace } from '../domain/workspace'
import type { ProductResult } from '../domain'

const YEAR = de2026Rules.year

function baseWorkspace(): Workspace {
  return migrateV1ToV2(
    defaultProfile as unknown as Record<string, unknown>,
    defaultAssumptions as unknown as Record<string, unknown>,
  )
}

function paidUpBav(ws: Workspace, instanceId: string, currentValueEUR: number, transferEvents: TransferEvent[]): BavInstance {
  return {
    ...ws.baseline.assumptions.bav[0],
    instanceId,
    label: instanceId,
    status: 'paid_up',
    currentValueEUR,
    transferEvents,
  }
}

function withBav(
  ws: Workspace,
  bav: BavInstance[],
  profilePatch: Partial<Workspace['baseline']['profile']> = {},
  returnScenarios = ws.baseline.assumptions.returnScenarios,
): Workspace {
  return {
    ...ws,
    baseline: {
      ...ws.baseline,
      profile: { ...ws.baseline.profile, ...profilePatch },
      assumptions: { ...ws.baseline.assumptions, bav, etf: [], insurance: [], returnScenarios },
    },
  }
}

function capitalByScenario(perInstance: Record<string, ProductResult[]>, ids: string[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const id of ids) {
    for (const r of perInstance[id] ?? []) out[r.scenarioId] = (out[r.scenarioId] ?? 0) + r.capitalAtRetirement
  }
  return out
}

describe('transfer settlement — certified bAV over-request (audit C1 reproduction)', () => {
  const ws0 = baseWorkspace()
  const event: TransferEvent = {
    type: 'certified', year: YEAR, sourceInstanceId: 'bav-src', targetInstanceId: 'bav-tgt', amountEUR: 10_000,
  }
  const ws = withBav(ws0, [
    paidUpBav(ws0, 'bav-src', 1_000, [event]),
    paidUpBav(ws0, 'bav-tgt', 0, [event]),
  ], { age: 66, retirementAge: 67 })
  const wsNoTransfer = withBav(ws0, [
    paidUpBav(ws0, 'bav-src', 1_000, []),
    paidUpBav(ws0, 'bav-tgt', 0, []),
  ], { age: 66, retirementAge: 67 })

  it('the validator still accepts the event — settlement, not validation, caps it', () => {
    const validated = validateWorkspace(ws)
    expect(validated).not.toBeNull()
    expect(validated!.baseline.assumptions.bav[0].transferEvents).toHaveLength(1)
  })

  it('target receives only the 1 000 EUR the source holds, in every scenario', () => {
    const { perInstance } = simulatePortfolio(ws, de2026Rules)
    for (const r of perInstance['bav-src']) expect(r.capitalAtRetirement).toBe(0)
    for (const r of perInstance['bav-tgt']) {
      // One year of growth on 1 000 EUR — far below the 10 217.60+ of the bug.
      expect(r.capitalAtRetirement).toBeGreaterThan(1_000)
      expect(r.capitalAtRetirement).toBeLessThan(1_100)
    }
  })

  it('household capital does not increase versus no transfer', () => {
    const withTransfer = capitalByScenario(simulatePortfolio(ws, de2026Rules).perInstance, ['bav-src', 'bav-tgt'])
    const without = capitalByScenario(simulatePortfolio(wsNoTransfer, de2026Rules).perInstance, ['bav-src', 'bav-tgt'])
    for (const [scenarioId, total] of Object.entries(withTransfer)) {
      expect(total).toBeLessThanOrEqual(without[scenarioId] + 1e-6)
      // Same fee model on both contracts: the move is capital-neutral.
      expect(total).toBeCloseTo(without[scenarioId], 6)
    }
  })

  it('discloses the shortfall on source and target results', () => {
    const { perInstance } = simulatePortfolio(ws, de2026Rules)
    for (const id of ['bav-src', 'bav-tgt']) {
      for (const r of perInstance[id]) {
        expect(r.transferSettlements).toEqual([{
          type: 'certified', year: YEAR, sourceInstanceId: 'bav-src', targetInstanceId: 'bav-tgt',
          requestedEUR: 10_000, settledEUR: 1_000,
        }])
      }
    }
  })
})

describe('transfer settlement — multiple transfers drawing on one balance', () => {
  const ws0 = baseWorkspace()
  const first: TransferEvent = {
    type: 'certified', year: YEAR, sourceInstanceId: 'bav-src', targetInstanceId: 'bav-a', amountEUR: 600,
  }
  const second: TransferEvent = {
    type: 'certified', year: YEAR, sourceInstanceId: 'bav-src', targetInstanceId: 'bav-b', amountEUR: 600,
  }
  const ws = withBav(ws0, [
    paidUpBav(ws0, 'bav-src', 1_000, [first, second]),
    paidUpBav(ws0, 'bav-a', 0, [first]),
    paidUpBav(ws0, 'bav-b', 0, [second]),
  ], { age: 66, retirementAge: 67 })

  it('settles in order: 600 then the remaining 400', () => {
    const { perInstance } = simulatePortfolio(ws, de2026Rules)
    for (const r of perInstance['bav-src']) {
      expect(r.transferSettlements?.map((s) => s.settledEUR)).toEqual([600, 400])
      expect(r.capitalAtRetirement).toBe(0)
    }
    const a = perInstance['bav-a']
    const b = perInstance['bav-b']
    a.forEach((ra, i) => {
      expect(ra.capitalAtRetirement / b[i].capitalAtRetirement).toBeCloseTo(600 / 400, 9)
    })
  })

  it('household capital equals the single-balance projection', () => {
    const noTransfer = withBav(ws0, [
      paidUpBav(ws0, 'bav-src', 1_000, []),
      paidUpBav(ws0, 'bav-a', 0, []),
      paidUpBav(ws0, 'bav-b', 0, []),
    ], { age: 66, retirementAge: 67 })
    const ids = ['bav-src', 'bav-a', 'bav-b']
    const withTransfer = capitalByScenario(simulatePortfolio(ws, de2026Rules).perInstance, ids)
    const without = capitalByScenario(simulatePortfolio(noTransfer, de2026Rules).perInstance, ids)
    for (const [scenarioId, total] of Object.entries(withTransfer)) {
      expect(total).toBeCloseTo(without[scenarioId], 6)
    }
  })
})

describe('transfer settlement — future transfer after a market loss', () => {
  const ws0 = baseWorkspace()
  const event: TransferEvent = {
    type: 'certified', year: YEAR + 3, sourceInstanceId: 'bav-src', targetInstanceId: 'bav-tgt', amountEUR: 10_000,
  }
  const crash = [{ id: 'konservativ' as const, label: 'Crash', annualReturn: -0.2 }]
  const ws = withBav(ws0, [
    paidUpBav(ws0, 'bav-src', 10_000, [event]),
    paidUpBav(ws0, 'bav-tgt', 0, [event]),
  ], { age: 60, retirementAge: 67 }, crash)
  const noTransfer = withBav(ws0, [
    paidUpBav(ws0, 'bav-src', 10_000, []),
    paidUpBav(ws0, 'bav-tgt', 0, []),
  ], { age: 60, retirementAge: 67 }, crash)

  it('moves only the shrunken balance and keeps household capital unchanged', () => {
    const { perInstance } = simulatePortfolio(ws, de2026Rules)
    const [src] = perInstance['bav-src']
    const [tgt] = perInstance['bav-tgt']
    const settlement = src.transferSettlements?.[0]
    expect(settlement?.requestedEUR).toBe(10_000)
    // Three years of −20 % before the event: well under the requested amount.
    expect(settlement!.settledEUR).toBeLessThan(10_000 * 0.8 ** 3 + 1)
    expect(settlement!.settledEUR).toBeGreaterThan(0)
    // The settled amount equals the source balance at the end of contract year 3.
    expect(settlement!.settledEUR).toBeCloseTo(src.rows.find((r) => r.year === 3)!.balance, 9)
    expect(src.capitalAtRetirement).toBe(0)
    const without = simulatePortfolio(noTransfer, de2026Rules).perInstance
    expect(src.capitalAtRetirement + tgt.capitalAtRetirement)
      .toBeCloseTo(without['bav-src'][0].capitalAtRetirement + without['bav-tgt'][0].capitalAtRetirement, 6)
  })
})

describe('transfer settlement — chains and surrender', () => {
  it('a same-year chain A → B → C settles in dependency order regardless of storage order', () => {
    const ws0 = baseWorkspace()
    const bToC: TransferEvent = {
      type: 'certified', year: YEAR, sourceInstanceId: 'bav-b', targetInstanceId: 'bav-c', amountEUR: 1_000,
    }
    const aToB: TransferEvent = {
      type: 'certified', year: YEAR, sourceInstanceId: 'bav-a', targetInstanceId: 'bav-b', amountEUR: 1_000,
    }
    const ws = withBav(ws0, [
      paidUpBav(ws0, 'bav-b', 0, [bToC, aToB]),
      paidUpBav(ws0, 'bav-a', 1_000, [aToB]),
      paidUpBav(ws0, 'bav-c', 0, [bToC]),
    ], { age: 66, retirementAge: 67 })
    const { perInstance } = simulatePortfolio(ws, de2026Rules)
    for (const r of perInstance['bav-b']) {
      expect(r.transferSettlements?.map((s) => s.settledEUR)).toEqual([1_000, 1_000])
      expect(r.capitalAtRetirement).toBeCloseTo(0, 9)
    }
    for (const r of perInstance['bav-c']) expect(r.capitalAtRetirement).toBeGreaterThan(1_000)
  })

  it('surrender_reinvest bAV → ETF credits at most the available source capital', () => {
    const ws0 = baseWorkspace()
    const event: TransferEvent = {
      type: 'surrender_reinvest', year: YEAR, sourceInstanceId: 'bav-src', targetInstanceId: 'etf-tgt',
      amountEUR: 50_000, surrenderHaircutPct: 0,
    }
    const etf: EtfInstance = {
      ...ws0.baseline.assumptions.etf[0],
      instanceId: 'etf-tgt',
      status: 'paid_up',
      currentValueEUR: undefined,
      transferEvents: [event],
    }
    const base = withBav(ws0, [paidUpBav(ws0, 'bav-src', 2_000, [event])], { age: 66, retirementAge: 67 })
    const ws: Workspace = {
      ...base,
      baseline: { ...base.baseline, assumptions: { ...base.baseline.assumptions, etf: [etf] } },
    }
    const { perInstance } = simulatePortfolio(ws, de2026Rules)
    for (const r of perInstance['etf-tgt']) {
      expect(r.transferSettlements?.[0]).toMatchObject({ requestedEUR: 50_000, settledEUR: 2_000 })
      // After surrender tax and one year of growth: still bounded by 2 000 EUR × growth.
      expect(r.capitalAtRetirement).toBeLessThan(2_000 * 1.1)
    }
  })
})

describe('settleTransferEvents — pure driver', () => {
  it('leaves events beyond the horizon unsettled', () => {
    const event: TransferEvent = {
      type: 'certified', year: YEAR + 50, sourceInstanceId: 'bav-a', targetInstanceId: 'bav-b', amountEUR: 100,
    }
    const settled = settleTransferEvents({
      events: [event], rulesYear: YEAR, requestedDebit: (e) => e.amountEUR,
      capitalAvailableAtYearStart: () => undefined,
    })
    expect(settled.has(event)).toBe(false)
  })

  it('never settles a negative amount', () => {
    const event: TransferEvent = {
      type: 'certified', year: YEAR, sourceInstanceId: 'bav-a', targetInstanceId: 'bav-b', amountEUR: 100,
    }
    const settled = settleTransferEvents({
      events: [event], rulesYear: YEAR, requestedDebit: (e) => e.amountEUR,
      capitalAvailableAtYearStart: () => -5,
    })
    expect(settled.get(event)).toBe(0)
  })
})

describe('transfer settlement — guarantee base follows the disposed fraction (Sol-r1-2)', () => {
  const ws0 = baseWorkspace()
  const crash = [{ id: 'konservativ' as const, label: 'Crash', annualReturn: -0.2 }]
  function riester(instanceId: string, currentValueEUR: number, transferEvents: TransferEvent[]): RiesterInstance {
    return {
      instanceId,
      label: instanceId,
      status: 'paid_up',
      contractStartYear: 2010,
      evidenceMap: {},
      monthlyOwnContribution: 0,
      existingCapital: 0,
      currentValueEUR,
      transferEvents,
      eligibility: { directlyEligible: true, indirectSpouseEligible: false, ageAtContractStart: 30, careerStarterBonusUsed: false },
      capitalGuarantee: { enabled: true, floorPctOfContributions: 1 },
      fees: { wrapperAssetFee: 0.01, fundAssetFee: 0, contributionFee: 0, fixedMonthlyFee: 0, acquisitionCostPct: 0, acquisitionCostSpreadYears: 5, pensionPayoutFeePct: 0 },
      payoutMode: 'leibrente',
      rentenfaktor: 28,
      rentenfaktorConfirmed: false,
      zeitrenteYears: 20,
      partialCapitalPct: 0,
      monthlyOtherRetirementIncome: 0,
    }
  }
  function withRiester(list: RiesterInstance[]): Workspace {
    return {
      ...ws0,
      baseline: {
        ...ws0.baseline,
        profile: { ...ws0.baseline.profile, age: 60, retirementAge: 67 },
        assumptions: {
          ...ws0.baseline.assumptions,
          bav: [], etf: [], insurance: [], basisrente: [], altersvorsorgedepot: [],
          riester: list,
          returnScenarios: crash,
        },
      },
    }
  }

  it('a full post-loss transfer clears the source guarantee', () => {
    const event: TransferEvent = {
      type: 'certified', year: YEAR + 3, sourceInstanceId: 'riester-src', targetInstanceId: 'riester-tgt', amountEUR: 10_000,
    }
    const ws = withRiester([riester('riester-src', 10_000, [event]), riester('riester-tgt', 0, [event])])
    const { perInstance } = simulatePortfolio(ws, de2026Rules)
    const [src] = perInstance['riester-src']
    const settlement = src.transferSettlements?.[0]
    expect(settlement!.settledEUR).toBeLessThan(10_000 * 0.8 ** 3 + 1)
    // The whole remaining balance moved, so nothing stays guaranteed.
    expect(src.guaranteeFloorAtRetirement ?? 0).toBeCloseTo(0, 9)
    expect(src.capitalAtRetirement).toBeCloseTo(0, 9)
  })

  it('a half transfer keeps half of the source guarantee base', () => {
    const half: TransferEvent = {
      type: 'certified', year: YEAR, sourceInstanceId: 'riester-src', targetInstanceId: 'riester-tgt', amountEUR: 5_000,
    }
    const ws = withRiester([riester('riester-src', 10_000, [half]), riester('riester-tgt', 0, [half])])
    const [src] = simulatePortfolio(ws, de2026Rules).perInstance['riester-src']
    expect(src.guaranteeFloorAtRetirement).toBeCloseTo(5_000, 6)
  })
})

describe('transfer settlement — same-year cycle independent of list order (Sol-r1-3)', () => {
  const ws0 = baseWorkspace()
  const aToB: TransferEvent = {
    type: 'certified', year: YEAR, sourceInstanceId: 'bav-a', targetInstanceId: 'bav-b', amountEUR: 1_000,
  }
  const bToC: TransferEvent = {
    type: 'certified', year: YEAR, sourceInstanceId: 'bav-b', targetInstanceId: 'bav-c', amountEUR: 1_000,
  }
  const bToA: TransferEvent = {
    type: 'certified', year: YEAR, sourceInstanceId: 'bav-b', targetInstanceId: 'bav-a', amountEUR: 1_000,
  }
  const a = paidUpBav(ws0, 'bav-a', 1_000, [aToB, bToA])
  const b = paidUpBav(ws0, 'bav-b', 1_000, [aToB, bToC, bToA])
  const c = paidUpBav(ws0, 'bav-c', 0, [bToC])

  it.each([
    ['B first', [b, a, c]],
    ['A first', [a, b, c]],
  ] as const)('settles all three transfers in full (%s)', (_label, order) => {
    const ws = withBav(ws0, [...order], { age: 66, retirementAge: 67 })
    const { perInstance } = simulatePortfolio(ws, de2026Rules)
    for (const r of perInstance['bav-b']) {
      expect(r.transferSettlements?.map((s) => s.settledEUR)).toEqual([1_000, 1_000, 1_000])
    }
  })
})

describe('transfer settlement — cycle break prefers transfers that feed the cycle (Sol-r2-1)', () => {
  const ws0 = baseWorkspace()
  const ev = (source: string, target: string, amountEUR: number): TransferEvent => ({
    type: 'certified', year: YEAR, sourceInstanceId: source, targetInstanceId: target, amountEUR,
  })
  const aToB500 = ev('bav-a', 'bav-b', 500)
  const aToB1000 = ev('bav-a', 'bav-b', 1_000)
  const bToA = ev('bav-b', 'bav-a', 1_500)
  const bToC = ev('bav-b', 'bav-c', 1_000)
  const a = paidUpBav(ws0, 'bav-a', 1_000, [aToB500, aToB1000, bToA])
  const b = paidUpBav(ws0, 'bav-b', 1_000, [bToA, bToC, aToB500, aToB1000])
  const c = paidUpBav(ws0, 'bav-c', 0, [bToC])

  it.each([
    ['A first', [a, b, c]],
    ['B first', [b, a, c]],
  ] as const)('settles all four transfers in full (%s)', (_label, order) => {
    const ws = withBav(ws0, [...order], { age: 66, retirementAge: 67 })
    expect(validateWorkspace(ws)).not.toBeNull()
    const { perInstance } = simulatePortfolio(ws, de2026Rules)
    for (const r of perInstance['bav-b']) {
      const settledByAmount = r.transferSettlements?.map((s) => [s.requestedEUR, s.settledEUR])
      expect(settledByAmount).toHaveLength(4)
      for (const [requested, settledEUR] of settledByAmount ?? []) expect(settledEUR).toBeCloseTo(requested, 9)
    }
  })

  it('pure driver: settles the cycle in full under both event orders', () => {
    const start: Record<string, number> = { 'bav-a': 1_000, 'bav-b': 1_000, 'bav-c': 0 }
    for (const events of [[aToB500, aToB1000, bToA, bToC], [bToA, bToC, aToB500, aToB1000]]) {
      const settled = settleTransferEvents({
        events,
        rulesYear: YEAR,
        requestedDebit: (e) => e.amountEUR,
        capitalAvailableAtYearStart: (id, _year, done) => {
          let capital = start[id]
          for (const [e, amount] of done) if (e.targetInstanceId === id) capital += amount
          return capital
        },
      })
      for (const e of events) expect(settled.get(e)).toBe(e.amountEUR)
    }
  })
})

describe('transfer settlement — ETF source with shared Sparerpauschbetrag (Opus-r1-1)', () => {
  const ws0 = baseWorkspace()
  const event: TransferEvent = {
    type: 'surrender_reinvest', year: 2040, sourceInstanceId: 'etf-a', targetInstanceId: 'etf-b',
    amountEUR: 10_000_000, surrenderHaircutPct: 0,
  }
  function etf(instanceId: string, transferEvents: TransferEvent[]): EtfInstance {
    return {
      ...ws0.baseline.assumptions.etf[0],
      instanceId,
      label: instanceId,
      status: 'active',
      currentValueEUR: 200_000,
      monthlyContribution: 1_000,
      transferEvents,
    }
  }
  function withEtf(list: EtfInstance[]): Workspace {
    return {
      ...ws0,
      baseline: {
        ...ws0.baseline,
        assumptions: {
          ...ws0.baseline.assumptions,
          bav: [], insurance: [], basisrente: [], altersvorsorgedepot: [], riester: [],
          etf: list,
        },
      },
    }
  }

  it('the target is never credited more than the source debit', () => {
    const { perInstance } = simulatePortfolio(withEtf([etf('etf-a', [event]), etf('etf-b', [event])]), de2026Rules)
    const contractYear = 2040 - YEAR + 1
    for (const src of perInstance['etf-a']) {
      const settled = src.transferSettlements![0].settledEUR
      expect(settled).toBeGreaterThan(0)
      // Final-run capital before the withdrawal (with the shared allowance)
      // covers the settled gross, so accumulation never clamps it.
      const before = src.rows.find((r) => r.year === contractYear)!.capitalBeforeTransferWithdrawals!
      expect(settled).toBeLessThanOrEqual(before + 1e-6)
    }
  })
})

describe('transfer settlement — cycle break ignores a downstream chain (Sol-r1-1 round 3)', () => {
  const ws0 = baseWorkspace()
  const ev = (source: string, target: string): TransferEvent => ({
    type: 'certified', year: YEAR, sourceInstanceId: source, targetInstanceId: target, amountEUR: 1_000,
  })
  const aToC = ev('bav-a', 'bav-c')
  const aToB = ev('bav-a', 'bav-b')
  const bToA = ev('bav-b', 'bav-a')
  const cToD = ev('bav-c', 'bav-d')

  it('pure driver: funds all four transfers under every event order', () => {
    const start: Record<string, number> = { 'bav-a': 1_000, 'bav-b': 0, 'bav-c': 0, 'bav-d': 0 }
    for (const events of [[aToC, aToB, bToA, cToD], [aToB, aToC, bToA, cToD], [cToD, bToA, aToC, aToB]]) {
      const settled = settleTransferEvents({
        events,
        rulesYear: YEAR,
        requestedDebit: (e) => e.amountEUR,
        capitalAvailableAtYearStart: (id, _year, done) => {
          let capital = start[id]
          for (const [e, amount] of done) if (e.targetInstanceId === id) capital += amount
          return capital
        },
      })
      for (const e of events) expect(settled.get(e)).toBe(1_000)
    }
  })

  it.each([
    ['A → C listed first', [aToC, aToB, bToA]],
    ['A → B listed first', [aToB, aToC, bToA]],
  ] as const)('combine mode: settles every transfer in full (%s)', (_label, aEvents) => {
    const ws = withBav(ws0, [
      paidUpBav(ws0, 'bav-a', 1_000, [...aEvents]),
      paidUpBav(ws0, 'bav-b', 0, [aToB, bToA]),
      paidUpBav(ws0, 'bav-c', 0, [aToC, cToD]),
      paidUpBav(ws0, 'bav-d', 0, [cToD]),
    ], { age: 66, retirementAge: 67 })
    expect(validateWorkspace(ws)).not.toBeNull()
    const { perInstance } = simulatePortfolio(ws, de2026Rules)
    for (const id of ['bav-a', 'bav-b', 'bav-c']) {
      for (const r of perInstance[id]) {
        for (const s of r.transferSettlements ?? []) expect(s.settledEUR).toBeCloseTo(1_000, 9)
      }
    }
    for (const r of perInstance['bav-d']) expect(r.capitalAtRetirement).toBeGreaterThan(1_000)
  })
})

describe('transfer settlement — surrender settles the gross before the haircut (Sol-r1-3 round 3)', () => {
  const ws0 = baseWorkspace()
  const event: TransferEvent = {
    type: 'surrender_reinvest', year: YEAR, sourceInstanceId: 'bav-src', targetInstanceId: 'etf-tgt',
    amountEUR: 10_200, surrenderHaircutPct: 0.05,
  }
  const etf: EtfInstance = {
    ...ws0.baseline.assumptions.etf[0],
    instanceId: 'etf-tgt',
    status: 'paid_up',
    currentValueEUR: undefined,
    transferEvents: [event],
  }
  const base = withBav(ws0, [paidUpBav(ws0, 'bav-src', 10_000, [event])], { age: 66, retirementAge: 67 })
  const ws: Workspace = {
    ...base,
    baseline: { ...base.baseline, assumptions: { ...base.baseline.assumptions, etf: [etf] } },
  }

  it('debits the whole 10 000 EUR, discloses the 200 EUR gross shortfall and credits ≤ 9 500 EUR', () => {
    expect(validateWorkspace(ws)).not.toBeNull()
    const { perInstance } = simulatePortfolio(ws, de2026Rules)
    for (const r of perInstance['bav-src']) {
      expect(r.capitalAtRetirement).toBeCloseTo(0, 9)
      expect(r.transferSettlements?.[0]).toMatchObject({ requestedEUR: 10_200, settledEUR: 10_000 })
    }
    for (const r of perInstance['etf-tgt']) {
      expect(r.transferSettlements?.[0]).toMatchObject({ requestedEUR: 10_200, settledEUR: 10_000 })
      // 9 500 EUR proceeds before surrender tax, then at most one year of growth.
      expect(r.capitalAtRetirement).toBeLessThan(9_500 * 1.1)
    }
  })
})

describe('transfer settlement — cycle break weighs return amounts (Sol-r2-1 round 4)', () => {
  const ws0 = baseWorkspace()
  const ev = (source: string, target: string, amountEUR: number): TransferEvent => ({
    type: 'certified', year: YEAR, sourceInstanceId: source, targetInstanceId: target, amountEUR,
  })
  const aToC = ev('bav-a', 'bav-c', 2_000)
  const aToB = ev('bav-a', 'bav-b', 3_000)
  const aToD = ev('bav-a', 'bav-d', 1_000)
  const bToA = ev('bav-b', 'bav-a', 500)
  const cToE = ev('bav-c', 'bav-e', 2_000)
  const dToA = ev('bav-d', 'bav-a', 3_000)
  const canonical = [aToC, aToB, aToD, bToA, cToE, dToA]

  it('pure driver: a low-value return path (B → A 500) does not starve the cycle', () => {
    const start: Record<string, number> = { 'bav-a': 3_000, 'bav-b': 0, 'bav-c': 0, 'bav-d': 2_000, 'bav-e': 0 }
    for (const events of [canonical, [...canonical].reverse()]) {
      const settled = settleTransferEvents({
        events,
        rulesYear: YEAR,
        requestedDebit: (e) => e.amountEUR,
        capitalAvailableAtYearStart: (id, _year, done) => {
          let capital = start[id]
          for (const [e, amount] of done) if (e.targetInstanceId === id) capital += amount
          return capital
        },
      })
      for (const e of events) expect(settled.get(e)).toBe(e.amountEUR)
    }
  })

  it('combine mode: five paid-up bAV contracts settle all six transfers in full', () => {
    const ws = withBav(ws0, [
      paidUpBav(ws0, 'bav-a', 3_000, [aToC, aToB, aToD, bToA, dToA]),
      paidUpBav(ws0, 'bav-b', 0, [aToB, bToA]),
      paidUpBav(ws0, 'bav-c', 0, [aToC, cToE]),
      paidUpBav(ws0, 'bav-d', 2_000, [aToD, dToA]),
      paidUpBav(ws0, 'bav-e', 0, [cToE]),
    ], { age: 66, retirementAge: 67 })
    expect(validateWorkspace(ws)).not.toBeNull()
    const { perInstance } = simulatePortfolio(ws, de2026Rules)
    for (const id of ['bav-a', 'bav-b', 'bav-c', 'bav-d', 'bav-e']) {
      for (const r of perInstance[id]) {
        for (const s of r.transferSettlements ?? []) expect(s.settledEUR).toBeCloseTo(s.requestedEUR, 9)
      }
    }
    for (const r of perInstance['bav-a']) expect(r.transferSettlements).toHaveLength(5)
  })
})

describe('transfer settlement — search spans successive cycle breaks (Sol-r3-1)', () => {
  const ws0 = baseWorkspace()
  const ev = (source: string, target: string, amountEUR: number): TransferEvent => ({
    type: 'certified', year: YEAR, sourceInstanceId: source, targetInstanceId: target, amountEUR,
  })
  const aToB5 = ev('bav-a', 'bav-b', 5_000)
  const aToB1 = ev('bav-a', 'bav-b', 1_000)
  const bToC25 = ev('bav-b', 'bav-c', 2_500)
  const bToC35 = ev('bav-b', 'bav-c', 3_500)
  const bToA = ev('bav-b', 'bav-a', 3_000)
  const cToA = ev('bav-c', 'bav-a', 4_000)
  const ws = withBav(ws0, [
    paidUpBav(ws0, 'bav-a', 1_000, [aToB5, aToB1, bToA, cToA]),
    paidUpBav(ws0, 'bav-b', 6_000, [aToB5, aToB1, bToC25, bToC35, bToA]),
    paidUpBav(ws0, 'bav-c', 0, [bToC25, bToC35, cToA]),
  ], { age: 66, retirementAge: 67 })

  it('combine mode: all six same-year transfers settle in full in every scenario', () => {
    const validated = validateWorkspace(ws)
    expect(validated?.baseline.assumptions.bav).toHaveLength(3)
    const { perInstance } = simulatePortfolio(ws, de2026Rules)
    for (const id of ['bav-a', 'bav-b', 'bav-c']) {
      for (const r of perInstance[id]) {
        for (const s of r.transferSettlements ?? []) expect(s.settledEUR).toBeCloseTo(s.requestedEUR, 9)
      }
    }
    for (const r of perInstance['bav-b']) expect(r.transferSettlements).toHaveLength(5)
  })
})

describe('transfer settlement — cycle break scores later years (Sol-r3-2)', () => {
  const ws0 = baseWorkspace()
  const ev = (source: string, target: string, amountEUR: number, year = YEAR): TransferEvent => ({
    type: 'certified', year, sourceInstanceId: source, targetInstanceId: target, amountEUR,
  })
  const aToC = ev('bav-a', 'bav-c', 6_000)
  const bToC = ev('bav-b', 'bav-c', 6_000)
  const cToA = ev('bav-c', 'bav-a', 8_000)
  const cToB = ev('bav-c', 'bav-b', 7_000)
  const bToANext = ev('bav-b', 'bav-a', 7_000, YEAR + 1)
  const ws = withBav(ws0, [
    paidUpBav(ws0, 'bav-a', 4_000, [aToC, cToA, bToANext]),
    paidUpBav(ws0, 'bav-b', 2_000, [bToC, cToB, bToANext]),
    paidUpBav(ws0, 'bav-c', 8_000, [aToC, bToC, cToA, cToB]),
  ], { age: 65, retirementAge: 67 })

  it('combine mode: the next-year request settles in full and the two-year shortfall is minimal', () => {
    const validated = validateWorkspace(ws)
    expect(validated?.baseline.assumptions.bav).toHaveLength(3)
    const { perInstance } = simulatePortfolio(ws, de2026Rules)
    for (const r of perInstance['bav-b']) {
      const settlements = r.transferSettlements ?? []
      const next = settlements.find((s) => s.year === YEAR + 1)
      expect(next?.settledEUR).toBeCloseTo(7_000, 9)
      // B can contribute only what it holds before C → B arrives: the 2026
      // ledger leaves exactly one 4 000 EUR gap (B → C), nothing in 2027.
      const shortfall = settlements.reduce((sum, s) => sum + s.requestedEUR - s.settledEUR, 0)
      expect(shortfall).toBeCloseTo(4_000, 9)
    }
  })
})

describe('settleTransferEvents — probe memoization (Opus-r3-1)', () => {
  it('never probes the same (source, year, settled ledger) twice during the search', () => {
    const ev = (source: string, target: string, amountEUR: number): TransferEvent => ({
      type: 'certified', year: YEAR, sourceInstanceId: source, targetInstanceId: target, amountEUR,
    })
    const events = [
      ev('bav-a', 'bav-b', 5_000), ev('bav-a', 'bav-b', 1_000), ev('bav-b', 'bav-c', 2_500),
      ev('bav-b', 'bav-c', 3_500), ev('bav-b', 'bav-a', 3_000), ev('bav-c', 'bav-a', 4_000),
    ]
    const start: Record<string, number> = { 'bav-a': 1_000, 'bav-b': 6_000, 'bav-c': 0 }
    const seen = new Set<string>()
    let calls = 0
    const settled = settleTransferEvents({
      events,
      rulesYear: YEAR,
      requestedDebit: (e) => e.amountEUR,
      capitalAvailableAtYearStart: (id, year, done) => {
        calls += 1
        const key = `${id}|${year}|${[...done].map(([e, a]) => `${events.indexOf(e)}:${a}`).sort().join(',')}`
        expect(seen.has(key)).toBe(false)
        seen.add(key)
        let capital = start[id]
        for (const [e, amount] of done) if (e.targetInstanceId === id) capital += amount
        return capital
      },
    })
    expect(calls).toBeGreaterThan(0)
    for (const e of events) expect(settled.get(e)).toBe(e.amountEUR)
  })
})

describe('transfer settlement — every cycle-break candidate is scored before deep search (Sol-r4-1)', () => {
  const ws0 = baseWorkspace()
  const ev = (source: string, target: string, amountEUR: number): TransferEvent => ({
    type: 'certified', year: YEAR, sourceInstanceId: source, targetInstanceId: target, amountEUR,
  })
  const aToB85 = ev('bav-a', 'bav-b', 8_500)
  const aToB55 = ev('bav-a', 'bav-b', 5_500)
  const bToC85 = ev('bav-b', 'bav-c', 8_500)
  const bToC10 = ev('bav-b', 'bav-c', 1_000)
  const bToA = ev('bav-b', 'bav-a', 9_000)
  const cToB = ev('bav-c', 'bav-b', 8_500)
  const cToA = ev('bav-c', 'bav-a', 500)
  const ws = withBav(ws0, [
    paidUpBav(ws0, 'bav-a', 5_000, [aToB85, aToB55, bToA, cToA]),
    paidUpBav(ws0, 'bav-b', 4_000, [aToB85, aToB55, bToC85, bToC10, bToA, cToB]),
    paidUpBav(ws0, 'bav-c', 5_000, [bToC85, bToC10, cToB, cToA]),
  ], { age: 66, retirementAge: 67 })

  it('combine mode: all seven same-year transfers settle in full in every scenario', () => {
    const validated = validateWorkspace(ws)
    expect(validated?.baseline.assumptions.bav).toHaveLength(3)
    const { perInstance } = simulatePortfolio(ws, de2026Rules)
    for (const id of ['bav-a', 'bav-b', 'bav-c']) {
      for (const r of perInstance[id]) {
        for (const s of r.transferSettlements ?? []) expect(s.settledEUR).toBeCloseTo(s.requestedEUR, 9)
      }
    }
    for (const r of perInstance['bav-b']) expect(r.transferSettlements).toHaveLength(6)
  })
})

describe('transfer settlement — a fully funded same-year order is always found (Sol-r5-1)', () => {
  const ws0 = baseWorkspace()
  const ev = (source: string, target: string, amountEUR: number): TransferEvent => ({
    type: 'certified', year: YEAR, sourceInstanceId: source, targetInstanceId: target, amountEUR,
  })
  const aToB2 = ev('bav-a', 'bav-b', 2_000)
  const aToB7 = ev('bav-a', 'bav-b', 7_000)
  const aToC = ev('bav-a', 'bav-c', 6_000)
  const bToA3 = ev('bav-b', 'bav-a', 3_000)
  const bToA9 = ev('bav-b', 'bav-a', 9_000)
  const cToA = ev('bav-c', 'bav-a', 1_000)
  const ws = withBav(ws0, [
    paidUpBav(ws0, 'bav-a', 4_000, [aToB2, aToB7, aToC, bToA3, bToA9, cToA]),
    paidUpBav(ws0, 'bav-b', 5_000, [aToB2, aToB7, bToA3, bToA9]),
    paidUpBav(ws0, 'bav-c', 4_000, [aToC, cToA]),
  ], { age: 66, retirementAge: 67 })

  it('combine mode: all six same-year transfers settle in full in every scenario', () => {
    const validated = validateWorkspace(ws)
    expect(validated?.baseline.assumptions.bav).toHaveLength(3)
    const { perInstance } = simulatePortfolio(ws, de2026Rules)
    for (const id of ['bav-a', 'bav-b', 'bav-c']) {
      for (const r of perInstance[id]) {
        for (const s of r.transferSettlements ?? []) expect(s.settledEUR).toBeCloseTo(s.requestedEUR, 9)
      }
    }
    for (const r of perInstance['bav-a']) expect(r.transferSettlements).toHaveLength(6)
  })

  it('pure driver: whenever brute force finds a fully funded order, settlement funds every request', () => {
    // Deterministic LCG so the sweep is reproducible.
    let seed = 0x5eed
    const rand = (n: number) => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648
      return seed % n
    }
    const ids = ['bav-a', 'bav-b', 'bav-c']
    const fundable = (events: TransferEvent[], start: Record<string, number>): boolean => {
      const go = (left: TransferEvent[], bal: Record<string, number>): boolean => left.length === 0 ||
        left.some((e, i) => bal[e.sourceInstanceId] >= e.amountEUR && go(
          [...left.slice(0, i), ...left.slice(i + 1)],
          { ...bal, [e.sourceInstanceId]: bal[e.sourceInstanceId] - e.amountEUR,
            [e.targetInstanceId]: bal[e.targetInstanceId] + e.amountEUR },
        ))
      return go(events, start)
    }
    let checked = 0
    for (let n = 0; n < 1_500; n++) {
      const start: Record<string, number> = Object.fromEntries(ids.map((id) => [id, rand(9) * 1_000]))
      const events: TransferEvent[] = Array.from({ length: 3 + rand(4) }, () => {
        const s = rand(3)
        const t = (s + 1 + rand(2)) % 3
        return ev(ids[s], ids[t], (1 + rand(6)) * 1_000)
      })
      if (!fundable(events, start)) continue
      checked += 1
      const settled = settleTransferEvents({
        events,
        rulesYear: YEAR,
        requestedDebit: (e) => e.amountEUR,
        capitalAvailableAtYearStart: (id, _year, done) => {
          let capital = start[id]
          for (const [e, amount] of done) if (e.targetInstanceId === id) capital += amount
          return capital
        },
      })
      for (const e of events) expect(settled.get(e)).toBe(e.amountEUR)
    }
    expect(checked).toBeGreaterThan(200)
  })
})

describe('settleTransferEvents — exact search stays cheap on an unaffordable cycle (Sol-r6-2)', () => {
  const ev = (source: string, target: string, amountEUR: number): TransferEvent => ({
    type: 'certified', year: YEAR, sourceInstanceId: source, targetInstanceId: target, amountEUR,
  })
  const events = [
    ...[1, 2, 3, 4, 5, 6, 7].map((k) => ev('bav-a', 'bav-b', k * 1_000)),
    ...[1, 2, 3, 4, 5, 6].map((k) => ev('bav-b', 'bav-a', k * 1_000)),
    ev('bav-b', 'bav-a', 70_000),
  ]
  const start: Record<string, number> = { 'bav-a': 40_000, 'bav-b': 38_000 }

  it('bounds full-simulation probes and still settles the best it can', () => {
    let calls = 0
    const settled = settleTransferEvents({
      events,
      rulesYear: YEAR,
      requestedDebit: (e) => e.amountEUR,
      capitalAvailableAtYearStart: (id, _year, done) => {
        calls += 1
        let capital = start[id]
        for (const [e, amount] of done) if (e.targetInstanceId === id) capital += amount
        return capital
      },
    })
    // Before the call-wide budget each recursive cycle break restarted a
    // 4 096-state exact search (≈ 8 000 probes here).
    expect(calls).toBeLessThan(1_000)
    let shortfall = 0
    for (const e of events) shortfall += e.amountEUR - (settled.get(e) ?? 0)
    expect(shortfall).toBeCloseTo(25_000, 9)
  })
})

describe('transfer settlement — exact search tracks headroom without per-state probes (Sol-r7-1)', () => {
  const ws0 = baseWorkspace()
  const ev = (source: string, target: string, thousands: number): TransferEvent => ({
    type: 'certified', year: YEAR, sourceInstanceId: source, targetInstanceId: target, amountEUR: thousands * 1_000,
  })
  const events = [
    ev('bav-a', 'bav-c', 7), ev('bav-b', 'bav-c', 8), ev('bav-b', 'bav-a', 12), ev('bav-b', 'bav-c', 11),
    ev('bav-b', 'bav-c', 16), ev('bav-c', 'bav-a', 1), ev('bav-c', 'bav-b', 11), ev('bav-c', 'bav-a', 13),
    ev('bav-c', 'bav-b', 17), ev('bav-c', 'bav-b', 19),
  ]
  const touching = (id: string) => events.filter((e) => e.sourceInstanceId === id || e.targetInstanceId === id)
  const start: Record<string, number> = { 'bav-a': 5_000, 'bav-b': 1_000, 'bav-c': 19_000 }

  it('combine mode: all ten same-year transfers settle in full in every scenario', () => {
    const ws = withBav(ws0, [
      paidUpBav(ws0, 'bav-a', start['bav-a'], touching('bav-a')),
      paidUpBav(ws0, 'bav-b', start['bav-b'], touching('bav-b')),
      paidUpBav(ws0, 'bav-c', start['bav-c'], touching('bav-c')),
    ], { age: 66, retirementAge: 67 })
    const validated = validateWorkspace(ws)
    expect(validated?.baseline.assumptions.bav).toHaveLength(3)
    const { perInstance } = simulatePortfolio(ws, de2026Rules)
    for (const id of ['bav-a', 'bav-b', 'bav-c']) {
      for (const r of perInstance[id]) {
        for (const s of r.transferSettlements ?? []) expect(s.settledEUR).toBeCloseTo(s.requestedEUR, 9)
      }
    }
    for (const r of perInstance['bav-c']) expect(r.transferSettlements).toHaveLength(9)
  })

  it('pure driver: full settlement with few probes (one opening per source, then the settled order)', () => {
    let calls = 0
    const settled = settleTransferEvents({
      events,
      rulesYear: YEAR,
      requestedDebit: (e) => e.amountEUR,
      capitalAvailableAtYearStart: (id, _year, done) => {
        calls += 1
        let capital = start[id]
        for (const [e, amount] of done) if (e.targetInstanceId === id) capital += amount
        return capital
      },
    })
    for (const e of events) expect(settled.get(e)).toBe(e.amountEUR)
    expect(calls).toBeLessThan(40)
  })
})

describe('transfer settlement — surrender proceeds can fund a same-year debit (Sol-r8-1)', () => {
  const ws0 = baseWorkspace()
  const ev = (source: string, target: string, thousands: number): TransferEvent => ({
    type: 'surrender_reinvest', year: YEAR, sourceInstanceId: source, targetInstanceId: target,
    amountEUR: thousands * 1_000, surrenderHaircutPct: 0,
  })
  const events = [
    ev('versicherung-a', 'versicherung-b', 17), ev('versicherung-a', 'versicherung-b', 14),
    ev('versicherung-b', 'versicherung-a', 13), ev('versicherung-b', 'versicherung-a', 4),
    ev('versicherung-b', 'versicherung-c', 12), ev('versicherung-b', 'versicherung-a', 16),
  ]
  const touching = (id: string) => events.filter((e) => e.sourceInstanceId === id || e.targetInstanceId === id)
  const taxFreeInsurance = (instanceId: string, currentValueEUR: number): InsuranceInstance => ({
    ...ws0.baseline.assumptions.insurance[0],
    instanceId,
    label: instanceId,
    status: 'paid_up',
    currentValueEUR,
    contractStartYear: 2000,
    oldContractTaxFreeEligible: true,
    transferEvents: touching(instanceId),
  })
  const base = withBav(ws0, [], { age: 66, retirementAge: 67 })
  const ws: Workspace = {
    ...base,
    baseline: {
      ...base.baseline,
      assumptions: {
        ...base.baseline.assumptions,
        insurance: [
          taxFreeInsurance('versicherung-a', 5_000),
          taxFreeInsurance('versicherung-b', 14_000),
          taxFreeInsurance('versicherung-c', 5_000),
        ],
      },
    },
  }

  it('combine mode: all six tax-free surrender transfers settle in full in every scenario', () => {
    const validated = validateWorkspace(ws)
    expect(validated?.baseline.assumptions.insurance).toHaveLength(3)
    const { perInstance } = simulatePortfolio(ws, de2026Rules)
    for (const id of ['versicherung-a', 'versicherung-b', 'versicherung-c']) {
      for (const r of perInstance[id]) {
        for (const s of r.transferSettlements ?? []) expect(s.settledEUR).toBeCloseTo(s.requestedEUR, 9)
      }
    }
    for (const r of perInstance['versicherung-b']) expect(r.transferSettlements).toHaveLength(6)
  })
})

describe('transfer settlement — final ledger never credits more than the source holds (Sol-r9-1)', () => {
  const ws0 = baseWorkspace()
  const ev = (source: string, target: string, amountEUR: number): TransferEvent => ({
    type: 'surrender_reinvest', year: YEAR, sourceInstanceId: source, targetInstanceId: target,
    amountEUR, surrenderHaircutPct: 0,
  })
  const bToA = ev('versicherung-b', 'versicherung-a', 10_000)
  const bToC = ev('versicherung-b', 'versicherung-c', 120_000)
  const cToB = ev('versicherung-c', 'versicherung-b', 80_000)
  const cToA = ev('versicherung-c', 'versicherung-a', 140_000)
  const events = [bToA, bToC, cToB, cToA]
  const touching = (id: string) => events.filter((e) => e.sourceInstanceId === id || e.targetInstanceId === id)
  const insurance = (instanceId: string, currentValueEUR: number, taxable: boolean): InsuranceInstance => ({
    ...ws0.baseline.assumptions.insurance[0],
    instanceId,
    label: instanceId,
    status: 'paid_up',
    currentValueEUR,
    ...(taxable
      ? { contractStartYear: 2020, oldContractTaxFreeEligible: false, historicalCostBasisEUR: 50_000 }
      : { contractStartYear: 2000, oldContractTaxFreeEligible: true }),
    transferEvents: touching(instanceId),
  })
  const base = withBav(ws0, [], { age: 66, retirementAge: 67 })
  const ws: Workspace = {
    ...base,
    baseline: {
      ...base.baseline,
      assumptions: {
        ...base.baseline.assumptions,
        insurance: [
          insurance('versicherung-a', 60_000, false),
          insurance('versicherung-b', 50_000, true),
          insurance('versicherung-c', 120_000, false),
        ],
      },
    },
  }

  it('combine mode: C → A is capped at what C actually holds after the final B → C proceeds', () => {
    const validated = validateWorkspace(ws)
    expect(validated?.baseline.assumptions.insurance).toHaveLength(3)
    const { perInstance } = simulatePortfolio(ws, de2026Rules)
    const settledOf = (r: ProductResult, e: TransferEvent) => r.transferSettlements?.find((s) =>
      s.sourceInstanceId === e.sourceInstanceId && s.targetInstanceId === e.targetInstanceId &&
      s.requestedEUR === e.amountEUR)?.settledEUR ?? 0
    for (const r of perInstance['versicherung-c']) {
      const debits = settledOf(r, cToB) + settledOf(r, cToA)
      // C's actual year-start capital: 120 000 opening + B → C proceeds after
      // B's surrender tax, as the final ledger computes them.
      const available = r.rows.find((row) => row.year === 1)?.capitalBeforeTransferWithdrawals ?? 0
      expect(available).toBeGreaterThan(120_000)
      expect(debits).toBeLessThanOrEqual(available + 1e-6)
      // C → A takes exactly what remains after C → B (138 900 EUR), not 140 000.
      expect(settledOf(r, cToA)).toBeCloseTo(available - 80_000, 6)
      expect(settledOf(r, cToA)).toBeLessThan(140_000 - 1)
      // The source debit matches what the target is credited: C ends empty, not negative.
      expect(r.capitalAtRetirement).toBeGreaterThanOrEqual(-1e-6)
    }
    // A is credited only what C actually paid (A and C are tax-free: credit = gross).
    for (const r of perInstance['versicherung-a']) {
      const c = perInstance['versicherung-c'].find((x) => x.scenarioId === r.scenarioId)!
      expect(settledOf(r, cToA)).toBeCloseTo(settledOf(c, cToA), 9)
    }
  })
})
