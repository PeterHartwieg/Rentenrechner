/**
 * What the household has to live on today, and the Wunschrente the dashboard
 * compares with until the visitor sets their own. Pure and React-free.
 */

import type { GermanRules } from '../domain'
import type { Scenario } from '../domain/workspace'
import { calculateSalaryResult } from '../engine/salary'

/**
 * Suggested Wunschrente as a share of today's net income. A planning
 * convention, not a statutory value: commuting, pension contributions and
 * saving end with work, so 80 % keeps the standard of living in most
 * households. Always shown as a suggestion and never written to the plan.
 */
export const SUGGESTED_TARGET_SHARE = 0.8

/**
 * Today's net income per month, or `null` when it would be a guess: an unknown
 * salary or private premium, or an occupation the employee payroll run does
 * not describe (Beamte, Versorgungswerk, no compulsory pension).
 */
export function selectNetIncomeToday({ profile, assumptions }: Scenario, rules: GermanRules): number | null {
  const status = assumptions.inputStatus ?? {}
  if (status['profile.grossSalaryYear'] === 'unknown' || !(profile.grossSalaryYear > 0)) return null
  if ((assumptions.statutoryPension.pensionBaselineType ?? 'grv') !== 'grv') return null
  if (!profile.publicHealthInsurance
    && (status['profile.pkvMonthlyPremium'] === 'unknown' || !(profile.pkvMonthlyPremium > 0))) return null
  const net = calculateSalaryResult(profile, rules).annualNet / 12
  return Number.isFinite(net) && net > 0 ? net : null
}

export interface PlanTarget {
  /** Net per month in today's euros. */
  monthly: number
  /** `true` while the visitor has not set a Wunschrente of their own. */
  suggested: boolean
}

/** The visitor's Wunschrente, else the suggestion, else none. A stored 0 means "not set". */
export function selectPlanTarget(scenario: Scenario, netToday: number | null): PlanTarget | null {
  const own = scenario.profile.desiredNetMonthlyPension ?? 0
  if (own > 0) return { monthly: own, suggested: false }
  // Rounded to 50 €, so a suggestion does not read like a calculated result.
  if (netToday === null) return null
  return { monthly: Math.round((netToday * SUGGESTED_TARGET_SHARE) / 50) * 50, suggested: true }
}
