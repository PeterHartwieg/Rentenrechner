import {
  runMonteCarlo,
  type MonteCarloResult,
  type MonteCarloRunInput,
} from './monteCarlo'

export interface MonteCarloWorkerRequest {
  requestId: number
  input: MonteCarloRunInput
}

export interface MonteCarloWorkerResponse {
  requestId: number
  result: MonteCarloResult | null
  error?: string
}

interface DedicatedWorkerScope {
  onmessage: ((event: MessageEvent<MonteCarloWorkerRequest>) => void) | null
  postMessage(message: MonteCarloWorkerResponse): void
}

const workerScope = globalThis as unknown as DedicatedWorkerScope

workerScope.onmessage = (event: MessageEvent<MonteCarloWorkerRequest>) => {
  const { requestId, input } = event.data
  try {
    const result = runMonteCarlo(input)
    workerScope.postMessage({ requestId, result })
  } catch (error) {
    workerScope.postMessage({
      requestId,
      result: null,
      error: error instanceof Error ? error.message : String(error),
    })
  }
}
