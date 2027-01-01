/**
 * What adding, changing or removing one contract did to the result, and what
 * all contracts together add to it.
 *
 * Re-runs the existing simulation on the workspace the undo handle kept, so
 * "before" is the very number the user saw, not an estimate of it.
 */
import type { GermanRules } from '../domain'
import type { Workspace } from '../domain/workspace'
import { hasStartedPlan, withoutPlanInstances, type WorkspaceUndo } from './portfolioState'
import { selectPlanSummary } from './planSummary'
import { runCombineSimulation } from './useCombineSimulation'

export interface PlanTotals {
  netMonthlyTotalReal: number
  netMonthlyTotalNominal: number
}

/**
 * The household total before the change; `null` when it was still open, or
 * when the handle does not describe a change to a contract.
 */
export function totalsBeforeChange(
  undo: WorkspaceUndo,
  scenarioId: string,
  rules: GermanRules,
): PlanTotals | null {
  if (!undo.contract || !hasStartedPlan(undo.previous)) return null
  try {
    const summary = selectPlanSummary(
      undo.previous, runCombineSimulation(undo.previous, rules), scenarioId, { rules })
    if (!summary.readiness.canShowHouseholdTotal) return null
    const { netMonthlyTotalReal, netMonthlyTotalNominal } = summary
    return { netMonthlyTotalReal, netMonthlyTotalNominal }
  } catch {
    // The comparison is an extra. The current result has its own error state.
    return null
  }
}

/**
 * The household total of the same plan without any contract.
 *
 * What the contracts add is the current total minus this one, never the sum of
 * their shares: a share also carries part of a household cost (private health
 * insurance), and a bAV can lower the statutory pension.
 */
export function totalsWithoutContracts(
  workspace: Workspace,
  scenarioId: string,
  rules: GermanRules,
): PlanTotals {
  const bare = withoutPlanInstances(workspace)
  const { netMonthlyTotalReal, netMonthlyTotalNominal } = selectPlanSummary(
    bare, runCombineSimulation(bare, rules), scenarioId, { rules })
  return { netMonthlyTotalReal, netMonthlyTotalNominal }
}
