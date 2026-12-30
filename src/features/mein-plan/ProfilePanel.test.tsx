// @vitest-environment jsdom
//
// The pension source switch: it always shows what the plan rests on, and going
// to a Renteninformation and back gives the visitor's own answers back.

import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { Scenario } from '../../domain/workspace'
import type { PensionEntryMethod } from '../../domain/inputStatus'
import { editScenario } from '../../app/quickPlan'
import { validateWorkspace } from '../../utils/scenarioSchema'
import { defaultWorkspace } from '../../storage'
import { setDraftFieldValue, type PensionDraft } from '../inventory/onboardingDraft'
import { ProfilePanel, type EditDrafts } from './ProfilePanel'

afterEach(cleanup)

type PensionEdit = (pension: PensionDraft) => PensionDraft
function edited(scenario: Scenario, edit: PensionEdit): Scenario {
  const next = editScenario(scenario, (profile, pension) => [profile, edit(pension)])
  if ('error' in next) throw new Error(next.error)
  return next.scenario
}
const career = (start: number, pauses = 0): PensionEdit => (pension) => ({
  ...setDraftFieldValue(setDraftFieldValue(pension, 'careerStartAge', start), 'pauseYears', pauses), method: 'career' })
const document_ = (amount: number): PensionEdit => (pension) => ({
  ...setDraftFieldValue(pension, 'monthlyGrossEUR', amount, 'document'), method: 'document' })

function planWith(edit: PensionEdit): Scenario {
  const base = structuredClone(defaultWorkspace.baseline)
  Object.assign(base.profile, { age: 45, grossSalaryYear: 60_000 })
  return edited(base, edit)
}

/** The panel on a live plan; `save` stands for the complete form. */
function setup(initial: Scenario) {
  const plan = { current: initial, save: (edit: PensionEdit) => { void edit } }
  function Host() {
    const [scenario, setScenario] = useState(initial)
    // Through JSON and validation, like a reload.
    const store = (next: Scenario) => {
      const loaded = validateWorkspace(JSON.parse(JSON.stringify({ ...defaultWorkspace, mode: 'combine', baseline: next })))!
      plan.current = loaded.baseline
      setScenario(loaded.baseline)
    }
    plan.save = (edit) => store(edited(plan.current, edit))
    const onEdit: EditDrafts = (edit) => {
      const next = editScenario(plan.current, edit)
      if ('error' in next) return next.error
      store(next.scenario)
      return null
    }
    return <ProfilePanel scenario={scenario} target={null} onSetTarget={() => {}} onEdit={onEdit} onOpenMore={() => {}} />
  }
  render(<Host />)
  return plan
}

const segment = (name: string) => screen.getByRole('button', { name })
const amount = () => screen.getByRole('spinbutton', { name: /^Monatsrente brutto/ })
const start = () => screen.getByRole('spinbutton', { name: 'Berufsstart mit' })
function typeAmount(value: string) {
  fireEvent.click(segment('Renteninformation'))
  fireEvent.change(amount(), { target: { value } })
  fireEvent.blur(amount())
}

describe('going to a Renteninformation and back', () => {
  it.each<[string, PensionEdit, PensionEntryMethod]>([
    ['career start and pauses', career(26, 3), { kind: 'career', careerStartAge: 26, pauseYears: 3 }],
    ['contribution years', (p) => ({ ...setDraftFieldValue(p, 'contributionYears', 17), method: 'years' }), { kind: 'years', contributionYears: 17 }],
    ['direct points', (p) => ({ ...setDraftFieldValue(p, 'entgeltpunkte', 21.5), method: 'points' }), { kind: 'points', entgeltpunkte: 21.5 }],
  ])('restores %s', (_label, edit, method) => {
    const plan = setup(planWith(edit))
    const before = plan.current.assumptions
    expect(before.statutoryPension.pensionEntryMethod).toEqual(method)
    typeAmount('1.100')
    expect(plan.current.assumptions.statutoryPension).toMatchObject({
      manualMonthlyGross: 1100, pensionEntryMethod: { kind: 'document', monthlyGrossEUR: 1100, estimate: method } })
    // A second amount replaces the first one, not the estimate.
    typeAmount('1.300')
    fireEvent.click(segment('Geschätzt'))
    const after = plan.current.assumptions
    expect(after.statutoryPension.pensionEntryMethod).toEqual(method)
    expect(after.statutoryPension.manualMonthlyGross).toBeNull()
    expect(after.statutoryPension.currentEntgeltpunkte).toBeCloseTo(before.statutoryPension.currentEntgeltpunkte, 9)
    expect(after.inputStatus?.['statutoryPension.currentEntgeltpunkte']).toBe(before.inputStatus?.['statutoryPension.currentEntgeltpunkte'])

    fireEvent.click(segment('Renteninformation'))
    expect(amount()).toHaveValue('1300')
    expect(plan.current.assumptions.statutoryPension.manualMonthlyGross).toBe(1300)
  })
})

describe('the pressed source after the complete form saved another one', () => {
  it('shows the amount the form saved, although the estimate was clicked before', () => {
    const plan = setup(planWith(career(26)))
    fireEvent.click(segment('Renteninformation'))
    fireEvent.click(segment('Geschätzt'))
    act(() => plan.save(document_(1100)))
    expect(segment('Renteninformation')).toHaveAttribute('aria-pressed', 'true')
    expect(amount()).toHaveValue('1100')
  })

  it('shows the estimate the form saved, although the amount was opened before', () => {
    const plan = setup(planWith(career(26)))
    fireEvent.click(segment('Renteninformation'))
    expect(amount()).toHaveValue('')
    act(() => plan.save(career(24)))
    expect(segment('Geschätzt')).toHaveAttribute('aria-pressed', 'true')
    expect(start()).toHaveValue('24')
  })

  it('offers the last amount the plan held, not an older one', () => {
    const plan = setup(planWith(document_(1100)))
    fireEvent.click(segment('Geschätzt'))
    act(() => plan.save(document_(1300)))
    act(() => plan.save(career(24)))
    fireEvent.click(segment('Renteninformation'))
    expect(plan.current.assumptions.statutoryPension.manualMonthlyGross).toBe(1300)
  })

  it.each(['versorgungswerk', 'beamtenpension'] as const)('never offers an amount from another pension system: %s', (system) => {
    const plan = setup(planWith((pension) => ({
      ...setDraftFieldValue(pension, 'monthlyGrossEUR', 2300), system, method: 'projected-gross' })))
    expect(amount()).toHaveValue('2300')
    act(() => plan.save((pension) => ({ ...career(26)(pension), system: 'grv' })))
    const estimated = plan.current.assumptions.statutoryPension
    fireEvent.click(segment('Renteninformation'))
    expect(amount()).toHaveValue('')
    // The estimate counts until a new amount is entered.
    expect(plan.current.assumptions.statutoryPension).toEqual(estimated)
    expect(estimated).toMatchObject({ manualMonthlyGross: null, pensionEntryMethod: { kind: 'career', careerStartAge: 26 } })
    typeAmount('1.100')
    expect(plan.current.assumptions.statutoryPension).toMatchObject({ manualMonthlyGross: 1100, pensionEntryMethod: { kind: 'document' } })
  })

  it('forgets a statutory amount once the plan has another pension system', () => {
    const plan = setup(planWith(document_(1100)))
    act(() => plan.save((pension) => ({
      ...setDraftFieldValue(pension, 'monthlyGrossEUR', 2300), system: 'versorgungswerk', method: 'projected-gross' })))
    act(() => plan.save((pension) => ({ ...career(26)(pension), system: 'grv' })))
    fireEvent.click(segment('Renteninformation'))
    expect(amount()).toHaveValue('')
  })

  it('brings an own projection back as one, not as a Renteninformation', () => {
    const plan = setup(planWith((pension) => ({ ...setDraftFieldValue(pension, 'monthlyGrossEUR', 1400), method: 'projected-gross' })))
    fireEvent.click(segment('Geschätzt'))
    fireEvent.click(segment('Renteninformation'))
    const { statutoryPension, inputStatus } = plan.current.assumptions
    expect(statutoryPension).toMatchObject({ manualMonthlyGross: 1400, pensionEntryMethod: { kind: 'projected-gross' } })
    expect(inputStatus?.['statutoryPension.manualMonthlyGross']).toBe('entered')
  })
})
