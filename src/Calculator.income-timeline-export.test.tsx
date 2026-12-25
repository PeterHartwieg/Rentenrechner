// @vitest-environment jsdom
//
// The combine CSV only carries "Haushaltseinkommen nach Alter" when Calculator
// hands the timelines to the builder, so the wiring is checked through the app.

import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import App from './App'
import { addInstanceToWorkspace } from './features/inventory/inventoryHelpers'
import { defaultWorkspace, STORAGE_KEY_V2 } from './storage'
import type * as CsvExport from './utils/csvExport'

const downloaded = vi.hoisted(() => vi.fn<(filename: string, content: string) => void>())
vi.mock('./utils/csvExport', async (importOriginal) => ({
  ...(await importOriginal<typeof CsvExport>()),
  downloadCsv: downloaded,
}))

afterEach(() => {
  cleanup()
  localStorage.clear()
  sessionStorage.clear()
})

it('exports the household income by age from the plan', async () => {
  const workspace = addInstanceToWorkspace({ ...structuredClone(defaultWorkspace), mode: 'combine' }, 'etf')
  localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(workspace))
  render(<App />)
  fireEvent.click(await screen.findByText('CSV exportieren', undefined, { timeout: 20_000 }))

  expect(downloaded).toHaveBeenCalledOnce()
  const [, csv] = downloaded.mock.calls[0]
  const headline = csv.split('Kombiniertes Renteneinkommen\n')[1].split('\n')[1].split(',')
  const firstYear = csv.split('Haushaltseinkommen nach Alter\n')[1].split('\n')[2].split(',')
  expect(firstYear[0]).toBe(headline[0])
  expect(firstYear[1]).toBe(String(workspace.baseline.profile.retirementAge))
  expect(Number(headline[1])).toBeGreaterThan(0)
  expect(firstYear[2]).toBe(headline[1])
}, 30_000)
