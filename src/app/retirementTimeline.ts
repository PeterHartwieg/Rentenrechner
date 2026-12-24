/**
 * App-side wiring of the household income timeline
 * (`engine/retirementIncomeTimeline.ts`) for the plan surface and the CSV.
 *
 * Payout ends come from `durationOfInstance`, the same source the plan's
 * duration view uses, so a total can never count a contract the row next to it
 * marks as ended. Tax and KV/PV routing come from `buildCombineContext`.
 */

import type { GermanRules, ProductResult } from '../domain'
import type { Workspace } from '../domain/workspace'
import { buildCombineContext } from '../engine/combineContext'
import type { CombinedResult } from '../engine/portfolioCombine'
import {
  projectRetirementIncomeTimeline,
  type RetirementIncomeTimeline,
} from '../engine/retirementIncomeTimeline'
import { durationOfInstance } from './planSummary'
import { listWorkspaceInstances } from './resultReadiness'

export interface RetirementTimelineInput {
  workspace: Workspace
  perInstance: Record<string, ProductResult[]>
  /** The headline result of the same scenario. */
  combined: CombinedResult
  scenarioId: string
  rules: GermanRules
}

export function selectRetirementTimeline(input: RetirementTimelineInput): RetirementIncomeTimeline {
  const { workspace, perInstance, combined, scenarioId, rules } = input
  const { profile, assumptions, partner } = workspace.baseline
  const endAgeById = new Map<string, number | undefined>()
  for (const { productId, instance } of listWorkspaceInstances(assumptions)) {
    const duration = durationOfInstance(
      productId, instance, profile.retirementAge, assumptions.retirementEndAge, rules,
    )
    endAgeById.set(instance.instanceId, duration.kind === 'lifelong' ? undefined : duration.endAge)
  }
  return projectRetirementIncomeTimeline({
    workspace,
    results: Object.values(perInstance).flatMap(
      (results) => results.find((result) => result.scenarioId === scenarioId) ?? [],
    ),
    ctx: buildCombineContext({
      profile,
      rules,
      statutoryPension: assumptions.statutoryPension,
      grvGrossMonthlyPension: combined.monthlyGrossPayouts.statutoryPension,
      hasPartner: partner !== undefined,
    }),
    inflationRate: assumptions.inflationRate,
    payoutEndAgeOf: (result) => result.instanceId === undefined
      ? result.payoutEndAge
      : endAgeById.get(result.instanceId),
  })
}

/**
 * One timeline per return scenario, or `undefined` when the statutory pension
 * is not payable at the chosen Rentenbeginn (QA-08). The plan then counts no
 * GRV at all although it would start later, so a figure for a later age would
 * be knowingly too low.
 */
export function selectRetirementTimelines(
  workspace: Workspace,
  bundle: {
    perInstance: Record<string, ProductResult[]>
    combinedByScenarioId: Record<string, CombinedResult>
    statutoryPension: { grvClaim?: { claimable: boolean } }
  },
  rules: GermanRules,
): Record<string, RetirementIncomeTimeline> | undefined {
  const baselineType = workspace.baseline.assumptions.statutoryPension.pensionBaselineType ?? 'grv'
  if (baselineType === 'grv' && bundle.statutoryPension.grvClaim?.claimable === false) return undefined
  return Object.fromEntries(Object.entries(bundle.combinedByScenarioId).map(([scenarioId, combined]) => [
    scenarioId,
    selectRetirementTimeline({ workspace, perInstance: bundle.perInstance, combined, scenarioId, rules }),
  ]))
}
