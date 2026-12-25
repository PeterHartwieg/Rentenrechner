/**
 * Tests for portfolioState helpers (Group G issue 03 — milestone M1.4).
 *
 * The React hook in `portfolioState.ts` delegates to small pure helpers
 * (`forkBaselineScenario`, `rebaseWhatIfStub`, `deepCloneScenario`,
 * `newScenarioId`). Testing the pure helpers covers the load-bearing
 * behaviour without pulling in `@testing-library/react`.
 *
 * Coverage:
 *  - newScenarioId returns a prefixed id.
 *  - deepCloneScenario produces a structural clone (mutating the result does
 *    not affect the source).
 *  - forkBaselineScenario freezes a snapshot at fork time (Decision A3).
 *  - rebaseWhatIfStub refreshes the snapshot but is documented as TODO(P2).
 */

import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest'
import { defaultProfile } from '../data/defaultScenario'
import { defaultWorkspace, STORAGE_KEY_V2 } from '../storage'
import {
  deepCloneScenario,
  forkBaselineScenario,
  loadInitialWorkspace,
  hasStartedPlan,
  withoutPlanInstances,
  applyDisambiguatingLabel,
  type AnyInstance,
} from './portfolioState'
import type { Scenario, Workspace } from '../domain/workspace'

// ---------------------------------------------------------------------------
// forkBaselineScenario — Decision A3 (load-bearing)
// ---------------------------------------------------------------------------

describe('portfolioState helpers — forkBaselineScenario', () => {
  function buildBaseline(): Scenario {
    return {
      ...defaultWorkspace.baseline,
      id: 'baseline-1',
      label: 'Original baseline',
      profile: { ...defaultProfile },
    }
  }

  it('returns a what-if whose derivedFromBaselineId points at the source baseline id', () => {
    const baseline = buildBaseline()
    const whatIf = forkBaselineScenario(baseline, 'experiment')
    expect(whatIf.derivedFromBaselineId).toBe('baseline-1')
    expect(whatIf.label).toBe('experiment')
    expect(whatIf.origin).toBe('manual')
  })

  it('uses the supplied origin when provided', () => {
    const baseline = buildBaseline()
    const whatIf = forkBaselineScenario(baseline, 'recommended', 'recommender')
    expect(whatIf.origin).toBe('recommender')
  })

  it('derivedFromBaselineSnapshot is a STRUCTURAL clone of the baseline at fork time', () => {
    const baseline = buildBaseline()
    const whatIf = forkBaselineScenario(baseline, 'snapshot test')
    expect(whatIf.derivedFromBaselineSnapshot.id).toBe(baseline.id)
    expect(whatIf.derivedFromBaselineSnapshot.profile.age).toBe(baseline.profile.age)
    // The snapshot is a clone, NOT a reference — verify by mutating the source.
    baseline.profile.age = 99
    expect(whatIf.derivedFromBaselineSnapshot.profile.age).not.toBe(99)
  })

  it('mutating the what-if assumptions does not propagate back to the baseline', () => {
    const baseline = buildBaseline()
    const whatIf = forkBaselineScenario(baseline, 'isolation test')
    whatIf.assumptions.inflationRate = 0.99
    expect(baseline.assumptions.inflationRate).not.toBe(0.99)
  })
})

// ---------------------------------------------------------------------------
// applyDisambiguatingLabel — addPopulatedInstance #N suffix (Phase 2 P3 fix)
// ---------------------------------------------------------------------------

describe('portfolioState helpers — applyDisambiguatingLabel', () => {
  function makeEtf(overrides: Partial<AnyInstance> = {}): AnyInstance {
    return {
      instanceId: 'etf-1',
      label: 'ETF-Depot',
      anbieter: undefined,
      status: 'active',
      contractStartYear: 2026,
      currentValueEUR: 0,
      evidenceMap: {},
      ownedBy: 'self',
      monthlyContribution: 200,
      annualAssetFee: 0.002,
      equityPartialExemption: 0.3,
      annualContributionGrowthRate: 0,
      ...overrides,
    } as AnyInstance
  }

  it('names the only contract of a product after the product itself', () => {
    const result = applyDisambiguatingLabel('etf', makeEtf(), 1)
    expect(result.label).toBe('ETF-Depot')
  })

  it('appends #N from the second contract of the same product on', () => {
    const result = applyDisambiguatingLabel('etf', makeEtf(), 2)
    expect(result.label).toBe('ETF-Depot #2')
  })

  it('never doubles the suffix on an already-numbered generated label', () => {
    const result = applyDisambiguatingLabel('etf', makeEtf({ label: 'ETF #1' }), 1)
    expect(result.label).toBe('ETF-Depot')
  })

  it('leaves a label the user typed untouched', () => {
    const result = applyDisambiguatingLabel('etf', makeEtf({ label: 'Weltdepot' }), 2)
    expect(result.label).toBe('Weltdepot')
  })

  it('keeps the provider-named label intact when an Anbieter was supplied', () => {
    const result = applyDisambiguatingLabel(
      'etf',
      makeEtf({ label: 'ETF – Trade Republic', anbieter: 'Trade Republic' }),
      2,
    )
    expect(result.label).toBe('ETF – Trade Republic')
  })

  it('treats a whitespace-only Anbieter as missing', () => {
    const result = applyDisambiguatingLabel('etf', makeEtf({ anbieter: '   ' }), 3)
    expect(result.label).toBe('ETF-Depot #3')
  })
})

// ---------------------------------------------------------------------------
// gh#58 — share URL overrides saved combine workspace (regression)
// ---------------------------------------------------------------------------

describe('loadInitialWorkspace — share URL overrides saved combine workspace', () => {
  const store: Record<string, string> = {}

  beforeEach(() => {
    Object.keys(store).forEach((k) => { delete store[k] })
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store[k] ?? null,
      setItem: (k: string, v: string) => { store[k] = v },
      removeItem: (k: string) => { delete store[k] },
    })
    vi.stubGlobal('window', {
      ...globalThis.window,
      location: { search: '' },
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns mode="compare" when a ?s= share URL is present and saved workspace has mode="combine"', () => {
    // Persist a combine-mode v2 workspace in localStorage.
    const combineWorkspace = { ...deepCloneScenario(defaultWorkspace), mode: 'combine' as const }
    store[STORAGE_KEY_V2] = JSON.stringify(combineWorkspace)

    // Simulate a ?s= share URL in the address bar.
    vi.stubGlobal('window', {
      ...globalThis.window,
      location: { search: '?s=eyJmb28iOjF9' },
    })

    const loaded = loadInitialWorkspace()
    expect(loaded.mode).toBe('compare')
  })

  it('does not modify the saved workspace in localStorage when share URL overrides mode', () => {
    const combineWorkspace = { ...deepCloneScenario(defaultWorkspace), mode: 'combine' as const }
    store[STORAGE_KEY_V2] = JSON.stringify(combineWorkspace)

    vi.stubGlobal('window', {
      ...globalThis.window,
      location: { search: '?s=eyJmb28iOjF9' },
    })

    loadInitialWorkspace()

    // The raw value in localStorage must still carry mode='combine'.
    const raw = JSON.parse(store[STORAGE_KEY_V2] ?? '{}') as Record<string, unknown>
    expect(raw.mode).toBe('combine')
  })

  it('returns the saved mode unchanged when no share URL is present', () => {
    const combineWorkspace = { ...deepCloneScenario(defaultWorkspace), mode: 'combine' as const }
    store[STORAGE_KEY_V2] = JSON.stringify(combineWorkspace)

    const loaded = loadInitialWorkspace()
    expect(loaded.mode).toBe('combine')
  })

  it('returns mode="compare" for a compare workspace regardless of share URL presence', () => {
    const compareWorkspace = { ...deepCloneScenario(defaultWorkspace), mode: 'compare' as const }
    store[STORAGE_KEY_V2] = JSON.stringify(compareWorkspace)

    vi.stubGlobal('window', {
      ...globalThis.window,
      location: { search: '?s=eyJmb28iOjF9' },
    })

    const loaded = loadInitialWorkspace()
    expect(loaded.mode).toBe('compare')
  })
})

// ---------------------------------------------------------------------------
// F1a — what counts as a started plan.
//
// A compare-only session persists a v1 envelope; `loadSavedWorkspace` falls
// back to it and `migrateV1ToV2` projects it into one instance per meaningful
// product slot. Those instances are a projection of the comparison, not
// contracts the user entered, so they must not make `/` claim a plan exists.
// ---------------------------------------------------------------------------

describe('hasStartedPlan', () => {
  function workspaceWithEtfInstance(): Workspace {
    const ws: Workspace = JSON.parse(JSON.stringify(defaultWorkspace))
    ws.baseline.assumptions.etf = [
      {
        instanceId: 'etf-singleton',
        label: 'ETF-Depot',
        status: 'active',
        contractStartYear: 2026,
        evidenceMap: {},
      },
    ] as unknown as Workspace['baseline']['assumptions']['etf']
    return ws
  }

  it('is false for a freshly defaulted workspace', () => {
    const ws: Workspace = JSON.parse(JSON.stringify(defaultWorkspace))
    expect(hasStartedPlan(ws)).toBe(false)
  })

  it('is false for compare-mode instances synthesised by the v1 migration', () => {
    const ws = workspaceWithEtfInstance()
    expect(ws.mode).toBe('compare')
    expect(ws.baseline.lastEditedAt).toBeUndefined()
    expect(hasStartedPlan(ws)).toBe(false)
  })

  it('is false for a combine-mode workspace that holds nothing yet', () => {
    // The landing page's combine CTA flips the mode before the wizard opens;
    // the wizard must still mount in onboarding mode.
    const ws: Workspace = JSON.parse(JSON.stringify(defaultWorkspace))
    expect(hasStartedPlan({ ...ws, mode: 'combine' })).toBe(false)
  })

  it('is true for a combine-mode workspace that holds a contract', () => {
    // Safety net for a legacy save that predates the edit stamp.
    const ws = workspaceWithEtfInstance()
    expect(hasStartedPlan({ ...ws, mode: 'combine' })).toBe(true)
  })

  it('is true for a baseline that carries an edit stamp', () => {
    const ws: Workspace = JSON.parse(JSON.stringify(defaultWorkspace))
    ws.baseline.lastEditedAt = Date.now()
    expect(hasStartedPlan(ws)).toBe(true)
  })
})

describe('withoutPlanInstances', () => {
  it('clears every product slot', () => {
    const ws: Workspace = JSON.parse(JSON.stringify(defaultWorkspace))
    ws.baseline.assumptions.etf = [
      {
        instanceId: 'etf-singleton',
        label: 'ETF-Depot',
        status: 'active',
        contractStartYear: 2026,
        evidenceMap: {},
      },
    ] as unknown as Workspace['baseline']['assumptions']['etf']
    const stripped = withoutPlanInstances(ws)
    expect(stripped.baseline.assumptions.etf).toEqual([])
    // Non-instance assumptions survive.
    expect(stripped.baseline.assumptions.inflationRate).toBe(
      ws.baseline.assumptions.inflationRate,
    )
  })

  it('returns the same reference when there is nothing to strip', () => {
    const ws: Workspace = JSON.parse(JSON.stringify(defaultWorkspace))
    expect(withoutPlanInstances(ws)).toBe(ws)
  })
})
