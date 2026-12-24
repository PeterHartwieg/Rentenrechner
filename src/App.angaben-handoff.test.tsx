// @vitest-environment jsdom
//
// QA-06 (#506): the header "Angaben" route and the quick estimate must end in
// the same saved plan. A first-time visitor who fills in "Deine Angaben" and
// presses "Ergebnis anzeigen" is asked for the one missing answer (the pension)
// and then sees the result. Declining leaves the plan „Noch offen“, never the
// empty start screen.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import App from './App'
import { defaultWorkspace, STORAGE_KEY_V2 } from './storage'
import { defaultProfile } from './data/defaultScenario'
import { selectResultReadiness } from './app/resultReadiness'
import type { Workspace } from './domain/workspace'

vi.setConfig({ testTimeout: 20_000 })

afterEach(() => {
  cleanup()
  localStorage.clear()
  sessionStorage.clear()
  window.history.pushState(null, '', '/')
})

function setNumber(name: string, value: string) {
  const input = screen.getByRole('spinbutton', { name })
  fireEvent.change(input, { target: { value } })
  fireEvent.blur(input)
}

async function fillAngaben() {
  window.history.pushState(null, '', '/eingaben/')
  render(<App />)
  await screen.findByRole('button', { name: 'Verträge bearbeiten' }, { timeout: 8000 })
  setNumber('Alter Jahre', '40')
  setNumber('Bruttoeinkommen pro Jahr EUR p.a.', '50000')
  fireEvent.change(screen.getByRole('combobox', { name: /Steuerklasse/ }), { target: { value: '4' } })
  setNumber('Kinder (Anzahl) Kinder', '2')
}

describe('QA-06: "Angaben" → plan handoff', () => {
  it('ends in the saved plan with the entered values and the pension „Noch offen“', async () => {
    await fillAngaben()
    fireEvent.click(screen.getByRole('button', { name: 'Ergebnis anzeigen' }))

    const dialog = await screen.findByRole('dialog', { name: 'Deine Rente berechnen' }, { timeout: 8000 })
    expect(window.location.search).toBe('')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Angaben schließen' }))
    await waitFor(() => expect(document.querySelector('.plan-overview')).not.toBeNull(), { timeout: 8000 })
    expect(screen.queryByText('Noch kein Ergebnis')).not.toBeInTheDocument()
    expect(screen.getAllByText(/Noch offen/).length).toBeGreaterThan(0)

    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY_V2)!) as Workspace
    expect(saved.mode).toBe('combine')
    expect(saved.baseline.profile).toMatchObject({ age: 40, grossSalaryYear: 50000, taxClass: 4 })
    expect(saved.baseline.profile.childBirthYears).toHaveLength(2)
    expect(saved.baseline.assumptions.inputStatus).toMatchObject({
      'profile.age': 'entered',
      'profile.grossSalaryYear': 'entered',
      // QA-11: a children count supplies model birth years, never entered ones.
      'profile.childBirthYears.0': 'assumed',
      'profile.childBirthYears.1': 'assumed',
    })
    expect(saved.baseline.assumptions.statutoryPension.pensionEntryMethod).toEqual({ kind: 'skipped' })
    // Contracts are only what the user entered: none.
    expect(saved.baseline.assumptions.etf).toEqual([])
    expect(saved.baseline.assumptions.insurance).toEqual([])

    // The open result leads back to the same question.
    fireEvent.click(screen.getByRole('button', { name: 'Angabe ergänzen' }))
    expect(await screen.findByLabelText('Berufsstart mit Alter')).toBeInTheDocument()
  })

  it.each([
    ['Deine Angaben', false],
    ['Deine Verträge', true],
  ])('leads from "%s" over the one missing answer to a number', async (_page, viaContracts) => {
    await fillAngaben()
    if (viaContracts) {
      fireEvent.click(screen.getByRole('button', { name: 'Verträge bearbeiten' }))
      await screen.findByTestId('produkte-eingaben-panel', undefined, { timeout: 8000 })
    }
    fireEvent.click(screen.getByRole('button', { name: 'Ergebnis anzeigen' }))

    const dialog = await screen.findByRole('dialog', { name: 'Deine Rente berechnen' }, { timeout: 8000 })
    // Age and salary are already there; focus starts at the pension section.
    expect(within(dialog).getByLabelText('Dein Alter')).toHaveValue('40')
    expect(within(dialog).getByRole('region', { name: 'Deine Rente' })).toContainElement(document.activeElement as HTMLElement)
    fireEvent.change(within(dialog).getByLabelText('Berufsstart mit Alter'), { target: { value: '22' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ergebnis anzeigen' }))

    await waitFor(() => expect(document.querySelector('.plan-overview__number')).not.toBeNull(), { timeout: 8000 })
    expect(document.querySelector('.plan-overview__number')!.textContent).toMatch(/\d.*€/)
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY_V2)!) as Workspace
    expect(saved.baseline.profile).toMatchObject({ age: 40, grossSalaryYear: 50000, taxClass: 4 })
    expect(saved.baseline.profile.childBirthYears).toHaveLength(2)
  })
})

describe('QA-06: Angaben values prefill the quick estimate', () => {
  it('carries age, salary, Steuerklasse and children into the wizard and the plan', async () => {
    await fillAngaben()
    // Leave without the page's own button, through the header.
    cleanup()
    window.history.pushState(null, '', '/')
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Rente berechnen' }, { timeout: 8000 }))

    expect(screen.getByLabelText('Dein Alter')).toHaveValue('40')
    expect((screen.getByLabelText('Jahreseinkommen brutto (€)') as HTMLInputElement).value.replace(/\D/g, '')).toBe('50000')
    fireEvent.click(screen.getByLabelText('Später ergänzen'))
    fireEvent.click(screen.getByRole('button', { name: 'Ergebnis anzeigen' }))

    await waitFor(() => expect(document.querySelector('.plan-overview')).not.toBeNull(), { timeout: 8000 })
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY_V2)!) as Workspace
    expect(saved.baseline.profile).toMatchObject({ age: 40, grossSalaryYear: 50000, taxClass: 4 })
    expect(saved.baseline.profile.childBirthYears).toHaveLength(2)
  })
})

describe('#506 review: Angaben edits answer what was open', () => {
  it('Sol-r1-1/2: the Verträge card shows no fallback figures, and a manual amount answers the pension', async () => {
    await fillAngaben()
    fireEvent.click(screen.getByRole('button', { name: 'Verträge bearbeiten' }))
    await screen.findByTestId('produkte-eingaben-panel', undefined, { timeout: 8000 })

    // Deferred pension: no placeholder 8 EP and no estimated amount.
    const panel = screen.getByTestId('produkte-eingaben-panel')
    expect(panel.textContent).not.toContain('8,00 EP')
    expect(panel.textContent).not.toMatch(/€\/Mon\./)

    fireEvent.click(screen.getByRole('button', { name: 'Manuell überschreiben' }))
    const disclosure = await screen.findByTestId('produkte-grv-disclosure')
    fireEvent.change(within(disclosure).getByRole('combobox', { name: 'Grundlage' }), { target: { value: 'manual' } })
    const amount = within(disclosure).getByRole('spinbutton', { name: /Progn\. Bruttorente/ })
    fireEvent.change(amount, { target: { value: '1500' } })
    fireEvent.blur(amount)

    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY_V2)!) as Workspace
    expect(saved.baseline.assumptions.statutoryPension.manualMonthlyGross).toBe(1500)
    expect(saved.baseline.assumptions.statutoryPension.pensionEntryMethod).toEqual({ kind: 'projected-gross', monthlyGrossEUR: 1500 })
    expect(saved.baseline.assumptions.inputStatus?.['statutoryPension.manualMonthlyGross']).toBe('entered')
    const readiness = selectResultReadiness(saved, null)
    expect(readiness.blocking.map((r) => r.code)).not.toContain('pension-entry-skipped')
    expect(readiness.blocking.map((r) => r.code)).not.toContain('statutory-pension-unknown')
  })

  it('Sol-r1-3: a declined age shows as unknown in Angaben and a typed age clears the blocker', async () => {
    const workspace = JSON.parse(JSON.stringify(defaultWorkspace)) as Workspace
    workspace.mode = 'combine'
    workspace.baseline.lastEditedAt = Date.now()
    workspace.baseline.profile = { ...workspace.baseline.profile, age: 28 }
    workspace.baseline.assumptions.inputStatus = { 'profile.age': 'unknown' }
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(workspace))

    window.history.pushState(null, '', '/eingaben/')
    render(<App />)
    await screen.findByRole('button', { name: 'Verträge bearbeiten' }, { timeout: 8000 })
    const age = screen.getByRole('spinbutton', { name: 'Alter Jahre' })
    expect(age).toHaveValue('')
    expect(screen.getByText(/Unbekannt: Du hast „Weiß ich nicht“ angegeben/)).toBeInTheDocument()

    setNumber('Alter Jahre', '41')
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY_V2)!) as Workspace
    expect(saved.baseline.profile.age).toBe(41)
    expect(saved.baseline.assumptions.inputStatus?.['profile.age']).toBe('entered')
    expect(selectResultReadiness(saved, null).blocking.map((r) => r.code)).not.toContain('age-unknown')
  })

  it('Sol-r1-4: an explicitly entered default age prefills the quick estimate; an untouched one stays blank', async () => {
    window.history.pushState(null, '', '/eingaben/')
    render(<App />)
    await screen.findByRole('button', { name: 'Verträge bearbeiten' }, { timeout: 8000 })
    setNumber('Alter Jahre', '29')
    setNumber('Alter Jahre', String(defaultProfile.age))
    cleanup()
    window.history.pushState(null, '', '/')
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Rente berechnen' }, { timeout: 8000 }))
    expect(screen.getByLabelText('Dein Alter')).toHaveValue(String(defaultProfile.age))
    // The salary was never touched: it stays an unanswered default.
    expect(screen.getByLabelText('Jahreseinkommen brutto (€)')).toHaveValue('')
  })
})

describe('#506 review round 2', () => {
  it('Sol-r2-2: the 0 the "Manuell eingegeben" switch seeds keeps the pension pending', async () => {
    await fillAngaben()
    fireEvent.click(screen.getByRole('button', { name: 'Verträge bearbeiten' }))
    await screen.findByTestId('produkte-eingaben-panel', undefined, { timeout: 8000 })
    fireEvent.click(screen.getByRole('button', { name: 'Manuell überschreiben' }))
    const disclosure = await screen.findByTestId('produkte-grv-disclosure')
    fireEvent.change(within(disclosure).getByRole('combobox', { name: 'Grundlage' }), { target: { value: 'manual' } })
    let saved = JSON.parse(localStorage.getItem(STORAGE_KEY_V2)!) as Workspace
    expect(saved.baseline.assumptions.statutoryPension.pensionEntryMethod).toEqual({ kind: 'skipped' })

    const amount = within(disclosure).getByRole('spinbutton', { name: /Progn\. Bruttorente/ })
    fireEvent.change(amount, { target: { value: '' } })
    fireEvent.change(amount, { target: { value: '0' } })
    fireEvent.blur(amount)
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY_V2)!) as Workspace
    expect(saved.baseline.assumptions.statutoryPension.pensionEntryMethod).toEqual({ kind: 'projected-gross', monthlyGrossEUR: 0 })
    expect(selectResultReadiness(saved, null).blocking.map((r) => r.code)).not.toContain('pension-entry-skipped')
  })

  it('Sol-r2-3: a typed salary equal to the default still prefills the quick estimate', async () => {
    window.history.pushState(null, '', '/eingaben/')
    render(<App />)
    await screen.findByRole('button', { name: 'Verträge bearbeiten' }, { timeout: 8000 })
    setNumber('Alter Jahre', '40')
    expect(defaultProfile.grossSalaryYear).toBe(75_000)
    setNumber('Bruttoeinkommen pro Jahr EUR p.a.', '75.000')
    cleanup()
    window.history.pushState(null, '', '/')
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Rente berechnen' }, { timeout: 8000 }))
    expect((screen.getByLabelText('Jahreseinkommen brutto (€)') as HTMLInputElement).value.replace(/\D/g, '')).toBe('75000')
  })
})

describe('QA-11: children entered by count only', () => {
  it('labels the filled-in birth years "Angenommen" in Angaben and in the plan editor', async () => {
    await fillAngaben()
    expect(screen.getByTestId('angaben-child-birth-years-assumed')).toHaveTextContent('Angenommen')
    expect(screen.getByRole('spinbutton', { name: 'Geburtsjahr Kind 1' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Verträge bearbeiten' }))
    await screen.findByTestId('produkte-eingaben-panel', undefined, { timeout: 8000 })
    fireEvent.click(screen.getByRole('button', { name: 'Ergebnis anzeigen' }))
    await waitFor(() => expect(document.querySelector('.plan-overview')).not.toBeNull(), { timeout: 8000 })

    // The form is already open on the pension question.
    const details = screen.getByText('Rentenalter & weitere Angaben').closest('details')!
    details.open = true
    fireEvent(details, new Event('toggle'))
    expect((await screen.findByTestId('onboarding-child-birth-years'))).toHaveTextContent('2021 (angenommen), 2021 (angenommen)')
  })

  it('treats typed birth years as entered and drops the marker', async () => {
    await fillAngaben()
    setNumber('Geburtsjahr Kind 1', '2015')
    setNumber('Geburtsjahr Kind 2', '2018')
    expect(screen.queryByTestId('angaben-child-birth-years-assumed')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Verträge bearbeiten' }))
    await screen.findByTestId('produkte-eingaben-panel', undefined, { timeout: 8000 })
    fireEvent.click(screen.getByRole('button', { name: 'Ergebnis anzeigen' }))
    await waitFor(() => expect(document.querySelector('.plan-overview')).not.toBeNull(), { timeout: 8000 })
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY_V2)!) as Workspace
    expect(saved.baseline.profile.childBirthYears).toEqual([2015, 2018])
    expect(saved.baseline.assumptions.inputStatus).toMatchObject({
      'profile.childBirthYears.0': 'entered',
      'profile.childBirthYears.1': 'entered',
    })
  })

  it('marks only the added child as assumed when the count grows on top of entered years', async () => {
    await fillAngaben()
    setNumber('Geburtsjahr Kind 1', '2015')
    setNumber('Geburtsjahr Kind 2', '2018')
    setNumber('Kinder (Anzahl) Kinder', '3')
    expect(screen.getByTestId('angaben-child-birth-years-assumed')).toHaveTextContent('Für Kind 3 rechnen wir')
    expect(screen.queryByTestId('angaben-child-birth-year-assumed-0')).toBeNull()
    expect(screen.queryByTestId('angaben-child-birth-year-assumed-1')).toBeNull()
    expect(screen.getByTestId('angaben-child-birth-year-assumed-2')).toBeInTheDocument()
  })

  it('keeps the other child marked "Angenommen" when only Kind 1 is corrected', async () => {
    await fillAngaben()
    setNumber('Geburtsjahr Kind 1', '2015')
    // Kind 2 is still the model default: the marker stays, for Kind 2 only.
    expect(screen.getByTestId('angaben-child-birth-years-assumed')).toHaveTextContent('Für Kind 2 rechnen wir')
    expect(screen.queryByTestId('angaben-child-birth-year-assumed-0')).toBeNull()
    expect(screen.getByTestId('angaben-child-birth-year-assumed-1')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Verträge bearbeiten' }))
    await screen.findByTestId('produkte-eingaben-panel', undefined, { timeout: 8000 })
    fireEvent.click(screen.getByRole('button', { name: 'Ergebnis anzeigen' }))
    await waitFor(() => expect(document.querySelector('.plan-overview')).not.toBeNull(), { timeout: 8000 })

    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY_V2)!) as Workspace
    expect(saved.baseline.profile.childBirthYears).toEqual([2015, 2021])
    expect(saved.baseline.assumptions.inputStatus).toMatchObject({
      'profile.childBirthYears.0': 'entered',
      'profile.childBirthYears.1': 'assumed',
    })

    // The form is already open on the pension question.
    const details = screen.getByText('Rentenalter & weitere Angaben').closest('details')!
    details.open = true
    fireEvent(details, new Event('toggle'))
    expect(await screen.findByTestId('onboarding-child-birth-years')).toHaveTextContent('2015, 2021 (angenommen)')
  })
})
