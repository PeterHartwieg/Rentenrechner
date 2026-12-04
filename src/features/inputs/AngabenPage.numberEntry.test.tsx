// @vitest-environment jsdom
/**
 * Review round 1 on the QA-03 / QA-07 fix (#506): number entry on
 * "Alle Eingaben" (`/eingaben`), typed character by character and saved with
 * the real "Speichern und weiter zu Verträgen" button.
 *
 *  - A valid prefix of a longer salary (`50.00` of `50.00,50`) must never be
 *    saved; a still-unreadable field keeps the user on the page.
 *  - Clearing the salary to 0 stores the same pension points as the wizard,
 *    however the 0 was typed.
 *  - A dot-decimal percentage (`2.950`) keeps its meaning.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { Scenario, Workspace } from '../../domain/workspace'
import {
  applyOnboardingToScenario,
  assumed,
  createFreshOnboardingScenario,
  entered,
  pensionDraftFromScenario,
  profileDraftFromScenario,
} from '../inventory/onboardingDraft'
import { defaultWorkspace, STORAGE_KEY_V2 } from '../../storage'
import { deepCloneScenario, getWorkspaceSnapshot } from '../../app/portfolioState'
import { runCombineSimulation } from '../../app/useCombineSimulation'
import { selectResultReadiness } from '../../app/resultReadiness'
import { de2026Rules } from '../../rules/de2026'
import { NUMBER_INPUT_FORMAT_MESSAGE } from '../../utils/parseNumberInput'
import { AngabenPage } from './AngabenPage'

/** The QA plan: age 45, salary 50 000, GKV, career started at 22, no contracts. */
function roughPlan(retirementAge?: number): Scenario {
  const fresh = createFreshOnboardingScenario(new Date('2026-12-03T00:00:00Z'))
  return applyOnboardingToScenario(
    fresh,
    {
      ...profileDraftFromScenario(fresh),
      age: entered(45),
      grossSalaryYear: entered(50_000),
      publicHealthInsurance: entered(true),
      ...(retirementAge === undefined ? {} : { retirementAge: entered(retirementAge) }),
    },
    {
      ...pensionDraftFromScenario(fresh),
      system: 'grv',
      method: 'career',
      careerStartAge: entered(22),
      pauseYears: assumed(0),
    },
  )
}

function workspaceOf(baseline: Scenario): Workspace {
  return { ...deepCloneScenario(defaultWorkspace), mode: 'combine', baseline, whatIfs: [] }
}

function basisNet(baseline: Scenario): number {
  return runCombineSimulation(workspaceOf(baseline), de2026Rules)
    .combinedByScenarioId['basis'].monthlyNetIncome
}

function mount(base: Scenario) {
  localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(workspaceOf(base)))
  const navigate = vi.fn()
  render(<AngabenPage navigate={navigate} />)
  return navigate
}

const field = (name: RegExp) => screen.getByRole('spinbutton', { name })
const SALARY = /^Bruttoeinkommen pro Jahr/

/** Type `text` one keystroke at a time, starting from the field's current text. */
function typeKeys(input: HTMLElement, text: string) {
  let value = ''
  input.focus()
  fireEvent.change(input, { target: { value } })
  for (const char of text) {
    value += char
    fireEvent.change(input, { target: { value } })
  }
}

/** Backspace through the current text, one character at a time. */
function backspaceAll(input: HTMLInputElement) {
  input.focus()
  let value = input.value
  while (value.length > 0) {
    value = value.slice(0, -1)
    fireEvent.change(input, { target: { value } })
  }
}

function save() {
  const button = screen.getByRole('button', { name: 'Speichern und weiter zu Verträgen' })
  // A real click blurs the focused field before the click lands.
  if (document.activeElement instanceof HTMLElement && document.activeElement !== button) {
    fireEvent.blur(document.activeElement)
  }
  fireEvent.click(button)
}

/** Wizard path ("Persönliche Angaben" → "Angaben übernehmen") with a new salary. */
function viaWizard(base: Scenario, salary: number): Scenario {
  return applyOnboardingToScenario(
    base,
    { ...profileDraftFromScenario(base), grossSalaryYear: entered(salary) },
    pensionDraftFromScenario(base),
  )
}

beforeEach(() => {
  localStorage.clear()
  window.history.pushState(null, '', '/eingaben')
})
afterEach(cleanup)

describe('Alle Eingaben: salary typed key by key (Sol-r1-1)', () => {
  it('never saves the €50 prefix of a malformed €50,000 entry and stays on the page', () => {
    const base = roughPlan()
    const netBefore = basisNet(base)
    const navigate = mount(base)
    const salary = field(SALARY)

    typeKeys(salary, '50.00,50')
    // Mid-typing, the valid prefix `50.00` is not written into the plan.
    expect(getWorkspaceSnapshot().baseline.profile.grossSalaryYear).toBe(50_000)
    expect(screen.getByText(NUMBER_INPUT_FORMAT_MESSAGE)).toBeVisible()

    save()
    expect(navigate).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(salary)
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY_V2)!) as Workspace
    expect(saved.baseline.profile.grossSalaryYear).toBe(50_000)
    expect(basisNet(getWorkspaceSnapshot().baseline)).toBeCloseTo(netBefore, 6)
  })

  it('saves the complete German amount once it is readable', () => {
    const navigate = mount(roughPlan())
    typeKeys(field(SALARY), '55.000,50')
    save()
    expect(navigate).toHaveBeenCalledOnce()
    expect(getWorkspaceSnapshot().baseline.profile.grossSalaryYear).toBe(55_000.5)
  })
})

describe('Alle Eingaben vs Persönliche Angaben: salary 0 (Sol-r1-2)', () => {
  it('stores the same pension points as the wizard when the salary is backspaced to 0', () => {
    const base = roughPlan()
    const wizard = viaWizard(base, 0)
    mount(base)
    const salary = field(SALARY) as HTMLInputElement
    backspaceAll(salary)
    typeKeys(salary, '0')
    save()
    const angaben = getWorkspaceSnapshot().baseline
    expect(angaben.profile.grossSalaryYear).toBe(0)
    expect(angaben.assumptions.statutoryPension).toEqual(wizard.assumptions.statutoryPension)
    expect(angaben.assumptions.inputStatus).toEqual(wizard.assumptions.inputStatus)
    expect(basisNet(angaben)).toBeCloseTo(basisNet(wizard), 6)
  })

  it('gives the same result when the field is replaced with 0 in one action', () => {
    const base = roughPlan()
    const wizard = viaWizard(base, 0)
    mount(base)
    const salary = field(SALARY)
    fireEvent.change(salary, { target: { value: '0' } })
    save()
    expect(getWorkspaceSnapshot().baseline.assumptions.statutoryPension)
      .toEqual(wizard.assumptions.statutoryPension)
  })

  it('a salary change still re-estimates the points (QA-07)', () => {
    const base = roughPlan()
    const wizard = viaWizard(base, 55_000)
    mount(base)
    typeKeys(field(SALARY), '55000')
    save()
    expect(getWorkspaceSnapshot().baseline.assumptions.statutoryPension)
      .toEqual(wizard.assumptions.statutoryPension)
  })
})

describe('Alle Eingaben: GKV-Zusatzbeitrag with a dot decimal (Sol-r1-3)', () => {
  it('saves 2.950 as 2.95 %, not as 2 950 clamped to 5 %', () => {
    const navigate = mount(roughPlan())
    typeKeys(field(/^GKV-Zusatzbeitrag/), '2.950')
    save()
    expect(navigate).toHaveBeenCalledOnce()
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY_V2)!) as Workspace
    expect(saved.baseline.profile.healthAdditionalContributionPct).toBe(2.95)
  })
})

describe('Alle Eingaben: save guard on untouched values (Sol-r2-1)', () => {
  it('saves a salary edit on a plan whose wizard-accepted retirement age is below the minimum of this editor', () => {
    const base = roughPlan(54)
    expect(base.profile.retirementAge).toBe(54)
    const navigate = mount(base)
    typeKeys(field(SALARY), '55000')
    save()
    expect(navigate).toHaveBeenCalledOnce()
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY_V2)!) as Workspace
    expect(saved.baseline.profile.grossSalaryYear).toBe(55_000)
    expect(saved.baseline.profile.retirementAge).toBe(54)
  })
})

describe('Explicit zero salary: no estimate, same outcome in both editors (Sol-r2-2)', () => {
  function freshYearsPlan(salary: number): Scenario {
    const fresh = createFreshOnboardingScenario(new Date('2026-12-03T00:00:00Z'))
    return applyOnboardingToScenario(
      fresh,
      {
        ...profileDraftFromScenario(fresh),
        age: entered(45),
        grossSalaryYear: entered(salary),
        publicHealthInsurance: entered(true),
      },
      {
        ...pensionDraftFromScenario(fresh),
        system: 'grv',
        method: 'years',
        contributionYears: entered(23),
      },
    )
  }
  const readiness = (s: Scenario) => {
    const ws = workspaceOf(s)
    return selectResultReadiness(ws, runCombineSimulation(ws, de2026Rules))
  }

  it('a fresh Beitragsjahre estimate at 0 € marks the points missing and holds back the total', () => {
    const plan = freshYearsPlan(0)
    expect(plan.assumptions.inputStatus?.['statutoryPension.currentEntgeltpunkte']).toBe('unknown')
    expect(readiness(plan).canShowHouseholdTotal).toBe(false)
    // With a salary the same answers give a shown estimate.
    const paid = freshYearsPlan(50_000)
    expect(paid.assumptions.inputStatus?.['statutoryPension.currentEntgeltpunkte']).toBe('assumed')
    expect(readiness(paid).canShowHouseholdTotal).toBe(true)
  })

  it('Alle Eingaben gives the same outcome as the wizard for 0 € and recovers it when a salary returns', () => {
    const base = roughPlan()
    mount(base)
    const salary = field(SALARY)
    typeKeys(salary, '0')
    save()
    const zero = getWorkspaceSnapshot().baseline
    const wizardZero = viaWizard(base, 0)
    expect(zero.assumptions.inputStatus).toEqual(wizardZero.assumptions.inputStatus)
    expect(zero.assumptions.statutoryPension).toEqual(wizardZero.assumptions.statutoryPension)
    expect(readiness(zero).canShowHouseholdTotal).toBe(false)
    cleanup()

    mount(zero)
    typeKeys(field(SALARY), '55000')
    save()
    const back = getWorkspaceSnapshot().baseline
    const wizardBack = viaWizard(zero, 55_000)
    expect(back.assumptions.inputStatus).toEqual(wizardBack.assumptions.inputStatus)
    expect(back.assumptions.statutoryPension).toEqual(wizardBack.assumptions.statutoryPension)
    expect(readiness(back).canShowHouseholdTotal).toBe(true)
  })
})

describe('Restored salary with a failing career estimate (Sol-r3-1)', () => {
  it('keeps the points missing when the career start lies after the corrected age', () => {
    const fresh = createFreshOnboardingScenario(new Date('2026-12-03T00:00:00Z'))
    const base = applyOnboardingToScenario(
      fresh,
      {
        ...profileDraftFromScenario(fresh),
        age: entered(27),
        grossSalaryYear: entered(0),
        publicHealthInsurance: entered(true),
      },
      {
        ...pensionDraftFromScenario(fresh),
        system: 'grv',
        method: 'career',
        careerStartAge: entered(27),
        pauseYears: assumed(0),
      },
    )
    const placeholder = base.assumptions.statutoryPension.currentEntgeltpunkte
    expect(base.assumptions.inputStatus?.['statutoryPension.currentEntgeltpunkte']).toBe('unknown')

    const navigate = mount(base)
    typeKeys(field(/^Alter/), '26')
    fireEvent.blur(field(/^Alter/))
    typeKeys(field(SALARY), '50000')
    save()
    expect(navigate).toHaveBeenCalledOnce()

    const saved = getWorkspaceSnapshot().baseline
    expect(saved.profile.age).toBe(26)
    expect(saved.profile.grossSalaryYear).toBe(50_000)
    // The estimator cannot run (career start 27 > age 26): no points are
    // derived, the placeholder stays untouched and reads as missing.
    expect(saved.assumptions.statutoryPension.currentEntgeltpunkte).toBe(placeholder)
    expect(saved.assumptions.inputStatus?.['statutoryPension.currentEntgeltpunkte']).toBe('unknown')
    const ws = workspaceOf(saved)
    expect(selectResultReadiness(ws, runCombineSimulation(ws, de2026Rules)).canShowHouseholdTotal).toBe(false)
  })
})
