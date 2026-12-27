// Owns the expensive simulation pass and any tax-mode derivation that depends
// only on (profile, assumptions, rules). Re-runs only when those inputs change
// — UI state lives in `useWorkspaceUiState`.

import { useMemo } from 'react'
import type { PersonalProfile, ScenarioAssumptions } from '../domain'
import type { MonteCarloResult, MonteCarloRunInput } from '../engine/monteCarlo'
import { simulateRetirementComparison } from '../engine/simulate'
import { de2026Rules } from '../rules/de2026'
import {
  deriveTaxModes,
  resolveEffectiveScenarioId,
  type TaxModeContext,
} from './simulationSelectors'
import { DEFAULT_MONTHLY_NETTO_BELASTUNG_EUR } from '../data/defaultScenario'
import { normalizeMonthlyNettoBelastung, syncMonthlyContributions } from './syncContributions'
import { useMonteCarloResult, type MonteCarloStatus } from './useMonteCarloResult'

export interface SimulationResultBundle {
  /** Full simulation result (all scenarios, all products). */
  simulation: ReturnType<typeof simulateRetirementComparison>
  /** Monte Carlo run for the active scenario, or null when MC is disabled / empty / pending. */
  monteCarloResult: MonteCarloResult | null
  /** Execution state of the Monte Carlo overlay ('idle' | 'pending' | 'ready' | 'error'). */
  monteCarloStatus?: MonteCarloStatus
  /** Error message when Monte Carlo calculation failed, or null otherwise. */
  monteCarloError?: string | null
  /** Active scenario id (falls back to 'basis' when the user just removed a row). */
  effectiveScenarioId: string
  /** The matching scenario object, if any. */
  selectedScenario: ScenarioAssumptions['returnScenarios'][number] | undefined
  /** Tax-mode bundle (insurance era, KVdR, bAV lump-sum routing). */
  taxModes: TaxModeContext
}

/**
 * Run the retirement-comparison simulation and the Monte Carlo overlay.
 *
 * Inputs are intentionally narrow — `selectedScenarioId` is passed because we
 * also need the resolved scenario for derivation downstream, and re-running
 * Monte Carlo requires it. Monte Carlo runs asynchronously in a dedicated Web
 * Worker when available (falling back synchronously in jsdom/SSR); the dep
 * arrays are tuned so UI-only changes never re-trigger simulation work.
 */
export function useSimulationResult(
  profile: PersonalProfile,
  assumptions: ScenarioAssumptions,
  selectedScenarioId: string,
): SimulationResultBundle {
  const activeAssumptions = useMemo(
    () =>
      syncMonthlyContributions(
        normalizeMonthlyNettoBelastung(
          assumptions.equalInputAmountEUR ?? DEFAULT_MONTHLY_NETTO_BELASTUNG_EUR,
        ),
        assumptions,
        profile,
        de2026Rules,
      ),
    [profile, assumptions],
  )

  const simulation = useMemo(
    () => simulateRetirementComparison(profile, activeAssumptions, de2026Rules),
    [profile, activeAssumptions],
  )

  const effectiveScenarioId = resolveEffectiveScenarioId(activeAssumptions, selectedScenarioId)
  const selectedScenario = activeAssumptions.returnScenarios.find(
    (scenario) => scenario.id === effectiveScenarioId,
  )

  const monteCarloInput = useMemo<MonteCarloRunInput | null>(
    () =>
      activeAssumptions.monteCarlo.enabled && activeAssumptions.visibleProducts.length > 0
        ? {
            profile,
            assumptions: activeAssumptions,
            rules: de2026Rules,
            scenarioId: effectiveScenarioId,
            visibleProducts: activeAssumptions.visibleProducts,
          }
        : null,
    [profile, activeAssumptions, effectiveScenarioId],
  )

  const {
    result: monteCarloResult,
    status: monteCarloStatus,
    error: monteCarloError,
  } = useMonteCarloResult(monteCarloInput)

  const taxModes = useMemo(
    () => deriveTaxModes(profile, activeAssumptions, de2026Rules),
    [profile, activeAssumptions],
  )

  return {
    simulation,
    monteCarloResult,
    monteCarloStatus,
    monteCarloError,
    effectiveScenarioId,
    selectedScenario,
    taxModes,
  }
}
