// @vitest-environment jsdom
//
// #504 follow-up: a plan saved after onboarding with "Weiß ich nicht" on the
// yearly salary. The engine field keeps a model fallback, so no plan surface
// may present that fallback as the user's income, the recommender must not
// compute on it, and the "missing income" prompt must lead to an editor that
// actually resolves the blocker.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import App from './App'
import { addInstanceToWorkspace } from './features/inventory/inventoryHelpers'
import { defaultWorkspace, STORAGE_KEY_V2 } from './storage'
import type { Workspace } from './domain/workspace'
import { formatCurrency } from './utils/format'

const SALARY_REASON = 'Dein Bruttoeinkommen ist als „weiß ich nicht" markiert.'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  localStorage.clear()
  sessionStorage.clear()
  window.history.pushState(null, '', '/')
})

/** What onboarding commits for an unknown salary on the career path. */
function saveSalaryUnknownPlan(): Workspace {
  let workspace = JSON.parse(JSON.stringify(defaultWorkspace)) as Workspace
  workspace = { ...workspace, mode: 'combine' }
  workspace = addInstanceToWorkspace(workspace, 'bav')
  workspace.baseline.lastEditedAt = Date.now()
  workspace.baseline.assumptions.statutoryPension = {
    ...workspace.baseline.assumptions.statutoryPension,
    pensionBaselineType: 'grv',
    manualMonthlyGross: null,
    pensionEntryMethod: { kind: 'career', careerStartAge: 22, pauseYears: 0 },
  }
  workspace.baseline.assumptions.inputStatus = {
    ...(workspace.baseline.assumptions.inputStatus ?? {}),
    'profile.age': 'entered',
    'profile.grossSalaryYear': 'unknown',
    'statutoryPension.currentEntgeltpunkte': 'unknown',
  }
  localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(workspace))
  return workspace
}

async function renderPlan(): Promise<HTMLElement> {
  render(<App />)
  await waitFor(() => expect(document.querySelector('.plan-overview')).not.toBeNull(), { timeout: 8000 })
  return document.querySelector('.plan-overview') as HTMLElement
}

describe('Mein Plan with a declined salary (#504)', () => {
  it('never presents the fallback salary as income (plan disclosure + PDF)', async () => {
    const workspace = saveSalaryUnknownPlan()
    const fallback = formatCurrency(workspace.baseline.profile.grossSalaryYear)
    const overview = await renderPlan()

    const disclosure = within(overview).getByText('Angaben & Annahmen prüfen').closest('details')!
    expect(disclosure.textContent).toContain('Jahreseinkommen vor Steuern: unbekannt')
    expect(disclosure.textContent).not.toContain(fallback)

    const report = document.querySelector('#print-report') as HTMLElement
    const row = Array.from(report.querySelectorAll('.pr-kv tr'))
      .find((tr) => tr.textContent?.startsWith('Jahresbrutto'))
    expect(row?.textContent).toContain('Unbekannt')
    expect(row?.textContent).not.toMatch(/\d/)
  })

  it('withholds the contribution recommender until the salary is known', async () => {
    saveSalaryUnknownPlan()
    await renderPlan()
    expect(screen.queryByText('Beiträge anpassen')).not.toBeInTheDocument()
    const notice = screen.getByTestId('recommender-salary-unknown')
    expect(notice.textContent).toContain('brauchen wir dein Jahreseinkommen')
    fireEvent.click(within(notice).getByRole('button', { name: 'Jahreseinkommen ergänzen' }))
    expect(await screen.findByRole('button', { name: 'Angaben übernehmen' })).toBeInTheDocument()
  })

  it('unticking "Weiß ich nicht" without typing cannot save the fallback as entered', async () => {
    saveSalaryUnknownPlan()
    const overview = await renderPlan()
    fireEvent.click(within(overview).getByRole('button', { name: SALARY_REASON }))

    const salaryLabel = 'Jahreseinkommen brutto (€)'
    fireEvent.click(await screen.findByLabelText(`${salaryLabel}: Weiß ich nicht`))
    expect(screen.getByLabelText(salaryLabel)).toHaveValue('')
    fireEvent.click(screen.getByRole('button', { name: 'Angaben übernehmen' }))

    // The editor stays open with an error; nothing was committed.
    expect(screen.getByRole('button', { name: 'Angaben übernehmen' })).toBeInTheDocument()
    expect(screen.getByRole('alert').textContent).toContain('Jahreseinkommen')
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY_V2)!) as Workspace
    expect(saved.baseline.assumptions.inputStatus?.['profile.grossSalaryYear']).toBe('unknown')
    expect(saved.baseline.assumptions.inputStatus?.['statutoryPension.currentEntgeltpunkte']).toBe('unknown')

    fireEvent.click(screen.getByRole('button', { name: 'Zurück zum Ergebnis' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Angaben übernehmen' })).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: SALARY_REASON })).toBeInTheDocument()
    expect(screen.queryByText('Beiträge anpassen')).not.toBeInTheDocument()
  })

  it('the missing-income prompt opens the profile editor and entering a salary unblocks the plan', async () => {
    saveSalaryUnknownPlan()
    const overview = await renderPlan()
    fireEvent.click(within(overview).getByRole('button', { name: SALARY_REASON }))

    const salaryLabel = 'Jahreseinkommen brutto (€)'
    fireEvent.click(await screen.findByLabelText(`${salaryLabel}: Weiß ich nicht`))
    fireEvent.change(screen.getByLabelText(salaryLabel), { target: { value: '80000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Angaben übernehmen' }))

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Angaben übernehmen' })).not.toBeInTheDocument())
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY_V2)!) as Workspace
    expect(saved.baseline.profile.grossSalaryYear).toBe(80000)
    expect(saved.baseline.assumptions.inputStatus).toMatchObject({
      'profile.grossSalaryYear': 'entered',
      // The career estimate re-ran with the new salary: an estimate, not missing.
      'statutoryPension.currentEntgeltpunkte': 'assumed',
    })
    expect(screen.queryByRole('button', { name: SALARY_REASON })).not.toBeInTheDocument()
    expect(screen.getByText('Beiträge anpassen')).toBeInTheDocument()
  })
})
