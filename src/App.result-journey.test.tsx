// @vitest-environment jsdom
//
// The path to the result must never turn a missing answer into a number, must
// offer an editor that can resolve every blocker it names, and must read
// German amounts the way they are written.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import App from './App'
import { defaultWorkspace, STORAGE_KEY_V2 } from './storage'
import { validateWorkspace } from './utils/scenarioSchema'
import type { Workspace } from './domain/workspace'

vi.setConfig({ testTimeout: 20_000 })

const DOCUMENT_AMOUNT = 'Monatsrente aus deiner Renteninformation (€ brutto)'

afterEach(() => {
  cleanup()
  localStorage.clear()
  sessionStorage.clear()
  window.history.pushState(null, '', '/')
})

const saved = () => JSON.parse(localStorage.getItem(STORAGE_KEY_V2)!) as Workspace

function type(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } })
  fireEvent.blur(input)
}

/** A plan with a 2.000 € gross pension from a document. */
function savePlan(patch: (workspace: Workspace) => void = () => {}) {
  const workspace = JSON.parse(JSON.stringify(defaultWorkspace)) as Workspace
  workspace.mode = 'combine'
  workspace.baseline.lastEditedAt = Date.now()
  workspace.baseline.profile = { ...workspace.baseline.profile, age: 40, grossSalaryYear: 60_000 }
  workspace.baseline.assumptions.statutoryPension = {
    ...workspace.baseline.assumptions.statutoryPension,
    pensionBaselineType: 'grv',
    manualMonthlyGross: 2000,
    pensionEntryMethod: { kind: 'document', monthlyGrossEUR: 2000 },
  }
  workspace.baseline.assumptions.inputStatus = {
    'profile.age': 'entered',
    'profile.grossSalaryYear': 'entered',
    'statutoryPension.manualMonthlyGross': 'document',
  }
  patch(workspace)
  localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(workspace))
}

async function resultNumber(): Promise<string> {
  await waitFor(() => expect(screen.queryByTestId('plan-total')?.textContent).toMatch(/\d.*€/), { timeout: 8000 })
  return screen.getByTestId('plan-total').textContent!
}

describe('pension prompt after "Deine Angaben"', () => {
  async function openPrompt() {
    window.history.pushState(null, '', '/eingaben/')
    render(<App />)
    await screen.findByRole('button', { name: 'Verträge bearbeiten' }, { timeout: 8000 })
    type(screen.getByRole('spinbutton', { name: 'Alter Jahre' }), '40')
    type(screen.getByRole('spinbutton', { name: 'Bruttoeinkommen pro Jahr €' }), '50000')
    fireEvent.click(screen.getByRole('button', { name: 'Ergebnis anzeigen' }))
    const dialog = await screen.findByRole('dialog', { name: 'Rente berechnen' }, { timeout: 8000 })
    fireEvent.click(within(dialog).getByLabelText('Aus der Renteninformation'))
    return {
      dialog,
      amount: within(dialog).getByLabelText(DOCUMENT_AMOUNT),
      unknown: within(dialog).getByRole('checkbox', { name: `${DOCUMENT_AMOUNT}: Weiß ich nicht` }),
      submit: () => fireEvent.click(within(dialog).getByRole('button', { name: 'Ergebnis anzeigen' })),
    }
  }

  it('asks for the amount instead of saving a zero nobody typed', async () => {
    const { dialog, amount, unknown, submit } = await openPrompt()
    expect(unknown).not.toBeChecked()
    expect(amount).toHaveValue('')
    submit()
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Hier fehlt noch etwas:')
    expect(within(dialog).getByText('Bitte eintragen.')).toBeVisible()

    // Ticking and unticking "Weiß ich nicht" brings back an empty field, not 0.
    fireEvent.click(unknown)
    fireEvent.click(unknown)
    expect(amount).toHaveValue('')
    submit()
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Hier fehlt noch etwas:')
    expect(saved().baseline.assumptions.statutoryPension.pensionEntryMethod).toEqual({ kind: 'skipped' })

    type(amount, '1.500')
    submit()
    await resultNumber()
    expect(saved().baseline.assumptions.statutoryPension.pensionEntryMethod).toEqual({ kind: 'document', monthlyGrossEUR: 1500 })
  })

  it('accepts a typed zero', async () => {
    const { amount, submit } = await openPrompt()
    type(amount, '0')
    submit()
    await resultNumber()
    expect(saved().baseline.assumptions.statutoryPension.pensionEntryMethod).toEqual({ kind: 'document', monthlyGrossEUR: 0 })
  })

  it('keeps the pension open when "Weiß ich nicht" is ticked', async () => {
    const { unknown, submit } = await openPrompt()
    fireEvent.click(unknown)
    submit()
    expect(await screen.findByRole('button', { name: 'Angabe ergänzen' })).toBeInTheDocument()
    expect(saved().baseline.assumptions.statutoryPension.pensionEntryMethod).toEqual({ kind: 'skipped' })
  })
})

describe('missing private premiums', () => {
  it('are answered through the primary action and lead to a result', async () => {
    savePlan((workspace) => {
      workspace.baseline.profile.publicHealthInsurance = false
      Object.assign(workspace.baseline.assumptions.inputStatus!, {
        'profile.publicHealthInsurance': 'entered',
        'profile.pkvMonthlyPremium': 'unknown',
        'profile.pPVMonthlyPremium': 'unknown',
      })
    })
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Angabe ergänzen' }, { timeout: 8000 }))

    const dialog = await screen.findByRole('dialog')
    expect(window.location.pathname).toBe('/')
    const care = 'Private Pflegeversicherung (€/Monat)'
    // The stored 0 is a default, so unticking must not offer it as an answer.
    fireEvent.click(within(dialog).getByRole('checkbox', { name: `${care}: Weiß ich nicht` }))
    expect(within(dialog).getByLabelText(care)).toHaveValue('')
    type(within(dialog).getByLabelText('Private Krankenversicherung (€/Monat)'), '600')
    type(within(dialog).getByLabelText(care), '80')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Angaben übernehmen' }))

    await resultNumber()
    expect(saved().baseline.profile).toMatchObject({ pkvMonthlyPremium: 600, pPVMonthlyPremium: 80 })
  })
})

describe('private premiums hidden by a switch to public insurance', () => {
  const FIELDS = [
    ['pkvMonthlyPremium', 'Private Krankenversicherung (€/Monat)'],
    ['pPVMonthlyPremium', 'Private Pflegeversicherung (€/Monat)'],
  ] as const

  async function openProfile() {
    fireEvent.click(await screen.findByRole('button', { name: /^Weitere Angaben:/ }, { timeout: 8000 }))
    return within(await screen.findByRole('dialog'))
  }
  async function save(dialog: Awaited<ReturnType<typeof openProfile>>) {
    fireEvent.click(dialog.getByRole('button', { name: 'Angaben übernehmen' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  }
  const choose = (dialog: Awaited<ReturnType<typeof openProfile>>, value: 'gkv' | 'pkv') =>
    fireEvent.change(dialog.getByRole('combobox', { name: 'Krankenversicherung' }), { target: { value } })

  function savePrivatePlan(premium: number, status: 'entered' | 'unknown') {
    savePlan((workspace) => {
      Object.assign(workspace.baseline.profile, { publicHealthInsurance: false, pkvMonthlyPremium: premium, pPVMonthlyPremium: premium })
      Object.assign(workspace.baseline.assumptions.inputStatus!, {
        'profile.publicHealthInsurance': 'entered',
        'profile.pkvMonthlyPremium': status,
        'profile.pPVMonthlyPremium': status,
      })
    })
  }

  it.each(FIELDS)('keeps an entered %s through unknown, untick, switch, save and reload', async (key, label) => {
    savePrivatePlan(80, 'entered')
    render(<App />)
    let dialog = await openProfile()
    fireEvent.click(dialog.getByRole('checkbox', { name: `${label}: Weiß ich nicht` }))
    await save(dialog)
    expect(saved().baseline.assumptions.inputStatus?.[`profile.${key}`]).toBe('unknown')

    dialog = await openProfile()
    fireEvent.click(dialog.getByRole('checkbox', { name: `${label}: Weiß ich nicht` }))
    expect(dialog.getByLabelText(label)).toHaveValue('80')
    choose(dialog, 'gkv')
    await save(dialog)
    expect(validateWorkspace(saved())).not.toBeNull()

    cleanup()
    render(<App />)
    dialog = await openProfile()
    choose(dialog, 'pkv')
    expect(dialog.getByLabelText(label)).toHaveValue('80')
  })

  it.each(FIELDS)('leaves a never given %s unknown when the emptied field is hidden', async (key, label) => {
    savePrivatePlan(0, 'unknown')
    render(<App />)
    let dialog = await openProfile()
    fireEvent.click(dialog.getByRole('checkbox', { name: `${label}: Weiß ich nicht` }))
    expect(dialog.getByLabelText(label)).toHaveValue('')
    choose(dialog, 'gkv')
    await save(dialog)
    expect(validateWorkspace(saved())).not.toBeNull()
    expect(saved().baseline.profile[key]).toBe(0)
    expect(saved().baseline.assumptions.inputStatus?.[`profile.${key}`]).toBe('unknown')

    cleanup()
    render(<App />)
    dialog = await openProfile()
    choose(dialog, 'pkv')
    expect(dialog.getByRole('checkbox', { name: `${label}: Weiß ich nicht` })).toBeChecked()
  })

  it.each(FIELDS)('keeps the stored %s when the user clears the field and then hides it', async (key, label) => {
    savePrivatePlan(80, 'entered')
    render(<App />)
    const dialog = await openProfile()
    type(dialog.getByLabelText(label), '')
    choose(dialog, 'gkv')
    await save(dialog)
    expect(validateWorkspace(saved())).not.toBeNull()
    expect(saved().baseline.profile[key]).toBe(80)
  })
})

describe('Wunschrente in German notation', () => {
  const euros = (text: string) => Number(text.replace(/[^\d]/g, ''))

  async function expectGap() {
    const total = euros(await resultNumber())
    const gap = screen.getByTestId('plan-gap')
    await waitFor(() => expect(gap).toHaveTextContent(/2\.500\s€ Wunschrente$/))
    const figure = gap.querySelector('.plan-kpi__value')!
    // Both figures are rounded for display, so they can differ by one euro.
    expect(Math.abs(euros(figure.textContent!) + total - 2500)).toBeLessThanOrEqual(1)
    expect(saved().baseline.profile.desiredNetMonthlyPension).toBe(2500)
  }

  it.each(['2.500', '2.500,00', '2500'])('result page reads %s as 2500 euros', async (raw) => {
    savePlan()
    render(<App />)
    const field = await screen.findByRole('spinbutton', { name: /^Wunschrente netto/ }, { timeout: 8000 })
    expect(screen.getByTestId('plan-gap')).toHaveTextContent('(Vorschlag)')
    // A suggestion is never stored as the visitor's wish.
    expect(saved().baseline.profile.desiredNetMonthlyPension ?? 0).toBe(0)
    // Clear first: the suggestion may be the very amount that is typed.
    fireEvent.change(field, { target: { value: '' } })
    type(field, raw)
    await expectGap()
  })

  it.each(['2.500', '2.500,00', '2500'])('"Deine Angaben" reads %s as 2500 euros', async (raw) => {
    savePlan()
    window.history.pushState(null, '', '/eingaben/')
    render(<App />)
    type(await screen.findByRole('spinbutton', { name: /Wunschrente pro Monat, netto/ }, { timeout: 8000 }), raw)
    fireEvent.click(screen.getByRole('button', { name: 'Ergebnis anzeigen' }))
    await expectGap()
  })
})
