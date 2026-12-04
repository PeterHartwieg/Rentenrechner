// @vitest-environment jsdom
//
// QA-06 (#506): the header "Angaben" route and the quick estimate must end in
// the same saved plan. A first-time visitor who fills in "Deine Angaben" and
// clicks through to "Speichern und Plan ansehen" gets their plan — with the
// statutory pension „Noch offen“ when it was never given — and never the empty
// "Dein Plan beginnt hier." start screen.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import App from './App'
import { STORAGE_KEY_V2 } from './storage'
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
  await screen.findByRole('button', { name: 'Speichern und weiter zu Verträgen' }, { timeout: 8000 })
  setNumber('Alter Jahre', '40')
  setNumber('Bruttoeinkommen pro Jahr EUR p.a.', '50000')
  fireEvent.change(screen.getByRole('combobox', { name: /Steuerklasse/ }), { target: { value: '4' } })
  setNumber('Kinder (Anzahl) Kinder', '2')
}

describe('QA-06: "Angaben" → plan handoff', () => {
  it('ends in the saved plan with the entered values and the pension „Noch offen“', async () => {
    await fillAngaben()
    fireEvent.click(screen.getByRole('button', { name: 'Speichern und weiter zu Verträgen' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Speichern und Plan ansehen' }, { timeout: 8000 }))

    await waitFor(() => expect(document.querySelector('.plan-overview')).not.toBeNull(), { timeout: 8000 })
    expect(screen.queryByText('Dein Plan beginnt hier.')).not.toBeInTheDocument()
    expect(screen.getAllByText(/Noch offen/).length).toBeGreaterThan(0)

    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY_V2)!) as Workspace
    expect(saved.mode).toBe('combine')
    expect(saved.baseline.profile).toMatchObject({ age: 40, grossSalaryYear: 50000, taxClass: 4 })
    expect(saved.baseline.profile.childBirthYears).toHaveLength(2)
    expect(saved.baseline.assumptions.inputStatus).toMatchObject({
      'profile.age': 'entered',
      'profile.grossSalaryYear': 'entered',
    })
    expect(saved.baseline.assumptions.statutoryPension.pensionEntryMethod).toEqual({ kind: 'skipped' })
    // Contracts are only what the user entered: none.
    expect(saved.baseline.assumptions.etf).toEqual([])
    expect(saved.baseline.assumptions.insurance).toEqual([])
  })
})

describe('QA-06: Angaben values prefill the quick estimate', () => {
  it('carries age, salary, Steuerklasse and children into the wizard and the plan', async () => {
    await fillAngaben()
    // Leave without the "Speichern und …" CTA: header "Mein Plan".
    cleanup()
    window.history.pushState(null, '', '/')
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Meine Rente einschätzen' }, { timeout: 8000 }))

    expect(screen.getByLabelText('Dein Alter')).toHaveValue('40')
    expect((screen.getByLabelText('Jahreseinkommen brutto (€)') as HTMLInputElement).value.replace(/\D/g, '')).toBe('50000')
    fireEvent.click(screen.getByRole('button', { name: 'Weiter' }))
    expect(screen.getByText('2 von 2 · Deine Rente')).toBeDefined()
    fireEvent.click(screen.getByLabelText('Später ergänzen'))
    fireEvent.click(screen.getByRole('button', { name: 'Meinen Plan ansehen' }))

    await waitFor(() => expect(document.querySelector('.plan-overview')).not.toBeNull(), { timeout: 8000 })
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY_V2)!) as Workspace
    expect(saved.baseline.profile).toMatchObject({ age: 40, grossSalaryYear: 50000, taxClass: 4 })
    expect(saved.baseline.profile.childBirthYears).toHaveLength(2)
  })
})
