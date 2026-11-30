/**
 * #486 — basic KV/PV contributions are Sonderausgaben (§10 Abs. 1 Nr. 3 a/b EStG).
 *
 * Retirement income tax must deduct the KV/PV the retiree bears (GKV net of
 * the §106 SGB VI Zuschuss; PKV premium net of the same Zuschuss) before the
 * tariff. The deduction must also sit on both sides of every marginal
 * product-tax comparison, and combine mode must use the same base as compare
 * mode for the statutory pension.
 *
 * Source: https://www.gesetze-im-internet.de/estg/__10.html (fetched 2026-11-29).
 */
import { describe, expect, it } from 'vitest'
import { defaultAssumptions, defaultProfile } from '../data/defaultScenario'
import type { PersonalProfile, StatutoryPensionAssumptions } from '../domain'
import { de2026Rules } from '../rules/de2026'
import { projectStatutoryPension } from './grv'
import { calculateRetirementTax } from './retirementTax'
import {
  baselineRetirementKvPvDeductibleAnnual,
  calculateMonthlyRetirementPayout,
  calculateProfileRetirementKvPv,
  householdRetirementKvPvDeductibleAnnual,
  retirementContributionRates,
  retirementIncomeBase,
  retirementKvPvSources,
} from './retirementPayout'
import { calculateIncomeTax2026, calculateSolidarityTax } from './tax'
import { bavLumpSumBreakdown } from './bavPayout'
import { insuranceLumpSumBreakdown } from './insurancePayout'
import { combinePortfolio } from './portfolioCombine'
import { buildCombineContext } from './combineContext'
import type { Workspace } from '../domain/workspace'
import { migrateV1ToV2 } from '../storage'

const rules = de2026Rules

/** Retiree starting the pension in 2026 (age = retirementAge → retirementYear 2026). */
const retiree2026: PersonalProfile = {
  ...defaultProfile,
  age: 67,
  retirementAge: 67,
  childBirthYears: [],
  publicHealthInsurance: true,
  healthAdditionalContributionPct: 2.9,
}

const grvManual = (
  monthly: number,
  retirementHealthStatus: StatutoryPensionAssumptions['retirementHealthStatus'] = 'kvdr',
): StatutoryPensionAssumptions => ({
  ...defaultAssumptions.statutoryPension,
  pensionBaselineType: 'grv',
  manualMonthlyGross: monthly,
  // A 2026 retiree's Rentenbescheid: the amount already contains the Zugangsfaktor.
  manualMonthlyGrossBasis: 'rentenbeginn',
  includeGrvReduction: false,
  rentenwertGrowthRate: 0,
  retirementHealthStatus,
})

const grvOnlyTax = (monthly: number, deductibleKvPvAnnual: number) =>
  calculateRetirementTax(
    { ...retirementIncomeBase(2026, { grvBaselineMonthly: monthly }), deductibleKvPvAnnual },
    rules,
    'single',
  )

describe('#486 calculateRetirementTax — §10 Abs. 1 Nr. 3 EStG KV/PV deduction', () => {
  it('deducts the KV/PV from the zvE on top of the Pauschbeträge', () => {
    const without = grvOnlyTax(2000, 0)
    const withDeduction = grvOnlyTax(2000, 3108)
    expect(without.zuVersteuerndesEinkommen).toBe(20022)
    expect(withDeduction.vorsorgeaufwendungenKvPv).toBe(3108)
    expect(withDeduction.sonderausgaben).toBe(36) // §10c stays in addition
    expect(withDeduction.zuVersteuerndesEinkommen).toBe(20022 - 3108)
  })

  it('omitted or negative deduction leaves the legacy base unchanged', () => {
    const base = retirementIncomeBase(2026, { grvBaselineMonthly: 2000 })
    const { deductibleKvPvAnnual: _omit, ...legacy } = base
    void _omit
    expect(calculateRetirementTax(legacy, rules).zuVersteuerndesEinkommen).toBe(20022)
    expect(grvOnlyTax(2000, -50).vorsorgeaufwendungenKvPv).toBe(0)
  })
})

describe('#486 projectStatutoryPension — audit reproductions', () => {
  it('Codex H2: single, childless, KVdR, Zusatzbeitrag 2.9 %, 24 000 € GRV (2026 cohort)', () => {
    const r = projectStatutoryPension(retiree2026, rules, grvManual(2000), 0, 2026)
    // KV 8.75 % (half of 14.6 % + 2.9 %) + PV 4.2 % (childless) on 2 000 €.
    expect(r.kvPvMonthly).toBeCloseTo(259, 10)
    // zvE = 24 000 × 84 % − 102 − 36 − 3 108 = 16 914 → ESt 829 (was 1 576).
    expect(r.taxMonthly * 12).toBe(829)
    expect(r.netMonthlyPension).toBeCloseTo(1671.92, 2)
  })

  it('Claude H2: GRV 2 000 €/month, one child (PV 3.6 %), Rentenbeginn 2026', () => {
    const profile = { ...retiree2026, childBirthYears: [1990] }
    const r = projectStatutoryPension(profile, rules, grvManual(2000), 0, 2026)
    // KV 8.75 % + PV 3.6 % = 12.35 % × 24 000 = 2 964.
    expect(r.kvPvMonthly * 12).toBeCloseTo(2964, 8)
    // zvE 20 022 − 2 964 = 17 058 → ESt 862 (was 1 576).
    expect(grvOnlyTax(2000, 2964).zuVersteuerndesEinkommen).toBe(17058)
    expect(r.taxMonthly * 12).toBe(862)
  })

  it('freiwillig GKV deducts the §240 contribution net of the §106 Zuschuss', () => {
    // Below the BBG the net GRV burden equals the KVdR half rate, so the
    // deductible amount — and the tax — match KVdR.
    const kvdr = projectStatutoryPension(retiree2026, rules, grvManual(2000, 'kvdr'), 0, 2026)
    const frw = projectStatutoryPension(retiree2026, rules, grvManual(2000, 'freiwillig_gkv'), 0, 2026)
    expect(frw.kvPvMonthly).toBeCloseTo(kvdr.kvPvMonthly, 10)
    expect(frw.taxMonthly).toBe(kvdr.taxMonthly)
    expect(frw.taxMonthly * 12).toBe(grvOnlyTax(2000, frw.kvPvMonthly * 12).totalTaxAnnual)
  })

  it('PKV deducts the premium net of the §106 SGB VI Zuschuss', () => {
    const pkv = { ...retiree2026, publicHealthInsurance: false, pkvMonthlyPremium: 500, pPVMonthlyPremium: 60 }
    const r = projectStatutoryPension(pkv, rules, grvManual(2000), 0, 2026)
    // Zuschuss = min(2 000 × (14.6 % + 2.9 %) / 2, 500 / 2) = 175.
    expect(r.pkvRetirementMonthlyCost).toBeCloseTo(560 - 175, 10)
    expect(r.kvPvMonthly).toBe(0)
    expect(r.taxMonthly * 12).toBe(grvOnlyTax(2000, (560 - 175) * 12).totalTaxAnnual)
    expect(r.taxMonthly * 12).toBeLessThan(grvOnlyTax(2000, 0).totalTaxAnnual)
  })
})

describe('#486 product marginal tax uses the same deductible base', () => {
  const grvMonthly = 2000

  it('baseline helper matches the GRV projection for KVdR, freiwillig GKV and PKV', () => {
    const pkv = { ...retiree2026, publicHealthInsurance: false, pkvMonthlyPremium: 500, pPVMonthlyPremium: 60 }
    const cases = [
      { profile: retiree2026, status: 'kvdr' as const },
      { profile: retiree2026, status: 'freiwillig_gkv' as const },
      { profile: pkv, status: 'pkv' as const },
    ]
    for (const { profile, status } of cases) {
      const grv = projectStatutoryPension(
        profile, rules, grvManual(grvMonthly, status === 'pkv' ? 'kvdr' : status), 0, 2026,
      )
      const helper = baselineRetirementKvPvDeductibleAnnual({
        profile, rules, retirementYear: 2026, healthStatus: status,
        grvBaselineMonthly: grvMonthly, otherMonthlyIncome: 0,
      })
      expect(helper).toBeCloseTo((grv.kvPvMonthly + grv.pkvRetirementMonthlyCost) * 12, 8)
    }
  })

  it('§22 Nr. 5 payout (KVdR, no own KV/PV): deduction on both sides', () => {
    const r = calculateMonthlyRetirementPayout({
      rules, retirementYear: 2026, grvBaselineMonthly: grvMonthly, otherMonthlyIncome: 0,
      grossMonthlyPayout: 500, taxChannel: 'other', kvPvChannel: 'freiwillig_other',
      profile: retiree2026, healthStatus: 'kvdr',
    })
    const grv = projectStatutoryPension(retiree2026, rules, grvManual(grvMonthly), 0, 2026)
    const baseDeduct = grv.kvPvMonthly * 12
    const base = { ...retirementIncomeBase(2026, { grvBaselineMonthly: grvMonthly }), deductibleKvPvAnnual: baseDeduct }
    const expected =
      calculateRetirementTax({ ...base, otherTaxableAnnual: 6000 }, rules).totalTaxAnnual -
      calculateRetirementTax(base, rules).totalTaxAnnual
    expect(r.kvPvMonthly).toBe(0)
    expect(r.marginalTaxAnnual).toBe(expected)
    // Baseline side matches the GRV projection's own tax.
    expect(calculateRetirementTax(base, rules).totalTaxAnnual).toBe(grv.taxMonthly * 12)
  })

  it('bAV Versorgungsbezug (KVdR): the payout KV/PV joins the "with" side only', () => {
    const r = calculateMonthlyRetirementPayout({
      rules, retirementYear: 2026, grvBaselineMonthly: grvMonthly, otherMonthlyIncome: 0,
      grossMonthlyPayout: 800, taxChannel: 'bav_pension', kvPvChannel: 'bav_versorgungsbezug',
      profile: retiree2026, healthStatus: 'kvdr',
    })
    const baseDeduct = baselineRetirementKvPvDeductibleAnnual({
      profile: retiree2026, rules, retirementYear: 2026, healthStatus: 'kvdr',
      grvBaselineMonthly: grvMonthly, otherMonthlyIncome: 0,
    })
    const base = { ...retirementIncomeBase(2026, { grvBaselineMonthly: grvMonthly }), deductibleKvPvAnnual: baseDeduct }
    const expected =
      calculateRetirementTax(
        { ...base, bavPensionAnnual: 9600, deductibleKvPvAnnual: baseDeduct + r.kvPvMonthly * 12 },
        rules,
      ).totalTaxAnnual - calculateRetirementTax(base, rules).totalTaxAnnual
    expect(r.kvPvMonthly).toBeGreaterThan(0)
    expect(r.marginalTaxAnnual).toBe(expected)
    // Without the payout's own KV/PV deduction the marginal tax would be higher.
    const withoutOwnDeduction =
      calculateRetirementTax({ ...base, bavPensionAnnual: 9600 }, rules).totalTaxAnnual -
      calculateRetirementTax(base, rules).totalTaxAnnual
    expect(r.marginalTaxAnnual).toBeLessThan(withoutOwnDeduction)
  })

  it('freiwillig GKV §22 Nr. 5 payout: own §240 KV/PV is deductible', () => {
    const r = calculateMonthlyRetirementPayout({
      rules, retirementYear: 2026, grvBaselineMonthly: grvMonthly, otherMonthlyIncome: 0,
      grossMonthlyPayout: 500, taxChannel: 'other', kvPvChannel: 'freiwillig_other',
      profile: retiree2026, healthStatus: 'freiwillig_gkv',
    })
    const baseDeduct = baselineRetirementKvPvDeductibleAnnual({
      profile: retiree2026, rules, retirementYear: 2026, healthStatus: 'freiwillig_gkv',
      grvBaselineMonthly: grvMonthly, otherMonthlyIncome: 0,
    })
    const base = { ...retirementIncomeBase(2026, { grvBaselineMonthly: grvMonthly }), deductibleKvPvAnnual: baseDeduct }
    const expected =
      calculateRetirementTax(
        { ...base, otherTaxableAnnual: 6000, deductibleKvPvAnnual: baseDeduct + r.kvPvMonthly * 12 },
        rules,
      ).totalTaxAnnual - calculateRetirementTax(base, rules).totalTaxAnnual
    expect(r.kvPvMonthly).toBeGreaterThan(0)
    expect(r.marginalTaxAnnual).toBe(expected)
  })
})

describe('#486 combine mode deducts the household KV/PV (paired with compare mode)', () => {
  const emptyWorkspace = (): Workspace => {
    const ws = migrateV1ToV2(
      retiree2026 as unknown as Record<string, unknown>,
      defaultAssumptions as unknown as Record<string, unknown>,
    )
    ws.baseline.assumptions.etf = []
    ws.baseline.assumptions.bav = []
    ws.baseline.assumptions.insurance = []
    ws.baseline.assumptions.basisrente = []
    ws.baseline.assumptions.altersvorsorgedepot = []
    ws.baseline.assumptions.riester = []
    return ws
  }

  it.each(['kvdr', 'freiwillig_gkv'] as const)(
    'statutory-only household (%s): combine GRV net equals compare-mode GRV net',
    (status) => {
      const compare = projectStatutoryPension(retiree2026, rules, grvManual(2000, status), 0, 2026)
      const ctx = buildCombineContext({
        profile: retiree2026,
        rules,
        statutoryPension: grvManual(2000, status),
        grvGrossMonthlyPension: compare.grossMonthlyPension,
        hasPartner: false,
      })
      const combined = combinePortfolio(emptyWorkspace(), [], ctx)
      expect(combined.aggregateTax.vorsorgeaufwendungenKvPv).toBeCloseTo(compare.kvPvMonthly * 12, 8)
      expect(combined.aggregateTax.totalTaxAnnual).toBe(compare.taxMonthly * 12)
      expect(combined.statutoryPensionMonthlyNet).toBeCloseTo(compare.netMonthlyPension, 8)
    },
  )

  it('PKV household: combine deducts the PKV cost net of the §106 Zuschuss', () => {
    const pkv = { ...retiree2026, publicHealthInsurance: false, pkvMonthlyPremium: 500, pPVMonthlyPremium: 60 }
    const compare = projectStatutoryPension(pkv, rules, grvManual(2000), 0, 2026)
    const ctx = buildCombineContext({
      profile: pkv,
      rules,
      statutoryPension: grvManual(2000),
      grvGrossMonthlyPension: compare.grossMonthlyPension,
      hasPartner: false,
    })
    const combined = combinePortfolio(emptyWorkspace(), [], ctx)
    expect(combined.aggregateTax.vorsorgeaufwendungenKvPv).toBeCloseTo((560 - 175) * 12, 8)
    expect(combined.aggregateTax.totalTaxAnnual).toBe(compare.taxMonthly * 12)
  })
})

describe('#486 review: BBG displacement, signed deltas, pension type, payout-year lump sums', () => {
  const marginal = (input: Partial<Parameters<typeof calculateMonthlyRetirementPayout>[0]>) =>
    calculateMonthlyRetirementPayout({
      rules, retirementYear: 2026, grvBaselineMonthly: 0, otherMonthlyIncome: 0,
      grossMonthlyPayout: 0, taxChannel: 'other', kvPvChannel: 'bav_versorgungsbezug',
      profile: retiree2026, healthStatus: 'kvdr', ...input,
    })

  it('at the BBG the "with" side deducts only the real household increase', () => {
    // Freiwillig GKV, GRV 5 500 €/month, fully taxable bAV 1 000 €/month: the
    // ceiling binds, so the bAV displaces contributions already paid on the GRV.
    const household = { profile: retiree2026, rules, retirementYear: 2026,
      healthStatus: 'freiwillig_gkv' as const, grvBaselineMonthly: 5500, otherMonthlyIncome: 0 }
    const without = householdRetirementKvPvDeductibleAnnual(household)
    const withBav = householdRetirementKvPvDeductibleAnnual({ ...household, addedBavMonthly: 1000 })
    const r = marginal({ grvBaselineMonthly: 5500, grossMonthlyPayout: 1000, healthStatus: 'freiwillig_gkv' })
    // The bAV's allocated cash charge overstates the household increase.
    expect(withBav - without).toBeLessThan(r.kvPvMonthly * 12)
    const base = { ...retirementIncomeBase(2026, { grvBaselineMonthly: 5500 }), deductibleKvPvAnnual: without }
    const expected =
      calculateRetirementTax({ ...base, otherTaxableAnnual: 12000, deductibleKvPvAnnual: withBav }, rules)
        .totalTaxAnnual - calculateRetirementTax(base, rules).totalTaxAnnual
    expect(r.marginalTaxAnnual).toBe(expected)
  })

  it('compare-mode marginal tax is signed when the deduction outweighs the taxable share', () => {
    // Freiwillig GKV private Leibrente: full §240 KV/PV, Ertragsanteil 17 % taxable at 67.
    const r = calculateMonthlyRetirementPayout({
      rules, retirementYear: 2026, grvBaselineMonthly: 2500, otherMonthlyIncome: 0,
      grossMonthlyPayout: 1000, taxableAnnualOverride: 12000 * 0.17,
      taxChannel: 'private_insurance', privateInsuranceTaxMode: 'ertragsanteil',
      kvPvChannel: 'freiwillig_other', profile: retiree2026, healthStatus: 'freiwillig_gkv',
    })
    expect(r.marginalTaxAnnual).toBeLessThan(0)
    expect(r.netMonthly).toBeCloseTo(1000 - r.kvPvMonthly - r.marginalTaxAnnual / 12, 10)
    expect(r.netMonthly).toBeGreaterThan(1000 - r.kvPvMonthly)
  })

  it.each(['versorgungswerk', 'beamtenpension'] as const)(
    'baseline deduction follows the %s projection (no GRV §106 subsidy, Versorgungsbezug routing)',
    (pensionBaselineType) => {
      const assumptions = { ...grvManual(3000), pensionBaselineType }
      const pkv = { ...retiree2026, publicHealthInsurance: false, pkvMonthlyPremium: 700, pPVMonthlyPremium: 60 }
      for (const profile of [retiree2026, pkv]) {
        const projection = projectStatutoryPension(profile, rules, assumptions, 0, 2026)
        const helper = baselineRetirementKvPvDeductibleAnnual({
          profile, rules, retirementYear: 2026, healthStatus: profile.publicHealthInsurance ? 'kvdr' : 'pkv',
          grvBaselineMonthly: 3000, otherMonthlyIncome: 0, pensionBaselineType,
        })
        expect(helper).toBeCloseTo((projection.kvPvMonthly + projection.pkvRetirementMonthlyCost) * 12, 8)
      }
      // PKV: 760 €/month premiums, no subsidy → 9 120 €/year.
      expect(baselineRetirementKvPvDeductibleAnnual({
        profile: pkv, rules, retirementYear: 2026, healthStatus: 'pkv',
        grvBaselineMonthly: 3000, otherMonthlyIncome: 0, pensionBaselineType,
      })).toBeCloseTo(9120, 8)
    },
  )

  it('bAV lump sum deducts the payout-year share of the §229 spread', () => {
    // Fully taxable 120 000 € capital, GRV 2 500 €/month, KVdR.
    const lump = bavLumpSumBreakdown(120_000, retiree2026, rules, 0, true, 2026, 'voll_versorgungsbezug', 2500)
    const household = { profile: retiree2026, rules, retirementYear: 2026,
      healthStatus: 'kvdr' as const, grvBaselineMonthly: 2500, otherMonthlyIncome: 0 }
    const without = householdRetirementKvPvDeductibleAnnual(household)
    const withYear = householdRetirementKvPvDeductibleAnnual({ ...household, addedBavMonthly: 1000 })
    expect(withYear - without).toBeGreaterThan(2000) // ≈ one year of KV/PV on 1 000 €/month
    const base = {
      ...retirementIncomeBase(2026, { grvBaselineMonthly: 2500 }),
      bavIsLumpSum: true, deductibleKvPvAnnual: without,
    }
    const expected =
      calculateRetirementTax({ ...base, bavPensionAnnual: 120_000, deductibleKvPvAnnual: withYear }, rules)
        .totalTaxAnnual - calculateRetirementTax(base, rules).totalTaxAnnual
    expect(lump.incomeTax).toBe(expected)
  })

  it('private-insurance lump sum (freiwillig) deducts its one-off KV/PV in the payout year', () => {
    const lump = insuranceLumpSumBreakdown(100_000, 60_000, 'halbeinkuenfte', rules, 0, 2026, retiree2026, false, 2500)
    const noDeductionTax =
      calculateRetirementTax({
        ...retirementIncomeBase(2026, { grvBaselineMonthly: 2500 }),
        privateInsuranceTaxMode: 'halbeinkuenfte',
        privateInsuranceTaxableAnnual: 40_000,
        deductibleKvPvAnnual: baselineRetirementKvPvDeductibleAnnual({
          profile: retiree2026, rules, retirementYear: 2026, healthStatus: 'freiwillig_gkv',
          grvBaselineMonthly: 2500, otherMonthlyIncome: 0,
        }),
      }, rules).totalTaxAnnual - grvOnlyTax(2500, baselineRetirementKvPvDeductibleAnnual({
        profile: retiree2026, rules, retirementYear: 2026, healthStatus: 'freiwillig_gkv',
        grvBaselineMonthly: 2500, otherMonthlyIncome: 0,
      })).totalTaxAnnual
    expect(lump.kvPv).toBeGreaterThan(0)
    expect(lump.incomeTax).toBeLessThan(noDeductionTax)
  })
})

describe('#486 review round 2: KV/PV schedules, shared routing, Soli after §34', () => {
  it('pAV capital (freiwillig) uses the 1/120 schedule for cash and the payout-year deduction', () => {
    // 100 000 € capital, 60 000 € paid in, GRV 2 500 €/month.
    const lump = insuranceLumpSumBreakdown(100_000, 60_000, 'halbeinkuenfte', rules, 0, 2026, retiree2026, false, 2500)
    const { healthRate, careRate } = retirementContributionRates(retiree2026, rules, 2026)
    // 833 €/month + 2 500 € GRV stays below the BBG: the whole capital at the full §240 rate.
    expect(lump.kvPv).toBeCloseTo(100_000 * (healthRate + careRate), 6)
    const baseline = baselineRetirementKvPvDeductibleAnnual({
      profile: retiree2026, rules, retirementYear: 2026, healthStatus: 'freiwillig_gkv',
      grvBaselineMonthly: 2500, otherMonthlyIncome: 0,
    })
    const base = {
      ...retirementIncomeBase(2026, { grvBaselineMonthly: 2500, privateInsuranceTaxMode: 'halbeinkuenfte' }),
      deductibleKvPvAnnual: baseline,
    }
    const payoutYearKvPv = 12 * (100_000 / 120) * (healthRate + careRate)
    const expected =
      calculateRetirementTax({ ...base, privateInsuranceTaxableAnnual: 40_000, deductibleKvPvAnnual: baseline + payoutYearKvPv }, rules)
        .totalTaxAnnual - calculateRetirementTax(base, rules).totalTaxAnnual
    expect(lump.incomeTax).toBeCloseTo(expected, 8)
  })

  it('bAV cash charge and deduction share the Versorgungswerk routing (KVdR, monthly + lump sum)', () => {
    const sources = (addedBavMonthly: number) => retirementKvPvSources({
      healthStatus: 'kvdr', grvBaselineMonthly: 5600, otherMonthlyIncome: 0,
      pensionBaselineType: 'versorgungswerk', addedBavMonthly,
    })
    const withBav = calculateProfileRetirementKvPv(retiree2026, rules, 2026, sources(1000))
    const r = calculateMonthlyRetirementPayout({
      rules, retirementYear: 2026, grvBaselineMonthly: 5600, otherMonthlyIncome: 0,
      grossMonthlyPayout: 1000, taxChannel: 'bav_pension', kvPvChannel: 'bav_versorgungsbezug',
      profile: retiree2026, healthStatus: 'kvdr', pensionBaselineType: 'versorgungswerk',
    })
    expect(r.kvPvMonthly).toBeCloseTo(withBav.bavKvMonthly + withBav.bavPvMonthly, 10)
    // §226 Abs. 2 Satz 2: the Freibetrag belongs to the bAV alone; the aggregate
    // (5 600 + 802.25) exceeds the BBG, so KV and PV are scaled to it.
    const { healthRate, careRate } = retirementContributionRates(retiree2026, rules, 2026)
    const kvBase = 1000 - rules.socialSecurity.kvFreibetragVersorgungMonthly
    const bbgKv = rules.socialSecurity.healthAndCareCapMonth
    const bbgPv = rules.socialSecurity.careCapMonth
    expect(r.kvPvMonthly).toBeCloseTo(
      kvBase * Math.min(1, bbgKv / (5600 + kvBase)) * healthRate + 1000 * Math.min(1, bbgPv / 6600) * careRate,
      8,
    )

    const lump = bavLumpSumBreakdown(
      120_000, retiree2026, rules, 0, true, 2026, 'voll_versorgungsbezug', 5600, 'versorgungswerk',
    )
    const lumpLine = calculateProfileRetirementKvPv(retiree2026, rules, 2026, sources(1000))
    expect(lump.kvPv).toBeCloseTo((lumpLine.bavKvMonthly + lumpLine.bavPvMonthly) * 120, 6)
  })

  it('Fünftelregelung charges Soli on the annual ESt after §34 (negative remaining zvE)', () => {
    // Single PKV retiree, 760 €/month premiums, no other income, 250 000 € Direktzusage.
    const pkv = { ...retiree2026, publicHealthInsurance: false, pkvMonthlyPremium: 700, pPVMonthlyPremium: 60 }
    const lump = bavLumpSumBreakdown(250_000, pkv, rules, 0, true, 2026, 'fuenftelregelung', 0, 'none')
    const wholeZvE = calculateRetirementTax({
      ...retirementIncomeBase(2026), bavPensionAnnual: 250_000, bavIsLumpSum: true, deductibleKvPvAnnual: 760 * 12,
    }, rules).zuVersteuerndesEinkommen
    const est = 5 * calculateIncomeTax2026(wholeZvE / 5, rules)
    const soli = calculateSolidarityTax(est, rules, 'single')
    expect(soli).toBeGreaterThan(0)
    expect(lump.incomeTax).toBeCloseTo(est + soli, 8)
  })

  it('Fünftelregelung (positive remaining zvE) also assesses Soli on the annual ESt', () => {
    const lump = bavLumpSumBreakdown(250_000, retiree2026, rules, 0, true, 2026, 'fuenftelregelung', 2500)
    const household = { profile: retiree2026, rules, retirementYear: 2026,
      healthStatus: 'kvdr' as const, grvBaselineMonthly: 2500, otherMonthlyIncome: 0 }
    const without = householdRetirementKvPvDeductibleAnnual(household)
    const withYear = householdRetirementKvPvDeductibleAnnual({ ...household, addedBavMonthly: 250_000 / 120 })
    const baseline = { ...retirementIncomeBase(2026, { grvBaselineMonthly: 2500 }), deductibleKvPvAnnual: without }
    const rest = { ...baseline, deductibleKvPvAnnual: withYear }
    const restEst = calculateRetirementTax(rest, rules).einkommensteuer
    const fifthEst = calculateRetirementTax({ ...rest, bavPensionAnnual: 50_000, bavIsLumpSum: true }, rules).einkommensteuer
    const est = restEst + 5 * (fifthEst - restEst)
    const expected = est + calculateSolidarityTax(est, rules, 'single') - calculateRetirementTax(baseline, rules).totalTaxAnnual
    expect(lump.incomeTax).toBeCloseTo(expected, 8)
  })
})

describe('#486 review round 3: KVdR other income, §226 Abs. 2 Satz 2 Freibetrag', () => {
  const household = (grv: number, other: number, addedBavMonthly = 0) => householdRetirementKvPvDeductibleAnnual({
    profile: retiree2026, rules, retirementYear: 2026, healthStatus: 'kvdr',
    grvBaselineMonthly: grv, otherMonthlyIncome: other, addedBavMonthly,
  })

  it.each([
    [3000, 3000],
    [5000, 1000],
  ])('monthly bAV: KVdR other income (GRV %d, other %d) does not shrink the deduction', (grv, other) => {
    const r = calculateMonthlyRetirementPayout({
      rules, retirementYear: 2026, grvBaselineMonthly: grv, otherMonthlyIncome: other,
      grossMonthlyPayout: 1000, taxChannel: 'other', kvPvChannel: 'bav_versorgungsbezug',
      profile: retiree2026, healthStatus: 'kvdr',
    })
    // Other income owes no KVdR contribution, so it must not change the increase.
    const without = household(grv, other)
    const withBav = household(grv, other, 1000)
    expect(withBav - without).toBeCloseTo(household(grv, 0, 1000) - household(grv, 0), 8)
    const base = {
      ...retirementIncomeBase(2026, { grvBaselineMonthly: grv, otherTaxableAnnual: other * 12 }),
      deductibleKvPvAnnual: without,
    }
    const expected =
      calculateRetirementTax({ ...base, otherTaxableAnnual: other * 12 + 12000, deductibleKvPvAnnual: withBav }, rules)
        .totalTaxAnnual - calculateRetirementTax(base, rules).totalTaxAnnual
    expect(r.marginalTaxAnnual).toBe(expected)
  })

  it('reviewer case: GRV 3 000, bAV 1 000, other 3 000 → cash charge equals the deduction increase', () => {
    expect(household(3000, 3000, 1000) - household(3000, 3000)).toBeCloseTo(2188.72, 2)
    // KVdR-exempt other income takes no BBG headroom: GRV + bAV stay below the
    // ceiling, so the bAV is charged its full KV/PV — the amount deducted.
    const r = calculateMonthlyRetirementPayout({
      rules, retirementYear: 2026, grvBaselineMonthly: 3000, otherMonthlyIncome: 3000,
      grossMonthlyPayout: 1000, taxChannel: 'other', kvPvChannel: 'bav_versorgungsbezug',
      profile: retiree2026, healthStatus: 'kvdr',
    })
    expect(r.kvPvMonthly * 12).toBeCloseTo(household(3000, 3000, 1000) - household(3000, 3000), 8)
    expect(r.kvPvMonthly).toBeCloseTo(
      calculateMonthlyRetirementPayout({
        rules, retirementYear: 2026, grvBaselineMonthly: 3000, otherMonthlyIncome: 0,
        grossMonthlyPayout: 1000, taxChannel: 'other', kvPvChannel: 'bav_versorgungsbezug',
        profile: retiree2026, healthStatus: 'kvdr',
      }).kvPvMonthly,
      10,
    )
    const lump = bavLumpSumBreakdown(120_000, retiree2026, rules, 3000 * 12, true, 2026, 'voll_versorgungsbezug', 3000)
    expect(lump.kvPv / 10).toBeCloseTo(household(3000, 3000, 1000) - household(3000, 3000), 6)
  })

  it('bAV lump sum: KVdR other income does not shrink the payout-year deduction', () => {
    const lump = bavLumpSumBreakdown(120_000, retiree2026, rules, 3000 * 12, true, 2026, 'voll_versorgungsbezug', 3000)
    const without = household(3000, 3000)
    const withYear = without + (household(3000, 0, 1000) - household(3000, 0))
    const base = {
      bavPensionAnnual: 3000 * 12, bavIsLumpSum: true, statutoryPensionAnnual: 3000 * 12,
      privateInsuranceTaxableAnnual: 0, privateInsuranceTaxMode: 'abgeltungsteuer' as const,
      otherTaxableAnnual: 0, retirementYear: 2026, deductibleKvPvAnnual: without,
    }
    const expected =
      calculateRetirementTax({ ...base, bavPensionAnnual: 3000 * 12 + 120_000, deductibleKvPvAnnual: withYear }, rules)
        .totalTaxAnnual - calculateRetirementTax(base, rules).totalTaxAnnual
    expect(lump.incomeTax).toBe(expected)
  })

  it('Versorgungswerk does not consume the bAV Freibetrag (below the BBG)', () => {
    // VW 2 500 + bAV 1 000, Zusatzbeitrag 2.9 %, childless PV.
    const r = calculateMonthlyRetirementPayout({
      rules, retirementYear: 2026, grvBaselineMonthly: 2500, otherMonthlyIncome: 0,
      grossMonthlyPayout: 1000, taxChannel: 'bav_pension', kvPvChannel: 'bav_versorgungsbezug',
      profile: retiree2026, healthStatus: 'kvdr', pensionBaselineType: 'versorgungswerk',
    })
    expect(r.kvPvMonthly).toBeCloseTo(182.39, 2)
    const lump = bavLumpSumBreakdown(
      120_000, retiree2026, rules, 0, true, 2026, 'voll_versorgungsbezug', 2500, 'versorgungswerk',
    )
    expect(lump.kvPv).toBeCloseTo(182.39 * 120, 0)
  })
})
