// @vitest-environment jsdom

import { act, cleanup, render, renderHook } from '@testing-library/react'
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
import { MonteCarloPanel } from '../features/results/MonteCarloPanel'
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
  static throwOnConstruct = false
  static throwOnPostMessage = false

  readonly url: string | URL
  readonly options?: WorkerOptions
  readonly posted: MonteCarloWorkerRequest[] = []
  terminated = false
  onmessage: ((event: MessageEvent<MonteCarloWorkerResponse>) => void) | null = null
  onerror: ((event: Event) => void) | null = null
  onmessageerror: ((event: MessageEvent) => void) | null = null

  constructor(url: string | URL, options?: WorkerOptions) {
    if (FakeMonteCarloWorker.throwOnConstruct) {
      throw new Error('Worker blocked by CSP')
    }
    this.url = url
    this.options = options
    FakeMonteCarloWorker.instances.push(this)
  }

  postMessage(message: MonteCarloWorkerRequest): void {
    if (FakeMonteCarloWorker.throwOnPostMessage) {
      throw new Error('DataCloneError')
    }
    this.posted.push(message)
  }

  terminate(): void {
    this.terminated = true
  }

  respond(requestId: number, result: MonteCarloResult | null, error?: string): void {
    this.onmessage?.({
      data: error === undefined ? { requestId, result } : { requestId, result, error },
    } as MessageEvent<MonteCarloWorkerResponse>)
  }

  fail(): void {
    this.onerror?.(new Event('error'))
  }

  failMessage(): void {
    this.onmessageerror?.(new MessageEvent('messageerror'))
  }
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  FakeMonteCarloWorker.instances = []
  FakeMonteCarloWorker.throwOnConstruct = false
  FakeMonteCarloWorker.throwOnPostMessage = false
})

describe('useMonteCarloResult', () => {
  it('falls back synchronously with full parity when Worker is unavailable', () => {
    expect(typeof Worker).toBe('undefined')
    const input = makeInput('basis')
    const expected = runMonteCarlo(input)

    const { result } = renderHook(() => useMonteCarloResult(input))

    expect(result.current).toEqual({
      result: expected,
      status: 'ready',
      error: null,
    })
  })

  it('executes off-thread in a module Web Worker, reuses idle workers, and matches sync output', () => {
    vi.stubGlobal('Worker', FakeMonteCarloWorker)
    const inputA = makeInput('basis', { seed: 42 })
    const inputB = makeInput('optimistisch', { seed: 43 })
    const expectedA = runMonteCarlo(inputA)
    const expectedB = runMonteCarlo(inputB)

    const { result, rerender, unmount } = renderHook(
      ({ input }: { input: MonteCarloRunInput | null }) => useMonteCarloResult(input),
      { initialProps: { input: inputA as MonteCarloRunInput | null } },
    )

    // Pending while the worker computes asynchronously (does not block render).
    expect(result.current).toEqual({ result: null, status: 'pending', error: null })
    expect(FakeMonteCarloWorker.instances).toHaveLength(1)

    const worker = FakeMonteCarloWorker.instances[0]
    expect(worker.options).toEqual({ type: 'module' })
    expect(worker.posted).toHaveLength(1)
    expect(worker.posted[0].input).toBe(inputA)

    act(() => {
      worker.respond(worker.posted[0].requestId, runMonteCarlo(worker.posted[0].input))
    })

    expect(result.current).toEqual({ result: expectedA, status: 'ready', error: null })

    // Transition from completed calculation to pending replacement reuses the idle worker.
    rerender({ input: inputB })
    expect(result.current).toEqual({ result: null, status: 'pending', error: null })
    expect(FakeMonteCarloWorker.instances).toHaveLength(1)
    expect(worker.terminated).toBe(false)
    expect(worker.posted).toHaveLength(2)

    act(() => {
      worker.respond(worker.posted[1].requestId, expectedB)
    })
    expect(result.current).toEqual({ result: expectedB, status: 'ready', error: null })

    unmount()
    expect(worker.terminated).toBe(true)
  })

  it('terminates superseded in-flight workers on rapid updates and ignores stale responses', () => {
    vi.stubGlobal('Worker', FakeMonteCarloWorker)
    const input1 = makeInput('basis', { seed: 101 })
    const input2 = makeInput('optimistisch', { seed: 202 })
    const input3 = makeInput('konservativ', { seed: 303 })
    const expected1 = runMonteCarlo(input1)
    const expected2 = runMonteCarlo(input2)
    const expected3 = runMonteCarlo(input3)

    const { result, rerender } = renderHook(
      ({ input }: { input: MonteCarloRunInput | null }) => useMonteCarloResult(input),
      { initialProps: { input: input1 as MonteCarloRunInput | null } },
    )

    const worker1 = FakeMonteCarloWorker.instances[0]
    const req1 = worker1.posted[0]

    // Rapid superseding updates cancel each busy worker instead of queueing obsolete runs.
    rerender({ input: input2 })
    expect(worker1.terminated).toBe(true)
    expect(FakeMonteCarloWorker.instances).toHaveLength(2)
    const worker2 = FakeMonteCarloWorker.instances[1]
    const req2 = worker2.posted[0]
    expect(req2.requestId).toBeGreaterThan(req1.requestId)

    rerender({ input: input3 })
    expect(worker2.terminated).toBe(true)
    expect(FakeMonteCarloWorker.instances).toHaveLength(3)
    const worker3 = FakeMonteCarloWorker.instances[2]
    const req3 = worker3.posted[0]
    expect(req3.requestId).toBeGreaterThan(req2.requestId)

    // Stale responses or errors from superseded workers must be ignored.
    act(() => {
      worker1.respond(req1.requestId, expected1)
      worker2.respond(req2.requestId, expected2)
      worker2.fail()
    })
    expect(result.current).toEqual({ result: null, status: 'pending', error: null })

    // Latest response wins.
    act(() => {
      worker3.respond(req3.requestId, expected3)
    })
    expect(result.current).toEqual({ result: expected3, status: 'ready', error: null })

    // Late duplicate stale response cannot overwrite the latest result.
    act(() => {
      worker3.respond(req1.requestId, expected1)
    })
    expect(result.current).toEqual({ result: expected3, status: 'ready', error: null })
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
    expect(result.current).toEqual({ result: null, status: 'idle', error: null })
    expect(worker.terminated).toBe(true)

    act(() => {
      worker.respond(pendingReq.requestId, expected)
    })
    expect(result.current).toEqual({ result: null, status: 'idle', error: null })
  })

  it('falls back synchronously on worker onerror / onmessageerror and recovers on next run', () => {
    vi.stubGlobal('Worker', FakeMonteCarloWorker)
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const firstInput = makeInput('basis', { seed: 1 })
    const secondInput = makeInput('optimistisch', { seed: 2 })
    const thirdInput = makeInput('konservativ', { seed: 3 })
    const expectedFirst = runMonteCarlo(firstInput)
    const expectedSecond = runMonteCarlo(secondInput)
    const expectedThird = runMonteCarlo(thirdInput)

    const { result, rerender } = renderHook(
      ({ input }: { input: MonteCarloRunInput | null }) => useMonteCarloResult(input),
      { initialProps: { input: firstInput as MonteCarloRunInput | null } },
    )

    const brokenWorker = FakeMonteCarloWorker.instances[0]
    act(() => {
      brokenWorker.fail()
    })
    expect(brokenWorker.terminated).toBe(true)
    expect(result.current).toEqual({ result: expectedFirst, status: 'ready', error: null })
    expect(consoleError).toHaveBeenCalled()

    // Message deserialization error also falls back synchronously.
    rerender({ input: secondInput })
    expect(FakeMonteCarloWorker.instances).toHaveLength(2)
    const messageErrorWorker = FakeMonteCarloWorker.instances[1]
    act(() => {
      messageErrorWorker.failMessage()
    })
    expect(messageErrorWorker.terminated).toBe(true)
    expect(result.current).toEqual({ result: expectedSecond, status: 'ready', error: null })

    // Next run spawns a fresh worker and completes asynchronously.
    rerender({ input: thirdInput })
    expect(FakeMonteCarloWorker.instances).toHaveLength(3)
    const freshWorker = FakeMonteCarloWorker.instances[2]
    act(() => {
      freshWorker.respond(freshWorker.posted[0].requestId, expectedThird)
    })
    expect(result.current).toEqual({ result: expectedThird, status: 'ready', error: null })
  })

  it('falls back synchronously when worker construction or postMessage throws', async () => {
    vi.stubGlobal('Worker', FakeMonteCarloWorker)
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const inputA = makeInput('basis', { seed: 11 })
    const inputB = makeInput('optimistisch', { seed: 12 })
    const expectedA = runMonteCarlo(inputA)
    const expectedB = runMonteCarlo(inputB)

    FakeMonteCarloWorker.throwOnConstruct = true
    const { result, rerender } = renderHook(
      ({ input }: { input: MonteCarloRunInput | null }) => useMonteCarloResult(input),
      { initialProps: { input: inputA as MonteCarloRunInput | null } },
    )

    await act(async () => {})
    expect(result.current).toEqual({ result: expectedA, status: 'ready', error: null })
    expect(FakeMonteCarloWorker.instances).toHaveLength(0)

    FakeMonteCarloWorker.throwOnConstruct = false
    FakeMonteCarloWorker.throwOnPostMessage = true
    rerender({ input: inputB })

    await act(async () => {})
    expect(FakeMonteCarloWorker.instances).toHaveLength(1)
    expect(FakeMonteCarloWorker.instances[0].terminated).toBe(true)
    expect(result.current).toEqual({ result: expectedB, status: 'ready', error: null })
    expect(consoleError).toHaveBeenCalled()
  })

  it('logs and exposes an explicit error state when the worker reports a calculation error', () => {
    vi.stubGlobal('Worker', FakeMonteCarloWorker)
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const input = makeInput('basis')

    const { result } = renderHook(() => useMonteCarloResult(input))
    const worker = FakeMonteCarloWorker.instances[0]

    act(() => {
      worker.respond(worker.posted[0].requestId, null, 'Invalid simulation parameters')
    })

    expect(result.current).toEqual({
      result: null,
      status: 'error',
      error: 'Invalid simulation parameters',
    })
    expect(consoleError).toHaveBeenCalled()
  })

  it('renders loading placeholder during pending / replacement and alert on error in MonteCarloPanel', () => {
    const input = makeInput('basis')
    const readyResult = runMonteCarlo(input)

    const { container, rerender, getByRole, queryByRole } = render(
      <MonteCarloPanel result={null} status="pending" />,
    )

    expect(getByRole('status').textContent).toContain('Simulation wird berechnet')
    expect(
      container.querySelector('.monte-carlo-panel')?.getAttribute('aria-busy'),
    ).toBe('true')

    rerender(<MonteCarloPanel result={readyResult} status="ready" />)
    expect(queryByRole('status')).toBeNull()
    expect(container.querySelector('.mc-stat-strip')).not.toBeNull()

    // Transition from completed calculation back to pending replacement keeps a placeholder.
    rerender(<MonteCarloPanel result={null} status="pending" />)
    expect(getByRole('status').textContent).toContain('Simulation wird berechnet')

    // Distinct alert rendered on calculation error.
    rerender(<MonteCarloPanel result={null} status="error" />)
    expect(getByRole('alert').textContent).toContain('konnte nicht berechnet werden')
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
    expect(syncHook.result.current.monteCarloStatus).toBe('ready')
    expect(syncHook.result.current.monteCarloError).toBeNull()
    syncHook.unmount()

    // Browser Worker mode produces identical output asynchronously.
    vi.stubGlobal('Worker', FakeMonteCarloWorker)
    const asyncHook = renderHook(() =>
      useSimulationResult(defaultProfile, assumptions, 'basis'),
    )
    expect(asyncHook.result.current.monteCarloResult).toBeNull()
    expect(asyncHook.result.current.monteCarloStatus).toBe('pending')
    const worker = FakeMonteCarloWorker.instances[0]
    expect(worker.posted).toHaveLength(1)

    act(() => {
      worker.respond(worker.posted[0].requestId, runMonteCarlo(worker.posted[0].input))
    })
    expect(asyncHook.result.current.monteCarloResult).toEqual(syncResult)
    expect(asyncHook.result.current.monteCarloStatus).toBe('ready')
    expect(asyncHook.result.current.monteCarloError).toBeNull()

    asyncHook.unmount()
    expect(worker.terminated).toBe(true)
  })
})
