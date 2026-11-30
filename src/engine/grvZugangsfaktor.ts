/**
 * Statutory Zugangsfaktor for a GRV Altersrente (§77 SGB VI) and the claiming
 * ages it depends on (§§ 35, 36, 38, 235, 236, 236b SGB VI).
 *
 * Modeled route: Regelaltersrente, or the Altersrente für langjährig
 * Versicherte (35 Jahre Wartezeit) from 63 with Abschlag. The unreduced
 * Altersrente für besonders langjährig Versicherte (45 Jahre, §38 / §236b) is
 * NOT applied — callers surface `besondersLangjaehrigAgeMonths` as a hint
 * instead. Schwerbehinderung and Vertrauensschutz routes are not modeled.
 *
 * Calendar precision: the calculator works in whole years. The birth year is
 * `rulesYear − age`, and the pension starts exactly at `retirementAge` years.
 * Months early/late are measured against the cohort's Regelaltersgrenze in
 * months, so a 1963 cohort (RAG 66 + 10) claiming at 67 gets 2 months Zuschlag.
 *
 * The Zugangsfaktor applies to the whole Entgeltpunkte stock (§77 Abs. 1), so
 * the same factor scales the bAV-related GRV reduction — apply it once, to
 * the unadjusted EP × Rentenwert amounts.
 */

import type { GrvClaimInfo } from '../domain'
import { legalConstants } from '../rules/legalConstants'

const c = legalConstants.grvAltersrente

/**
 * Cohort lookup over a statutory transition table: cohorts born before the
 * first table year get `beforeMonths`, cohorts born after the last table year
 * get `finalMonths`, cohorts inside the table get `beforeMonths + increase`.
 */
function cohortAgeMonths(
  birthYear: number,
  beforeMonths: number,
  increaseByBirthYear: Readonly<Record<number, number>>,
  finalMonths: number,
): number {
  const years = Object.keys(increaseByBirthYear).map(Number)
  if (birthYear < Math.min(...years)) return beforeMonths
  if (birthYear > Math.max(...years)) return finalMonths
  return beforeMonths + (increaseByBirthYear[birthYear] ?? 0)
}

/** Regelaltersgrenze in months of age, by birth year (§35 / §235 Abs. 2 SGB VI). */
export function regelaltersgrenzeMonths(birthYear: number): number {
  return cohortAgeMonths(
    birthYear,
    c.regelaltersgrenzePre1947Months,
    c.regelaltersgrenzeAnhebungMonthsByBirthYear,
    c.regelaltersgrenzeMonths,
  )
}

/** Unreduced claiming age for besonders langjährig Versicherte, in months (§38 / §236b SGB VI). */
export function besondersLangjaehrigAgeMonths(birthYear: number): number {
  return cohortAgeMonths(
    birthYear,
    c.besondersLangjaehrigPre1953Months,
    c.besondersLangjaehrigAnhebungMonthsByBirthYear,
    c.besondersLangjaehrigMonths,
  )
}

export function grvClaimInfo(input: {
  rulesYear: number
  age: number
  retirementAge: number
}): GrvClaimInfo {
  const birthYear = input.rulesYear - input.age
  const ragMonths = regelaltersgrenzeMonths(birthYear)
  const earliest = c.earliestClaimAgeYears
  const claimMonths = input.retirementAge * 12
  const claimable = input.retirementAge >= earliest
  const monthsEarly = Math.max(0, ragMonths - claimMonths)
  const monthsLate = Math.max(0, claimMonths - ragMonths)
  const zugangsfaktor = claimable
    ? 1 - monthsEarly * c.zugangsfaktorAbschlagPerMonth + monthsLate * c.zugangsfaktorZuschlagPerMonth
    : 0
  return {
    birthYear,
    regelaltersgrenzeMonths: ragMonths,
    earliestClaimAgeYears: earliest,
    besondersLangjaehrigAgeMonths: besondersLangjaehrigAgeMonths(birthYear),
    claimable,
    monthsEarly: claimable ? monthsEarly : 0,
    monthsLate,
    zugangsfaktor,
  }
}
