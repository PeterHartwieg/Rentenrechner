/**
 * One money-basis function for the whole app.
 *
 * Engine figures come in two units:
 *
 *  - **Nominal at the payout year.** Contract capital and payouts grow with
 *    the nominal return scenario, so a payout at retirement is stated in the
 *    euros of that year.
 *  - **Today's euros.** The statutory pension is valued at today's
 *    Rentenwert (optionally grown by a *real* Rentenwert growth above
 *    inflation), and the PKV retirement cost uses today's premiums. Both are
 *    already in today's purchasing power, like the figures in the
 *    Renteninformation.
 *
 * `realDeflator` converts the first unit into the second. Household and
 * product figures must both use it, so "heutige Euro" means the same thing on
 * every surface (accumulation real balances included).
 */

/** Inflation range accepted by the storage schema and the API validator. */
export const INFLATION_RATE_MIN = -0.1
export const INFLATION_RATE_MAX = 0.2

/**
 * Multiply a nominal figure `years` years from now by this to get today's
 * euros.
 *
 * The rate is clamped to the validated range rather than floored at zero, so
 * a deflation assumption behaves the same for household totals and for
 * product real balances. `years` is floored at 0: a user already past their
 * retirement age sees the nominal figure.
 */
export function realDeflator(inflationRate: number, years: number): number {
  const rate = Number.isFinite(inflationRate)
    ? Math.min(INFLATION_RATE_MAX, Math.max(INFLATION_RATE_MIN, inflationRate))
    : 0
  const n = Math.max(0, Number.isFinite(years) ? years : 0)
  return (1 + rate) ** -n
}

/** Which unit an engine amount is stated in. */
export type AmountBasis = 'today' | 'retirement-year'

/** Convert an engine amount to today's euros. */
export function amountInTodaysEuros(amount: number, basis: AmountBasis, deflator: number): number {
  return basis === 'today' ? amount : amount * deflator
}

/** Convert an engine amount to nominal euros of the retirement year. */
export function amountAtRetirementNominal(amount: number, basis: AmountBasis, deflator: number): number {
  return basis === 'today' ? amount / deflator : amount
}

/**
 * The household monthly net split by unit.
 *
 * `todayMonthly` = statutory pension net − PKV retirement cost (today's euros);
 * `retirementYearMonthly` = the contract payouts (nominal at retirement).
 * The two parts add up to `CombinedResult.monthlyNetIncome`.
 */
export interface HouseholdMonthlySplit {
  todayMonthly: number
  retirementYearMonthly: number
}

export function splitHouseholdMonthly(combined: {
  monthlyNetIncome: number
  statutoryPensionMonthlyNet: number
  pkvRetirementMonthlyCost: number
}): HouseholdMonthlySplit {
  const todayMonthly = combined.statutoryPensionMonthlyNet - combined.pkvRetirementMonthlyCost
  return {
    todayMonthly,
    retirementYearMonthly: combined.monthlyNetIncome - todayMonthly,
  }
}

export function householdMonthlyInTodaysEuros(split: HouseholdMonthlySplit, deflator: number): number {
  return split.todayMonthly + split.retirementYearMonthly * deflator
}

export function householdMonthlyAtRetirementNominal(split: HouseholdMonthlySplit, deflator: number): number {
  return split.todayMonthly / deflator + split.retirementYearMonthly
}

/**
 * The household figures of one `CombinedResult` restated in euros of the
 * retirement year: the statutory pension and PKV cost (today's euros) are
 * inflated once, the total follows. Exports that label their columns
 * "nominal" use this so they match the Mein Plan nominal view.
 */
export function householdAtRetirementNominal(
  combined: {
    monthlyNetIncome: number
    statutoryPensionMonthlyNet: number
    pkvRetirementMonthlyCost: number
  },
  deflator: number,
): { monthlyNetIncome: number; statutoryPensionMonthlyNet: number; pkvRetirementMonthlyCost: number } {
  return {
    monthlyNetIncome: householdMonthlyAtRetirementNominal(splitHouseholdMonthly(combined), deflator),
    statutoryPensionMonthlyNet: amountAtRetirementNominal(combined.statutoryPensionMonthlyNet, 'today', deflator),
    pkvRetirementMonthlyCost: amountAtRetirementNominal(combined.pkvRetirementMonthlyCost, 'today', deflator),
  }
}
