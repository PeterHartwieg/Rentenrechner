/**
 * #494 — §77 SGB VI Zugangsfaktor and the legal earliest claiming age.
 *
 * Sources (fetched 2026-11-29):
 *   https://www.gesetze-im-internet.de/sgb_6/__77.html  (0.003 / 0.005 per month)
 *   https://www.gesetze-im-internet.de/sgb_6/__235.html (Regelaltersgrenze transition)
 *   https://www.gesetze-im-internet.de/sgb_6/__236.html (langjährig Versicherte from 63)
 *   https://www.gesetze-im-internet.de/sgb_6/__236b.html (45 Jahre, transition to 65)
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { defaultAssumptions, defaultProfile } from '../data/defaultScenario'
import { runCombineSimulation } from '../app/useCombineSimulation'
import { migrateV1ToV2 } from '../storage'
import { simulateRetirementComparison } from './simulate'
import type { PersonalProfile, StatutoryPensionAssumptions } from '../domain'
import { de2026Rules } from '../rules/de2026'
import { projectStatutoryPension } from './grv'
import {
  besondersLangjaehrigAgeMonths,
  grvClaimInfo,
  regelaltersgrenzeMonths,
} from './grvZugangsfaktor'
import { calculateBavFunding } from './salary'
import { validateState } from '../utils/scenarioSchema'

// The profile age describes the person today: pin "today" so birth cohorts are stable.
beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-06-30T12:00:00'))
})
afterAll(() => vi.useRealTimers())

const RULES = { ...de2026Rules, socialSecurity: { ...de2026Rules.socialSecurity, aktuellerRentenwert: 42.52 } }

function profile(overrides?: Partial<PersonalProfile>): PersonalProfile {
  return {
    age: 40, // born 1986 → Regelaltersgrenze 67
    retirementAge: 67,
    grossSalaryYear: 0,
    taxClass: 1,
    childBirthYears: [],
    churchTax: false,
    publicHealthInsurance: true,
    healthAdditionalContributionPct: 2.9,
    pkvMonthlyPremium: 0,
    pPVMonthlyPremium: 0,
    desiredNetMonthlyPension: 0,
    ...overrides,
  }
}

function sp(overrides?: Partial<StatutoryPensionAssumptions>): StatutoryPensionAssumptions {
  return {
    pensionBaselineType: 'grv',
    manualMonthlyGross: null,
    currentEntgeltpunkte: 45,
    includeGrvReduction: false,
    annualSalaryGrowthRate: 0,
    rentenwertGrowthRate: 0,
    ...overrides,
  }
}

function project(p: PersonalProfile, a: StatutoryPensionAssumptions, grvReduction = 0) {
  return projectStatutoryPension(p, RULES, a, grvReduction, RULES.year + p.retirementAge - p.age)
}

describe('Regelaltersgrenze and besonders-langjährig age by cohort', () => {
  it('follows §235 Abs. 2 / §35 SGB VI', () => {
    expect(regelaltersgrenzeMonths(1946)).toBe(65 * 12)
    expect(regelaltersgrenzeMonths(1947)).toBe(65 * 12 + 1)
    expect(regelaltersgrenzeMonths(1958)).toBe(66 * 12)
    expect(regelaltersgrenzeMonths(1959)).toBe(66 * 12 + 2)
    expect(regelaltersgrenzeMonths(1963)).toBe(66 * 12 + 10)
    expect(regelaltersgrenzeMonths(1964)).toBe(67 * 12)
    expect(regelaltersgrenzeMonths(1990)).toBe(67 * 12)
  })

  it('follows §236b Abs. 2 / §38 SGB VI', () => {
    expect(besondersLangjaehrigAgeMonths(1952)).toBe(63 * 12)
    expect(besondersLangjaehrigAgeMonths(1953)).toBe(63 * 12 + 2)
    expect(besondersLangjaehrigAgeMonths(1963)).toBe(64 * 12 + 10)
    expect(besondersLangjaehrigAgeMonths(1964)).toBe(65 * 12)
  })
})

describe('grvClaimInfo', () => {
  it('1964+ cohort at 63: 48 months early → factor 0.856', () => {
    const c = grvClaimInfo({ ageReferenceYear: 2026, age: 40, retirementAge: 63 })
    expect(c.birthYear).toBe(1986)
    expect(c.claimable).toBe(true)
    expect(c.monthsEarly).toBe(48)
    expect(c.monthsLate).toBe(0)
    expect(c.zugangsfaktor).toBeCloseTo(0.856, 12)
  })

  it('1964+ cohort at 67: factor 1.0', () => {
    const c = grvClaimInfo({ ageReferenceYear: 2026, age: 40, retirementAge: 67 })
    expect(c.monthsEarly).toBe(0)
    expect(c.monthsLate).toBe(0)
    expect(c.zugangsfaktor).toBe(1)
  })

  it('1964+ cohort at 70: 36 months late → factor 1.18', () => {
    const c = grvClaimInfo({ ageReferenceYear: 2026, age: 40, retirementAge: 70 })
    expect(c.monthsLate).toBe(36)
    expect(c.zugangsfaktor).toBeCloseTo(1.18, 12)
  })

  it('below 63: not claimable, factor 0', () => {
    for (const retirementAge of [55, 60, 62]) {
      const c = grvClaimInfo({ ageReferenceYear: 2026, age: 40, retirementAge })
      expect(c.claimable).toBe(false)
      expect(c.zugangsfaktor).toBe(0)
    }
  })

  it('transition cohort: born 1961 (RAG 66 + 6) gets Abschlag at 66, Zuschlag at 67', () => {
    expect(grvClaimInfo({ ageReferenceYear: 2026, age: 65, retirementAge: 66 }).zugangsfaktor).toBeCloseTo(1 - 6 * 0.003, 12)
    expect(grvClaimInfo({ ageReferenceYear: 2026, age: 65, retirementAge: 67 }).zugangsfaktor).toBeCloseTo(1 + 6 * 0.005, 12)
    // Claim at 63 for the 1961 cohort: 42 months early.
    expect(grvClaimInfo({ ageReferenceYear: 2026, age: 65, retirementAge: 63 }).monthsEarly).toBe(42)
  })
})

describe('birth cohort follows the calendar year the age refers to (Sol-r1-3)', () => {
  it('January after the rules year: a 1964 cohort aged 63 claiming at 67 keeps factor 1.0', () => {
    vi.setSystemTime(new Date('2027-01-15T12:00:00'))
    try {
      // RULES is still the 2026 rule set; the age 63 describes the person in 2027.
      const p = profile({ age: 63, retirementAge: 67, grossSalaryYear: 60_000 })
      const r = project(p, sp())
      expect(r.grvClaim?.birthYear).toBe(1964)
      expect(r.grvClaim?.zugangsfaktor).toBe(1)
      const bav = { ...defaultAssumptions.bav, monthlyGrossConversion: 200 }
      const reduction = calculateBavFunding(p, RULES, bav).estimatedMonthlyGrvReduction
      const raw =
        4 *
        (calculateBavFunding({ ...p, retirementAge: 64 }, RULES, bav).estimatedMonthlyGrvReduction /
          (1 - 36 * 0.003))
      expect(reduction).toBeCloseTo(raw, 8)
    } finally {
      vi.setSystemTime(new Date('2026-06-30T12:00:00'))
    }
  })
})

describe('decimal ages use whole years (Sol-r1-4)', () => {
  it('age 63.5 is treated as 63 → born 1963 (transition table), not missed', () => {
    const c = grvClaimInfo({ ageReferenceYear: 2026, age: 63.5, retirementAge: 65 })
    expect(c.birthYear).toBe(1963)
    expect(c.zugangsfaktor).toBeCloseTo(1 - 22 * 0.003, 12)
  })

  it('a claim age of 63.1 counts 48 whole months of Abschlag, like the displayed 63', () => {
    const c = grvClaimInfo({ ageReferenceYear: 2026, age: 40, retirementAge: 63.1 })
    expect(c.monthsEarly).toBe(48)
    expect(c.zugangsfaktor).toBeCloseTo(0.856, 12)
  })
})

describe('projectStatutoryPension applies the Zugangsfaktor (audit reproductions)', () => {
  it('Claude H3: 45 EP at 63 → €1,637.87 (not €1,913.40)', () => {
    const r = project(profile({ retirementAge: 63 }), sp())
    expect(r.grossMonthlyPension).toBeCloseTo(1637.87, 2)
    expect(r.grvClaim?.zugangsfaktor).toBeCloseTo(0.856, 12)
  })

  it('Codex H3: 40 EP at 63 → €1,455.88 (not €1,700.80)', () => {
    const r = project(profile({ retirementAge: 63 }), sp({ currentEntgeltpunkte: 40 }))
    expect(r.grossMonthlyPension).toBeCloseTo(1455.88, 2)
  })

  it('at the Regelaltersgrenze the pension is unchanged (factor 1.0)', () => {
    const r = project(profile(), sp())
    expect(r.grossMonthlyPension).toBeCloseTo(1913.4, 2)
  })

  it('deferral to 70 adds 0.5 %/month (+18 %)', () => {
    const r = project(profile({ retirementAge: 70 }), sp())
    expect(r.grossMonthlyPension).toBeCloseTo(1913.4 * 1.18, 2)
  })

  it('a Rentenbeginn below 63 produces no GRV pension', () => {
    const r = project(profile({ retirementAge: 60 }), sp())
    expect(r.grvClaim?.claimable).toBe(false)
    expect(r.grossMonthlyPension).toBe(0)
    expect(r.netMonthlyPension).toBe(0)
    expect(r.taxMonthly).toBe(0)
    expect(r.kvPvMonthly).toBe(0)
  })

  it('a manual Renteninformation figure (Regelaltersrente) is adjusted once', () => {
    const r = project(profile({ retirementAge: 63 }), sp({ manualMonthlyGross: 2000 }))
    expect(r.grossMonthlyPension).toBeCloseTo(2000 * 0.856, 8)
  })

  it('a pre-claim statement already adjusted for the Rentenbeginn is not reduced again (Sol-r1-1)', () => {
    // 62-year-old born 1964 with a Rentenauskunft for a claim at 63: €1,600 already contains the Abschlag.
    const r = project(
      profile({ age: 62, retirementAge: 63 }),
      sp({ manualMonthlyGross: 1600, manualMonthlyGrossBasis: 'rentenbeginn' }),
    )
    expect(r.grossMonthlyPension).toBe(1600)
    expect(r.grvClaim?.zugangsfaktor).toBeCloseTo(0.856, 12)
    expect(r.grvClaim?.zugangsfaktorInManualAmount).toBe(true)
  })

  it('an explicit Regelaltersrente basis gets the factor, even when age equals Rentenbeginn', () => {
    // 67 in 2026 → born 1959 (RAG 66 + 2): 10 months Zuschlag on a Regelaltersrente figure.
    const r = project(
      profile({ age: 67, retirementAge: 67 }),
      sp({ manualMonthlyGross: 2000, manualMonthlyGrossBasis: 'regelaltersrente' }),
    )
    expect(r.grossMonthlyPension).toBeCloseTo(2000 * 1.05, 8)
  })

  it('a legacy amount without basis at an already reached Rentenbeginn is the Rentenbescheid (Sol-r2-2)', () => {
    const loaded = validateState(
      profile({ age: 63, retirementAge: 63 }),
      { ...defaultAssumptions, statutoryPension: sp({ manualMonthlyGross: 1600 }) },
    )
    expect(loaded?.assumptions.statutoryPension.manualMonthlyGrossBasis).toBe('rentenbeginn')
    expect(loaded?.assumptions.statutoryPension.manualMonthlyGrossClaimAge).toBe(63)
    const r = project(loaded!.profile, loaded!.assumptions.statutoryPension)
    expect(r.grossMonthlyPension).toBe(1600)
    expect(r.grvClaim?.zugangsfaktorInManualAmount).toBe(true)
    // Eligibility stays independent of the basis.
    const below = project(profile({ age: 62, retirementAge: 62 }), sp({ manualMonthlyGross: 1600 }))
    expect(below.grossMonthlyPension).toBe(0)
    // Before the Rentenbeginn a basis-less amount is the Regelaltersrente.
    const future = project(profile({ retirementAge: 63 }), sp({ manualMonthlyGross: 1600 }))
    expect(future.grossMonthlyPension).toBeCloseTo(1600 * 0.856, 8)
  })

  it('a migrated legacy Rentenbescheid keeps its age-63 base when the Rentenbeginn moves to 70 (Sol-r3-4)', () => {
    const loaded = validateState(
      profile({ age: 63, retirementAge: 63 }),
      { ...defaultAssumptions, statutoryPension: sp({ manualMonthlyGross: 1600 }) },
    )!
    // An age edit or a sensitivity row changes only the profile.
    const r = project({ ...loaded.profile, retirementAge: 70 }, loaded.assumptions.statutoryPension)
    // Born 1963 (RAG 66 + 10): 46 months early at 63, 38 months late at 70.
    expect(r.grossMonthlyPension).toBeCloseTo((1600 / (1 - 46 * 0.003)) * (1 + 38 * 0.005), 8)
  })

  it('a statement in the possible 45-year range is not converted (Sol-r3-3)', () => {
    // Born 1964: a statement for 65 may be an unreduced besonders-langjährig pension.
    const r = project(
      profile({ age: 62, retirementAge: 67 }),
      sp({ manualMonthlyGross: 1600, manualMonthlyGrossBasis: 'rentenbeginn', manualMonthlyGrossClaimAge: 65 }),
    )
    expect(r.grossMonthlyPension).toBe(0)
    expect(r.grvClaim?.manualStatementNeedsUpdate).toBe(true)
    // At its own claiming age it is used as is.
    const same = project(
      profile({ age: 62, retirementAge: 65 }),
      sp({ manualMonthlyGross: 1600, manualMonthlyGrossBasis: 'rentenbeginn', manualMonthlyGrossClaimAge: 65 }),
    )
    expect(same.grossMonthlyPension).toBe(1600)
    // From the Regelaltersgrenze on the factor is the same for every route: converted.
    const fromRag = project(
      profile({ age: 62, retirementAge: 70 }),
      sp({ manualMonthlyGross: 1600, manualMonthlyGrossBasis: 'rentenbeginn', manualMonthlyGrossClaimAge: 67 }),
    )
    expect(fromRag.grossMonthlyPension).toBeCloseTo(1600 * 1.18, 8)
  })

  it('a statement for 63 is converted, not reused, when the Rentenbeginn moves to 70 (Sol-r2-3)', () => {
    const r = project(
      profile({ age: 62, retirementAge: 70 }),
      sp({ manualMonthlyGross: 1600, manualMonthlyGrossBasis: 'rentenbeginn', manualMonthlyGrossClaimAge: 63 }),
    )
    expect(r.grossMonthlyPension).toBeCloseTo((1600 / 0.856) * 1.18, 8)
    expect(r.grvClaim?.zugangsfaktorInManualAmount).toBeUndefined()
    // Same statement at its own claiming age: taken as is.
    const same = project(
      profile({ age: 62, retirementAge: 63 }),
      sp({ manualMonthlyGross: 1600, manualMonthlyGrossBasis: 'rentenbeginn', manualMonthlyGrossClaimAge: 63 }),
    )
    expect(same.grossMonthlyPension).toBe(1600)
  })

  it('the earliest claiming age applies to every manual basis (Sol-r1-1)', () => {
    for (const manualMonthlyGrossBasis of ['regelaltersrente', 'rentenbeginn'] as const) {
      const r = project(
        profile({ age: 62, retirementAge: 62 }),
        sp({ manualMonthlyGross: 2000, manualMonthlyGrossBasis }),
      )
      expect(r.grvClaim?.claimable).toBe(false)
      expect(r.grossMonthlyPension).toBe(0)
    }
  })

  it('Versorgungswerk follows its own statute: no §77 factor', () => {
    const r = project(profile({ retirementAge: 63 }), sp({ pensionBaselineType: 'versorgungswerk' }))
    expect(r.grossMonthlyPension).toBeCloseTo(1913.4, 2)
    expect(r.grvClaim).toBeUndefined()
  })
})

describe('bAV GRV reduction uses the same Zugangsfaktor', () => {
  const bav = { ...defaultAssumptions.bav, monthlyGrossConversion: 200 }
  const salaryProfile = (retirementAge: number) =>
    profile({ age: 40, retirementAge, grossSalaryYear: 60_000 })

  /** Unadjusted EP × Rentenwert loss, recomputed from the funding result. */
  function unadjustedReduction(retirementAge: number): number {
    const p = salaryProfile(retirementAge)
    const at67 = calculateBavFunding(salaryProfile(67), RULES, bav).estimatedMonthlyGrvReduction
    // At 67 the factor is 1.0; the loss scales linearly with years of conversion.
    return (at67 / (67 - p.age)) * (retirementAge - p.age)
  }

  it('claim at 63: reduction scaled by 0.856', () => {
    const f = calculateBavFunding(salaryProfile(63), RULES, bav)
    expect(f.estimatedMonthlyGrvReduction).toBeCloseTo(unadjustedReduction(63) * 0.856, 8)
  })

  it('deferral to 70: reduction scaled by 1.18', () => {
    const f = calculateBavFunding(salaryProfile(70), RULES, bav)
    expect(f.estimatedMonthlyGrvReduction).toBeCloseTo(unadjustedReduction(70) * 1.18, 8)
  })

  it('claim before 63: no GRV, so no GRV reduction', () => {
    expect(calculateBavFunding(salaryProfile(60), RULES, bav).estimatedMonthlyGrvReduction).toBe(0)
  })

  it('projectStatutoryPension subtracts the adjusted reduction without a second factor', () => {
    const p = salaryProfile(63)
    const reduction = calculateBavFunding(p, RULES, bav).estimatedMonthlyGrvReduction
    const withReduction = project(p, sp({ includeGrvReduction: true }), reduction)
    const without = project(p, sp({ includeGrvReduction: false }), reduction)
    expect(withReduction.grvReductionApplied).toBeCloseTo(reduction, 10)
    expect(withReduction.grossMonthlyPension).toBeCloseTo(without.grossMonthlyPension - reduction, 8)
    // (EP × RW − raw loss) × 0.856: the factor applies once to the whole stock.
    expect(withReduction.grossMonthlyPension).toBeCloseTo(
      (without.grossMonthlyPension / 0.856 - unadjustedReduction(63)) * 0.856,
      8,
    )
  })
})

describe('combine mode uses the same Zugangsfaktor (paired with compare mode)', () => {
  function workspaceAt(retirementAge: number) {
    const p = { ...defaultProfile, age: 40, retirementAge }
    const a = {
      ...defaultAssumptions,
      bav: { ...defaultAssumptions.bav, monthlyGrossConversion: 200 },
      statutoryPension: { ...defaultAssumptions.statutoryPension, includeGrvReduction: true },
      retirementEndAge: Math.max(defaultAssumptions.retirementEndAge, retirementAge + 1),
    }
    const ws = migrateV1ToV2(
      p as unknown as Record<string, unknown>,
      a as unknown as Record<string, unknown>,
    )
    ws.baseline.assumptions.visibleProducts = ['bav']
    return { ws, p, a }
  }

  it('compare and combine see the same reduced GRV at 63 (bAV reduction included)', () => {
    const { ws, p, a } = workspaceAt(63)
    const combine = runCombineSimulation(ws, de2026Rules)
    const compare = simulateRetirementComparison(p, a, de2026Rules)
    expect(combine.statutoryPension.grvClaim?.zugangsfaktor).toBeCloseTo(0.856, 12)
    expect(combine.statutoryPension.grossMonthlyPension).toBeCloseTo(
      compare.statutoryPension.grossMonthlyPension,
      8,
    )
    expect(combine.statutoryPension.grvReductionApplied).toBeGreaterThan(0)
  })

  it('combine mode: no GRV before 63', () => {
    const { ws } = workspaceAt(60)
    const combine = runCombineSimulation(ws, de2026Rules)
    expect(combine.statutoryPension.grossMonthlyPension).toBe(0)
    expect(combine.statutoryPension.grvReductionApplied).toBe(0)
  })
})
