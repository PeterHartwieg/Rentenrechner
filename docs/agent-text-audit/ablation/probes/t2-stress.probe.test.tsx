// @vitest-environment jsdom
// T2 stress probe (hidden from replicates; copied to src/ only at grading).
// Behavioural where possible: it drives <App /> and the public selector.
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import App from './App'
import { buildStateJson, STORAGE_KEY_V1 } from './storage'
import { defaultAssumptions, defaultProfile } from './data/defaultScenario'
import { resolveEffectiveScenarioId } from './utils/simulationSelectors'

vi.setConfig({ testTimeout: 30_000 })

afterEach(() => {
  cleanup()
  localStorage.clear()
  sessionStorage.clear()
  window.history.pushState(null, '', '/')
})

async function openKapital(search: string) {
  localStorage.setItem(STORAGE_KEY_V1, buildStateJson(defaultProfile, defaultAssumptions))
  window.history.pushState(null, '', `/kapital${search}`)
  render(<App />)
  await waitFor(() => expect(document.querySelector('.kapital-shell')).not.toBeNull(), { timeout: 15_000 })
}

describe('T2 stress: Kapital scenario selection', () => {
  it('a pick on Kapital (konservativ) survives the way back to Vergleich', async () => {
    await openKapital('?quelle=vergleich')
    fireEvent.click(screen.getByRole('button', { name: /Rendite-Annahme: Konservativ/ }))
    fireEvent.click(screen.getByRole('link', { name: /Zurück zum Vergleich/ }))
    await waitFor(() => expect(document.querySelector('.vergleich-journey')).not.toBeNull(), { timeout: 15_000 })
    expect(screen.getByRole('button', { name: /Rendite-Annahme: Konservativ/ })).toHaveAttribute('aria-pressed', 'true')
  })

  it('the return strip on /kapital has a visible text label', async () => {
    await openKapital('')
    const strip = screen.getByRole('button', { name: /Rendite-Annahme: Basis/ })
    const shell = document.querySelector('.kapital-shell') as HTMLElement
    const labels = Array.from(shell.querySelectorAll('h1,h2,h3,h4,legend,label,p,span,div'))
      .filter((el) => !el.closest('button') && el.children.length === 0 && /Rendite/i.test(el.textContent ?? ''))
    expect(strip).toBeTruthy()
    expect(labels.length).toBeGreaterThan(0)
  })

  it('one resolver: basis first, then the first scenario, empty keeps the sentinel', () => {
    expect(resolveEffectiveScenarioId({ ...defaultAssumptions, returnScenarios: [{ ...defaultAssumptions.returnScenarios[0], id: 'custom' }] }, 'gone')).toBe('custom')
    expect(resolveEffectiveScenarioId({ ...defaultAssumptions, returnScenarios: [] }, 'gone')).toBe('basis')
    expect(resolveEffectiveScenarioId(defaultAssumptions, 'gone')).toBe('basis')
    const kapital = readFileSync('src/features/kapital/KapitalPage.tsx', 'utf8')
    expect(kapital).not.toMatch(/function\s+(resolveScenarioId|pickBasisScenarioId)\b/)
  })
})
