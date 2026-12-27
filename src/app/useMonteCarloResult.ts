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

interface WorkerResultState {
  input: MonteCarloRunInput
  result: MonteCarloResult | null
}

function createMonteCarloWorker(): Worker {
  return new Worker(
    new URL('../engine/monteCarlo.worker.ts', import.meta.url),
    { type: 'module' },
  )
}

/**
 * Executes `runMonteCarlo` off the React render path inside a dedicated module
 * Web Worker when `Worker` is available in the runtime (real browsers), with
 * monotonic request-id stale-response cancellation and clean worker termination
 * on disable/unmount. Falls back synchronously when `Worker` is unavailable
 * (jsdom tests, SSR/prerender).
 */
export function useMonteCarloResult(
  input: MonteCarloRunInput | null,
): MonteCarloResult | null {
  const hasWorker = typeof Worker === 'function'
  const workerRef = useRef<Worker | null>(null)
  const latestRequestIdRef = useRef(0)
  const pendingInputRef = useRef<MonteCarloRunInput | null>(null)
  const [workerState, setWorkerState] = useState<WorkerResultState | null>(null)

  const syncResult = useMemo(
    () => (!hasWorker && input ? runMonteCarlo(input) : null),
    [hasWorker, input],
  )

  useEffect(() => {
    if (!hasWorker) return

    if (!input) {
      latestRequestIdRef.current += 1
      pendingInputRef.current = null
      workerRef.current?.terminate()
      workerRef.current = null
      return
    }

    let worker = workerRef.current
    if (!worker) {
      worker = createMonteCarloWorker()
      worker.onmessage = (event: MessageEvent<MonteCarloWorkerResponse>) => {
        const { requestId, result } = event.data
        if (requestId !== latestRequestIdRef.current) return
        const resolvedInput = pendingInputRef.current
        if (!resolvedInput) return
        setWorkerState({ input: resolvedInput, result })
      }
      worker.onerror = () => {
        const activeInput = pendingInputRef.current
        workerRef.current?.terminate()
        workerRef.current = null
        if (!activeInput) return
        setWorkerState({ input: activeInput, result: null })
      }
      workerRef.current = worker
    }

    const requestId = latestRequestIdRef.current + 1
    latestRequestIdRef.current = requestId
    pendingInputRef.current = input

    const payload: MonteCarloWorkerRequest = { requestId, input }
    worker.postMessage(payload)

    return () => {
      latestRequestIdRef.current += 1
    }
  }, [hasWorker, input])

  useEffect(() => {
    return () => {
      latestRequestIdRef.current += 1
      pendingInputRef.current = null
      workerRef.current?.terminate()
      workerRef.current = null
    }
  }, [])

  if (!input) return null
  if (!hasWorker) return syncResult
  return workerState && workerState.input === input ? workerState.result : null
}
