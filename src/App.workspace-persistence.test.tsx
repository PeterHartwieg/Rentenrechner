// @vitest-environment jsdom
//
// Regression: a contract added or edited just before a navigation must survive
// it.
//
// The workspace used to live in per-mount `useState` inside
// `usePortfolioState`, persisted by a `useEffect`. A page that committed and
// navigated in the same handler unmounted before its persist effect ran; the
// next page's fresh hook then re-read the *stale* storage value and wrote that
// back, so the plan stayed empty and `rentenrechner-state-v2` kept an empty
// `etf` array.
//
// The fix is one module-level, write-through workspace store shared by every
// mount (`src/app/portfolioState.ts`). These tests pin both halves: the store
// survives the route change, and the write reaches localStorage synchronously.

import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import App from './App'
import { defaultWorkspace, loadSavedWorkspace, STORAGE_KEY_V2 } from './storage'
import type { Workspace } from './domain/workspace'

afterEach(() => {
  cleanup()
  localStorage.clear()
  sessionStorage.clear()
  window.history.pushState(null, '', '/')
})

/** A started, contract-free combine plan — the state after onboarding. */
function seedStartedPlan(): void {
  const workspace = JSON.parse(JSON.stringify(defaultWorkspace)) as Workspace
  workspace.mode = 'combine'
  workspace.baseline.lastEditedAt = Date.now()
  localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(workspace))
}

describe('changing the plan on the result page', () => {
  it('writes a new contract and its live edit to storage at once, and keeps them across navigation', async () => {
    seedStartedPlan()
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'ETF-Depot hinzufügen' }, { timeout: 8000 }))

    // The commit reached storage synchronously, before any navigation.
    expect(loadSavedWorkspace()?.baseline.assumptions.etf).toHaveLength(1)

    // The page may still be mounting when the button is pressed; it then shows
    // the stored contract as soon as it listens to the store.
    const contribution = await screen.findByRole('spinbutton', { name: /^Monatliche Sparrate/ }, { timeout: 8000 })
    // Leave right after typing, before the live field's pause has run out.
    fireEvent.change(contribution, { target: { value: '150' } })
    fireEvent.click(screen.getByRole('link', { name: /^Kosten, Auszahlung und mehr/ }))
    await screen.findByTestId('contract-editor', undefined, { timeout: 8000 })
    expect(loadSavedWorkspace()?.baseline.assumptions.etf[0].monthlyContribution).toBe(150)

    // And the plan shows it again, rather than an empty plan that silently
    // overwrites the fresh contract on its own persist.
    fireEvent.click(screen.getAllByRole('link', { name: 'Mein Ergebnis' })[0])
    await waitFor(() => expect(screen.getByRole('list', { name: 'Deine Verträge' })).toHaveTextContent('ETF-Depot'), {
      timeout: 8000,
    })
    expect(loadSavedWorkspace()?.baseline.assumptions.etf).toHaveLength(1)
    expect(loadSavedWorkspace()?.baseline.assumptions.etf[0].monthlyContribution).toBe(150)
  })
})
