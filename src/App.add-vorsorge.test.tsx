// @vitest-environment jsdom
//
// The whole "Vorsorge hinzufügen" flow through the real app: add, see what it
// did to the result, edit, remove and undo. Plus the two states the flow has
// to respect: a plan saved before this form existed, and no plan at all.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import App from './App'
import { clearWorkspaceUndo, resetPortfolioStore } from './app/portfolioState'
import { INVENTORY_PRODUCT_REGISTRY } from './features/inventory/inventoryProductRegistry'
import { defaultWorkspace, loadSavedWorkspace, STORAGE_KEY_V2 } from './storage'
import type { Workspace } from './domain/workspace'

vi.setConfig({ testTimeout: 30_000 })
const wait = { timeout: 8000 }

function reset() {
  localStorage.clear()
  sessionStorage.clear()
  clearWorkspaceUndo()
  resetPortfolioStore()
  window.history.pushState(null, '', '/')
}
beforeEach(reset)
afterEach(() => { cleanup(); reset() })

function savePlan(patch: (workspace: Workspace) => void = () => {}) {
  const workspace = structuredClone(defaultWorkspace)
  workspace.mode = 'combine'
  workspace.baseline.lastEditedAt = 1
  workspace.baseline.profile = { ...workspace.baseline.profile, age: 40, grossSalaryYear: 60_000 }
  workspace.baseline.assumptions.statutoryPension.pensionEntryMethod = { kind: 'career', careerStartAge: 22, pauseYears: 0 }
  patch(workspace)
  localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(workspace))
}

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByRole('spinbutton', { name: label }), { target: { value } })
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const total = () => document.querySelector('.plan-overview__number')?.textContent
const sources = () => screen.getByRole('list', { name: 'Deine Rentenquellen' })
const effect = () => screen.getByTestId('plan-change-effect')

async function result(): Promise<string> {
  await waitFor(() => expect(total()).toMatch(/\d.*€/), wait)
  return total()!
}

describe('Vorsorge hinzufügen, from the result and back', () => {
  it('adds, lists, edits, removes and restores a contract, and shows each effect on the result', async () => {
    savePlan()
    render(<App />)
    const before = await result()

    click('Vorsorge hinzufügen')
    fireEvent.click(await screen.findByRole('button', { name: 'Betriebliche Altersvorsorge (bAV)' }, wait))
    type('Dein monatlicher Bruttobeitrag (€)', '200')
    type('Aktueller Wert (€)', '8.000')
    click('Speichern und Ergebnis ansehen')

    const added = await result()
    expect(added).not.toBe(before)
    const notice = () => effect().closest('[role="status"]') as HTMLElement
    expect(notice()).toHaveTextContent('„Betriebliche Altersvorsorge (bAV)“ hinzugefügt')
    expect(effect()).toHaveTextContent(`Deine Rente: ${before} → ${added} (+`.replace(/\u00a0/g, ' '))
    await waitFor(() => expect(notice()).toHaveFocus())
    const row = within(sources()).getByRole('button', { name: 'Betriebliche Altersvorsorge (bAV) bearbeiten' })
    expect(row).toHaveTextContent('Neu')
    expect(loadSavedWorkspace()!.baseline.assumptions.bav[0].currentValueEUR).toBe(8000)

    fireEvent.click(row)
    await screen.findByRole('button', { name: 'Änderungen speichern' }, wait)
    type('Dein monatlicher Bruttobeitrag (€)', '300')
    click('Änderungen speichern')
    const edited = await result()
    expect(notice()).toHaveTextContent('geändert')
    expect(effect()).toHaveTextContent(`${added} → ${edited}`.replace(/\u00a0/g, ' '))
    expect(sources()).toHaveTextContent('Geändert')
    expect(loadSavedWorkspace()!.baseline.assumptions.bav).toHaveLength(1)

    click('Betriebliche Altersvorsorge (bAV) entfernen')
    await waitFor(() => expect(total()).toBe(before))
    expect(notice()).toHaveTextContent('entfernt')
    expect(loadSavedWorkspace()!.baseline.assumptions.bav).toHaveLength(0)
    // The statutory pension is not a contract and cannot be removed.
    expect(within(sources()).queryByRole('button', { name: /entfernen$/ })).toBeNull()

    click('Rückgängig')
    await waitFor(() => expect(total()).toBe(edited))
    expect(screen.getByRole('heading', { name: 'Dein Ergebnis' })).toHaveFocus()
    expect(loadSavedWorkspace()!.baseline.assumptions.bav[0].monthlyGrossConversion).toBe(300)
  })

  it('says that the total is open when a saved contract lacks an answer', async () => {
    savePlan()
    window.history.pushState(null, '', '/vorsorge/neu?produkt=etf')
    render(<App />)
    await screen.findByTestId('contract-editor', undefined, wait)
    type('Monatliche Sparrate (€)', '150')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Aktueller Wert (€): Weiß ich nicht' }))
    click('Speichern und Ergebnis ansehen')
    await screen.findByText('„ETF-Depot“ hinzugefügt', undefined, wait)
    expect(effect()).toHaveTextContent('Deine Gesamtrente ist noch offen. Hier steht, was fehlt.')
    expect(total()).toBeUndefined()
  })
})

describe('plans saved before this form', () => {
  it('load unchanged, and saving one contract leaves its other fields and its neighbour alone', async () => {
    // No inputStatus, no evidence: the shape of a contract from before the form.
    const legacy = (id: string, label: string) => {
      const instance = { ...INVENTORY_PRODUCT_REGISTRY.versicherung.createDefault(2026, 1, () => id), label }
      delete instance.inputStatus
      return { ...instance, contractStartYear: 2010, monthlyContribution: 120, currentValueEUR: 9000 }
    }
    savePlan((workspace) => {
      workspace.baseline.assumptions.insurance = [legacy('versicherung-aaaa1111', 'Alte Police'), legacy('versicherung-bbbb2222', 'Zweite Police')]
    })
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY_V2)!) as Workspace
    expect(loadSavedWorkspace()!.baseline.assumptions.insurance).toMatchObject(stored.baseline.assumptions.insurance)

    window.history.pushState(null, '', '/vertrag/versicherung-aaaa1111/bearbeiten')
    render(<App />)
    await screen.findByRole('heading', { level: 1, name: 'Alte Police' }, wait)
    expect(screen.queryByText('Hast du das schon?')).toBeNull()
    type('Monatlicher Beitrag (€)', '130')
    click('Änderungen speichern')
    await screen.findByText('„Alte Police“ geändert', undefined, wait)

    const [edited, neighbour] = loadSavedWorkspace()!.baseline.assumptions.insurance
    expect(edited).toMatchObject({ ...stored.baseline.assumptions.insurance[0], monthlyContribution: 130 })
    expect(neighbour).toEqual(stored.baseline.assumptions.insurance[1])
    const raw = localStorage.getItem(STORAGE_KEY_V2)!
    expect(JSON.parse(raw).schemaVersion).toBe(stored.schemaVersion)
    expect(raw).not.toMatch(/"ownership"|"existingAnswers"|"totalsBefore"/)
  })
})

describe('without a pension estimate', () => {
  it('collects age and income first and then returns to the chosen type', async () => {
    window.history.pushState(null, '', '/vorsorge/neu?produkt=etf')
    render(<App />)
    await screen.findByTestId('vorsorge-pension-first', undefined, wait)
    expect(screen.queryByTestId('contract-editor')).toBeNull()
    await act(async () => { click('Weiter zu deinen Angaben') })
    const dialog = await screen.findByRole('dialog', undefined, wait)
    expect(dialog).toBeInTheDocument()
    expect(loadSavedWorkspace()?.baseline.assumptions.etf ?? []).toHaveLength(0)
  })
})
