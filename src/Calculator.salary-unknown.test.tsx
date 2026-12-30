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

const SALARY_REASON = 'Dein Einkommen ist noch offen.'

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
  await waitFor(() => expect(document.querySelector('.plan-page')).not.toBeNull(), { timeout: 8000 })
  return document.querySelector('.plan-page') as HTMLElement
}

/** The open result names what is missing; its button leads to an editor for it. */
function answerOpenSalary(page: HTMLElement): void {
  const open = within(page).getByTestId('plan-open')
  expect(open).toHaveTextContent(SALARY_REASON)
  fireEvent.click(within(open).getByRole('button', { name: 'Angabe ergänzen' }))
}

async function openAdvanced(): Promise<void> {
  fireEvent.click(screen.getByText('Erweitert'))
  await screen.findByRole('heading', { name: 'Annahmen' })
}

describe('Mein Plan with a declined salary (#504)', () => {
  it('never presents the fallback salary as income (plan page + PDF)', async () => {
    const workspace = saveSalaryUnknownPlan()
    const fallback = formatCurrency(workspace.baseline.profile.grossSalaryYear)
    const page = await renderPlan()

    expect(within(page).getByRole('spinbutton', { name: /^Brutto pro Jahr/ })).toHaveValue('')
    await openAdvanced()
    expect(page.textContent).not.toContain(fallback)
    // Neither may anything derived from it: no Wunschrente is suggested.
    expect(within(page).getByRole('spinbutton', { name: /^Wunschrente netto/ })).toHaveValue('')

    const report = document.querySelector('#print-report') as HTMLElement
    const row = Array.from(report.querySelectorAll('.pr-kv tr'))
      .find((tr) => tr.textContent?.startsWith('Jahresbrutto'))
    expect(row?.textContent).toContain('Unbekannt')
    expect(row?.textContent).not.toMatch(/\d/)
  })

  it('withholds the contribution recommender until the salary is known', async () => {
    saveSalaryUnknownPlan()
    await renderPlan()
    await openAdvanced()
    expect(screen.queryByText('Beiträge anpassen')).not.toBeInTheDocument()
    const notice = screen.getByTestId('recommender-salary-unknown')
    expect(notice.textContent).toContain('brauchen wir dein Jahreseinkommen')
    fireEvent.click(within(notice).getByRole('button', { name: 'Jahreseinkommen ergänzen' }))
    expect(await screen.findByRole('button', { name: 'Angaben übernehmen' })).toBeInTheDocument()
  })

  it('unticking "Weiß ich nicht" without typing cannot save the fallback as entered', async () => {
    saveSalaryUnknownPlan()
    const overview = await renderPlan()
    answerOpenSalary(overview)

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
    expect(screen.getByTestId('plan-open')).toHaveTextContent(SALARY_REASON)
    await openAdvanced()
    expect(screen.queryByText('Beiträge anpassen')).not.toBeInTheDocument()
  })

  it('the missing-income prompt opens the profile editor and entering a salary unblocks the plan', async () => {
    saveSalaryUnknownPlan()
    const overview = await renderPlan()
    answerOpenSalary(overview)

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
    expect(screen.queryByText(SALARY_REASON)).not.toBeInTheDocument()
    expect(screen.getByTestId('plan-total').textContent).toMatch(/\d.*€/)
    await openAdvanced()
    expect(screen.getByText('Beiträge anpassen')).toBeInTheDocument()
  })
})
