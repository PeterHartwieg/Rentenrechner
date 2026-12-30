// @vitest-environment jsdom
//
// Adding a Vorsorge on the result page, through the real app: one click adds
// it, its card changes it and the result follows, then remove and undo. Plus
// the states the flow has to respect: an open answer, a plan saved before this
// form existed, an old `/vorsorge/neu` link, and no plan at all.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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

const BAV = 'Betriebliche Altersvorsorge (bAV)'
const type = (label: string | RegExp, value: string) => {
  const input = screen.getByRole('spinbutton', { name: label })
  fireEvent.change(input, { target: { value } })
  fireEvent.blur(input)
}
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const total = () => screen.queryByTestId('plan-total')?.textContent
const sources = () => screen.getByRole('list', { name: 'Deine Rentenquellen' })
const contracts = () => screen.queryByRole('list', { name: 'Deine Verträge' })
const effect = () => screen.getByTestId('plan-change-effect')
const plain = (text: string) => text.replace(/\u00a0/g, ' ')

/** Add a product. A page that is still mounting lists it a moment later. */
async function add(product: string) {
  click(`${product} hinzufügen`)
  await waitFor(() => expect(within(contracts()!).getByRole('heading', { name: product })).toBeInTheDocument(), wait)
}

async function result(): Promise<string> {
  await waitFor(() => expect(total()).toMatch(/\d.*€/), wait)
  return total()!
}

describe('Vorsorge on the result page', () => {
  it('adds with one click, follows its fields live, removes and restores', async () => {
    savePlan()
    render(<App />)
    const before = await result()
    expect(contracts()).toBeNull()

    await add(BAV)
    // Same page, no form: the result has moved and the contract is listed.
    expect(window.location.pathname).toBe('/')
    expect(screen.queryByRole('dialog')).toBeNull()
    const added = await result()
    expect(added).not.toBe(before)
    // Announced once, and shown on the new contract, which is the open one.
    const notice = () => screen.getByRole('status')
    expect(notice()).toHaveTextContent(`„${BAV}“ hinzugefügt`)
    expect(notice()).toHaveTextContent(plain(`Deine Rente: ${before} → ${added} (+`))
    expect(effect().closest('li')).toHaveAttribute('data-open')
    expect(effect()).toHaveTextContent(plain(`Deine Rente: ${before} → ${added} (+`))
    expect(within(contracts()!).getByRole('heading', { name: BAV })).toBeInTheDocument()
    expect(sources()).toHaveTextContent(BAV)
    const [stored] = loadSavedWorkspace()!.baseline.assumptions.bav
    // 3 % of 60.000 € gross. Nobody typed it, so it is labelled and stored as an assumption.
    expect(stored).toMatchObject({ monthlyGrossConversion: 150, currentValueEUR: 0 })
    expect(stored.inputStatus?.monthlyGrossConversion).toBe('assumed')
    const reason = /^Annahme Etwa 3 % vom Brutto/
    expect(within(contracts()!).getByText((_, element) => element?.tagName === 'P' && reason.test(element.textContent ?? ''))).toBeVisible()

    type(/^Dein Monatsbeitrag, brutto/, '300')
    await waitFor(() => expect(total()).not.toBe(added))
    const edited = total()!
    expect(loadSavedWorkspace()!.baseline.assumptions.bav[0]).toMatchObject({
      monthlyGrossConversion: 300, inputStatus: { monthlyGrossConversion: 'entered' },
    })
    expect(within(contracts()!).queryByText((_, element) => element?.tagName === 'P' && reason.test(element.textContent ?? ''))).toBeNull()

    type(/^Aktueller Wert/, '8.000')
    await waitFor(() => expect(total()).not.toBe(edited))
    const withBalance = total()!
    expect(loadSavedWorkspace()!.baseline.assumptions.bav).toHaveLength(1)
    expect(loadSavedWorkspace()!.baseline.assumptions.bav[0].currentValueEUR).toBe(8000)

    click(`${BAV} entfernen`)
    await waitFor(() => expect(total()).toBe(before))
    expect(notice()).toHaveTextContent('entfernt')
    expect(effect()).toHaveTextContent(plain(`${withBalance} → ${before}`))
    expect(loadSavedWorkspace()!.baseline.assumptions.bav).toHaveLength(0)
    // The statutory pension is not a contract and cannot be removed.
    expect(screen.queryByRole('button', { name: /entfernen$/ })).toBeNull()

    click('Rückgängig')
    await waitFor(() => expect(total()).toBe(withBalance))
    expect(screen.getByRole('heading', { name: 'Deine Vorsorge' })).toHaveFocus()
    expect(loadSavedWorkspace()!.baseline.assumptions.bav[0].monthlyGrossConversion).toBe(300)
  })

  it.each([
    ['ETF-Depot', 175], [BAV, 150], ['Private Rentenversicherung', 100], ['Rürup-Rente (Basisrente)', 200],
    ['Altersvorsorgedepot (ab 2027)', 150], ['Riester-Rente', 165],
  ])('shows %s with likely amounts at once and asks for nothing', async (product, contribution) => {
    savePlan()
    render(<App />)
    const before = await result()
    await add(product)
    await waitFor(() => expect(total()).not.toBe(before), wait)
    const card = within(contracts()!)
    expect(card.getAllByRole('spinbutton')[0]).toHaveValue(String(contribution))
    expect(card.getByText(/Anteil \d/)).toBeInTheDocument()
    expect(card.queryByText(/fehlt|Noch offen/)).toBeNull()

    // A balance keeps the result: the tax history behind it is estimated.
    const withContract = total()
    type(/^Aktueller Wert/, '10.000')
    await waitFor(() => expect(total()).not.toBe(withContract), wait)
    expect(total()).toMatch(/\d.*€/)
    expect(screen.queryByTestId('plan-open')).toBeNull()
  })

  it('drops a reason that the changed income made false, and keeps the amount', async () => {
    savePlan((workspace) => { workspace.baseline.profile.grossSalaryYear = 20_000 })
    render(<App />)
    await result()
    await add('Riester-Rente')
    const card = within(contracts()!)
    expect(card.getByText(/Bringt die vollen Zulagen/)).toBeVisible()
    type(/^Brutto pro Jahr/, '60.000')
    await waitFor(() => expect(card.queryByText(/Bringt die vollen Zulagen/)).toBeNull(), wait)
    expect(card.getByRole('spinbutton', { name: /^Monatlicher Eigenbeitrag.*Annahme/ })).toHaveValue('55')
    expect(loadSavedWorkspace()!.baseline.assumptions.riester[0]).toMatchObject({
      monthlyOwnContribution: 55, inputStatus: { monthlyOwnContribution: 'assumed' } })
  })

  it('names the employer subsidy the calculation applies', async () => {
    savePlan()
    render(<App />)
    await result()
    await add(BAV)
    const card = within(contracts()!)
    expect(plain(card.getByText(/Zuschuss vom Arbeitgeber/).textContent!)).toContain('15 % Zuschuss')
    type(/^Brutto pro Jahr/, '80.000')
    await waitFor(() => expect(plain(card.getByText(/Zuschuss vom Arbeitgeber/).textContent!)).toMatch(/ 10,\d % Zuschuss/), wait)
    type(/^Brutto pro Jahr/, '130.000')
    await waitFor(() => expect(card.getByText(/kein gesetzlicher Zuschuss vom Arbeitgeber/)).toBeVisible(), wait)
  })

  it('treats an edit in "Alle Felder" like one on the card, also after a reload', async () => {
    savePlan()
    const first = render(<App />)
    await result()
    await add('ETF-Depot')
    type(/^Aktueller Wert/, '10.000')
    const saved = () => loadSavedWorkspace()!.baseline.assumptions.etf[0]
    await waitFor(() => expect(saved().historicalCostBasisEUR).toBe(8000), wait)
    first.unmount()

    window.history.pushState(null, '', '/eingaben/produkte')
    const second = render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /^Alle Felder für/ }, wait))
    type('Monatliche Sparrate', '300')
    type('Aktueller Depotwert', '20000')
    const edited = { monthlyContribution: 300, currentValueEUR: 20_000, historicalCostBasisEUR: 16_000,
      inputStatus: { monthlyContribution: 'entered', currentValueEUR: 'entered', historicalCostBasisEUR: 'assumed' } }
    await waitFor(() => expect(saved()).toMatchObject(edited), wait)
    second.unmount()

    resetPortfolioStore()
    window.history.pushState(null, '', '/')
    render(<App />)
    await result()
    expect(saved()).toMatchObject(edited)
    const header = within(contracts()!).getByRole('button', { name: 'ETF-Depot' })
    if (header.getAttribute('aria-expanded') === 'false') fireEvent.click(header)
    const contribution = within(contracts()!).getByRole('spinbutton', { name: /^Monatliche Sparrate/ })
    expect(contribution).toHaveValue('300')
    expect(contribution).not.toHaveAccessibleName(/Annahme/)
  })

  it('keeps one contract open, so the list stays short', async () => {
    savePlan()
    render(<App />)
    await result()
    await add('ETF-Depot')
    await add(BAV)
    const header = (name: string) => within(contracts()!).getByRole('button', { name })
    expect(header(BAV)).toHaveAttribute('aria-expanded', 'true')
    expect(header('ETF-Depot')).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(header('ETF-Depot'))
    expect(header('ETF-Depot')).toHaveAttribute('aria-expanded', 'true')
    expect(header(BAV)).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(header('ETF-Depot'))
    expect(within(contracts()!).queryByRole('spinbutton')).toBeNull()
  })

  it('recalculates while the slider moves', async () => {
    savePlan()
    render(<App />)
    await result()
    await add('ETF-Depot')
    const added = await result()
    fireEvent.change(screen.getByRole('slider', { name: /^Monatliche Sparrate.*Schieberegler/ }), { target: { value: '250' } })
    await waitFor(() => expect(total()).not.toBe(added))
    expect(loadSavedWorkspace()!.baseline.assumptions.etf[0].monthlyContribution).toBe(250)
  })

  it('says that the total is open when a contract lacks an answer, and answers it in its card', async () => {
    savePlan((workspace) => {
      const etf = INVENTORY_PRODUCT_REGISTRY.etf.createDefault(2026, 1, () => 'etf-aaaa1111')
      workspace.baseline.assumptions.etf = [{ ...etf, monthlyContribution: 150, currentValueEUR: 0,
        inputStatus: { ...etf.inputStatus, monthlyContribution: 'entered', currentValueEUR: 'unknown' } }]
    })
    render(<App />)
    await screen.findByTestId('plan-open', undefined, wait)
    expect(total()).toBeUndefined()
    // The contract stays listed, without an amount that would be a guess.
    expect(within(contracts()!).getByText('Noch offen')).toBeInTheDocument()

    click('Angabe ergänzen')
    const value = screen.getByRole('spinbutton', { name: /^Aktueller Wert/ })
    expect(value).toHaveFocus()
    expect(value).toHaveValue('')
    type(/^Aktueller Wert/, '0')
    await result()
  })
})

describe('old links to the add page', () => {
  it('land on the result with the product highlighted, and add nothing by themselves', async () => {
    savePlan()
    window.history.pushState(null, '', '/vorsorge/neu/?produkt=etf')
    render(<App />)
    await result()
    expect(window.location.pathname + window.location.search + window.location.hash).toBe('/?produkt=etf#vorsorge')
    expect(screen.getByRole('button', { name: 'ETF-Depot hinzufügen' })).toHaveAttribute('data-suggested')
    expect(screen.getByRole('button', { name: `${BAV} hinzufügen` })).not.toHaveAttribute('data-suggested')
    expect(loadSavedWorkspace()!.baseline.assumptions.etf).toHaveLength(0)

    click('ETF-Depot hinzufügen')
    // Done: a reload must not offer it again.
    expect(window.location.search).toBe('')
  })

  it('ignore a product that does not exist', async () => {
    savePlan()
    window.history.pushState(null, '', '/vorsorge/neu?produkt=lotto')
    render(<App />)
    await result()
    expect(window.location.pathname).toBe('/')
    expect(document.querySelector('[data-suggested]')).toBeNull()
  })

  it('ask for age and income first when there is no plan yet', async () => {
    window.history.pushState(null, '', '/vorsorge/neu?produkt=etf')
    render(<App />)
    await screen.findByRole('button', { name: 'Rente berechnen' }, wait)
    expect(loadSavedWorkspace()?.baseline.assumptions.etf ?? []).toHaveLength(0)
    type('Dein Alter', '35')
    type(/^Brutto pro Jahr/, '60.000')
    click('Rente berechnen')
    await result()
    expect(screen.getByRole('button', { name: 'ETF-Depot hinzufügen' })).toHaveAttribute('data-suggested')
    expect(loadSavedWorkspace()!.baseline.assumptions.etf).toHaveLength(0)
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
    type(/^Monatlicher Beitrag/, '130')
    click('Speichern')
    await screen.findByText(/„Alte Police“ geändert/, undefined, wait)

    const [edited, neighbour] = loadSavedWorkspace()!.baseline.assumptions.insurance
    expect(edited).toMatchObject({ ...stored.baseline.assumptions.insurance[0], monthlyContribution: 130 })
    expect(neighbour).toEqual(stored.baseline.assumptions.insurance[1])
    const raw = localStorage.getItem(STORAGE_KEY_V2)!
    expect(JSON.parse(raw).schemaVersion).toBe(stored.schemaVersion)
    expect(raw).not.toMatch(/"ownership"|"existingAnswers"|"totalsBefore"/)
  })
})
