/**
 * §106 Abs. 1/2 SGB VI DRV health subsidy for freiwillig GKV-versicherte
 * pensioners (audit 2026-11-29, Codex H10 / Claude H4, #484).
 *
 * Invariant: statutory-pension KV/PV routing must not diverge between compare
 * and combine mode. A freiwillig member owes the full §240 SGB V rate on the
 * GRV but receives a Zuschuss of half, so the net KV burden on the GRV equals
 * the KVdR half rate. PV on the GRV is not subsidised (§59 Abs. 1 and 4
 * SGB XI); other income keeps the full §240 rate.
 */

import { describe, expect, it } from 'vitest'
import { de2026Rules } from '../rules/de2026'
import { defaultAssumptions, defaultProfile } from '../data/defaultScenario'
import { migrateV1ToV2 } from '../storage'
import { runCombineSimulation } from '../app/useCombineSimulation'
import { simulateRetirementComparison } from './simulate'
import {
  calculateMonthlyRetirementPayout,
  retirementContributionRates,
  type RetirementHealthStatus,
} from './retirementPayout'
import { insuranceLumpSumBreakdown } from './insurancePayout'
import { bavLumpSumBreakdown } from './bavPayout'
import { calculateRetirementKvPv } from './retirementTax'
import type { Workspace } from '../domain/workspace'

type HealthStatus = Exclude<RetirementHealthStatus, 'pkv'>

function compareFor(status: HealthStatus) {
  return simulateRetirementComparison(
    defaultProfile,
    {
      ...defaultAssumptions,
      statutoryPension: { ...defaultAssumptions.statutoryPension, retirementHealthStatus: status },
    },
    de2026Rules,
  )
}

function combineWorkspace(status: HealthStatus, keepContracts = false): Workspace {
  const ws = migrateV1ToV2(
    defaultProfile as unknown as Record<string, unknown>,
    defaultAssumptions as unknown as Record<string, unknown>,
  )
  const a = ws.baseline.assumptions
  a.statutoryPension = { ...a.statutoryPension, retirementHealthStatus: status }
  if (!keepContracts) {
    a.bav = []
    a.etf = []
    a.insurance = []
    a.basisrente = []
    a.altersvorsorgedepot = []
    a.riester = []
  }
  return ws
}

function combinedBasis(status: HealthStatus, keepContracts = false) {
  const bundle = runCombineSimulation(combineWorkspace(status, keepContracts), de2026Rules)
  return { bundle, combined: bundle.combinedByScenarioId.basis }
}

describe('§106 SGB VI subsidy — compare mode (singleton path)', () => {
  it('GRV net is identical for KVdR and freiwillig GKV', () => {
    const kvdr = compareFor('kvdr').statutoryPension
    const freiwillig = compareFor('freiwillig_gkv').statutoryPension
    expect(freiwillig.grossMonthlyPension).toBeGreaterThan(0)
    expect(freiwillig.netMonthlyPension).toBeCloseTo(kvdr.netMonthlyPension, 9)
    expect(freiwillig.kvPvMonthly).toBeCloseTo(kvdr.kvPvMonthly, 9)
  })
})

describe('§106 SGB VI subsidy — combine mode', () => {
  it('freiwillig GKV no longer loses ~205 EUR/month of GRV net versus KVdR (audit reproduction)', () => {
    const kvdr = combinedBasis('kvdr').combined
    const freiwillig = combinedBasis('freiwillig_gkv').combined
    expect(freiwillig.statutoryPensionMonthlyNet).toBeCloseTo(kvdr.statutoryPensionMonthlyNet, 9)
  })

  it('combine GRV net equals compare GRV net for freiwillig GKV', () => {
    const { bundle, combined } = combinedBasis('freiwillig_gkv')
    const compare = compareFor('freiwillig_gkv').statutoryPension
    expect(bundle.statutoryPension.grossMonthlyPension).toBeCloseTo(compare.grossMonthlyPension, 9)
    expect(combined.statutoryPensionMonthlyNet).toBeCloseTo(compare.netMonthlyPension, 9)
  })

  it('reports the subsidy as a separate cash flow: half of the full-rate GRV contribution', () => {
    const { bundle, combined } = combinedBasis('freiwillig_gkv')
    const gross = bundle.statutoryPension.grossMonthlyPension
    const additional = defaultProfile.healthAdditionalContributionPct / 100
    const healthRate = de2026Rules.socialSecurity.healthGeneralRate + additional
    // Below the BBG: full rate 17.5 % gross, half of it subsidised.
    expect(combined.aggregateKvPv.statutoryPensionKvSubsidyMonthly).toBeCloseTo(gross * healthRate / 2, 9)
    expect(combined.aggregateKvPv.statutoryPensionKvMonthly).toBeCloseTo(gross * healthRate / 2, 9)
    const kvdr = combinedBasis('kvdr').combined
    expect(kvdr.aggregateKvPv.statutoryPensionKvSubsidyMonthly).toBe(0)
    // PV on the GRV is borne by the pensioner alone in both statuses.
    expect(combined.aggregateKvPv.statutoryPensionPvMonthly)
      .toBeCloseTo(kvdr.aggregateKvPv.statutoryPensionPvMonthly, 9)
  })

  it('other income keeps the full §240 SGB V rate (no subsidy on contract payouts)', () => {
    const { combined } = combinedBasis('freiwillig_gkv', true)
    const additional = defaultProfile.healthAdditionalContributionPct / 100
    const healthRate = de2026Rules.socialSecurity.healthGeneralRate + additional
    const kv = combined.aggregateKvPv
    // Freiwillig: KV and PV share one assessment base and one BBG scale, so a
    // line's KV/PV ratio reveals its KV rate relative to the care rate.
    expect(kv.bavKvMonthly).toBeGreaterThan(0)
    const retirementYear = de2026Rules.year + (defaultProfile.retirementAge - defaultProfile.age)
    const { careRate } = retirementContributionRates(defaultProfile, de2026Rules, retirementYear)
    expect(kv.bavKvMonthly / kv.bavPvMonthly).toBeCloseTo(healthRate / careRate, 9)
    // The GRV line carries the full rate on its BBG-scaled share, less the
    // §106 subsidy on the unscaled Zahlbetrag (Sol-r1-1).
    expect(kv.statutoryPensionKvMonthly)
      .toBeCloseTo(kv.statutoryPensionPvMonthly / careRate * healthRate - kv.statutoryPensionKvSubsidyMonthly, 9)
  })
})

describe('§106 SGB VI subsidy — income above the BBG (Sol-r1-1)', () => {
  const healthRate = 0.175
  const careRate = 0.036
  const base = {
    bavMonthlyVersorgungsbezuege: 0,
    otherMonthlyVersorgungsbezuege: 0,
    monthlyStatutoryPension: 3_000,
    isFreiwilligVersichert: true,
    kvFreibetragVersorgungMonthly: 0,
    pvFreigrenzeVersorgungMonthly: 0,
    monthlyKvPvBbg: de2026Rules.socialSecurity.healthAndCareCapMonth,
    healthRate,
    careRate,
  }

  it('the subsidy depends on the GRV Zahlbetrag alone, not on other income', () => {
    const alone = calculateRetirementKvPv({ ...base, freiwilligOtherMonthlyIncome: 0 })
    const stacked = calculateRetirementKvPv({ ...base, freiwilligOtherMonthlyIncome: 4_000 })
    // 3 000 × 17.5 % / 2 = 262.50 in both cases.
    expect(alone.statutoryPensionKvSubsidyMonthly).toBeCloseTo(262.5, 9)
    expect(stacked.statutoryPensionKvSubsidyMonthly).toBeCloseTo(262.5, 9)
    // Capped §240 contribution on the whole base, less the subsidy once.
    expect(stacked.totalKvMonthly).toBeCloseTo(base.monthlyKvPvBbg * healthRate - 262.5, 9)
  })

  it('KVdR above the BBG is unchanged (no subsidy line)', () => {
    const kvdr = calculateRetirementKvPv({
      ...base,
      isFreiwilligVersichert: false,
      otherMonthlyVersorgungsbezuege: 4_000,
      freiwilligOtherMonthlyIncome: 0,
    })
    expect(kvdr.statutoryPensionKvSubsidyMonthly).toBe(0)
  })

  it('compare mode: freiwillig GRV net still equals KVdR GRV net (singleton path)', () => {
    expect(compareFor('freiwillig_gkv').statutoryPension.netMonthlyPension)
      .toBeCloseTo(compareFor('kvdr').statutoryPension.netMonthlyPension, 9)
  })

  it('combine mode: contract income above the BBG does not shrink the GRV subsidy', () => {
    const ws = combineWorkspace('freiwillig_gkv', true)
    const bundle = runCombineSimulation(ws, de2026Rules)
    const combined = bundle.combinedByScenarioId.basis
    const kv = combined.aggregateKvPv
    const gross = bundle.statutoryPension.grossMonthlyPension
    const additional = defaultProfile.healthAdditionalContributionPct / 100
    const rate = de2026Rules.socialSecurity.healthGeneralRate + additional
    // Precondition: the household is above the BBG, so contributions are scaled.
    expect(kv.uncappedKvMonthly).toBeGreaterThan(kv.totalKvMonthly + 1)
    expect(kv.statutoryPensionKvSubsidyMonthly).toBeCloseTo(gross * rate / 2, 9)
  })
})

describe('§106 SGB VI subsidy — GRV above the BBG (Sol-r2-2, Opus-r2-1)', () => {
  const healthRate = 0.175
  const careRate = 0.036
  const bbg = de2026Rules.socialSecurity.healthAndCareCapMonth
  const base = {
    bavMonthlyVersorgungsbezuege: 0,
    otherMonthlyVersorgungsbezuege: 0,
    freiwilligOtherMonthlyIncome: 0,
    isFreiwilligVersichert: true,
    kvFreibetragVersorgungMonthly: 0,
    pvFreigrenzeVersorgungMonthly: 0,
    monthlyKvPvBbg: bbg,
    healthRate,
    careRate,
  }

  it('the subsidy uses the full Zahlbetrag, not half the capped contribution', () => {
    const kv = calculateRetirementKvPv({ ...base, monthlyStatutoryPension: 6_500 })
    // 6 500 × 17.5 % / 2 = 568.75 (the §106 Abs. 3 ceiling is PKV-only).
    expect(kv.statutoryPensionKvSubsidyMonthly).toBeCloseTo(568.75, 9)
    expect(kv.totalKvMonthly).toBeCloseTo(bbg * healthRate - 568.75, 9)
  })

  it('the excess subsidy nets on the GRV line only; other KV lines never absorb it', () => {
    const kv = calculateRetirementKvPv({ ...base, monthlyStatutoryPension: 3_000, freiwilligOtherMonthlyIncome: 9_000 })
    const scale = bbg / 12_000
    expect(kv.statutoryPensionKvMonthly).toBeCloseTo(3_000 * scale * healthRate - 3_000 * healthRate / 2, 9)
    expect(kv.statutoryPensionKvMonthly).toBeLessThan(0)
    expect(kv.freiwilligOtherKvMonthly).toBeCloseTo(9_000 * scale * healthRate, 9)
    // Household total is the capped §240 contribution less the full subsidy.
    expect(kv.totalKvMonthly).toBeCloseTo(bbg * healthRate - 3_000 * healthRate / 2, 9)
  })

  function highGrvAssumptions(status: HealthStatus) {
    return {
      ...defaultAssumptions.statutoryPension,
      retirementHealthStatus: status,
      manualMonthlyGross: 6_500,
      rentenwertGrowthRate: 0,
      includeGrvReduction: false,
    }
  }

  it('compare mode (singleton): freiwillig GRV above the BBG gets the full-Zahlbetrag subsidy', () => {
    const compare = (status: HealthStatus) => simulateRetirementComparison(
      defaultProfile,
      { ...defaultAssumptions, statutoryPension: highGrvAssumptions(status) },
      de2026Rules,
    ).statutoryPension
    const kvdr = compare('kvdr')
    const freiwillig = compare('freiwillig_gkv')
    expect(freiwillig.grossMonthlyPension).toBeCloseTo(6_500, 9)
    const rate = de2026Rules.socialSecurity.healthGeneralRate + defaultProfile.healthAdditionalContributionPct / 100
    // KVdR pays half the capped contribution; freiwillig pays the full capped
    // contribution less half the rate on the full Zahlbetrag.
    expect(kvdr.kvPvMonthly - freiwillig.kvPvMonthly).toBeCloseTo((6_500 - bbg) * rate / 2, 6)
  })

  it('combine mode agrees with compare mode for a freiwillig GRV above the BBG', () => {
    const ws = combineWorkspace('freiwillig_gkv')
    ws.baseline.assumptions.statutoryPension = highGrvAssumptions('freiwillig_gkv')
    const bundle = runCombineSimulation(ws, de2026Rules)
    const combined = bundle.combinedByScenarioId.basis
    const compare = simulateRetirementComparison(
      defaultProfile,
      { ...defaultAssumptions, statutoryPension: highGrvAssumptions('freiwillig_gkv') },
      de2026Rules,
    ).statutoryPension
    expect(bundle.statutoryPension.grossMonthlyPension).toBeCloseTo(compare.grossMonthlyPension, 9)
    expect(combined.statutoryPensionMonthlyNet).toBeCloseTo(compare.netMonthlyPension, 9)
    expect(combined.aggregateKvPv.statutoryPensionKvSubsidyMonthly)
      .toBeCloseTo(compare.grossMonthlyPension * (de2026Rules.socialSecurity.healthGeneralRate +
        defaultProfile.healthAdditionalContributionPct / 100) / 2, 9)
  })
})

describe('§106 SGB VI subsidy — per-channel payout helpers (Opus-r1-1, Sol-r1-2)', () => {
  const bbg = de2026Rules.socialSecurity.healthAndCareCapMonth
  const { healthRate, careRate } = retirementContributionRates(defaultProfile, de2026Rules, de2026Rules.year)

  it('private-insurance lump-sum KV/PV does not depend on the GRV subsidy (freiwillig)', () => {
    const capital = 100_000
    const lump = (grv: number) => insuranceLumpSumBreakdown(
      capital, capital, 'abgeltungsteuer', de2026Rules, 0, de2026Rules.year, defaultProfile, false, grv,
    )
    // 1/120 of the capital for 120 months (§5 Abs. 4 Beitragsverfahrensgrundsätze
    // Selbstzahler): 833 €/month + 2 000 € GRV stays below the BBG, so the full
    // §240 rate applies to the whole capital; no subsidy credit.
    expect(lump(2_000).kvPv).toBeCloseTo(capital * (healthRate + careRate), 6)
    expect(lump(0).kvPv).toBeCloseTo(lump(2_000).kvPv, 6)
  })

  it('compare mode (singleton): bAV monthly KV above the BBG ignores the subsidy and other income', () => {
    const payout = calculateMonthlyRetirementPayout({
      rules: de2026Rules,
      retirementYear: de2026Rules.year,
      grvBaselineMonthly: 3_000,
      otherMonthlyIncome: 8_000,
      grossMonthlyPayout: 2_000,
      taxChannel: 'bav_pension',
      kvPvChannel: 'bav_versorgungsbezug',
      profile: defaultProfile,
      healthStatus: 'freiwillig_gkv',
    })
    // 2 000 × BBG / 13 000 × rate — the BBG-apportioned §240 contribution.
    expect(payout.kvPvMonthly).toBeCloseTo(2_000 * bbg / 13_000 * (healthRate + careRate), 6)
  })

  it('bAV lump sum (§229 1/120) above the BBG ignores the subsidy and other income', () => {
    const lump = bavLumpSumBreakdown(
      240_000, defaultProfile, de2026Rules, 8_000 * 12, false, de2026Rules.year, 'fuenftelregelung', 3_000,
    )
    expect(lump.kvPv).toBeCloseTo(120 * 2_000 * bbg / 13_000 * (healthRate + careRate), 4)
  })

  it('combine mode: household KV total still nets the full subsidy once', () => {
    const kv = calculateRetirementKvPv({
      bavMonthlyVersorgungsbezuege: 2_000,
      otherMonthlyVersorgungsbezuege: 0,
      monthlyStatutoryPension: 3_000,
      freiwilligOtherMonthlyIncome: 8_000,
      isFreiwilligVersichert: true,
      kvFreibetragVersorgungMonthly: 0,
      pvFreigrenzeVersorgungMonthly: 0,
      monthlyKvPvBbg: bbg,
      healthRate,
      careRate,
    })
    expect(kv.statutoryPensionKvSubsidyMonthly).toBeCloseTo(3_000 * healthRate / 2, 9)
    expect(kv.bavKvMonthly).toBeCloseTo(2_000 * bbg / 13_000 * healthRate, 9)
    expect(kv.totalKvMonthly).toBeCloseTo(bbg * healthRate - 3_000 * healthRate / 2, 9)
  })
})
