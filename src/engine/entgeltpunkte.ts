/**
 * Wage-indexed salary path for Entgeltpunkte (Anlage 1 SGB VI, §70 SGB VI).
 *
 * The Entgeltpunkte of a year are that year's pensionable pay divided by the
 * Durchschnittsentgelt of the same year, with pay capped at that year's
 * Beitragsbemessungsgrenze (BBG). Durchschnittsentgelt and BBG both move with
 * average wages (§68, §159 SGB VI).
 *
 * `relativeSalaryGrowthRate` (`StatutoryPensionAssumptions.annualSalaryGrowthRate`)
 * is the growth of the individual salary ABOVE average wage growth. 0 means the
 * salary keeps pace with the Durchschnittsentgelt. Everything is measured at
 * today's wage level (divided by DE_t / DE_0): the salary of year t is
 * `grossSalaryYear × (1 + r)^t` and EP_t = min(salary_t, cap_t) / DE_0, so
 * general wage growth no longer counts as extra Entgeltpunkte (#496). Wage
 * growth reaches the pension only once, through the Rentenwert.
 *
 * The cap at today's wage level is BBG_Y × DE_0 / DE_Y. For years with
 * officially announced values (`COMPILED_RULE_SETS`, e.g. 2027: BBG 106,200,
 * DE 53,452 vorläufig) it uses them; after the last announced year it keeps
 * that year's BBG / DE ratio (documented assumption: both follow wages).
 *
 * Every GRV path that needs a future salary — EP projection, contribution
 * timeline, bAV Entgeltumwandlung loss — uses these helpers.
 */

import type { GermanRules } from '../domain'
import { COMPILED_RULE_SETS } from '../rules'

/** Salary of projection year `t` (0 = current rule year) at today's wage level. */
export function wageIndexedSalary(
  grossSalaryYear: number,
  relativeSalaryGrowthRate: number,
  t: number,
): number {
  return grossSalaryYear * Math.pow(1 + relativeSalaryGrowthRate, t)
}

/**
 * RV BBG of projection year `t` at today's wage level. Year 0 is `rules`
 * itself; later years use the latest announced rule year up to that year.
 */
export function wageIndexedPensionCap(t: number, rules: GermanRules): number {
  const year = rules.year + Math.floor(t)
  let announced: GermanRules | undefined
  for (const set of COMPILED_RULE_SETS) {
    if (set.year > rules.year && set.year <= year) announced = set
  }
  if (!announced || announced.socialSecurity.durchschnittsentgelt <= 0) {
    return rules.socialSecurity.pensionCapYear
  }
  return (
    (announced.socialSecurity.pensionCapYear / announced.socialSecurity.durchschnittsentgelt) *
    rules.socialSecurity.durchschnittsentgelt
  )
}

/** Lowest wage-indexed cap over `years` projection years (the cap path is piecewise constant). */
function lowestPensionCap(years: number, rules: GermanRules): number {
  let lowest = rules.socialSecurity.pensionCapYear
  for (const set of COMPILED_RULE_SETS) {
    if (set.year > rules.year && set.year < rules.year + years) {
      lowest = Math.min(lowest, wageIndexedPensionCap(set.year - rules.year, rules))
    }
  }
  return lowest
}

/** Share of projection year `t` inside a horizon of `years` (the last year may be partial). */
function yearFraction(t: number, years: number): number {
  return Math.min(1, years - t)
}

/** Pensionable pay of year `t` at today's wage level after `svFreeConversionAnnual` of SV-free bAV conversion. */
export function wageIndexedPensionablePay(
  grossSalaryYear: number,
  relativeSalaryGrowthRate: number,
  t: number,
  rules: GermanRules,
  svFreeConversionAnnual = 0,
): number {
  const salary = wageIndexedSalary(grossSalaryYear, relativeSalaryGrowthRate, t)
  return Math.min(Math.max(0, salary - svFreeConversionAnnual), wageIndexedPensionCap(t, rules))
}

/**
 * Entgeltpunkte earned over `years` future contribution years.
 * EP_t = min(Entgelt_t, BBG_t) / Durchschnittsentgelt_t.
 */
export function projectFutureEntgeltpunkte(
  grossSalaryYear: number,
  relativeSalaryGrowthRate: number,
  years: number,
  rules: GermanRules,
): number {
  const de = rules.socialSecurity.durchschnittsentgelt
  if (de <= 0) return 0
  // Salary keeps pace with average wages and stays below every cap: the same EP every year.
  if (relativeSalaryGrowthRate === 0 && grossSalaryYear <= lowestPensionCap(years, rules)) {
    return Math.max(0, years) * Math.max(0, grossSalaryYear) / de
  }
  let ep = 0
  for (let t = 0; t < years; t++) {
    ep += yearFraction(t, years) * wageIndexedPensionablePay(grossSalaryYear, relativeSalaryGrowthRate, t, rules) / de
  }
  return ep
}

/**
 * Entgeltpunkte lost over `years` contribution years when `svFreeConversionAnnual`
 * of pay is converted SV-free into a bAV (§1 SvEV). Only the part of the
 * conversion that would have been below the BBG lowers the pensionable pay.
 * The conversion is held at today's wage level, like the salary path and the
 * year-1 §3 Nr. 63 / §1 SvEV caps (documented approximation).
 */
export function projectLostEntgeltpunkte(
  grossSalaryYear: number,
  relativeSalaryGrowthRate: number,
  years: number,
  svFreeConversionAnnual: number,
  rules: GermanRules,
): number {
  const de = rules.socialSecurity.durchschnittsentgelt
  if (de <= 0 || svFreeConversionAnnual <= 0) return 0
  const lostAt = (t: number) =>
    (wageIndexedPensionablePay(grossSalaryYear, relativeSalaryGrowthRate, t, rules) -
      wageIndexedPensionablePay(grossSalaryYear, relativeSalaryGrowthRate, t, rules, svFreeConversionAnnual)) / de
  if (relativeSalaryGrowthRate === 0 && grossSalaryYear <= lowestPensionCap(years, rules)) {
    return Math.max(0, years) * lostAt(0)
  }
  let lost = 0
  for (let t = 0; t < years; t++) lost += yearFraction(t, years) * lostAt(t)
  return lost
}

/**
 * Average annual wage growth between two rule years, read from their
 * Durchschnittsentgelt (2026 → 2027 vorläufig: 51,944 → 53,452 = +2.90 %).
 * Used only to convert salary growth rates that were saved as nominal growth
 * before #496 into growth above average wages.
 */
export function averageWageGrowthRate(from: GermanRules, to: GermanRules): number {
  const years = to.year - from.year
  const fromDe = from.socialSecurity.durchschnittsentgelt
  if (years <= 0 || fromDe <= 0) return 0
  return Math.pow(to.socialSecurity.durchschnittsentgelt / fromDe, 1 / years) - 1
}
