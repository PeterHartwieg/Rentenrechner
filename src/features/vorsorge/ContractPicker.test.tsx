// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { PRODUCT_REGISTRY } from '../../engine/productRegistry'
import { ROUTES } from '../../app/useRoute'
import { defaultWorkspace, saveWorkspace } from '../../storage'
import { vorsorgeTypeCopy } from '../../content/vorsorgeTypes'
import { activeRules } from '../../rules'
import { VorsorgeNeuPage } from './VorsorgeNeuPage'

afterEach(cleanup)

beforeEach(() => {
  localStorage.clear()
  window.history.replaceState(null, '', '/vorsorge/neu')
})

describe('contract picker container', () => {
  it('renders every product in registry order and opens each choice through navigation', () => {
    const navigate = vi.fn()
    const view = render(<VorsorgeNeuPage navigate={navigate} />)
    const choices = within(screen.getByTestId('contract-picker')).getAllByRole('button').slice(1)
    expect(choices).toHaveLength(PRODUCT_REGISTRY.length)
    PRODUCT_REGISTRY.forEach(({ metadata }, index) => expect(choices[index]).toHaveTextContent(metadata.label))
    view.unmount()
    for (const { metadata } of PRODUCT_REGISTRY) {
      const current = render(<VorsorgeNeuPage navigate={navigate} />)
      fireEvent.click(screen.getByRole('button', { name: metadata.label }))
      expect(navigate).toHaveBeenLastCalledWith(ROUTES.vorsorgeNeu, `?produkt=${metadata.id}`)
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(metadata.label)
      current.unmount()
    }
  })

  it('loads a selected product directly and offers other-product and cancel navigation', () => {
    window.history.replaceState(null, '', '/vorsorge/neu?produkt=etf')
    const navigate = vi.fn()
    render(<VorsorgeNeuPage navigate={navigate} />)
    expect(screen.getByRole('spinbutton', { name: 'Monatliche Sparrate (€)' })).toHaveValue('')
    fireEvent.click(screen.getByRole('button', { name: '← Andere Vorsorge wählen' }))
    expect(navigate).toHaveBeenLastCalledWith(ROUTES.vorsorgeNeu)
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }))
    expect(navigate).toHaveBeenLastCalledWith(ROUTES.home)
  })

  it('discards an unsaved draft when the product selection changes and comes back', () => {
    // ETF doubles as the hook's placeholder product, so returning to it from
    // the picker used to keep the abandoned draft (2B handoff issue 2).
    window.history.replaceState(null, '', '/vorsorge/neu?produkt=etf')
    render(<VorsorgeNeuPage navigate={vi.fn()} />)
    const rate = () => screen.getByRole('spinbutton', { name: 'Monatliche Sparrate (€)' })
    fireEvent.change(rate(), { target: { value: '250' } })
    expect(rate()).toHaveValue('250')
    for (const path of ['/vorsorge/neu', '/vorsorge/neu?produkt=etf']) {
      window.history.replaceState(null, '', path)
      fireEvent(window, new Event('rentenwiki:navigated'))
    }
    expect(rate()).toHaveValue('')
  })

  it('explains every type in one plain sentence, attached to its button', () => {
    render(<VorsorgeNeuPage navigate={vi.fn()} />)
    for (const { metadata } of PRODUCT_REGISTRY) {
      const text = vorsorgeTypeCopy[metadata.id]
      expect(screen.getByRole('button', { name: metadata.label })).toHaveAccessibleDescription(text)
      // No tax layers, paragraphs or ratings on the first step.
      expect(text).not.toMatch(/Schicht|§|EStG|Durchführungsweg|schädlich/)
    }
    expect(vorsorgeTypeCopy.altersvorsorgedepot)
      .toContain(String(activeRules.altersvorsorgedepot.productStartYear))
  })

  it('moves focus to the heading of each step when nothing else holds it', () => {
    const view = render(<VorsorgeNeuPage navigate={vi.fn()} />)
    expect(screen.getByRole('heading', { level: 1, name: 'Was möchtest du hinzufügen?' })).toHaveFocus()
    view.unmount()
    window.history.replaceState(null, '', '/vorsorge/neu?produkt=bav')
    render(<VorsorgeNeuPage navigate={vi.fn()} />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus()
  })

  it('uses the availability registry copy for AVD, in its form', () => {
    window.history.replaceState(null, '', '/vorsorge/neu?produkt=altersvorsorgedepot')
    render(<VorsorgeNeuPage navigate={vi.fn()} />)
    expect(screen.getByText(/Auszahlplan an Renteneintritt gekoppelt/)).toBeInTheDocument()
    expect(screen.queryByText(/Zukunftsbeispiel/)).not.toBeInTheDocument()
  })
})

it('adds a populated ETF with entered zero and unknown capital through the real save callback', async () => {
  const { loadSavedWorkspace } = await import('../../storage')
  window.history.replaceState(null, '', '/vorsorge/neu?produkt=etf')
  const navigate = vi.fn()
  render(<VorsorgeNeuPage navigate={navigate} />)
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Monatliche Sparrate (€)' }), { target: { value: '0' } })
  fireEvent.click(screen.getByRole('checkbox', { name: 'Aktueller Wert (€): Weiß ich nicht' }))
  fireEvent.click(screen.getByRole('button', { name: 'Speichern und Ergebnis ansehen' }))
  expect(navigate).toHaveBeenLastCalledWith(ROUTES.home)
  const etf = loadSavedWorkspace()!.baseline.assumptions.etf.at(-1)!
  expect(etf.monthlyContribution).toBe(0)
  expect(etf.inputStatus?.monthlyContribution).toBe('entered')
  expect(etf.inputStatus?.currentValueEUR).toBe('unknown')
})

describe('before there is a pension estimate', () => {
  it('asks for the pension first instead of saving into an invented one', () => {
    window.history.replaceState(null, '', '/vorsorge/neu?produkt=etf')
    const onStartPlan = vi.fn()
    render(<VorsorgeNeuPage navigate={vi.fn()} onStartPlan={onStartPlan} />)
    expect(screen.getByTestId('vorsorge-pension-first')).toBeInTheDocument()
    expect(screen.queryByTestId('contract-editor')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Weiter zu deinen Angaben' }))
    expect(onStartPlan).toHaveBeenCalledExactlyOnceWith('etf')
  })

  it('goes straight to the form once a plan exists', () => {
    const workspace = structuredClone(defaultWorkspace)
    workspace.baseline.lastEditedAt = 1
    saveWorkspace(workspace)
    window.history.replaceState(null, '', '/vorsorge/neu?produkt=etf')
    render(<VorsorgeNeuPage navigate={vi.fn()} onStartPlan={vi.fn()} />)
    expect(screen.queryByTestId('vorsorge-pension-first')).not.toBeInTheDocument()
    expect(screen.getByTestId('contract-editor')).toBeInTheDocument()
  })
})
