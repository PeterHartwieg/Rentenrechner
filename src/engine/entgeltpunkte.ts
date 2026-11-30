/**
 * Wage-indexed salary path for Entgeltpunkte (Anlage 1 SGB VI, §70 SGB VI).
 *
 * The Entgeltpunkte of a year are that year's pensionable pay divided by the
 * Durchschnittsentgelt of the same year, with pay capped at that year's
 * Beitragsbemessungsgrenze (BBG). Durchschnittsentgelt and BBG both move with
 * average wages (§68, §159 SGB VI), so their ratio stays roughly constant
 * (2026: 101,400 / 51,944; 2027: 106,200 / 53,452).
 *
 * `relativeSalaryGrowthRate` (`StatutoryPensionAssumptions.annualSalaryGrowthRate`)
 * is the growth of the individual salary ABOVE average wage growth. 0 means the
 * salary keeps pace with the Durchschnittsentgelt, so every year earns the same
 * Entgeltpunkte as today. Measured in today's wage level, the salary of year t
 * is `grossSalaryYear × (1 + r)^t`, the BBG stays at the current-year value and
 * the Durchschnittsentgelt stays at the current-year value: dividing by the
 * moving average no longer counts general wage growth as extra Entgeltpunkte
 * (#496). Wage growth reaches the pension only once, through the Rentenwert.
 *
 * Every GRV path that needs a future salary — EP projection, contribution
 * timeline, bAV Entgeltumwandlung loss — uses these helpers.
 */

import type { GermanRules } from '../domain'

/** Salary of projection year `t` (0 = current rule year) at today's wage level. */
export function wageIndexedSalary(
  grossSalaryYear: number,
  relativeSalaryGrowthRate: number,
  t: number,
): number {
  return grossSalaryYear * Math.pow(1 + relativeSalaryGrowthRate, t)
}

/** Pensionable pay of year `t` at today's wage level: salary capped at the RV BBG. */
export function wageIndexedPensionablePay(
  grossSalaryYear: number,
  relativeSalaryGrowthRate: number,
  t: number,
  rules: GermanRules,
): number {
  return Math.min(
    Math.max(0, wageIndexedSalary(grossSalaryYear, relativeSalaryGrowthRate, t)),
    rules.socialSecurity.pensionCapYear,
  )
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
  // Salary keeps pace with average wages: the same EP every year.
  if (relativeSalaryGrowthRate === 0) {
    return Math.max(0, years) * wageIndexedPensionablePay(grossSalaryYear, 0, 0, rules) / de
  }
  let ep = 0
  for (let t = 0; t < years; t++) {
    ep += wageIndexedPensionablePay(grossSalaryYear, relativeSalaryGrowthRate, t, rules) / de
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
  const bbg = rules.socialSecurity.pensionCapYear
  const lostAt = (salary: number) => (Math.min(salary, bbg) - Math.min(salary - svFreeConversionAnnual, bbg)) / de
  if (relativeSalaryGrowthRate === 0) return Math.max(0, years) * lostAt(grossSalaryYear)
  let lost = 0
  for (let t = 0; t < years; t++) {
    lost += lostAt(wageIndexedSalary(grossSalaryYear, relativeSalaryGrowthRate, t))
  }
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
