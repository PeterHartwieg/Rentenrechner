import { describe, expect, it } from 'vitest'
import { de2026Rules as rules } from '../rules/de2026'
import { defaultWorkspace } from '../storage'
import type { Workspace } from '../domain/workspace'
import { PRODUCT_REGISTRY } from '../engine/productRegistry'
import { validateWorkspace } from '../utils/scenarioSchema'
import { selectResultReadiness, listWorkspaceInstances } from './resultReadiness'
import { runCombineSimulation } from './useCombineSimulation'
import { selectPlanSummary } from './planSummary'
import { INVENTORY_PRODUCT_REGISTRY } from '../features/inventory/inventoryProductRegistry'
import { editScenario, quickContract, quickStartScenario } from './quickPlan'
import { assumedContribution } from './assumedDefaults'
import { contributionFieldId, newDraftFromWorkspace } from '../features/inventory/contractDraft'
import { validateQuickStart } from './quickStart'
import { setDraftFieldValue } from '../features/inventory/onboardingDraft'

const base = () => structuredClone(defaultWorkspace.baseline)

function start(age: number, grossSalaryYear: number, baseline = base()): Workspace {
  const next = quickStartScenario(baseline, { age, grossSalaryYear })
  if ('error' in next) throw new Error(next.error)
  return { ...structuredClone(defaultWorkspace), mode: 'combine', baseline: next.scenario }
}

describe('quickStartScenario', () => {
  it('gives a complete result from age and income, with every other answer marked as assumed', () => {
    const workspace = start(35, 60_000)
    expect(validateWorkspace(JSON.parse(JSON.stringify(workspace)))).not.toBeNull()
    const { inputStatus, statutoryPension } = workspace.baseline.assumptions
    expect(inputStatus).toMatchObject({ 'profile.age': 'entered', 'profile.grossSalaryYear': 'entered' })
    expect(Object.entries(inputStatus ?? {}).filter(([, status]) => status === 'entered').map(([key]) => key).sort())
      .toEqual(['profile.age', 'profile.grossSalaryYear'])
    expect(statutoryPension.pensionEntryMethod).toMatchObject({ kind: 'career', careerStartAge: 20, pauseYears: 0 })
    const summary = selectPlanSummary(workspace, runCombineSimulation(workspace, rules), 'basis', { rules })
    expect(summary.readiness.canShowHouseholdTotal).toBe(true)
    expect(summary.netMonthlyTotalReal).toBeGreaterThan(0)
  })

  it.each([18, 80])('works at the edge of the age range: %s', (age) => {
    const { profile } = start(age, 40_000).baseline
    expect(profile.age).toBe(age)
    expect(profile.retirementAge).toBeGreaterThan(age)
  })

  it('keeps a pension amount given earlier', () => {
    const baseline = base()
    Object.assign(baseline.assumptions.statutoryPension, { manualMonthlyGross: 1500, pensionEntryMethod: { kind: 'document', monthlyGrossEUR: 1500 } })
    baseline.assumptions.inputStatus = { ...baseline.assumptions.inputStatus, 'statutoryPension.manualMonthlyGross': 'document' }
    expect(start(40, 60_000, baseline).baseline.assumptions.statutoryPension.manualMonthlyGross).toBe(1500)
  })
})

describe('editScenario', () => {
  it('returns the message instead of an invalid plan', () => {
    const { baseline } = start(40, 60_000)
    const next = editScenario(baseline, (profile, pension) => [setDraftFieldValue(profile, 'retirementAge', 35), pension])
    expect(next).toHaveProperty('error')
    expect(next).not.toHaveProperty('scenario')
  })
})

describe('quickContract', () => {
  it.each(PRODUCT_REGISTRY.map(({ metadata }) => metadata.id))('adds a valid %s that keeps the total complete and marks its amount as assumed', (productId) => {
    const workspace = start(35, 60_000)
    const instance = quickContract(productId, workspace)
    const key = INVENTORY_PRODUCT_REGISTRY[productId].wsKey
    const next = structuredClone(workspace)
    ;(next.baseline.assumptions[key] as unknown[]).push(instance)
    expect(validateWorkspace(JSON.parse(JSON.stringify(next)))).not.toBeNull()
    expect(listWorkspaceInstances(next.baseline.assumptions)).toHaveLength(1)
    const contributionId = contributionFieldId(productId)
    expect(instance).toHaveProperty(contributionId, assumedContribution(productId, workspace, newDraftFromWorkspace(productId, workspace)))
    expect(instance.inputStatus?.[contributionId]).toBe('assumed')
    // A new contract has no past: a balance of 0, so no tax history is asked for.
    expect(instance).toMatchObject({ currentValueEUR: 0 })
    expect(Object.values(instance.inputStatus ?? {})).not.toContain('entered')
    expect(selectResultReadiness(next, runCombineSimulation(next, rules)).blocking).toEqual([])
  })
})

describe('validateQuickStart', () => {
  it.each([
    [{ age: null, grossSalaryYear: null }, ['age', 'grossSalaryYear']],
    [{ age: 17, grossSalaryYear: 1 }, ['age']],
    [{ age: 81, grossSalaryYear: 1 }, ['age']],
    [{ age: 35, grossSalaryYear: 0 }, ['grossSalaryYear']],
    [{ age: 35, grossSalaryYear: 1_000_001 }, ['grossSalaryYear']],
    [{ age: 35, grossSalaryYear: 60_000 }, []],
  ])('%o asks again for %o', (answers, fields) => {
    expect(Object.keys(validateQuickStart(answers))).toEqual(fields)
  })
})
