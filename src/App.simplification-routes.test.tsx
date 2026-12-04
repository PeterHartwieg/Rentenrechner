// @vitest-environment jsdom
//
// Route-level acceptance for the simplification split of `/` (Mein Plan) and
// `/vergleich` (the independent comparison). What these pin:
//
//   - `/vergleich` reads compare-mode singleton state and never writes the
//     combine workspace — not its mode, not its contracts.
//   - with products already selected (the default `visibleProducts`), the
//     journey lands on the result, not the setup step — setup is for an empty
//     selection or an explicit "Auswahl ändern".
//   - `/` renders the plan for a saved compare-only user, in its not-started
//     state, without opening the onboarding wizard.
//   - a `?s=` share link on `/` still renders the comparison, as before.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import App from './App'
import { addInstanceToWorkspace } from './features/inventory/inventoryHelpers'
import { buildStateJson, defaultWorkspace, STORAGE_KEY_V1, STORAGE_KEY_V2 } from './storage'
import { defaultAssumptions, defaultProfile } from './data/defaultScenario'
import { buildShareUrl } from './utils/urlShare'
import type { Workspace } from './domain/workspace'

// The first render in this file pays the one-shot `React.lazy` chunk
// resolution for `Calculator`; the polls below allow 8s for it, which is above
// vitest's 5s default test timeout. Raise the timeout rather than shortening
// the poll — under full-suite load the wait is real, not a hung assertion.
vi.setConfig({ testTimeout: 20_000 })

afterEach(() => {
  cleanup()
  localStorage.clear()
  sessionStorage.clear()
  window.history.pushState(null, '', '/')
})

function readSavedWorkspace(): Workspace {
  return JSON.parse(localStorage.getItem(STORAGE_KEY_V2) ?? '{}') as Workspace
}

function saveCombineWorkspace(): Workspace {
  let workspace = JSON.parse(JSON.stringify(defaultWorkspace)) as Workspace
  workspace = { ...workspace, mode: 'combine' }
  workspace = addInstanceToWorkspace(workspace, 'bav')
  localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(workspace))
  return workspace
}

describe('/vergleich — independent of the plan', () => {
  it('renders the comparison journey, landing on the result for a preselection', async () => {
    window.history.pushState(null, '', '/vergleich')
    render(<App />)
    await waitFor(() => expect(document.querySelector('.vergleich-journey')).not.toBeNull(), {
      timeout: 8000,
    })
    // `defaultAssumptions.visibleProducts` is non-empty, so the intended
    // landing is the comparison itself.
    expect(document.querySelectorAll('[data-testid^="vergleich-result-"]').length)
      .toBe(defaultAssumptions.visibleProducts.length)
    expect(document.querySelector('[data-testid="vergleich-setup"]')).toBeNull()
  })

  it('never rewrites the saved combine workspace', async () => {
    const saved = saveCombineWorkspace()
    const before = localStorage.getItem(STORAGE_KEY_V2)

    window.history.pushState(null, '', '/vergleich')
    render(<App />)
    await waitFor(() => expect(document.querySelector('.vergleich-journey')).not.toBeNull(), {
      timeout: 8000,
    })

    // Mode and contracts survive verbatim. `/vergleich` writes only
    // STORAGE_KEY_V1 (the compare singleton).
    const after = readSavedWorkspace()
    expect(after.mode).toBe('combine')
    expect(after.baseline.assumptions.bav).toHaveLength(saved.baseline.assumptions.bav.length)
    expect(localStorage.getItem(STORAGE_KEY_V2)).toBe(before)
  })
})

describe('/ — the personal plan', () => {
  it('renders the plan (not the comparison) for a saved compare-only user', async () => {
    // Legacy v1-only save: `detectSavedMode()` reports 'compare'. Pre-2D this
    // opened the comparison at `/`; now `/` is always the plan and the
    // comparison lives at its own route.
    localStorage.setItem(STORAGE_KEY_V1, buildStateJson(defaultProfile, defaultAssumptions))

    render(<App />)
    await waitFor(() => expect(document.querySelector('.mein-plan-shell')).not.toBeNull(), {
      timeout: 8000,
    })
    expect(document.querySelector('.vergleich-shell')).toBeNull()
  })

  it('does not open the onboarding wizard by itself', async () => {
    localStorage.setItem(STORAGE_KEY_V1, buildStateJson(defaultProfile, defaultAssumptions))

    render(<App />)
    await waitFor(() => expect(document.querySelector('.mein-plan-shell')).not.toBeNull(), {
      timeout: 8000,
    })
    // A not-started plan must explain itself in place, never trap the user in
    // a modal they did not ask for.
    expect(document.querySelector('.inventory-body')).toBeNull()
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })

  it('still renders the comparison for a ?s= share link', async () => {
    const url = new URL(buildShareUrl(defaultProfile, defaultAssumptions), 'http://localhost')
    window.history.pushState(null, '', '/' + url.search)

    render(<App />)
    await waitFor(() => expect(document.querySelector('.vergleich-shell')).not.toBeNull(), {
      timeout: 8000,
    })
    expect(document.querySelector('.mein-plan-shell')).toBeNull()
  })

  it('keeps the selected money basis when leaving a shared comparison', async () => {
    const assumptions = { ...defaultAssumptions, inflationRate: 0.02 }
    localStorage.setItem(STORAGE_KEY_V1, buildStateJson(defaultProfile, assumptions))
    const url = new URL(buildShareUrl(defaultProfile, assumptions), 'http://localhost')
    window.history.pushState(null, '', '/' + url.search)
    render(<App />)

    fireEvent.click(await screen.findByRole('button', { name: 'Zum Rentenbeginn' }))
    expect(screen.getByRole('button', { name: 'Zum Rentenbeginn' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getAllByRole('link', { name: 'Vergleich' })[0])

    await waitFor(() => expect(document.querySelector('.vergleich-journey')).not.toBeNull())
    expect(screen.getByRole('button', { name: 'Zum Rentenbeginn' })).toHaveAttribute('aria-pressed', 'true')
  })
})


it('keeps the capital-page scenario on return to comparison and print (#420)', async () => {
  localStorage.setItem(STORAGE_KEY_V1, buildStateJson(defaultProfile, defaultAssumptions))
  window.history.pushState(null, '', '/kapital?quelle=vergleich&scenario=konservativ')
  render(<App />)
  // Like the other route tests, allow the lazy page chunk to load under the
  // full suite's concurrent workload before querying its controls. /kapital
  // mounts the whole calculator chunk plus the lifecycle chart; under a full
  // verify run it was measured at 6–10 s on a loaded machine (on main too),
  // so it gets more headroom than the 8 s used for lighter routes. Both waits
  // stay inside the file's 20 s test timeout.
  await waitFor(() => expect(document.querySelector('.kapital-shell')).not.toBeNull(), {
    timeout: 12_000,
  })
  const optimistic = screen.getByRole('button', { name: /Rendite-Annahme: Optimistisch/ })
  fireEvent.click(optimistic)
  fireEvent.click(screen.getByRole('link', { name: /Zurück zum Vergleich/ }))
  await waitFor(() => expect(document.querySelector('.vergleich-journey')).not.toBeNull(), { timeout: 6000 })
  expect(screen.getByRole('button', { name: /Rendite-Annahme: Optimistisch/ })).toHaveAttribute('aria-pressed', 'true')
  expect(document.querySelector('#print-report')?.textContent).toContain('Optimistisch-Szenario')
})
