// @vitest-environment jsdom
/**
 * QA-07 (#506): changing the salary in "Persönliche Angaben" (wizard edit,
 * `applyOnboardingToScenario`) and in "Alle Eingaben" (`useAngabenState`)
 * must store the same plan and give the same net monthly total.
 *
 * A career-based rough estimate derives the earned Entgeltpunkte from age and
 * salary. "Alle Eingaben" used to keep the Entgeltpunkte estimated from the
 * old salary, so the same saved answers produced two different totals.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import type { Scenario, Workspace } from '../domain/workspace'
import {
  applyOnboardingToScenario,
  assumed,
  createFreshOnboardingScenario,
  entered,
  pensionDraftFromScenario,
  profileDraftFromScenario,
} from '../features/inventory/onboardingDraft'
import { estimateEpFromYears } from '../features/inventory/inventoryHelpers'
import { activeRules, de2026Rules } from '../rules'
import { defaultWorkspace, STORAGE_KEY_V2 } from '../storage'
import { deepCloneScenario, getWorkspaceSnapshot, setWorkspaceStore } from './portfolioState'
import { runCombineSimulation } from './useCombineSimulation'
import { useAngabenState } from './useAngabenState'

/** Fresh quick estimate: age 45, salary 50 000, GKV, career started at 22, no contracts. */
function roughPlan(): Scenario {
  const fresh = createFreshOnboardingScenario(new Date('2026-12-03T00:00:00Z'))
  const profile = {
    ...profileDraftFromScenario(fresh),
    age: entered(45),
    grossSalaryYear: entered(50_000),
    publicHealthInsurance: entered(true),
  }
  const pension = {
    ...pensionDraftFromScenario(fresh),
    system: 'grv' as const,
    method: 'career' as const,
    careerStartAge: entered(22),
    pauseYears: assumed(0),
  }
  return applyOnboardingToScenario(fresh, profile, pension)
}

function workspaceOf(baseline: Scenario): Workspace {
  const ws = deepCloneScenario(defaultWorkspace)
  return { ...ws, mode: 'combine', baseline, whatIfs: [] }
}

function basisNet(ws: Workspace): number {
  const bundle = runCombineSimulation(ws, activeRules)
  return bundle.combinedByScenarioId['basis'].monthlyNetIncome
}

/** Session A: "Persönliche Angaben" → salary 55 000 → "Angaben übernehmen". */
function editViaWizard(base: Scenario): Scenario {
  const profile = { ...profileDraftFromScenario(base), grossSalaryYear: entered(55_000) }
  return applyOnboardingToScenario(base, profile, pensionDraftFromScenario(base))
}

/** Session B: "Alle Eingaben" → salary 55 000 (the § 1 income field writes `setProfile`). */
function editViaAlleEingaben(base: Scenario): Scenario {
  const ws = workspaceOf(base)
  localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(ws))
  setWorkspaceStore(ws)
  const { result, unmount } = renderHook(() => useAngabenState())
  expect(result.current.mode).toBe('combine')
  act(() => {
    result.current.setProfile((p) => ({ ...p, grossSalaryYear: 55_000 }))
  })
  act(() => {
    result.current.persistNow()
  })
  unmount()
  return getWorkspaceSnapshot().baseline
}

beforeEach(() => {
  localStorage.clear()
})

describe('QA-07: salary edit paths agree', () => {
  it('stores the same Entgeltpunkte and net total through both edit paths', () => {
    const base = roughPlan()
    const viaWizard = editViaWizard(base)
    const viaAngaben = editViaAlleEingaben(base)

    // The stored inputs that drive the total are identical.
    expect(viaAngaben.profile).toEqual(viaWizard.profile)
    expect(viaAngaben.assumptions.statutoryPension).toEqual(viaWizard.assumptions.statutoryPension)
    expect(viaAngaben.assumptions.inputStatus).toEqual(viaWizard.assumptions.inputStatus)

    // 23 career years at the new salary, the figure both previews show (24,35 with 2026 values).
    const expectedEp = estimateEpFromYears(45 - 22, 55_000, activeRules)
    expect(estimateEpFromYears(45 - 22, 55_000, de2026Rules)).toBeCloseTo(24.35, 2)
    expect(viaAngaben.assumptions.statutoryPension.currentEntgeltpunkte).toBeCloseTo(expectedEp, 10)

    const netWizard = basisNet(workspaceOf(viaWizard))
    const netAngaben = basisNet(workspaceOf(viaAngaben))
    expect(netAngaben).toBeCloseTo(netWizard, 6)
    // And the edit really moved the plan off the 50 000 baseline.
    expect(netWizard).toBeGreaterThan(basisNet(workspaceOf(base)))
  })

  it('keeps Entgeltpunkte the user typed when the salary changes on "Alle Eingaben"', () => {
    const base = roughPlan()
    const typed: Scenario = {
      ...base,
      assumptions: {
        ...base.assumptions,
        statutoryPension: {
          ...base.assumptions.statutoryPension,
          currentEntgeltpunkte: 30,
          pensionEntryMethod: { kind: 'points', entgeltpunkte: 30 },
        },
        inputStatus: {
          ...base.assumptions.inputStatus,
          'statutoryPension.currentEntgeltpunkte': 'entered',
        },
      },
    }
    const after = editViaAlleEingaben(typed)
    expect(after.profile.grossSalaryYear).toBe(55_000)
    expect(after.assumptions.statutoryPension.currentEntgeltpunkte).toBe(30)
  })

  it('compare-mode singleton path is unaffected', () => {
    // No workspace saved → compare mode; the salary edit only touches the profile.
    const { result } = renderHook(() => useAngabenState())
    expect(result.current.mode).toBe('compare')
    const before = result.current.assumptions.statutoryPension
    act(() => {
      result.current.setProfile((p) => ({ ...p, grossSalaryYear: 55_000 }))
    })
    expect(result.current.profile.grossSalaryYear).toBe(55_000)
    expect(result.current.assumptions.statutoryPension).toBe(before)
  })
})
