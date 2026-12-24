import { describe, expect, it } from 'vitest'
import { activeRules } from '../rules'
import { defaultWorkspace } from '../storage'
import type { Workspace } from '../domain/workspace'
import { addInstanceToWorkspace } from './workspaceIdentity'
import { totalsBeforeChange } from './planChange'
import { selectPlanSummary } from './planSummary'
import { undoNoticeText, type ContractChange, type WorkspaceUndo } from './portfolioState'
import { runCombineSimulation } from './useCombineSimulation'

const contract: ContractChange = { kind: 'added', instanceId: 'etf-1', label: 'Mein Depot' }

function startedPlan(): Workspace {
  const workspace = structuredClone(defaultWorkspace)
  workspace.mode = 'combine'
  workspace.baseline.lastEditedAt = 1
  workspace.baseline.assumptions.statutoryPension.pensionEntryMethod = { kind: 'career', careerStartAge: 22, pauseYears: 0 }
  return workspace
}

function undo(previous: Workspace, overrides: Partial<WorkspaceUndo> = {}): WorkspaceUndo {
  return { id: 'undo-1', label: 'Vertrag hinzugefügt', contract, createdAt: 1, previous, ...overrides }
}

describe('totalsBeforeChange', () => {
  it('is the total the user saw before, on both money bases', () => {
    const previous = startedPlan()
    const seen = selectPlanSummary(previous, runCombineSimulation(previous, activeRules), 'basis', { rules: activeRules })
    expect(seen.readiness.canShowHouseholdTotal).toBe(true)
    expect(totalsBeforeChange(undo(previous), 'basis', activeRules)).toEqual({
      netMonthlyTotalReal: seen.netMonthlyTotalReal,
      netMonthlyTotalNominal: seen.netMonthlyTotalNominal,
    })
  })

  it('counts the contracts that were already there', () => {
    const empty = startedPlan()
    const withContract = addInstanceToWorkspace(empty, 'bav')
    const before = totalsBeforeChange(undo(empty), 'basis', activeRules)!
    const after = totalsBeforeChange(undo(withContract), 'basis', activeRules)!
    expect(after.netMonthlyTotalReal).toBeGreaterThan(before.netMonthlyTotalReal)
  })

  it('has nothing to compare with when the total was open, no plan existed, or no contract changed', () => {
    const open = startedPlan()
    open.baseline.assumptions.statutoryPension.pensionEntryMethod = { kind: 'skipped' }
    open.baseline.assumptions.inputStatus = { 'statutoryPension.currentEntgeltpunkte': 'unknown' }
    expect(totalsBeforeChange(undo(open), 'basis', activeRules)).toBeNull()
    expect(totalsBeforeChange(undo(structuredClone(defaultWorkspace)), 'basis', activeRules)).toBeNull()
    expect(totalsBeforeChange(undo(startedPlan(), { contract: undefined }), 'basis', activeRules)).toBeNull()
  })
})

describe('undoNoticeText', () => {
  it.each([['added', 'hinzugefügt'], ['updated', 'geändert'], ['removed', 'entfernt']] as const)(
    'names the contract that was %s', (kind, verb) => {
      expect(undoNoticeText(undo(defaultWorkspace, { contract: { ...contract, kind } }))).toBe(`„Mein Depot“ ${verb}`)
    })

  it('keeps the plain label for every other change', () => {
    expect(undoNoticeText(undo(defaultWorkspace, { contract: undefined, label: 'Alternative übernommen' })))
      .toBe('Alternative übernommen')
  })
})
