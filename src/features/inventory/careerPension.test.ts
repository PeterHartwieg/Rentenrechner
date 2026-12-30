/**
 * Career-based pension estimate (state contract §7).
 *
 * Two things are pinned here: impossible ranges are rejected rather than
 * clipped, and the Entgeltpunkte come from the active rule set — the same
 * `durchschnittsentgelt` the engine divides by in `engine/grv.ts`.
 */

import { describe, expect, it } from 'vitest'
import { activeRules, de2026Rules } from '../../rules'
import { estimateCareerPension, estimateEpFromYears } from './inventoryHelpers'

describe('estimateEpFromYears — rules-backed', () => {
  it('uses the active Durchschnittsentgelt, not the obsolete 47 079 literal', () => {
    const { durchschnittsentgelt } = activeRules.socialSecurity
    expect(durchschnittsentgelt).toBe(53_452)
    // 50 000 EUR/yr for 40 years, per the worked example in the state contract:
    // 0.935419 EP/yr → 37.4167 EP (the old literal produced 42.4818).
    const ep = estimateEpFromYears(40, 50_000)
    expect(ep).toBeCloseTo(40 * (50_000 / durchschnittsentgelt), 6)
    expect(ep).toBeCloseTo(37.417, 3)
  })

  it('caps the salary at the Beitragsbemessungsgrenze', () => {
    const cap = activeRules.socialSecurity.pensionCapYear
    expect(estimateEpFromYears(1, cap)).toBeCloseTo(estimateEpFromYears(1, cap * 2), 9)
  })

  it('keeps the 2026 figure under the historical 2026 rule set', () => {
    expect(de2026Rules.socialSecurity.durchschnittsentgelt).toBe(51_944)
    expect(estimateEpFromYears(40, 50_000, de2026Rules)).toBeCloseTo(38.503, 3)
  })

  it('honours an injected rule set', () => {
    const rules = {
      ...activeRules,
      socialSecurity: { ...activeRules.socialSecurity, durchschnittsentgelt: 40_000 },
    }
    expect(estimateEpFromYears(2, 40_000, rules)).toBeCloseTo(2, 9)
  })
})

describe('estimateCareerPension', () => {
  it('derives contribution years as age − start − pauses', () => {
    const r = estimateCareerPension({
      currentAge: 45,
      careerStartAge: 22,
      pauseYears: 3,
      grossSalaryYear: 50_000,
    })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.contributionYears).toBe(20)
    expect(r.entgeltpunkte).toBeCloseTo(
      20 * (50_000 / activeRules.socialSecurity.durchschnittsentgelt),
      9,
    )
    expect(r.monthlyGrossEUR).toBeCloseTo(
      r.entgeltpunkte * activeRules.socialSecurity.aktuellerRentenwert,
      9,
    )
    expect(r.assumptions).toEqual({
      durchschnittsentgelt: activeRules.socialSecurity.durchschnittsentgelt,
      beitragsbemessungsgrenze: activeRules.socialSecurity.pensionCapYear,
      aktuellerRentenwert: activeRules.socialSecurity.aktuellerRentenwert,
    })
  })

  it('treats omitted pauses as zero', () => {
    const r = estimateCareerPension({ currentAge: 40, careerStartAge: 20, grossSalaryYear: 50_000 })
    expect(r.ok && r.contributionYears).toBe(20)
  })

  it('rejects a career start in the future — never clips it', () => {
    expect(
      estimateCareerPension({ currentAge: 30, careerStartAge: 35, grossSalaryYear: 50_000 }),
    ).toEqual({ ok: false, code: 'start-after-now' })
  })

  it('rejects an implausibly young career start', () => {
    expect(
      estimateCareerPension({ currentAge: 30, careerStartAge: 9, grossSalaryYear: 50_000 }),
    ).toEqual({ ok: false, code: 'start-after-now' })
  })

  it('rejects pauses longer than the career', () => {
    expect(
      estimateCareerPension({
        currentAge: 30,
        careerStartAge: 25,
        pauseYears: 6,
        grossSalaryYear: 50_000,
      }),
    ).toEqual({ ok: false, code: 'pauses-exceed-career' })
    expect(
      estimateCareerPension({
        currentAge: 30,
        careerStartAge: 25,
        pauseYears: -1,
        grossSalaryYear: 50_000,
      }),
    ).toEqual({ ok: false, code: 'pauses-exceed-career' })
  })

  it('rejects a missing salary', () => {
    expect(
      estimateCareerPension({ currentAge: 40, careerStartAge: 20, grossSalaryYear: 0 }),
    ).toEqual({ ok: false, code: 'no-salary' })
  })

  it('allows a zero-year career (started this year) without failing', () => {
    const r = estimateCareerPension({
      currentAge: 25,
      careerStartAge: 25,
      grossSalaryYear: 50_000,
    })
    expect(r.ok).toBe(true)
    expect(r.ok && r.contributionYears).toBe(0)
    expect(r.ok && r.entgeltpunkte).toBe(0)
  })
})
