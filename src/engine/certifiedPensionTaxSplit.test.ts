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
  RiesterProductResult,
  YearlyProjection,
} from '../domain'
import type { AltersvorsorgedepotInstance } from '../domain/instances'
import { simulateRetirementComparison } from './simulate'
import { simulatePortfolio } from './portfolioAdapter'
import { combinePortfolio, type CombineContext } from './portfolioCombine'
import { netCertifiedPensionPayoutFull } from './certifiedPensionPayout'
import { afterTaxAvdLumpSum } from './altersvorsorgedepot'
import { monthlyRate } from './payoutMath'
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

/**
 * Closed form of proportional basis recovery: after each installment the
 * remaining basis / remaining value ratio shrinks by the month's growth, so
 * installment k recovers `w × (B0 / V0) / (1 + r)^k`.
 */
function firstYearUnterschiedsbetrag(w: number, basis0: number, value0: number, annualReturn: number): number {
  const r = monthlyRate(annualReturn)
  let sum = 0
  for (let k = 1; k <= 12; k++) sum += w - w * (basis0 / value0) / Math.pow(1 + r, k)
  return sum
}

describe('classifyCertifiedMonthlyIncome', () => {
  const base = {
    grossMonthlyPayout: 1_000,
    unsubsidisedContributions: 30_000,
    retirementAge: 67,
    payoutYear: 2065,
    contractStartYear: 2027,
    monthlyCapital: 200_000,
    payoutReturn: 0.04,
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

  it('Auszahlungsplan: each installment recovers basis against the remaining value; half after 62 and twelve years', () => {
    const c = classifyCertifiedMonthlyIncome({ ...base, unsubsidisedShare: 0.5, lifelongAnnuity: false })
    // Unsubsidised pot 100 000 with 30 000 basis pays 500 EUR a month.
    const unterschiedsbetrag = firstYearUnterschiedsbetrag(500, 30_000, 100_000, 0.04)
    expect(c.rule).toBe('unterschiedsbetrag')
    expect(c.taxableAnnual).toBeCloseTo(6_000 + unterschiedsbetrag * 0.5, 9)
    // Growth in the pot lowers each installment's basis share below the
    // initial 30 %, so more than 70 % of the payments is Unterschiedsbetrag.
    expect(unterschiedsbetrag).toBeGreaterThan(6_000 * 0.7)
  })

  it('Auszahlungsplan: no half-tax relief in a payout year before the twelfth contract year', () => {
    // Payout starts 2033 for a 2027 contract: the first payout year is year 6,
    // so the retirement-year tax base gets none of the later half-tax relief.
    const early = classifyCertifiedMonthlyIncome({
      ...base, unsubsidisedShare: 0.5, lifelongAnnuity: false, payoutYear: 2033,
    })
    const unterschiedsbetrag = firstYearUnterschiedsbetrag(500, 30_000, 100_000, 0.04)
    expect(early.taxableAnnual).toBeCloseTo(6_000 + unterschiedsbetrag, 9)
    const late = classifyCertifiedMonthlyIncome({
      ...base, unsubsidisedShare: 0.5, lifelongAnnuity: false, payoutYear: 2039,
    })
    expect(late.taxableAnnual).toBeCloseTo(6_000 + unterschiedsbetrag * 0.5, 9)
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

  it('6 840 EUR own payments as Auszahlungsplan: half the first-year Unterschiedsbetrag', () => {
    const { avdResult, netWithTaxable } = simulateAvd({
      monthlyOwnContribution: OWN_CEILING / 12,
      payoutMode: 'certified_payout_plan',
    })
    const split = avdResult.certifiedPayoutTaxSplit!
    const unsubShare = (OWN_CEILING - SUBSIDISED_OWN_CAP) / (OWN_CEILING + GRUNDZULAGE)
    // 2027–2064: 38 contribution years (no AV-Depot before the 2027 product start).
    const unsubContributions = (OWN_CEILING - SUBSIDISED_OWN_CAP) * 38
    expect(split.unsubsidisedContributions).toBeCloseTo(unsubContributions, 6)
    const grossAnnual = avdResult.grossMonthlyPayout * 12
    const payoutReturn = avdResult.annualReturn - 0.005 // asset fees 0.30 % + 0.20 %
    const unterschiedsbetrag = firstYearUnterschiedsbetrag(
      avdResult.grossMonthlyPayout * unsubShare,
      unsubContributions,
      avdResult.capitalAtRetirement * unsubShare,
      payoutReturn,
    )
    const expectedTaxable = grossAnnual * (1 - unsubShare) + unterschiedsbetrag * 0.5
    expect(split.unsubsidisedRule).toBe('unterschiedsbetrag')
    expect(split.monthlyTaxableAnnual).toBeCloseTo(expectedTaxable, 6)
    expect(avdResult.netMonthlyPayout).toBeCloseTo(netWithTaxable(expectedTaxable), 6)
    expect(avdResult.netMonthlyPayout).toBeGreaterThan(netWithTaxable() + 50)
  })

  it('Auszahlungsplan with positive payout returns starting before the twelfth contract year: full Unterschiedsbetrag', () => {
    const profile: PersonalProfile = { ...defaultProfile, age: 60, retirementAge: 67, childBirthYears: [] }
    const { avdResult } = simulateAvd({
      monthlyOwnContribution: OWN_CEILING / 12,
      payoutMode: 'certified_payout_plan',
      eligibility: { ...defaultAssumptions.altersvorsorgedepot.eligibility, ageAtContractStart: 60 },
    }, profile)
    const split = avdResult.certifiedPayoutTaxSplit!
    // Payout from 2033 for a 2027 contract crosses the twelve-year mark only
    // in 2039; the 2033 tax base takes the Unterschiedsbetrag in full.
    const unsubContributions = (OWN_CEILING - SUBSIDISED_OWN_CAP) * 6
    expect(split.unsubsidisedContributions).toBeCloseTo(unsubContributions, 6)
    const payoutReturn = avdResult.annualReturn - 0.005
    expect(payoutReturn).toBeGreaterThan(0)
    const unsubShare = split.unsubsidisedCapitalShare
    const unterschiedsbetrag = firstYearUnterschiedsbetrag(
      avdResult.grossMonthlyPayout * unsubShare,
      unsubContributions,
      avdResult.capitalAtRetirement * unsubShare,
      payoutReturn,
    )
    expect(split.monthlyTaxableAnnual).toBeCloseTo(
      avdResult.grossMonthlyPayout * 12 * (1 - unsubShare) + unterschiedsbetrag,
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

// ---------------------------------------------------------------------------
// Certified AV-Depot → AV-Depot transfer carries the known split (combine)
// ---------------------------------------------------------------------------

function baseWorkspace(avdMonthly: number, riesterMonthly = 0) {
  const v1 = {
    ...defaultAssumptions,
    bav: { ...defaultAssumptions.bav, monthlyGrossConversion: 0 },
    altersvorsorgedepot: { ...defaultAssumptions.altersvorsorgedepot, monthlyOwnContribution: avdMonthly },
    riester: { ...defaultAssumptions.riester, monthlyOwnContribution: riesterMonthly },
  }
  const profile = { ...defaultProfile, childBirthYears: [] }
  const ws = migrateV1ToV2(profile as unknown as Record<string, unknown>, v1 as unknown as Record<string, unknown>)
  ws.baseline.assumptions.etf = []
  ws.baseline.assumptions.insurance = []
  ws.baseline.assumptions.basisrente = []
  ws.baseline.assumptions.bav = []
  return ws
}

function basisResult<T extends ProductResult>(perInstance: Record<string, ProductResult[] | undefined>, id: string): T {
  return perInstance[id]!.find((r) => r.scenarioId === 'basis')! as T
}

describe('certified AV-Depot transfer — known §22 Nr. 5 split moves with the capital', () => {
  it('the receiving depot inherits the unsubsidised capital and contributions the source gave up', () => {
    const ws = baseWorkspace(OWN_CEILING / 12)
    ws.baseline.assumptions.riester = []
    const source = ws.baseline.assumptions.altersvorsorgedepot[0]
    const sourceId = source.instanceId
    const targetId = `${sourceId}-target`
    ws.baseline.assumptions.altersvorsorgedepot = [
      {
        ...source,
        transferEvents: [{ type: 'certified', year: 2035, sourceInstanceId: sourceId, targetInstanceId: targetId, amountEUR: 10_000 }],
      },
      // Target funded only within the subsidised ceiling.
      { ...source, instanceId: targetId, monthlyOwnContribution: 0, transferEvents: [] },
    ]
    ws.baseline.assumptions.visibleProducts = ['altersvorsorgedepot']
    const { perInstance } = simulatePortfolio(ws, rules)
    const src = basisResult<AltersvorsorgedepotProductResult>(perInstance, sourceId)
    const tgt = basisResult<AltersvorsorgedepotProductResult>(perInstance, targetId)

    const out = src.certifiedPayoutTaxSplit!.transfersOut
    expect(out).toHaveLength(1)
    expect(out[0].amount).toBeCloseTo(10_000, 6)
    expect(out[0].unsubsidisedContributions).toBeGreaterThan(0)

    // The source's unsubsidised value includes a gain on its principal.
    expect(out[0].unsubsidisedCapital).toBeGreaterThan(out[0].unsubsidisedContributions)

    const split = tgt.certifiedPayoutTaxSplit!
    // No unknown-history estimate for capital the source ledger knows.
    expect(split.assumedSubsidisedTransferCapital).toBe(0)
    expect(split.unsubsidisedContributions).toBeCloseTo(out[0].unsubsidisedContributions, 6)
    // §3 Nr. 55c: the gain would be taxable today, so the exemption moves it
    // into the target's Satz 1 part. Only the principal stays in Satz 2. The
    // target has no own payments, so the share holds until payout.
    const unsubShare = out[0].unsubsidisedContributions / out[0].amount
    expect(split.unsubsidisedCapitalShare).toBeCloseTo(unsubShare, 9)
    const unterschiedsbetrag = firstYearUnterschiedsbetrag(
      tgt.grossMonthlyPayout * unsubShare,
      out[0].unsubsidisedContributions,
      tgt.capitalAtRetirement * unsubShare,
      tgt.annualReturn - 0.005,
    )
    expect(split.monthlyTaxableAnnual).toBeCloseTo(
      tgt.grossMonthlyPayout * 12 * (1 - unsubShare) + unterschiedsbetrag * 0.5,
      6,
    )
    expect(split.monthlyTaxableShare).toBeLessThan(1)

    // Household tax base shrinks by the target's untaxed share.
    const ctx = combineContextFor(1_500)
    const combined = combinePortfolio(ws, [src, tgt], ctx)
    expect(combined.byInstance[targetId].taxShareAnnual)
      .toBeLessThan(combinePortfolio(ws, [src, { ...tgt, certifiedPayoutTaxSplit: undefined }], ctx).byInstance[targetId].taxShareAnnual)
  })

  it('a later return transfer does not change the tax basis, whatever the inventory order', () => {
    const run = (order: 'ab' | 'ba') => {
      const ws = baseWorkspace(OWN_CEILING / 12)
      ws.baseline.assumptions.riester = []
      const base = ws.baseline.assumptions.altersvorsorgedepot[0]
      const a = { ...base, instanceId: 'avd-a', monthlyOwnContribution: OWN_CEILING / 12 }
      const b = { ...base, instanceId: 'avd-b', monthlyOwnContribution: 0 }
      a.transferEvents = [{ type: 'certified', year: 2035, sourceInstanceId: 'avd-a', targetInstanceId: 'avd-b', amountEUR: 10_000 }]
      b.transferEvents = [{ type: 'certified', year: 2037, sourceInstanceId: 'avd-b', targetInstanceId: 'avd-a', amountEUR: 1_000 }]
      ws.baseline.assumptions.altersvorsorgedepot = order === 'ab' ? [a, b] : [b, a]
      ws.baseline.assumptions.visibleProducts = ['altersvorsorgedepot']
      const { perInstance } = simulatePortfolio(ws, rules)
      return {
        a: basisResult<AltersvorsorgedepotProductResult>(perInstance, 'avd-a').certifiedPayoutTaxSplit!,
        b: basisResult<AltersvorsorgedepotProductResult>(perInstance, 'avd-b').certifiedPayoutTaxSplit!,
      }
    }
    const ab = run('ab')
    const ba = run('ba')
    expect(ab.b.unsubsidisedContributions).toBeGreaterThan(0)
    expect(ab.b.assumedSubsidisedTransferCapital).toBe(0)
    expect(ab.b.unsubsidisedContributions).toBeCloseTo(ba.b.unsubsidisedContributions, 9)
    expect(ab.b.monthlyTaxableAnnual).toBeCloseTo(ba.b.monthlyTaxableAnnual, 9)
    expect(ab.a.unsubsidisedContributions).toBeCloseTo(ba.a.unsubsidisedContributions, 9)
    expect(ab.a.monthlyTaxableAnnual).toBeCloseTo(ba.a.monthlyTaxableAnnual, 9)
    // A gets back the share of B's principal that returns with the 1 000 EUR.
    expect(ab.a.assumedSubsidisedTransferCapital).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// Riester — compare singleton and combine with a new AV-Depot
// ---------------------------------------------------------------------------

function combineContextFor(grv: number): CombineContext {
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

describe('Riester — §22 Nr. 5 split', () => {
  const profile = { ...defaultProfile, childBirthYears: [] }
  const simulateRiesterSingleton = (monthlyOwnContribution: number) => {
    const result = simulateRetirementComparison(
      profile,
      {
        ...defaultAssumptions,
        riester: { ...defaultAssumptions.riester, monthlyOwnContribution },
        visibleProducts: ['riester'],
      },
      rules,
    )
    return {
      riester: result.products.find((p) => p.productId === 'riester' && p.scenarioId === 'basis') as RiesterProductResult,
      grv: result.statutoryPension.grossMonthlyPension,
    }
  }

  it('compare mode: payments within the 2 100 EUR ceiling stay fully taxable', () => {
    const { riester } = simulateRiesterSingleton(100)
    expect(riester.certifiedPayoutTaxSplit!.unsubsidisedContributions).toBe(0)
    expect(riester.certifiedPayoutTaxSplit!.monthlyTaxableShare).toBeCloseTo(1, 12)
  })

  it('compare mode: payments above the ceiling are taxed with the Ertragsanteil in the Leibrente', () => {
    const { riester, grv } = simulateRiesterSingleton(300)
    const split = riester.certifiedPayoutTaxSplit!
    expect(split.unsubsidisedContributions).toBeGreaterThan(0)
    expect(split.unsubsidisedRule).toBe('ertragsanteil')
    const grossAnnual = riester.grossMonthlyPayout * 12
    const s = split.unsubsidisedCapitalShare
    expect(split.monthlyTaxableAnnual).toBeCloseTo(grossAnnual * (1 - s) + grossAnnual * s * ertragsanteilByAge(67), 6)
    const health = defaultAssumptions.statutoryPension.retirementHealthStatus ?? 'kvdr'
    const payoutYear = rules.year + (profile.retirementAge - profile.age)
    const fullyTaxed = netCertifiedPensionPayoutFull(riester.grossMonthlyPayout, profile, rules, 0, payoutYear, grv, health, 'grv').netMonthly
    expect(riester.netMonthlyPayout).toBeGreaterThan(fullyTaxed)
  })

  it('combine mode: an existing Riester contract sharing the new-law ceiling with an AV-Depot keeps its unsubsidised payments apart', () => {
    const ws = baseWorkspace(150, 150)
    ws.baseline.assumptions.visibleProducts = ['altersvorsorgedepot', 'riester']
    const avdId = ws.baseline.assumptions.altersvorsorgedepot[0].instanceId
    const riesterId = ws.baseline.assumptions.riester[0].instanceId
    const { perInstance } = simulatePortfolio(ws, rules)
    const avd = basisResult<AltersvorsorgedepotProductResult>(perInstance, avdId)
    const riester = basisResult<RiesterProductResult>(perInstance, riesterId)
    // 3 600 EUR pooled own payments, 1 800 EUR subsidised, from 2027 to 2064.
    const unsub = avd.certifiedPayoutTaxSplit!.unsubsidisedContributions + riester.certifiedPayoutTaxSplit!.unsubsidisedContributions
    expect(unsub).toBeCloseTo((3_600 - SUBSIDISED_OWN_CAP) * 38, 0)
    expect(riester.certifiedPayoutTaxSplit!.unsubsidisedContributions).toBeGreaterThan(0)

    const ctx = combineContextFor(1_500)
    const combined = combinePortfolio(ws, [avd, riester], ctx)
    const fullyTaxed = combinePortfolio(ws, [avd, { ...riester, certifiedPayoutTaxSplit: undefined }], ctx)
    expect(combined.monthlyNetIncome).toBeGreaterThan(fullyTaxed.monthlyNetIncome)
  })
})

describe('Riester — recorded contract year drives the half rule (combine)', () => {
  const run = (contractStartYear: number) => {
    const ws = baseWorkspace(0, 300)
    ws.baseline.profile = { ...ws.baseline.profile, age: 61, retirementAge: 67, childBirthYears: [] }
    ws.baseline.assumptions.altersvorsorgedepot = []
    const inst = ws.baseline.assumptions.riester[0]
    ws.baseline.assumptions.riester = [{
      ...inst,
      contractStartYear,
      existingCapital: 0,
      currentValueEUR: undefined,
      payoutMode: 'zeitrente',
      zeitrenteYears: 20,
      partialCapitalPct: 0.3,
    }]
    ws.baseline.assumptions.visibleProducts = ['riester']
    const { perInstance } = simulatePortfolio(ws, rules)
    return basisResult<RiesterProductResult>(perInstance, inst.instanceId)
  }

  it('a 2010 contract paying out in 2032 halves the Unterschiedsbetrag; a 2025 contract does not', () => {
    const old = run(2010)
    const recent = run(2025)
    const oldSplit = old.certifiedPayoutTaxSplit!
    const recentSplit = recent.certifiedPayoutTaxSplit!
    // Same ledger: the contract year only moves the half rule.
    expect(oldSplit.unsubsidisedCapitalShare).toBeCloseTo(recentSplit.unsubsidisedCapitalShare, 12)
    expect(oldSplit.unsubsidisedContributions).toBeGreaterThan(0)
    const s = oldSplit.unsubsidisedCapitalShare

    // Zeitrente: subsidised part in full, Unterschiedsbetrag halved only for 2010.
    const subsidisedMonthly = old.grossMonthlyPayout * 12 * (1 - s)
    const fullMonthly = recentSplit.monthlyTaxableAnnual - subsidisedMonthly
    expect(fullMonthly).toBeGreaterThan(0)
    expect(oldSplit.monthlyTaxableAnnual - subsidisedMonthly).toBeCloseTo(fullMonthly * 0.5, 6)

    // Teilkapital: same rule on the lump sum.
    const lump = old.capitalAtRetirement * 0.3
    const fullLump = recentSplit.lumpSumTaxableAmount - lump * (1 - s)
    expect(fullLump).toBeGreaterThan(0)
    expect(oldSplit.lumpSumTaxableAmount - lump * (1 - s)).toBeCloseTo(fullLump * 0.5, 6)
    expect(old.afterTaxLumpSum!).toBeGreaterThanOrEqual(recent.afterTaxLumpSum!)
  })
})

// ---------------------------------------------------------------------------
// Transfer timing: half rule at transfer (BMF Rn. 167) and new tranche date
// at the target (BMF Rn. 161–162)
// ---------------------------------------------------------------------------

describe('certified transfer timing', () => {
  function riesterToAvd(riesterStartYear: number) {
    const ws = baseWorkspace(150, 300)
    // Age 56 in 2026: the 2034 transfer happens at 64, payout starts 2037.
    ws.baseline.profile = { ...ws.baseline.profile, age: 56, retirementAge: 67, childBirthYears: [] }
    const riester = ws.baseline.assumptions.riester[0]
    const avd = ws.baseline.assumptions.altersvorsorgedepot[0]
    ws.baseline.assumptions.riester = [{
      ...riester,
      contractStartYear: riesterStartYear,
      existingCapital: 0,
      currentValueEUR: undefined,
      fees: defaultAssumptions.altersvorsorgedepot.fees,
      transferEvents: [{ type: 'certified', year: 2034, sourceInstanceId: riester.instanceId, targetInstanceId: avd.instanceId, amountEUR: 10_000 }],
    }]
    ws.baseline.assumptions.altersvorsorgedepot = [{ ...avd, monthlyOwnContribution: 0, transferEvents: [] }]
    ws.baseline.assumptions.visibleProducts = ['altersvorsorgedepot', 'riester']
    const { perInstance } = simulatePortfolio(ws, rules)
    return {
      out: basisResult<RiesterProductResult>(perInstance, riester.instanceId).certifiedPayoutTaxSplit!.transfersOut[0],
      target: basisResult<AltersvorsorgedepotProductResult>(perInstance, avd.instanceId),
    }
  }

  it('a Riester source meeting the half rule at transfer exempts only half its gain (§3 Nr. 55c)', () => {
    // 2010 contract, transfer in 2034 at age 64: 24 years, past 60.
    const { out, target } = riesterToAvd(2010)
    const gain = out.unsubsidisedCapital - out.unsubsidisedContributions
    expect(gain).toBeGreaterThan(0)
    const split = target.certifiedPayoutTaxSplit!
    // Half the gain moves to Satz 1; the untaxed half stays as Satz 2 basis.
    expect(split.unsubsidisedContributions).toBeCloseTo(out.unsubsidisedContributions + gain / 2, 6)
    expect(split.unsubsidisedCapitalShare).toBeCloseTo((out.unsubsidisedCapital - gain / 2) / out.amount, 9)
  })

  it('a Riester source short of twelve years at transfer exempts its whole gain', () => {
    const { out, target } = riesterToAvd(2025)
    expect(out.unsubsidisedCapital).toBeGreaterThan(out.unsubsidisedContributions)
    const split = target.certifiedPayoutTaxSplit!
    expect(split.unsubsidisedContributions).toBeCloseTo(out.unsubsidisedContributions, 6)
    expect(split.unsubsidisedCapitalShare).toBeCloseTo(out.unsubsidisedContributions / out.amount, 9)
  })

  it('a recent transfer into an older Riester contract dates its Satz 2 balance to the transfer', () => {
    const run = (riesterStartYear: number) => {
      const ws = baseWorkspace(OWN_CEILING / 12, 300)
      ws.baseline.profile = { ...ws.baseline.profile, age: 60, retirementAge: 67, childBirthYears: [] }
      const riester = ws.baseline.assumptions.riester[0]
      const avd = ws.baseline.assumptions.altersvorsorgedepot[0]
      ws.baseline.assumptions.altersvorsorgedepot = [{
        ...avd,
        transferEvents: [{ type: 'certified', year: 2030, sourceInstanceId: avd.instanceId, targetInstanceId: riester.instanceId, amountEUR: 10_000 }],
      }]
      ws.baseline.assumptions.riester = [{
        ...riester,
        contractStartYear: riesterStartYear,
        monthlyOwnContribution: 0,
        existingCapital: 0,
        currentValueEUR: undefined,
        payoutMode: 'zeitrente',
        zeitrenteYears: 20,
        partialCapitalPct: 0.3,
        fees: defaultAssumptions.altersvorsorgedepot.fees,
        transferEvents: [],
      }]
      ws.baseline.assumptions.visibleProducts = ['altersvorsorgedepot', 'riester']
      const { perInstance } = simulatePortfolio(ws, rules)
      return basisResult<RiesterProductResult>(perInstance, riester.instanceId)
    }
    const old = run(2010)
    const recent = run(2025)
    const split = old.certifiedPayoutTaxSplit!
    expect(split.unsubsidisedContributions).toBeGreaterThan(0)
    // Only the transferred tranche holds Satz 2 money, so the receiving
    // contract's own date does not matter.
    expect(split.monthlyTaxableAnnual).toBeCloseTo(recent.certifiedPayoutTaxSplit!.monthlyTaxableAnnual, 9)
    expect(split.lumpSumTaxableAmount).toBeCloseTo(recent.certifiedPayoutTaxSplit!.lumpSumTaxableAmount, 9)

    // Payout in 2033, three years after the 2030 transfer: full Unterschiedsbetrag.
    const s = split.unsubsidisedCapitalShare
    const lump = old.capitalAtRetirement * 0.3
    const expectedLump = lump * (1 - s) + certifiedLumpSumTaxableAmount({
      amount: lump * s,
      unsubsidisedShare: 1,
      unsubsidisedContributions: split.unsubsidisedContributions * 0.3,
      ageAtPayout: 67,
      payoutYear: 2033,
      contractStartYear: 2030,
    })
    expect(split.lumpSumTaxableAmount).toBeCloseTo(expectedLump, 6)
    const halvedLump = lump * (1 - s) + certifiedLumpSumTaxableAmount({
      amount: lump * s,
      unsubsidisedShare: 1,
      unsubsidisedContributions: split.unsubsidisedContributions * 0.3,
      ageAtPayout: 67,
      payoutYear: 2033,
      contractStartYear: 2010,
    })
    expect(split.lumpSumTaxableAmount).toBeGreaterThan(halvedLump)

    const expectedMonthly = old.grossMonthlyPayout * 12 * (1 - s) + classifyCertifiedMonthlyIncome({
      grossMonthlyPayout: old.grossMonthlyPayout * s,
      unsubsidisedShare: 1,
      unsubsidisedContributions: split.unsubsidisedContributions * 0.7,
      lifelongAnnuity: false,
      retirementAge: 67,
      payoutYear: 2033,
      contractStartYear: 2030,
      monthlyCapital: old.capitalAtRetirement * 0.7 * s,
      payoutReturn: old.annualReturn - 0.005,
      payoutYears: 20,
    }).unsubsidisedTaxableAnnual
    expect(split.monthlyTaxableAnnual).toBeCloseTo(expectedMonthly, 6)
  })
})
