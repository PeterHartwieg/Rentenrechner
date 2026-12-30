/**
 * Net income by age in retirement: which source still pays at which age, and
 * what is left once a payout has ended.
 *
 * Pure and React-free. The household total is one aggregate tax + KV/PV run
 * (`planSummary.ts` invariant 1), so the income after a payout ends is **not**
 * the total minus that contract's row. Every year is therefore a
 * `combinePortfolio` run over the contracts that still pay, with the context
 * from `buildCombineContext` ("Combine context is shared"). An ETF pays a
 * different net amount every year, because its taxed gain grows; those amounts
 * come from the engine's own `etfPayoutRows`. No engine math lives here.
 *
 * Money basis: every year is stated at the prices of the Rentenbeginn (or in
 * today's euros), like the headline. Inflation after the Rentenbeginn is not
 * applied; the chart says so.
 */

import type { GermanRules, ProductResult } from '../domain'
import type { Workspace } from '../domain/workspace'
import type { ProductId } from '../engine/productRegistry'
import { buildCombineContext } from '../engine/combineContext'
import {
  householdMonthlyAtRetirementNominal,
  householdMonthlyInTodaysEuros,
  splitHouseholdMonthly,
  amountAtRetirementNominal,
  amountInTodaysEuros,
} from '../engine/moneyBasis'
import { combinePortfolio, type CombinedResult } from '../engine/portfolioCombine'
import type { DurationDescriptor, PlanSummary } from './planSummary'
import type { CombineSimulationBundle } from './useCombineSimulation'

export interface IncomeSource {
  /** `'statutory'` or the instance id, as in `PlanSourceRow.key`. */
  key: string
  label: string
  productId?: ProductId
}

export interface IncomeAmounts {
  /** Net per month by source key. Sources that no longer pay are absent. */
  real: Record<string, number>
  nominal: Record<string, number>
  totalReal: number
  totalNominal: number
}

export interface IncomeYear extends IncomeAmounts {
  age: number
}

/** A stretch of years with the same sources; its amounts are those of its first year. */
export interface IncomePhase extends IncomeAmounts {
  fromAge: number
  /** First age at which this phase no longer holds. */
  toAge: number
}

export interface IncomeByAge {
  sources: IncomeSource[]
  /** One entry per year of retirement. */
  years: IncomeYear[]
  phases: IncomePhase[]
  /**
   * Set when the Rentenbeginn lies before the earliest claiming age (QA-08).
   * The model has one start age for all sources and then counts no statutory
   * pension at any age. That is a limit of the model, not an income of 0 €.
   */
  statutoryNotCounted?: { earliestClaimAgeYears: number }
}

/** The chart always reaches at least this age, so an ending payout is visible. */
export const INCOME_CHART_MIN_END_AGE = 95

/** Whether a source is still paying at `age`. A finite payout has ended once its end age is reached. */
export function isPayingAt(duration: DurationDescriptor, age: number): boolean {
  return duration.kind === 'lifelong' || age < duration.endAge
}

/** The result of one contract with the net payout of the year that starts at `age`. */
function resultAtAge(result: ProductResult, age: number): ProductResult {
  if (result.productId !== 'etf') return result
  const row = result.etfPayoutRows.find((candidate) => candidate.age === age)
  return row ? { ...result, netMonthlyPayout: row.netMonthlyPayout } : result
}

/**
 * Private health and care insurance is one household cost, not a source. It is
 * spread over the sources in proportion, so the parts always add up to the net
 * total the headline shows.
 */
function shareOutCost(amounts: Record<string, number>, total: number): Record<string, number> {
  const sum = Object.values(amounts).reduce((acc, value) => acc + value, 0)
  if (!(sum > 0)) return amounts
  const factor = Math.max(0, total) / sum
  return Object.fromEntries(Object.entries(amounts).map(([key, value]) => [key, value * factor]))
}

export function selectIncomeByAge(args: {
  workspace: Workspace
  bundle: CombineSimulationBundle
  scenarioId: string
  summary: PlanSummary
  retirementAge: number
  rules: GermanRules
}): IncomeByAge | null {
  const { workspace, bundle, scenarioId, summary, rules } = args
  const combinedAtStart = bundle.combinedByScenarioId[scenarioId]
  if (!combinedAtStart) return null
  const { profile, assumptions, partner } = workspace.baseline
  const { deflator } = summary
  const contracts = summary.rows.filter((row) => row.instanceId !== undefined)
  const endAges = contracts.flatMap((row) => row.duration.kind === 'lifelong' ? [] : [row.duration.endAge])
  const horizon = Math.max(INCOME_CHART_MIN_END_AGE, ...endAges.map((age) => age + 3), args.retirementAge + 1)
  const starts = [...new Set([args.retirementAge, ...endAges.filter((age) => age > args.retirementAge)])]
    .sort((a, b) => a - b)
  const context = buildCombineContext({
    profile,
    rules,
    statutoryPension: assumptions.statutoryPension,
    grvGrossMonthlyPension: bundle.statutoryPension.grossMonthlyPension,
    hasPartner: partner !== undefined,
  })

  const amountsAt = (age: number): IncomeAmounts => {
    const paying = contracts.filter((row) => isPayingAt(row.duration, age))
    // The first year is the headline's own run.
    const combined: CombinedResult = age === args.retirementAge && paying.length === contracts.length ? combinedAtStart
      : combinePortfolio(
        workspace,
        paying.flatMap((row) => bundle.perInstance[row.instanceId!]?.filter((r) => r.scenarioId === scenarioId) ?? [])
          .map((result) => resultAtAge(result, age)),
        context,
      )
    const split = splitHouseholdMonthly(combined)
    const totalReal = householdMonthlyInTodaysEuros(split, deflator)
    const totalNominal = householdMonthlyAtRetirementNominal(split, deflator)
    const real: Record<string, number> = {
      statutory: amountInTodaysEuros(combined.statutoryPensionMonthlyNet, 'today', deflator),
    }
    const nominal: Record<string, number> = {
      statutory: amountAtRetirementNominal(combined.statutoryPensionMonthlyNet, 'today', deflator),
    }
    for (const row of paying) {
      const net = combined.byInstance[row.instanceId!]?.monthlyNet ?? 0
      real[row.key] = amountInTodaysEuros(net, 'retirement-year', deflator)
      nominal[row.key] = amountAtRetirementNominal(net, 'retirement-year', deflator)
    }
    const hasCost = combined.pkvRetirementMonthlyCost > 0
    return {
      real: hasCost ? shareOutCost(real, totalReal) : real,
      nominal: hasCost ? shareOutCost(nominal, totalNominal) : nominal,
      totalReal,
      totalNominal,
    }
  }

  const years: IncomeYear[] = []
  const phases = starts.map((fromAge, index): IncomePhase => {
    const toAge = starts[index + 1] ?? horizon + 1
    const first = amountsAt(fromAge)
    const varies = contracts.some((row) => row.productId === 'etf' && isPayingAt(row.duration, fromAge))
    for (let age = fromAge; age < toAge; age++) {
      years.push({ age, ...(varies && age > fromAge ? amountsAt(age) : first) })
    }
    return { fromAge, toAge, ...first }
  })
  const notPayable = summary.rows.find((row) => row.key === 'statutory')?.notPayableAtRetirement

  return {
    sources: summary.rows.map(({ key, label, productId }) => ({ key, label, productId })),
    years,
    phases,
    ...(notPayable && { statutoryNotCounted: { earliestClaimAgeYears: notPayable.earliestClaimAgeYears } }),
  }
}
