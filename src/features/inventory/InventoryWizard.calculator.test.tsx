// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import Calculator from '../../Calculator'
import { useWorkspaceUiState } from '../../app/useWorkspaceUiState'
import { hasStartedPlan, resetPortfolioStore } from '../../app/portfolioState'
import { defaultWorkspace, loadSavedWorkspace, STORAGE_KEY_V2 } from '../../storage'
import type { LandingChoice } from '../landing/LandingPage'

afterEach(() => {
  cleanup()
  localStorage.clear()
  sessionStorage.clear()
  resetPortfolioStore()
})

describe('Calculator start', () => {
  it('turns the two answers and the topic product of a landing choice into a saved plan', async () => {
    const navigate = vi.fn()
    const choice: LandingChoice = { kind: 'combine', visibleProducts: ['etf', 'bav'], quickStart: { age: 41, grossSalaryYear: 62_000 } }
    function Host() {
      const ui = useWorkspaceUiState()
      return <Calculator workspaceUi={ui} navigate={navigate} pendingChoice={choice} />
    }
    render(<Host />)
    await screen.findByTestId('plan-total')
    expect(screen.queryByRole('dialog')).toBeNull()
    const saved = loadSavedWorkspace()!
    expect(saved.mode).toBe('combine')
    expect(hasStartedPlan(saved)).toBe(true)
    expect(saved.baseline.profile.age).toBe(41)
    expect(saved.baseline.profile.grossSalaryYear).toBe(62000)
    expect(saved.baseline.assumptions.statutoryPension.pensionEntryMethod).toMatchObject({ kind: 'career' })
    // The topic pairs its product with ETF as a benchmark; only the product is added.
    expect(saved.baseline.assumptions.etf).toEqual([])
    expect(saved.baseline.assumptions.bav).toHaveLength(1)
    expect(navigate).not.toHaveBeenCalled()
  })

  it('never overwrites a saved plan with a landing choice', async () => {
    const plan = structuredClone(defaultWorkspace)
    plan.mode = 'combine'
    plan.baseline.lastEditedAt = 1
    plan.baseline.profile = { ...plan.baseline.profile, age: 50 }
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(plan))
    resetPortfolioStore()
    const choice: LandingChoice = { kind: 'combine', quickStart: { age: 41, grossSalaryYear: 62_000 } }
    function Host() {
      const ui = useWorkspaceUiState()
      return <Calculator workspaceUi={ui} navigate={vi.fn()} pendingChoice={choice} />
    }
    render(<Host />)
    await screen.findByTestId('plan-total')
    expect(loadSavedWorkspace()!.baseline.profile.age).toBe(50)
  })

  it('opens the complete form from "Weitere Angaben" and applies it to the result', async () => {
    const plan = structuredClone(defaultWorkspace)
    plan.mode = 'combine'
    plan.baseline.lastEditedAt = 1
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(plan))
    resetPortfolioStore()
    function Host() {
      const ui = useWorkspaceUiState()
      return <Calculator workspaceUi={ui} navigate={vi.fn()} />
    }
    render(<Host />)
    fireEvent.click(await screen.findByRole('button', { name: /^Weitere Angaben:/ }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Jahreseinkommen brutto (€)'), { target: { value: '62000' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Angaben übernehmen' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(loadSavedWorkspace()!.baseline.profile.grossSalaryYear).toBe(62000)
  })
})
