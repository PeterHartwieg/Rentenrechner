// @vitest-environment jsdom
//
// QA-02 (#506): a plan saved after "Weiß ich nicht" on the age. The engine
// field keeps a model fallback, so the plan must keep the result open and
// never present that fallback as the user's age. A Rentenbeginn the user did
// not give is shown as the stated assumption.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import App from './App'
import { defaultWorkspace, STORAGE_KEY_V2 } from './storage'
import type { Workspace } from './domain/workspace'

vi.setConfig({ testTimeout: 20_000 })

afterEach(() => {
  cleanup()
  localStorage.clear()
  sessionStorage.clear()
  window.history.pushState(null, '', '/')
})

function saveAgeUnknownPlan(): Workspace {
  const workspace = JSON.parse(JSON.stringify(defaultWorkspace)) as Workspace
  workspace.mode = 'combine'
  workspace.baseline.lastEditedAt = Date.now()
  workspace.baseline.profile = { ...workspace.baseline.profile, age: 31, grossSalaryYear: 50_000 }
  workspace.baseline.assumptions.statutoryPension = {
    ...workspace.baseline.assumptions.statutoryPension,
    pensionBaselineType: 'grv',
    manualMonthlyGross: 1_400,
    pensionEntryMethod: { kind: 'document', monthlyGrossEUR: 1_400 },
  }
  workspace.baseline.assumptions.inputStatus = {
    'profile.age': 'unknown',
    'profile.grossSalaryYear': 'entered',
    'profile.retirementAge': 'assumed',
    'statutoryPension.manualMonthlyGross': 'document',
  }
  localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(workspace))
  return workspace
}

describe('Mein Plan with a declined age (QA-02)', () => {
  it('keeps the total open and never shows the fallback age', async () => {
    saveAgeUnknownPlan()
    render(<App />)
    await waitFor(() => expect(document.querySelector('.plan-overview')).not.toBeNull(), { timeout: 8000 })
    const overview = document.querySelector('.plan-overview') as HTMLElement

    expect(within(overview).getByText('Dein Alter ist als „weiß ich nicht" markiert.')).toBeInTheDocument()
    expect(within(overview).getByRole('button', { name: 'Angabe ergänzen' })).toBeInTheDocument()
    const disclosure = within(overview).getByText('Angaben & Annahmen prüfen').closest('details')!
    expect(disclosure.textContent).toContain('Alter: unbekannt')
    expect(disclosure.textContent).not.toContain('31 Jahre')
    expect(disclosure.textContent).toContain('Rente ab 67 (angenommen, nicht von dir angegeben)')

    const report = document.querySelector('#print-report') as HTMLElement
    const row = Array.from(report.querySelectorAll('.pr-kv tr')).find((tr) => tr.textContent?.startsWith('Alter'))
    expect(row?.textContent).toContain('Unbekannt')
    expect(row?.textContent).not.toMatch(/\d/)

    expect(screen.queryByText('Beiträge anpassen')).not.toBeInTheDocument()
    expect(screen.getByTestId('recommender-age-unknown')).toBeInTheDocument()
  })
})
