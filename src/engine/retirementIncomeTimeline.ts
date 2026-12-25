/**
 * Household retirement income by age.
 *
 * `combinePortfolio` answers one question: what does the household net in the
 * first retirement year. Contracts do not all pay for life, though. A Zeitrente,
 * an ETF drawdown or a certified payout plan ends, and the income that remains
 * is NOT the headline minus that contract's row: progressive tax, the §226
 * Abs. 2 SGB V allowance and the KV/PV contribution ceiling all act on the
 * household aggregate. This module therefore re-runs `combinePortfolio` for
 * every year of retirement over the contracts still paying at that age.
 *
 * Invariants:
 *
 *  - **The first point is the headline.** At `retirementAge` the timeline equals
 *    `combinePortfolio` over all results, on both money bases.
 *  - **No second tax path.** Every figure comes out of `combinePortfolio` with
 *    the caller's `CombineContext`; the cohort (`retirementYear`) stays locked,
 *    as §19 Abs. 2 and §22 Nr. 1 EStG fix it at the start of the pension.
 *  - **One money basis per amount** (`moneyBasis.ts`). The statutory pension and
 *    the PKV cost are in today's euros and are assumed to keep their purchasing
 *    power. Contract payouts are level in nominal euros, so inflation keeps
 *    eroding them after the pension starts.
 *
 * Simplifications, shared with the headline: the income-tax tariff, the KV/PV
 * ceilings and rates stay at the rule year's values, and tax is computed on the
 * same amounts as at retirement (contract payouts are deflated after tax).
 * Contracts carry no Rentendynamik.
 */

import type { ProductResult } from '../domain'
import type { Workspace } from '../domain/workspace'
import {
  householdMonthlyAtRetirementNominal,
  householdMonthlyInTodaysEuros,
  realDeflator,
  splitHouseholdMonthly,
} from './moneyBasis'
import { combinePortfolio, type CombineContext } from './portfolioCombine'

/** The timeline always reaches at least this age, so every payout end is visible. */
export const TIMELINE_MIN_HORIZON_AGE = 100

export interface RetirementIncomePoint {
  /** Age at the start of this retirement year. */
  age: number
  /** Household net per month in euros of the year this age is reached. */
  netMonthlyNominal: number
  /** Household net per month in today's euros. */
  netMonthlyReal: number
  /** Statutory pension net minus the PKV retirement cost, in today's euros. */
  statutoryNetMonthlyReal: number
  /** All contract payouts net, in today's euros. */
  contractsNetMonthlyReal: number
  /** Contracts with a payout at this age, in input order. */
  payingInstanceIds: string[]
}

export interface RetirementIncomeTimeline {
  retirementAge: number
  /** Last age covered (inclusive). */
  horizonAge: number
  /** One point per whole year from `retirementAge` to `horizonAge`. */
  points: RetirementIncomePoint[]
}

export interface RetirementIncomeTimelineInput {
  /** Read for instance metadata only; nothing is re-simulated. */
  workspace: Workspace
  /** One `ProductResult` per active instance, all from the same return scenario. */
  results: ProductResult[]
  ctx: CombineContext
  inflationRate: number
  /**
   * Age at which a contract stops paying, `undefined` for lifelong payouts.
   * Defaults to the simulator's own `payoutEndAge`.
   */
  payoutEndAgeOf?: (result: ProductResult) => number | undefined
}

/**
 * The contract's result restated for one retirement year, or `null` once it
 * has stopped paying. ETF withdrawals carry a year-by-year schedule because
 * their taxable gain share grows; every other payout is level.
 */
function resultInYear(
  result: ProductResult,
  yearIndex: number,
  age: number,
  payoutEndAge: number | undefined,
): ProductResult | null {
  if (payoutEndAge !== undefined && age >= payoutEndAge) return null
  if (result.productId !== 'etf') return result.grossMonthlyPayout > 0 ? result : null
  const row = result.etfPayoutRows[yearIndex]
  if (!row || row.grossAnnualPayout <= 0) return null
  return {
    ...result,
    grossMonthlyPayout: row.grossAnnualPayout / 12,
    netMonthlyPayout: row.netMonthlyPayout,
  }
}

export function projectRetirementIncomeTimeline(
  input: RetirementIncomeTimelineInput,
): RetirementIncomeTimeline {
  const { workspace, results, ctx, inflationRate } = input
  const payoutEndAgeOf = input.payoutEndAgeOf ?? ((result: ProductResult) => result.payoutEndAge)
  const { age: currentAge, retirementAge } = ctx.profile
  const yearsUntilRetirement = Math.max(0, retirementAge - currentAge)
  const endAges = results.map(payoutEndAgeOf)
  const horizonAge = Math.ceil(Math.max(
    TIMELINE_MIN_HORIZON_AGE,
    retirementAge,
    ...endAges.filter((endAge): endAge is number => endAge !== undefined),
  ))

  const points: RetirementIncomePoint[] = []
  for (let yearIndex = 0; retirementAge + yearIndex <= horizonAge; yearIndex++) {
    const age = retirementAge + yearIndex
    const paying = results
      .map((result, i) => resultInYear(result, yearIndex, age, endAges[i]))
      .filter((result): result is ProductResult => result !== null)
    const split = splitHouseholdMonthly(combinePortfolio(workspace, paying, ctx))
    const deflator = realDeflator(inflationRate, yearsUntilRetirement + yearIndex)
    // Contract payouts are level in nominal euros, so the retirement-year
    // amount is also the nominal amount of any later year.
    points.push({
      age,
      netMonthlyNominal: householdMonthlyAtRetirementNominal(split, deflator),
      netMonthlyReal: householdMonthlyInTodaysEuros(split, deflator),
      statutoryNetMonthlyReal: split.todayMonthly,
      contractsNetMonthlyReal: split.retirementYearMonthly * deflator,
      payingInstanceIds: paying.flatMap((result) => result.instanceId ?? []),
    })
  }
  return { retirementAge, horizonAge, points }
}

/** The point covering `age`; `undefined` outside the timeline. */
export function retirementIncomeAt(
  timeline: RetirementIncomeTimeline,
  age: number,
): RetirementIncomePoint | undefined {
  return timeline.points[Math.floor(age - timeline.retirementAge)]
}

/** Differences below half a cent are floating-point noise, not a shortfall. */
const TARGET_TOLERANCE_EUR = 0.005

/**
 * First age at which the household net falls below a target stated in today's
 * euros. `null` when the target holds through the horizon.
 */
export function firstAgeBelowTarget(
  timeline: RetirementIncomeTimeline,
  targetMonthlyReal: number,
): number | null {
  return timeline.points.find(
    (point) => point.netMonthlyReal < targetMonthlyReal - TARGET_TOLERANCE_EUR,
  )?.age ?? null
}
