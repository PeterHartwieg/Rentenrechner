/**
 * Partial plan summary (QA-10).
 *
 * When the household total is blocked only because some contracts lack data
 * the engine cannot invent (ETF Anschaffungskosten / Vorabpauschalen, an
 * unknown current value or contribution), the rest of the plan can still be
 * calculated: run the same combine simulation without those contracts.
 *
 * This is a separate, explicitly labelled result, never the household total.
 * The blocked summary stays `incomplete` (`selectResultReadiness` policy 6);
 * the partial view only says what the plan pays *without* the listed
 * contracts. Nothing about the excluded contracts is estimated.
 *
 * Not offered when a blocking reason is not contract-scoped (unknown salary,
 * skipped pension, …) or when an excluded contract takes part in a transfer
 * event, because removing it would change another contract's numbers.
 */

import type { GermanRules } from '../domain'
import type { Workspace } from '../domain/workspace'
import { PRODUCT_REGISTRY } from '../engine/productRegistry'
import { selectPlanSummary, type PlanSummary } from './planSummary'
import { instanceLabel, listWorkspaceInstances, selectResultReadiness, type ReadinessCode } from './resultReadiness'
import { runCombineSimulation, type CombineSimulationBundle } from './useCombineSimulation'

/** Contract-scoped blockers whose contract can be left out of a partial view. */
const EXCLUDABLE_CODES: ReadonlySet<ReadinessCode> = new Set<ReadinessCode>([
  'instance-tax-basis-unknown',
  'instance-capital-unknown',
  'instance-contribution-unknown',
])

export interface PartialPlanSummary {
  /** Summary of the plan without `excluded`; its readiness can show a total. */
  summary: PlanSummary
  /** Contracts left out, in plan order, with the reasons that block them. */
  excluded: Array<{ instanceId: string; label: string; reasons: string[] }>
}

export function selectPartialPlanSummary(
  workspace: Workspace,
  bundle: CombineSimulationBundle,
  scenarioId: string,
  options: { simulationError?: unknown; rules: GermanRules },
): PartialPlanSummary | null {
  if (options.simulationError) return null
  const readiness = selectResultReadiness(workspace, bundle, options.simulationError)
  if (readiness.canShowHouseholdTotal || readiness.status === 'error') return null
  if (readiness.blocking.some((reason) => !reason.instanceId || !EXCLUDABLE_CODES.has(reason.code))) return null

  const wsa = workspace.baseline.assumptions
  const excludedIds = new Set(readiness.blocking.map((reason) => reason.instanceId as string))
  const entries = listWorkspaceInstances(wsa)
  const touchesTransfer = entries.some(({ instance }) => (instance.transferEvents ?? []).some((event) =>
    excludedIds.has(instance.instanceId) || excludedIds.has(event.sourceInstanceId) || excludedIds.has(event.targetInstanceId)))
  if (touchesTransfer) return null

  const partialAssumptions = { ...wsa } as Record<string, unknown>
  for (const entry of PRODUCT_REGISTRY) {
    const list = partialAssumptions[entry.assumptionsKey]
    if (!Array.isArray(list)) continue
    partialAssumptions[entry.assumptionsKey] = list.filter(
      (instance: { instanceId: string }) => !excludedIds.has(instance.instanceId))
  }
  const partialWorkspace: Workspace = {
    ...workspace,
    baseline: { ...workspace.baseline, assumptions: partialAssumptions as unknown as typeof wsa },
  }

  let partialBundle: CombineSimulationBundle
  try {
    partialBundle = runCombineSimulation(partialWorkspace, options.rules)
  } catch {
    return null
  }
  const summary = selectPlanSummary(partialWorkspace, partialBundle, scenarioId, { rules: options.rules })
  if (!summary.readiness.canShowHouseholdTotal) return null

  const excluded = entries
    .filter(({ instance }) => excludedIds.has(instance.instanceId))
    .map(({ instance, productId }) => ({
      instanceId: instance.instanceId,
      label: instanceLabel(instance, productId),
      reasons: readiness.blocking.filter((reason) => reason.instanceId === instance.instanceId).map((reason) => reason.label),
    }))
  return { summary, excluded }
}
