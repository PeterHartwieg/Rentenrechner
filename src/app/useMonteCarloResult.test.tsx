// @vitest-environment jsdom

import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defaultAssumptions, defaultProfile } from '../data/defaultScenario'
import type { ScenarioAssumptions } from '../domain'
import {
  runMonteCarlo,
  type MonteCarloResult,
  type MonteCarloRunInput,
} from '../engine/monteCarlo'
import type {
  MonteCarloWorkerRequest,
  MonteCarloWorkerResponse,
} from '../engine/monteCarlo.worker'
import { de2026Rules } from '../rules/de2026'
import { useMonteCarloResult } from './useMonteCarloResult'
import { useSimulationResult } from './useSimulationResult'

function makeInput(
  scenarioId: string,
  overrides: Partial<ScenarioAssumptions['monteCarlo']> = {},
): MonteCarloRunInput {
  const assumptions: ScenarioAssumptions = {
    ...defaultAssumptions,
    visibleProducts: ['etf', 'bav'],
    monteCarlo: {
      ...defaultAssumptions.monteCarlo,
      enabled: true,
      runs: 51,
      seed: 42,
      ...overrides,
    },
  }
  return {
    profile: defaultProfile,
    assumptions,
    rules: de2026Rules,
    scenarioId,
    visibleProducts: assumptions.visibleProducts,
  }
}

class FakeMonteCarloWorker {
  static instances: FakeMonteCarloWorker[] = []

  readonly url: string | URL
  readonly options?: WorkerOptions
  readonly posted: MonteCarloWorkerRequest[] = []
  terminated = false
  onmessage: ((event: MessageEvent<MonteCarloWorkerResponse>) => void) | null = null
  onerror: ((event: Event) => void) | null = null

  constructor(url: string | URL, options?: WorkerOptions) {
    this.url = url
    this.options = options
    FakeMonteCarloWorker.instances.push(this)
  }

  postMessage(message: MonteCarloWorkerRequest): void {
    this.posted.push(message)
  }

  terminate(): void {
    this.terminated = true
  }

  respond(requestId: number, result: MonteCarloResult | null): void {
    this.onmessage?.({ data: { requestId, result } } as MessageEvent<MonteCarloWorkerResponse>)
  }

  fail(): void {
    this.onerror?.(new Event('error'))
  }
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  FakeMonteCarloWorker.instances = []
})

describe('useMonteCarloResult', () => {
  it('falls back synchronously with full parity when Worker is unavailable', () => {
    expect(typeof Worker).toBe('undefined')
    const input = makeInput('basis')
    const expected = runMonteCarlo(input)

    const { result } = renderHook(() => useMonteCarloResult(input))

    expect(result.current).toEqual(expected)
  })

  it('executes off-thread in a module Web Worker and matches synchronous output', () => {
    vi.stubGlobal('Worker', FakeMonteCarloWorker)
    const input = makeInput('basis')
    const expected = runMonteCarlo(input)

    const { result, unmount } = renderHook(() => useMonteCarloResult(input))

    // Pending while the worker computes asynchronously (does not block render).
    expect(result.current).toBeNull()
    expect(FakeMonteCarloWorker.instances).toHaveLength(1)

    const worker = FakeMonteCarloWorker.instances[0]
    expect(worker.options).toEqual({ type: 'module' })
    expect(worker.posted).toHaveLength(1)
    expect(worker.posted[0].input).toBe(input)

    act(() => {
      worker.respond(worker.posted[0].requestId, runMonteCarlo(worker.posted[0].input))
    })

    expect(result.current).toEqual(expected)

    unmount()
    expect(worker.terminated).toBe(true)
  })

  it('cancels stale out-of-order responses so only the latest request wins', () => {
    vi.stubGlobal('Worker', FakeMonteCarloWorker)
    const inputBasis = makeInput('basis', { seed: 101 })
    const inputOptimistisch = makeInput('optimistisch', { seed: 202 })
    const expectedBasis = runMonteCarlo(inputBasis)
    const expectedOptimistisch = runMonteCarlo(inputOptimistisch)

    const { result, rerender } = renderHook(
      ({ input }: { input: MonteCarloRunInput | null }) => useMonteCarloResult(input),
      { initialProps: { input: inputBasis as MonteCarloRunInput | null } },
    )

    const worker = FakeMonteCarloWorker.instances[0]
    const firstReq = worker.posted[0]

    // Supersede the first request before it finishes.
    rerender({ input: inputOptimistisch })
    expect(worker.posted).toHaveLength(2)
    const secondReq = worker.posted[1]
    expect(secondReq.requestId).toBeGreaterThan(firstReq.requestId)

    // Stale first response arrives after the second request was dispatched — must be ignored.
    act(() => {
      worker.respond(firstReq.requestId, expectedBasis)
    })
    expect(result.current).toBeNull()

    // Latest second response arrives — must be applied.
    act(() => {
      worker.respond(secondReq.requestId, expectedOptimistisch)
    })
    expect(result.current).toEqual(expectedOptimistisch)

    // Even a duplicate late stale response cannot overwrite the latest result.
    act(() => {
      worker.respond(firstReq.requestId, expectedBasis)
    })
    expect(result.current).toEqual(expectedOptimistisch)
  })

  it('terminates the worker and ignores in-flight results when disabled', () => {
    vi.stubGlobal('Worker', FakeMonteCarloWorker)
    const input = makeInput('basis')
    const expected = runMonteCarlo(input)

    const { result, rerender } = renderHook(
      ({ nextInput }: { nextInput: MonteCarloRunInput | null }) =>
        useMonteCarloResult(nextInput),
      { initialProps: { nextInput: input as MonteCarloRunInput | null } },
    )

    const worker = FakeMonteCarloWorker.instances[0]
    const pendingReq = worker.posted[0]

    rerender({ nextInput: null })
    expect(result.current).toBeNull()
    expect(worker.terminated).toBe(true)

    act(() => {
      worker.respond(pendingReq.requestId, expected)
    })
    expect(result.current).toBeNull()
  })

  it('recovers cleanly after a worker error by spawning a fresh worker on the next run', () => {
    vi.stubGlobal('Worker', FakeMonteCarloWorker)
    const firstInput = makeInput('basis', { seed: 1 })
    const secondInput = makeInput('optimistisch', { seed: 2 })
    const expectedSecond = runMonteCarlo(secondInput)

    const { result, rerender } = renderHook(
      ({ input }: { input: MonteCarloRunInput | null }) => useMonteCarloResult(input),
      { initialProps: { input: firstInput as MonteCarloRunInput | null } },
    )

    const brokenWorker = FakeMonteCarloWorker.instances[0]
    act(() => {
      brokenWorker.fail()
    })
    expect(brokenWorker.terminated).toBe(true)
    expect(result.current).toBeNull()

    rerender({ input: secondInput })
    expect(FakeMonteCarloWorker.instances).toHaveLength(2)
    const freshWorker = FakeMonteCarloWorker.instances[1]

    act(() => {
      freshWorker.respond(freshWorker.posted[0].requestId, expectedSecond)
    })
    expect(result.current).toEqual(expectedSecond)
  })

  it('integrates with useSimulationResult in both worker and fallback modes', () => {
    const assumptions: ScenarioAssumptions = {
      ...defaultAssumptions,
      visibleProducts: ['etf', 'bav'],
      monteCarlo: {
        ...defaultAssumptions.monteCarlo,
        enabled: true,
        runs: 51,
        seed: 77,
      },
    }

    // Synchronous jsdom fallback first.
    const syncHook = renderHook(() =>
      useSimulationResult(defaultProfile, assumptions, 'basis'),
    )
    const syncResult = syncHook.result.current.monteCarloResult
    expect(syncResult).not.toBeNull()
    syncHook.unmount()

    // Browser Worker mode produces identical output asynchronously.
    vi.stubGlobal('Worker', FakeMonteCarloWorker)
    const asyncHook = renderHook(() =>
      useSimulationResult(defaultProfile, assumptions, 'basis'),
    )
    expect(asyncHook.result.current.monteCarloResult).toBeNull()
    const worker = FakeMonteCarloWorker.instances[0]
    expect(worker.posted).toHaveLength(1)

    act(() => {
      worker.respond(worker.posted[0].requestId, runMonteCarlo(worker.posted[0].input))
    })
    expect(asyncHook.result.current.monteCarloResult).toEqual(syncResult)

    asyncHook.unmount()
    expect(worker.terminated).toBe(true)
  })
})
