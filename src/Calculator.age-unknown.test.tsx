// @vitest-environment jsdom
//
// QA-02 (#506): a plan saved after "Weiß ich nicht" on the age. The engine
// field keeps a model fallback, so the plan must keep the result open and
// never present that fallback as the user's age. A Rentenbeginn the user did
// not give is shown as the stated assumption.

import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import App from './App'
import { defaultWorkspace, STORAGE_KEY_V2 } from './storage'
import type { Workspace } from './domain/workspace'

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
    const open = await screen.findByTestId('plan-open', undefined, { timeout: 8000 })

    expect(within(open).getByText('Dein Alter ist noch offen.')).toBeInTheDocument()
    expect(within(open).getByRole('button', { name: 'Angabe ergänzen' })).toBeInTheDocument()
    expect(screen.queryByTestId('plan-total')).not.toBeInTheDocument()
    expect(screen.getByRole('spinbutton', { name: 'Dein Alter' })).toHaveValue('')
    // The Rentenbeginn is a default here, so the page says what it used.
    expect(screen.getByTestId('plan-assumption-line')).toHaveTextContent('Rente ab 67')

    const report = document.querySelector('#print-report') as HTMLElement
    const row = Array.from(report.querySelectorAll('.pr-kv tr')).find((tr) => tr.textContent?.startsWith('Alter'))
    expect(row?.textContent).toContain('Unbekannt')
    expect(row?.textContent).not.toMatch(/\d/)

    fireEvent.click(screen.getByText('Erweitert'))
    await screen.findByTestId('recommender-age-unknown')
    expect(screen.queryByText('Beiträge anpassen')).not.toBeInTheDocument()
    expect(document.querySelector('.plan-page')!.textContent).not.toMatch(/\b31\b/)
  })
})
