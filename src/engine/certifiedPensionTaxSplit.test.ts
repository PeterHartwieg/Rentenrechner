/**
 * §22 Nr. 5 EStG split of AV-Depot payouts with unsubsidised own payments
 * (issue #498).
 *
 * Invariant restored: payout tax follows the contributions a payout rests on.
 * Subsidised contributions and Zulagen → full tax (Satz 1); own payments above
 * the 1 800 EUR §10a ceiling → Ertragsanteil (lifelong annuity, Satz 2 a) or
 * Unterschiedsbetrag (Auszahlungsplan / Teilkapital, Satz 2 c, halved after
 * age 62 and twelve contract years).
 */
import { describe, expect, it } from 'vitest'
import { defaultAssumptions, defaultProfile } from '../data/defaultScenario'
import { de2026Rules } from '../rules/de2026'
import { ertragsanteilByAge } from '../rules/legalConstants'
import { migrateV1ToV2 } from '../storage'
import type {
  AltersvorsorgedepotAssumptions,
  AltersvorsorgedepotProductResult,
  PersonalProfile,
  ProductResult,
  YearlyProjection,
} from '../domain'
import type { AltersvorsorgedepotInstance } from '../domain/instances'
import { simulateRetirementComparison } from './simulate'
import { simulatePortfolio } from './portfolioAdapter'
import { combinePortfolio, type CombineContext } from './portfolioCombine'
import { netCertifiedPensionPayoutFull } from './certifiedPensionPayout'
import { afterTaxAvdLumpSum } from './altersvorsorgedepot'
import {
  avdContributionSplit,
  buildCertifiedContributionLedger,
  certifiedLumpSumTaxableAmount,
  classifyCertifiedMonthlyIncome,
} from './certifiedPensionTaxSplit'

const rules = de2026Rules
const SUBSIDISED_OWN_CAP = rules.altersvorsorgedepot.specialExpenseOwnContributionCap // 1 800
const OWN_CEILING = rules.altersvorsorgedepot.contractContributionCapAnnual // 6 840
const GRUNDZULAGE = rules.altersvorsorgedepot.basicAllowanceMax // 540

function row(year: number, balance: number, yearlyProductContribution: number, extra: Partial<YearlyProjection> = {}): YearlyProjection {
  return {
    year,
    age: 30 + year,
    productId: 'altersvorsorgedepot',
    scenarioId: 'basis',
    balance,
    realBalance: balance,
    yearlyUserCost: yearlyProductContribution,
    yearlyProductContribution,
    yearlyEmployerContribution: 0,
    yearlyFees: 0,
    cumulativeFees: 0,
    cumulativeProductContributions: 0,
    cumulativeVorabpauschale: 0,
    ...extra,
  }
}

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

describe('avdContributionSplit', () => {
  it('own payments within the 1 800 EUR ceiling plus Zulagen are fully subsidised', () => {
    const split = avdContributionSplit({
      annualOwnContribution: 1_800,
      totalAllowanceAnnual: 540,
      totalContractContributionAnnual: 2_340,
      specialExpenseBaseAnnual: 2_340,
    })
    expect(split).toEqual({ subsidisedAnnual: 2_340, unsubsidisedAnnual: 0 })
  })

  it('own payments above the ceiling up to 6 840 EUR are unsubsidised', () => {
    const split = avdContributionSplit({
      annualOwnContribution: 6_840,
      totalAllowanceAnnual: 540,
      totalContractContributionAnnual: 7_380,
      specialExpenseBaseAnnual: 1_800 + 540,
    })
    expect(split).toEqual({ subsidisedAnnual: 2_340, unsubsidisedAnnual: 5_040 })
  })

  it('a saver outside the begünstigter Personenkreis has only unsubsidised payments', () => {
    const split = avdContributionSplit({
      annualOwnContribution: 1_200,
      totalAllowanceAnnual: 0,
      totalContractContributionAnnual: 1_200,
      specialExpenseBaseAnnual: 0,
    })
    expect(split).toEqual({ subsidisedAnnual: 0, unsubsidisedAnnual: 1_200 })
  })
})

describe('buildCertifiedContributionLedger', () => {
  it('without growth the unsubsidised capital equals the unsubsidised payments', () => {
    const ledger = buildCertifiedContributionLedger({
      rows: [row(1, 1_000, 1_000), row(2, 2_000, 1_000)],
      unsubsidisedContributionShare: (i) => (i === 0 ? 1 : 0),
    })
    expect(ledger.capital).toBe(2_000)
    expect(ledger.unsubsidisedCapital).toBeCloseTo(1_000, 9)
    expect(ledger.unsubsidisedContributions).toBe(1_000)
  })

  it('weights early payments with more growth than late ones', () => {
    // Year 1: 1 000 unsubsidised. Year 2: 1 000 subsidised, 200 growth.
    // Growth is attributed to the capital at risk: 1 000 opening + 500 average.
    const ledger = buildCertifiedContributionLedger({
      rows: [row(1, 1_000, 1_000), row(2, 2_200, 1_000)],
      unsubsidisedContributionShare: (i) => (i === 0 ? 1 : 0),
    })
    expect(ledger.unsubsidisedCapital).toBeCloseTo(1_000 * (1 + 200 / 1_500), 9)
    expect(ledger.unsubsidisedCapital / ledger.capital).toBeGreaterThan(0.5)
  })

  it('treats certified transfer capital as subsidised and reinvested taxed money as unsubsidised', () => {
    const ledger = buildCertifiedContributionLedger({
      rows: [row(1, 5_000, 0), row(2, 6_000, 0)],
      unsubsidisedContributionShare: () => 0,
      initialCapital: 5_000,
      capitalInjections: [{ year: 2, amount: 1_000 }],
      costBasisInjections: [{ year: 2, amount: 1_000 }],
    })
    expect(ledger.assumedSubsidisedTransferCapital).toBe(5_000)
    expect(ledger.unsubsidisedContributions).toBe(1_000)
    expect(ledger.unsubsidisedCapital).toBeCloseTo(1_000, 9)
  })

  it('outbound withdrawals reduce both parts proportionally', () => {
    const ledger = buildCertifiedContributionLedger({
      rows: [row(1, 2_000, 2_000), row(2, 1_000, 0, { capitalBeforeTransferWithdrawals: 2_000 })],
      unsubsidisedContributionShare: () => 0.5,
      capitalWithdrawals: [{ year: 2, amount: 1_000 }],
    })
    expect(ledger.unsubsidisedContributions).toBeCloseTo(500, 9)
    expect(ledger.unsubsidisedCapital / ledger.capital).toBeCloseTo(0.5, 9)
  })
})

describe('classifyCertifiedMonthlyIncome', () => {
  const base = {
    grossMonthlyPayout: 1_000,
    unsubsidisedContributions: 30_000,
    retirementAge: 67,
    payoutYear: 2065,
    contractStartYear: 2027,
    payoutYears: 18,
  }

  it('a fully subsidised payout is taxable in full (§22 Nr. 5 Satz 1)', () => {
    for (const lifelongAnnuity of [true, false]) {
      const c = classifyCertifiedMonthlyIncome({ ...base, unsubsidisedShare: 0, unsubsidisedContributions: 0, lifelongAnnuity })
      expect(c.taxableAnnual).toBe(12_000)
    }
  })

  it('lifelong annuity: unsubsidised part with the Ertragsanteil (Satz 2 a)', () => {
    const c = classifyCertifiedMonthlyIncome({ ...base, unsubsidisedShare: 0.5, lifelongAnnuity: true })
    expect(ertragsanteilByAge(67)).toBe(0.17)
    expect(c.rule).toBe('ertragsanteil')
    expect(c.taxableAnnual).toBeCloseTo(6_000 + 6_000 * 0.17, 9)
  })

  it('Auszahlungsplan: half the Unterschiedsbetrag after age 62 and twelve contract years (Satz 2 c)', () => {
    const c = classifyCertifiedMonthlyIncome({ ...base, unsubsidisedShare: 0.5, lifelongAnnuity: false })
    // 6 000 EUR/year × 18 years = 108 000 unsubsidised payouts − 30 000 basis.
    expect(c.rule).toBe('unterschiedsbetrag')
    expect(c.taxableAnnual).toBeCloseTo(6_000 + ((108_000 - 30_000) / 18) * 0.5, 9)
  })

  it('Auszahlungsplan: full Unterschiedsbetrag for payout years before the twelfth contract year', () => {
    // Payout 2033–2050, contract 2027: 2033–2038 full, 2039–2050 halved.
    const c = classifyCertifiedMonthlyIncome({
      ...base, unsubsidisedShare: 0.5, lifelongAnnuity: false, payoutYear: 2033,
    })
    const unterschiedsbetrag = (108_000 - 30_000) / 18
    expect(c.taxableAnnual).toBeCloseTo(6_000 + unterschiedsbetrag * (6 * 1 + 12 * 0.5) / 18, 9)
  })

  it('Teilkapital: subsidised part in full, unsubsidised part with its Unterschiedsbetrag', () => {
    const taxable = certifiedLumpSumTaxableAmount({
      amount: 10_000, unsubsidisedShare: 0.4, unsubsidisedContributions: 3_000,
      ageAtPayout: 67, payoutYear: 2065, contractStartYear: 2027,
    })
    expect(taxable).toBeCloseTo(6_000 + (4_000 - 3_000) * 0.5, 9)
    const early = certifiedLumpSumTaxableAmount({
      amount: 10_000, unsubsidisedShare: 0.4, unsubsidisedContributions: 3_000,
      ageAtPayout: 67, payoutYear: 2035, contractStartYear: 2027,
    })
    expect(early).toBeCloseTo(6_000 + 1_000, 9)
  })
})

// ---------------------------------------------------------------------------
// Compare-mode singleton (simulateRetirementComparison)
// ---------------------------------------------------------------------------

function simulateAvd(
  avd: Partial<AltersvorsorgedepotAssumptions>,
  profile: PersonalProfile = { ...defaultProfile, childBirthYears: [] },
) {
  const result = simulateRetirementComparison(
    profile,
    {
      ...defaultAssumptions,
      altersvorsorgedepot: { ...defaultAssumptions.altersvorsorgedepot, ...avd },
      visibleProducts: ['altersvorsorgedepot'],
    },
    rules,
  )
  const avdResult = result.products.find(
    (p) => p.productId === 'altersvorsorgedepot' && p.scenarioId === 'basis',
  ) as AltersvorsorgedepotProductResult
  const payoutYear = rules.year + (profile.retirementAge - profile.age)
  const grv = result.statutoryPension.grossMonthlyPension
  const health = defaultAssumptions.statutoryPension.retirementHealthStatus ?? 'kvdr'
  const netWithTaxable = (taxableAnnual?: number) =>
    netCertifiedPensionPayoutFull(
      avdResult.grossMonthlyPayout, profile, rules, 0, payoutYear, grv, health, 'grv', taxableAnnual,
    ).netMonthly
  const lumpWithTaxable = (amount: number, taxable?: number) =>
    afterTaxAvdLumpSum(amount, profile, rules, 0, payoutYear, grv, health, 'grv', taxable)
  return { avdResult, profile, netWithTaxable, lumpWithTaxable }
}

describe('AV-Depot simulator — §22 Nr. 5 split (compare mode)', () => {
  it('a contract funded only within 1 800 EUR + Zulagen stays fully taxable (Satz 1)', () => {
    const { avdResult, netWithTaxable } = simulateAvd({ monthlyOwnContribution: SUBSIDISED_OWN_CAP / 12 })
    const split = avdResult.certifiedPayoutTaxSplit!
    expect(split.unsubsidisedCapitalShare).toBe(0)
    expect(split.unsubsidisedContributions).toBe(0)
    expect(split.monthlyTaxableShare).toBeCloseTo(1, 12)
    expect(avdResult.netMonthlyPayout).toBeCloseTo(netWithTaxable(), 9)
  })

  it('6 840 EUR own payments as lifelong annuity: Ertragsanteil on the unsubsidised share', () => {
    const { avdResult, netWithTaxable } = simulateAvd({
      monthlyOwnContribution: OWN_CEILING / 12,
      payoutMode: 'lifelong_annuity',
    })
    const split = avdResult.certifiedPayoutTaxSplit!
    // Same ratio every year (no children, career-starter bonus used): the
    // capital share equals the contribution share.
    const unsubShare = (OWN_CEILING - SUBSIDISED_OWN_CAP) / (OWN_CEILING + GRUNDZULAGE)
    expect(split.unsubsidisedCapitalShare).toBeCloseTo(unsubShare, 9)
    expect(split.unsubsidisedRule).toBe('ertragsanteil')
    const grossAnnual = avdResult.grossMonthlyPayout * 12
    const expectedTaxable = grossAnnual * (1 - unsubShare) + grossAnnual * unsubShare * ertragsanteilByAge(67)
    expect(split.monthlyTaxableAnnual).toBeCloseTo(expectedTaxable, 6)
    expect(avdResult.netMonthlyPayout).toBeCloseTo(netWithTaxable(expectedTaxable), 6)
    // Returned unsubsidised principal is no longer taxed as ordinary income.
    expect(avdResult.netMonthlyPayout).toBeGreaterThan(netWithTaxable() + 50)
  })

  it('6 840 EUR own payments as Auszahlungsplan: half the Unterschiedsbetrag', () => {
    const { avdResult, netWithTaxable } = simulateAvd({
      monthlyOwnContribution: OWN_CEILING / 12,
      payoutMode: 'certified_payout_plan',
    })
    const split = avdResult.certifiedPayoutTaxSplit!
    const unsubShare = (OWN_CEILING - SUBSIDISED_OWN_CAP) / (OWN_CEILING + GRUNDZULAGE)
    // 2027–2064: 38 contribution years (no AV-Depot before the 2027 product start).
    const unsubContributions = (OWN_CEILING - SUBSIDISED_OWN_CAP) * 38
    expect(split.unsubsidisedContributions).toBeCloseTo(unsubContributions, 6)
    const planYears = 85 - 67
    const grossAnnual = avdResult.grossMonthlyPayout * 12
    const unterschiedsbetrag = (grossAnnual * unsubShare * planYears - unsubContributions) / planYears
    const expectedTaxable = grossAnnual * (1 - unsubShare) + unterschiedsbetrag * 0.5
    expect(split.unsubsidisedRule).toBe('unterschiedsbetrag')
    expect(split.monthlyTaxableAnnual).toBeCloseTo(expectedTaxable, 6)
    expect(avdResult.netMonthlyPayout).toBeCloseTo(netWithTaxable(expectedTaxable), 6)
    expect(avdResult.netMonthlyPayout).toBeGreaterThan(netWithTaxable() + 50)
  })

  it('Auszahlungsplan starting before the twelfth contract year taxes the early Unterschiedsbetrag in full', () => {
    const profile: PersonalProfile = { ...defaultProfile, age: 60, retirementAge: 67, childBirthYears: [] }
    const { avdResult } = simulateAvd({
      monthlyOwnContribution: OWN_CEILING / 12,
      payoutMode: 'certified_payout_plan',
      eligibility: { ...defaultAssumptions.altersvorsorgedepot.eligibility, ageAtContractStart: 60 },
    }, profile)
    const split = avdResult.certifiedPayoutTaxSplit!
    // Payout 2033–2050 for a 2027 contract: 6 years full, 12 years halved.
    const unsubContributions = (OWN_CEILING - SUBSIDISED_OWN_CAP) * 6
    expect(split.unsubsidisedContributions).toBeCloseTo(unsubContributions, 6)
    const grossAnnual = avdResult.grossMonthlyPayout * 12
    const unsubShare = split.unsubsidisedCapitalShare
    const unterschiedsbetrag = Math.max(0, grossAnnual * unsubShare * 18 - unsubContributions) / 18
    expect(split.monthlyTaxableAnnual).toBeCloseTo(
      grossAnnual * (1 - unsubShare) + unterschiedsbetrag * (6 + 12 * 0.5) / 18,
      6,
    )
  })

  it('partial capital: unsubsidised principal is returned tax-free', () => {
    const { avdResult, lumpWithTaxable } = simulateAvd({
      monthlyOwnContribution: OWN_CEILING / 12,
      partialCapitalPct: 0.3,
    })
    const split = avdResult.certifiedPayoutTaxSplit!
    const lump = avdResult.capitalAtRetirement * 0.3
    const unsubLump = lump * split.unsubsidisedCapitalShare
    const expectedTaxable =
      lump - unsubLump + Math.max(0, unsubLump - split.unsubsidisedContributions * 0.3) * 0.5
    expect(split.lumpSumTaxableAmount).toBeCloseTo(expectedTaxable, 6)
    expect(avdResult.afterTaxLumpSum).toBeCloseTo(lumpWithTaxable(lump, expectedTaxable), 6)
    expect(avdResult.afterTaxLumpSum!).toBeGreaterThan(lumpWithTaxable(lump))
  })
})

// ---------------------------------------------------------------------------
// Combine mode — multi-instance per-saver ceiling
// ---------------------------------------------------------------------------

describe('AV-Depot §22 Nr. 5 split — combine mode', () => {
  function workspaceWithAvds(monthlyOwn: number[]) {
    const v1 = {
      ...defaultAssumptions,
      bav: { ...defaultAssumptions.bav, monthlyGrossConversion: 0 },
      altersvorsorgedepot: { ...defaultAssumptions.altersvorsorgedepot, monthlyOwnContribution: monthlyOwn[0] },
    }
    const profile = { ...defaultProfile, childBirthYears: [] }
    const ws = migrateV1ToV2(profile as unknown as Record<string, unknown>, v1 as unknown as Record<string, unknown>)
    ws.baseline.assumptions.etf = []
    ws.baseline.assumptions.insurance = []
    ws.baseline.assumptions.riester = []
    ws.baseline.assumptions.basisrente = []
    ws.baseline.assumptions.bav = []
    const first = ws.baseline.assumptions.altersvorsorgedepot[0]
    ws.baseline.assumptions.altersvorsorgedepot = monthlyOwn.map((own, i): AltersvorsorgedepotInstance => ({
      ...first,
      instanceId: `${first.instanceId}-${i}`,
      monthlyOwnContribution: own,
    }))
    ws.baseline.assumptions.visibleProducts = ['altersvorsorgedepot']
    return ws
  }

  function combineCtx(grv: number): CombineContext {
    const profile = { ...defaultProfile, childBirthYears: [] }
    return {
      profile,
      rules,
      retirementYear: rules.year + (profile.retirementAge - profile.age),
      grvGrossMonthlyPension: grv,
      statutoryPensionTaxChannel: grv > 0 ? 'statutory_pension' : 'none',
      bavKvChannel: 'bav_versorgungsbezug',
      pkvRetirementMonthlyCost: 0,
      statutoryPensionKvChannel: grv > 0 ? 'kvdr_half_rate' : 'none',
      retirementHealthStatus: 'kvdr',
      filingStatus: 'single',
    }
  }

  it('the 1 800 EUR ceiling applies once per saver across two contracts, and household net rises', () => {
    const ws = workspaceWithAvds([300, 300])
    const { perInstance } = simulatePortfolio(ws, rules)
    const results = ws.baseline.assumptions.altersvorsorgedepot.map(
      (inst) => perInstance[inst.instanceId]!.find((r) => r.scenarioId === 'basis')! as AltersvorsorgedepotProductResult,
    )
    const totalUnsub = results.reduce((s, r) => s + r.certifiedPayoutTaxSplit!.unsubsidisedContributions, 0)
    // 7 200 EUR pooled own payments, 1 800 EUR subsidised, over 38 years.
    expect(totalUnsub).toBeCloseTo((600 * 12 - SUBSIDISED_OWN_CAP) * 38, 6)

    const ctx = combineCtx(1_500)
    const combined = combinePortfolio(ws, results, ctx)
    const fullyTaxed = combinePortfolio(
      ws,
      results.map((r): ProductResult => ({ ...r, certifiedPayoutTaxSplit: undefined })),
      ctx,
    )
    expect(combined.monthlyNetIncome).toBeGreaterThan(fullyTaxed.monthlyNetIncome + 20)
    const expectedTaxable = results.reduce(
      (s, r) => s + r.grossMonthlyPayout * 12 * r.certifiedPayoutTaxSplit!.monthlyTaxableShare,
      0,
    )
    const fullTaxable = results.reduce((s, r) => s + r.grossMonthlyPayout * 12, 0)
    expect(combined.aggregateTax.otherTaxable).toBeLessThan(fullyTaxed.aggregateTax.otherTaxable)
    expect(fullyTaxed.aggregateTax.otherTaxable - combined.aggregateTax.otherTaxable)
      .toBeCloseTo(fullTaxable - expectedTaxable, 0)
  })

  it('single mixed AVD instance: combine net matches the compare-mode singleton', () => {
    const ws = workspaceWithAvds([OWN_CEILING / 12])
    const { perInstance } = simulatePortfolio(ws, rules)
    const id = ws.baseline.assumptions.altersvorsorgedepot[0].instanceId
    const combineResult = perInstance[id]!.find((r) => r.scenarioId === 'basis')!
    const { avdResult } = simulateAvd({ monthlyOwnContribution: OWN_CEILING / 12 })
    expect(combineResult.netMonthlyPayout).toBeCloseTo(avdResult.netMonthlyPayout, 6)

    const legacy = simulateRetirementComparison(
      { ...defaultProfile, childBirthYears: [] },
      { ...defaultAssumptions, altersvorsorgedepot: { ...defaultAssumptions.altersvorsorgedepot, monthlyOwnContribution: OWN_CEILING / 12 }, visibleProducts: ['altersvorsorgedepot'] },
      rules,
    )
    const combined = combinePortfolio(ws, [combineResult], combineCtx(legacy.statutoryPension.grossMonthlyPension))
    expect(combined.byInstance[id].monthlyNet).toBeCloseTo(avdResult.netMonthlyPayout, 6)
  })
})
