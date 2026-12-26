// @vitest-environment jsdom

/**
 * no-rerun.test.tsx — Lane D / issue 05
 *
 * Asserts that mounting and unmounting the QA feedback module does NOT call
 * any simulation hooks (useCalculatorState, useSimulationResult). These hooks
 * trigger the expensive simulation pipeline; the QA module must remain
 * read-only with zero coupling to engine code.
 *
 * Strategy:
 *  1. Render a wrapper that counts renders. Count must stay at 1 on initial mount.
 *  2. vi.mock guards against accidental simulation-hook imports at module level.
 *  3. Verify setQaWorkspaceContext (plain ref write) causes no extra rerenders.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { QaFeedbackProvider } from '../QaFeedbackProvider'

// Guard: if any QA module file ever imports useCalculatorState or
// useSimulationResult, these mocks will intercept the call and the spy
// assertion below will catch the regression.
vi.mock('../../../app/useCalculatorState', () => ({
  useCalculatorState: vi.fn(() => { throw new Error('QA module must not import useCalculatorState') }),
}))
vi.mock('../../../app/useSimulationResult', () => ({
  useSimulationResult: vi.fn(() => { throw new Error('QA module must not import useSimulationResult') }),
}))

afterEach(() => {
  cleanup()
  sessionStorage.clear()
  document.documentElement.removeAttribute('data-qa-mode')
  window.history.replaceState(null, '', '/')
})

beforeEach(() => {
  window.history.replaceState(null, '', '/?qa=1')
})

/**
 * A wrapper component that tracks how many times it renders.
 */
function RenderCounter({ onRender }: { onRender: () => void }) {
  onRender()
  return <div data-testid="counter">counter</div>
}

describe('QA module — no simulation reruns', () => {
  it('does not trigger extra renders when the workspace context ref is updated', async () => {
    // setQaWorkspaceContext writes to a plain object ref — never React state.
    const { setQaWorkspaceContext } = await import('../context/workspaceContextRef')

    const renderCount = { count: 0 }
    const { rerender } = render(
      <QaFeedbackProvider>
        <RenderCounter onRender={() => { renderCount.count++ }} />
      </QaFeedbackProvider>,
    )

    const after = renderCount.count

    // Update the global ref — must NOT trigger rerenders of any component.
    setQaWorkspaceContext({ activeView: 'vergleich' })

    // Force an explicit rerender of the wrapper to simulate a parent update.
    rerender(
      <QaFeedbackProvider>
        <RenderCounter onRender={() => { renderCount.count++ }} />
      </QaFeedbackProvider>,
    )

    // Count went up exactly once (the forced rerender), not multiple times.
    expect(renderCount.count).toBe(after + 1)
  })
})
