import { useEffect, useMemo, useRef, useState } from 'react'
import {
  runMonteCarlo,
  type MonteCarloResult,
  type MonteCarloRunInput,
} from '../engine/monteCarlo'
import type {
  MonteCarloWorkerRequest,
  MonteCarloWorkerResponse,
} from '../engine/monteCarlo.worker'

export type MonteCarloStatus = 'idle' | 'pending' | 'ready' | 'error'

export interface MonteCarloHookResult {
  result: MonteCarloResult | null
  status: MonteCarloStatus
  error: string | null
}

interface WorkerResultState extends MonteCarloHookResult {
  input: MonteCarloRunInput
}

const IDLE_STATE: MonteCarloHookResult = {
  result: null,
  status: 'idle',
  error: null,
}

const PENDING_STATE: MonteCarloHookResult = {
  result: null,
  status: 'pending',
  error: null,
}

function createMonteCarloWorker(): Worker {
  return new Worker(
    new URL('../engine/monteCarlo.worker.ts', import.meta.url),
    { type: 'module' },
  )
}

function computeSyncState(input: MonteCarloRunInput): WorkerResultState {
  try {
    return {
      input,
      result: runMonteCarlo(input),
      status: 'ready',
      error: null,
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[MonteCarlo] simulation failed:', err)
    return {
      input,
      result: null,
      status: 'error',
      error: message,
    }
  }
}

/**
 * Executes `runMonteCarlo` off the React render path inside a dedicated module
 * Web Worker when `Worker` is available in the runtime (real browsers), with
 * monotonic request-id stale-response cancellation, immediate termination of
 * superseded in-flight runs, synchronous fallback on worker infrastructure
 * failure, and clean worker termination on disable/unmount. Falls back
 * synchronously when `Worker` is unavailable (jsdom tests, SSR/prerender).
 */
export function useMonteCarloResult(
  input: MonteCarloRunInput | null,
): MonteCarloHookResult {
  const hasWorker = typeof Worker === 'function'
  const workerRef = useRef<Worker | null>(null)
  const latestRequestIdRef = useRef(0)
  const pendingInputRef = useRef<MonteCarloRunInput | null>(null)
  const inFlightRef = useRef(false)
  const [workerState, setWorkerState] = useState<WorkerResultState | null>(null)

  const syncState = useMemo<MonteCarloHookResult | null>(() => {
    if (hasWorker || !input) return null
    const computed = computeSyncState(input)
    return {
      result: computed.result,
      status: computed.status,
      error: computed.error,
    }
  }, [hasWorker, input])

  useEffect(() => {
    if (!hasWorker) return

    if (!input) {
      latestRequestIdRef.current += 1
      pendingInputRef.current = null
      inFlightRef.current = false
      workerRef.current?.terminate()
      workerRef.current = null
      return
    }

    // Cancel any superseded in-flight simulation immediately instead of queuing
    // behind obsolete multi-thousand-run work on the same worker thread.
    if (inFlightRef.current && workerRef.current) {
      workerRef.current.terminate()
      workerRef.current = null
      inFlightRef.current = false
    }

    const requestId = latestRequestIdRef.current + 1
    latestRequestIdRef.current = requestId
    pendingInputRef.current = input

    const scheduleSyncFallback = (fallbackInput: MonteCarloRunInput, reqId: number) => {
      queueMicrotask(() => {
        if (reqId !== latestRequestIdRef.current) return
        setWorkerState(computeSyncState(fallbackInput))
      })
    }

    let worker = workerRef.current
    if (!worker) {
      try {
        worker = createMonteCarloWorker()
      } catch (err) {
        console.error('[MonteCarlo] worker creation failed, falling back synchronously:', err)
        workerRef.current = null
        inFlightRef.current = false
        scheduleSyncFallback(input, requestId)
        return () => {
          latestRequestIdRef.current += 1
        }
      }

      const activeWorker = worker
      const handleInfrastructureFailure = (err: unknown) => {
        if (workerRef.current !== activeWorker) return
        const wasInFlight = inFlightRef.current
        const activeInput = pendingInputRef.current
        workerRef.current = null
        inFlightRef.current = false
        activeWorker.terminate()
        if (!wasInFlight || !activeInput) return
        console.error('[MonteCarlo] worker failed, falling back synchronously:', err)
        setWorkerState(computeSyncState(activeInput))
      }

      activeWorker.onmessage = (event: MessageEvent<MonteCarloWorkerResponse>) => {
        if (workerRef.current !== activeWorker) return
        const { requestId: responseId, result, error } = event.data
        if (responseId !== latestRequestIdRef.current) return
        inFlightRef.current = false
        const resolvedInput = pendingInputRef.current
        if (!resolvedInput) return
        if (error) {
          console.error('[MonteCarlo] worker calculation error:', error)
          setWorkerState({
            input: resolvedInput,
            result: null,
            status: 'error',
            error,
          })
          return
        }
        setWorkerState({
          input: resolvedInput,
          result,
          status: 'ready',
          error: null,
        })
      }
      activeWorker.onerror = (event: Event) => {
        handleInfrastructureFailure(event)
      }
      activeWorker.onmessageerror = (event: MessageEvent) => {
        handleInfrastructureFailure(event)
      }
      workerRef.current = activeWorker
    }

    const payload: MonteCarloWorkerRequest = { requestId, input }
    inFlightRef.current = true
    try {
      worker.postMessage(payload)
    } catch (err) {
      console.error('[MonteCarlo] worker postMessage failed, falling back synchronously:', err)
      worker.terminate()
      workerRef.current = null
      inFlightRef.current = false
      scheduleSyncFallback(input, requestId)
    }

    return () => {
      latestRequestIdRef.current += 1
    }
  }, [hasWorker, input])

  useEffect(() => {
    return () => {
      latestRequestIdRef.current += 1
      pendingInputRef.current = null
      inFlightRef.current = false
      workerRef.current?.terminate()
      workerRef.current = null
    }
  }, [])

  if (!input) return IDLE_STATE
  if (!hasWorker) return syncState ?? IDLE_STATE
  if (workerState && workerState.input === input) {
    return {
      result: workerState.result,
      status: workerState.status,
      error: workerState.error,
    }
  }
  return PENDING_STATE
}
