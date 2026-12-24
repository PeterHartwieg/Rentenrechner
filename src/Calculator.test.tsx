// @vitest-environment jsdom

/**
 * Compare-mode CSV export alignment, plus the F1a plan-start regression.
 *
 * The CSV must mirror what the comparison shows — `VergleichJourneyPage`
 * invariant 2, "only selected products render and export".
 *
 * Test strategy: render `<App />` at `/vergleich` with `localStorage` seeded
 * so that compare-mode loads with `visibleProducts: ['etf']` (a 1-product
 * subset). Mock `downloadCsv` to capture the CSV content, click the "CSV
 * exportieren" button on the rendered VergleichPage, and assert the captured
 * CSV contains rows for all 6 products — not just ETF.
 *
 * The route matters: `/` is the personal plan (and a compare-only session now
 * lands on its not-started state), so the comparison — and its CSV — lives at
 * `/vergleich`.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import App from './App'
import { defaultProfile, defaultAssumptions } from './data/defaultScenario'
import { buildStateJson, defaultWorkspace, STORAGE_KEY_V1, STORAGE_KEY_V2 } from './storage'
import { addInstanceToWorkspace } from './features/inventory/inventoryHelpers'
import type { Workspace } from './domain/workspace'
import type { ProductId, ScenarioAssumptions } from './domain'

// Capture every (filename, content) pair passed to `downloadCsv`. The mock
// has to be hoisted via vi.mock so import-time bindings inside Calculator
// resolve to the mocked function.
const downloadCsvCalls: Array<{ filename: string; content: string }> = []

vi.mock('./utils/csvExport', async () => {
  const actual = await vi.importActual<typeof import('./utils/csvExport')>(
    './utils/csvExport',
  )
  return {
    ...actual,
    downloadCsv: (filename: string, content: string) => {
      downloadCsvCalls.push({ filename, content })
    },
  }
})

beforeEach(() => {
  downloadCsvCalls.length = 0
  localStorage.clear()
  sessionStorage.clear()
  window.history.pushState(null, '', '/')
})

afterEach(() => {
  cleanup()
})

async function waitForCalculator(): Promise<void> {
  // The chrome meta strip was removed; the rendered surface is the first
  // signal that the lazy Calculator chunk has resolved. Both modes mount
  // exactly one of the two shell classes (`vergleich-shell` in compare,
  // `mein-plan-shell` in combine), so a single comma selector covers both.
  await waitFor(
    () =>
      expect(
        document.querySelector('.vergleich-shell, .mein-plan-shell'),
      ).not.toBeNull(),
    { timeout: 8000 },
  )
}

/**
 * Seed compare-mode (singleton v1) state with a deliberately narrow
 * `visibleProducts` so any path that filters by it produces a 1-product
 * subset. The CSV must NOT honour the subset — it must mirror the page.
 */
function seedCompareModeWithEtfOnly(): void {
  const narrowedAssumptions: ScenarioAssumptions = {
    ...defaultAssumptions,
    visibleProducts: ['etf'] as ProductId[],
  }
  localStorage.setItem(
    STORAGE_KEY_V1,
    buildStateJson(defaultProfile, narrowedAssumptions),
  )
}

describe('Compare-mode CSV export aligns with the comparison surface', () => {
  it('exports exactly the selected products when visibleProducts is a subset', async () => {
    seedCompareModeWithEtfOnly()
    window.history.pushState(null, '', '/vergleich')
    const { container } = render(<App />)
    await waitForCalculator()

    // Find the action-bar CSV button rendered by VergleichPage.
    const csvButton = within(container).getByRole('button', { name: /CSV exportieren/i })
    fireEvent.click(csvButton)

    expect(downloadCsvCalls.length).toBe(1)
    const { filename, content } = downloadCsvCalls[0]!
    expect(filename).toBe('rentenwiki-export.csv')

    // The file mirrors the screen: the selection is ETF, so no other product
    // label may appear (VergleichJourneyPage invariant 2).
    expect(content).toContain('ETF')
    expect(content).not.toMatch(/bAV/)
    expect(content).not.toMatch(/Privatrente/i)
    expect(content).not.toMatch(/Basisrente|Rürup/i)
    expect(content).not.toMatch(/Altersvorsorgedepot/i)
    expect(content).not.toMatch(/Riester/i)
  })

  it('leaves the plan untouched: a compare-only session lands on the not-started plan at /', async () => {
    // F1a regression: a visitor who only ever used the comparison persists a
    // v1 envelope, which `migrateV1ToV2` projects into instances. Those are
    // not contracts, so `/` must still offer onboarding rather than a
    // household total for six contracts nobody entered.
    seedCompareModeWithEtfOnly()
    window.history.pushState(null, '', '/')
    render(<App />)
    await waitForCalculator()

    expect(await screen.findByText('Noch kein Ergebnis')).toBeDefined()
    expect(screen.queryByText('Dein Ergebnis')).toBeNull()
  })

  it('a returning combine-mode user still lands on their plan at /', async () => {
    // Counterpart to the test above: the wizard's onComplete promotes the
    // workspace to `mode: 'combine'`, and that alone must keep the plan.
    let seed: Workspace = JSON.parse(JSON.stringify(defaultWorkspace)) as Workspace
    seed = { ...seed, mode: 'combine' }
    seed = addInstanceToWorkspace(seed, 'etf')
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(seed))
    window.history.pushState(null, '', '/')
    render(<App />)
    await waitForCalculator()

    expect(await screen.findByText('Dein Ergebnis')).toBeDefined()
    expect(screen.queryByText('Noch kein Ergebnis')).toBeNull()
  })
})

describe('plan navigation and topic arrival (audit F08 / F18)', () => {
  function seedStartedCombinePlan(): void {
    let seed: Workspace = JSON.parse(JSON.stringify(defaultWorkspace)) as Workspace
    seed = { ...seed, mode: 'combine' }
    seed = addInstanceToWorkspace(seed, 'etf')
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(seed))
  }

  it('opens the form at the pension section when the statutory row is clicked', async () => {
    seedStartedCombinePlan()
    window.history.pushState(null, '', '/')
    render(<App />)
    await waitForCalculator()
    fireEvent.click(await screen.findByRole('button', { name: 'Gesetzliche Rente bearbeiten' }))
    const region = await screen.findByRole('region', { name: 'Deine Rente' })
    expect(region).toContainElement(document.activeElement as HTMLElement)
  })

  it('shows a returning user their result, not the form, when they resume from the landing page', async () => {
    seedStartedCombinePlan()
    window.history.pushState(null, '', '/?view=landing')
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Mein Ergebnis ansehen' }, { timeout: 8000 }))
    await waitForCalculator()
    expect(screen.getByText('Dein Ergebnis')).toBeDefined()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows a returning user from a pension article their result without a banner', async () => {
    seedStartedCombinePlan()
    window.history.pushState(null, '', '/?topic=rentenluecke-rechner')
    render(<App />)
    await waitForCalculator()
    expect(screen.getByText('Dein Ergebnis')).toBeDefined()
    expect(screen.queryByTestId('plan-topic-intent')).toBeNull()
  })

  it('opens the form for a first-time visitor from a pension article', async () => {
    window.history.pushState(null, '', '/?topic=rentenluecke-rechner')
    render(<App />)
    expect(await screen.findByRole('dialog', { name: 'Deine Rente berechnen' }, { timeout: 8000 })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/')
  })

  it('keeps a topic arrival as a banner for a returning user and clears it on dismiss', async () => {
    seedStartedCombinePlan()
    window.history.pushState(null, '', '/?topic=private-rentenversicherung-rechner')
    render(<App />)
    await waitForCalculator()
    const banner = await screen.findByTestId('plan-topic-intent')
    expect(banner).toHaveTextContent('Private Rentenversicherung')
    expect(screen.getByText('Dein Ergebnis')).toBeDefined()
    fireEvent.click(within(banner).getByRole('button', { name: 'Ausblenden' }))
    expect(screen.queryByTestId('plan-topic-intent')).toBeNull()
    expect(window.location.search).not.toContain('topic=')
  })
})


it('reviews the clicked offer at its quoted contribution without activating the plan', async () => {
  let seed: Workspace = JSON.parse(JSON.stringify(defaultWorkspace)) as Workspace
  seed = { ...seed, mode: 'combine' }
  seed = addInstanceToWorkspace(seed, 'etf')
  seed = addInstanceToWorkspace(seed, 'versicherung')
  seed = addInstanceToWorkspace(seed, 'versicherung')
  seed.baseline.assumptions.insurance[0].label = 'Erstes Angebot'
  seed.baseline.assumptions.insurance[0].status = 'offered'
  seed.baseline.assumptions.insurance[0].monthlyContribution = 270
  seed.baseline.assumptions.insurance[1].label = 'Zweites Angebot'
  seed.baseline.assumptions.insurance[1].status = 'offered'
  seed.baseline.assumptions.insurance[1].monthlyContribution = 350
  localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(seed))
  render(<App />)
  await waitForCalculator()
  fireEvent.click(await screen.findByRole('button', { name: 'Angebot prüfen: Zweites Angebot' }))
  expect(await screen.findByText('Danach: 350 € / Monat')).toBeInTheDocument()
  expect(window.location.pathname).toBe('/alternativen/')
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY_V2)!) as Workspace
  expect(saved.baseline.assumptions.insurance.map(i => i.status)).toEqual(['offered', 'offered'])
})

it('carries the topic product pair across navigation to the comparison', async () => {
  seedCompareModeWithEtfOnly()
  let seed: Workspace = JSON.parse(JSON.stringify(defaultWorkspace)) as Workspace
  seed = addInstanceToWorkspace({ ...seed, mode: 'combine' }, 'etf')
  localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(seed))
  window.history.pushState(null, '', '/?topic=private-rentenversicherung-rechner')
  render(<App />)
  await waitForCalculator()
  fireEvent.click(await screen.findByRole('button', { name: 'Beispiel vergleichen' }))
  expect(await screen.findByRole('heading', { name: 'Private Rentenversicherung' })).toBeInTheDocument()
  const savedComparison = JSON.parse(localStorage.getItem(STORAGE_KEY_V1)!)
  expect(savedComparison.assumptions.visibleProducts).toEqual(['etf', 'versicherung'])
  expect(screen.queryByRole('heading', { name: 'Betriebliche Altersvorsorge (bAV)' })).not.toBeInTheDocument()
})
