// @vitest-environment jsdom
//
// Arming check for the Phase 1 export suppression. `PrintReport` and
// `buildCombinePortfolioCsv` have carried a `householdTotalBlocked` option
// since Phase 1, but nothing passed it — so exports behaved exactly as before.
// Phase 2D's Calculator wiring is what turns it on: it computes
// `selectResultReadiness` and hands `householdTotalBlockedLabels(readiness)`
// to both export paths.
//
// Invariant under test: a blocked household total is never exported as a
// number. It leaves an empty cell plus one Hinweis line naming what is missing.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import App from './App'
import { addInstanceToWorkspace } from './features/inventory/inventoryHelpers'
import { defaultWorkspace, STORAGE_KEY_V2 } from './storage'
import type { Workspace } from './domain/workspace'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  localStorage.clear()
  sessionStorage.clear()
  window.history.pushState(null, '', '/')
})

/** A started plan whose statutory-pension answer is still outstanding. */
function saveIncompletePlan(): void {
  let workspace = JSON.parse(JSON.stringify(defaultWorkspace)) as Workspace
  workspace = { ...workspace, mode: 'combine' }
  workspace = addInstanceToWorkspace(workspace, 'bav')
  workspace.baseline.assumptions.statutoryPension = {
    ...workspace.baseline.assumptions.statutoryPension,
    pensionEntryMethod: { kind: 'skipped' },
  }
  localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(workspace))
}

/** Two contracts, statutory-pension step skipped — the multi-instance case. */
function saveIncompletePlanWithTwoContracts(): void {
  let workspace = JSON.parse(JSON.stringify(defaultWorkspace)) as Workspace
  workspace = { ...workspace, mode: 'combine' }
  workspace = addInstanceToWorkspace(workspace, 'bav')
  workspace = addInstanceToWorkspace(workspace, 'etf')
  workspace.baseline.assumptions.statutoryPension = {
    ...workspace.baseline.assumptions.statutoryPension,
    pensionEntryMethod: { kind: 'skipped' },
  }
  localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(workspace))
}

function saveCompletePlan(): void {
  let workspace = JSON.parse(JSON.stringify(defaultWorkspace)) as Workspace
  workspace = { ...workspace, mode: 'combine' }
  workspace = addInstanceToWorkspace(workspace, 'bav')
  localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(workspace))
}

describe('Calculator — readiness reaches the export layer', () => {
  it('leads with the result and keeps assumptions, tables and exports in one closed section', async () => {
    saveCompletePlan()
    render(<App />)
    const total = await screen.findByTestId('plan-total', undefined, { timeout: 8000 })

    const page = document.querySelector('.plan-page') as HTMLElement
    expect(within(page).getByRole('heading', { level: 1 })).toHaveTextContent('Dein Ergebnis')
    // One "advanced" area for the whole page, after the result.
    const [advanced, ...others] = Array.from(page.querySelectorAll('details'))
    expect(others).toHaveLength(0)
    expect(advanced.querySelector('summary')).toHaveTextContent('Erweitert')
    expect(advanced.open).toBe(false)
    expect(total.compareDocumentPosition(advanced) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    for (const hidden of ['CSV exportieren', 'PDF drucken', 'Beiträge anpassen']) expect(screen.queryByText(hidden)).toBeNull()

    fireEvent.click(advanced.querySelector('summary')!)
    const csv = await within(advanced).findByText('CSV exportieren')
    expect(csv).toBeVisible()
    expect(within(advanced).getByText('Beiträge anpassen')).toBeVisible()
    for (const part of ['.toolbar', '.assumptions-section', '.warnings-panel', '#details']) {
      expect(advanced.querySelector(part), part).toBeInTheDocument()
    }
    const printWindow = vi.spyOn(window, 'print').mockImplementation(() => {})
    fireEvent.click(within(advanced).getByText('PDF drucken'))
    expect(printWindow).toHaveBeenCalledOnce()

    // The report prints whether or not the section is open.
    const report = document.querySelector('#print-report')!
    expect(report).toBeInTheDocument()
    expect(report.closest('details')).toBeNull()
    expect(report.firstElementChild).toHaveClass('pr-disclaimer')
  })

  it('passes the blocked labels into the print report when readiness is incomplete', async () => {
    saveIncompletePlan()
    render(<App />)
    await waitFor(() => expect(document.querySelector('#print-report')).not.toBeNull(), {
      timeout: 8000,
    })

    const report = document.querySelector('#print-report')
    expect(report?.textContent).toContain('Netto-Gesamtrente nicht berechnet')
    expect(report?.textContent).toContain('Deine gesetzliche Rente ist noch offen.')
  })

  it('prints a dash — never a figure — for every net a blocked total is made of', async () => {
    // Combine, two contracts, statutory-pension step skipped. The GRV block, the
    // "Gesetzl. Rente netto" column, the per-contract net column and the
    // Zusammensetzung amounts are all shares of the blocked household total.
    saveIncompletePlanWithTwoContracts()
    render(<App />)
    await waitFor(() => expect(document.querySelector('#print-report')).not.toBeNull(), {
      timeout: 8000,
    })
    const report = document.querySelector('#print-report') as HTMLElement

    // Profile block: the labelled statutory projection.
    const grvRows = Array.from(report.querySelectorAll('.pr-kv tr'))
    const nettoRow = grvRows.find((tr) => tr.textContent?.startsWith('Nettorente'))
    expect(nettoRow?.textContent).toContain('—')
    expect(nettoRow?.textContent).not.toMatch(/\d/)

    // Combined-income table: statutory column.
    const incomeSection = Array.from(report.querySelectorAll('section')).find((el) =>
      el.textContent?.includes('Kombiniertes Renteneinkommen je Szenario'),
    )!
    const firstRow = incomeSection.querySelectorAll('tbody tr')[0]
    const cells = firstRow.querySelectorAll('td')
    expect(cells[1].textContent).toBe('—')
    expect(cells[2].textContent).toBe('—')

    // Zusammensetzung: every row amount plus its share.
    const zusammen = Array.from(report.querySelectorAll('section')).find((el) =>
      el.textContent?.includes('Zusammensetzung'),
    )!
    const zusammenRows = zusammen.querySelectorAll('tbody tr')
    expect(zusammenRows.length).toBeGreaterThan(1)
    for (const row of Array.from(zusammenRows)) {
      const tds = row.querySelectorAll('td')
      expect(tds[2].textContent).toBe('—')
      expect(tds[3].textContent).toBe('—')
    }

    // The Hinweis line stays: the reader is told why, not left with a blank.
    expect(report.textContent).toContain('Netto-Gesamtrente nicht berechnet')
  })

  it('prints the statutory net as a figure when nothing blocks', async () => {
    saveCompletePlan()
    render(<App />)
    await waitFor(() => expect(document.querySelector('#print-report')).not.toBeNull(), {
      timeout: 8000,
    })
    const report = document.querySelector('#print-report') as HTMLElement
    const nettoRow = Array.from(report.querySelectorAll('.pr-kv tr')).find((tr) =>
      tr.textContent?.startsWith('Nettorente'),
    )
    expect(nettoRow?.textContent).toMatch(/\d/)
    expect(nettoRow?.textContent).not.toContain('—')
  })

  it('emits no suppression notice when the total is allowed', async () => {
    saveCompletePlan()
    render(<App />)
    await waitFor(() => expect(document.querySelector('#print-report')).not.toBeNull(), {
      timeout: 8000,
    })

    const report = document.querySelector('#print-report')
    expect(report?.textContent).not.toContain('Netto-Gesamtrente nicht berechnet')
  })
})
