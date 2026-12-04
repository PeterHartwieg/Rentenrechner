// @vitest-environment jsdom
//
// QA-02 / QA-04 (#506): every "Weiß ich nicht" in the quick estimate leads
// somewhere. An unknown age continues with an open result, an unknown
// Rentenbeginn uses the stated default, and an unknown pension figure is the
// "Später ergänzen" deferral. Nothing is invented and every assumption is
// shown before the visitor continues.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { InventoryWizard, type InventoryWizardProps } from './InventoryWizard'
import { ASSUMED_RETIREMENT_AGE, createFreshOnboardingScenario } from './onboardingDraft'
import type { Scenario } from '../../domain/workspace'
import { selectResultReadiness } from '../../app/resultReadiness'
import { defaultWorkspace } from '../../storage'

afterEach(cleanup)

function setup(overrides: Partial<Omit<InventoryWizardProps, 'onComplete' | 'onDismiss'>> = {}) {
  const props = { scenario: createFreshOnboardingScenario(), mode: 'onboarding' as const, onComplete: vi.fn(), onDismiss: vi.fn(), ...overrides }
  render(<InventoryWizard {...props} />)
  return props
}
function change(label: string, value: string) { fireEvent.change(screen.getByLabelText(label), { target: { value } }) }
function unknown(label: string) { fireEvent.click(screen.getByLabelText(`${label}: Weiß ich nicht`)) }
function next() { fireEvent.click(screen.getByRole('button', { name: 'Weiter' })) }
function complete() { fireEvent.click(screen.getByRole('button', { name: 'Meinen Plan ansehen' })) }
function openDisclosure(title: string) {
  const details = screen.getByText(title).closest('details')!
  details.open = true
  fireEvent(details, new Event('toggle'))
}
function blockingCodes(scenario: Scenario): string[] {
  return selectResultReadiness({ ...defaultWorkspace, mode: 'combine', baseline: scenario }, null)
    .blocking.map((reason) => reason.code)
}
function toPensionStep() {
  change('Dein Alter', '45')
  change('Jahreseinkommen brutto (€)', '50000')
  next()
  expect(screen.getByText('2 von 2 · Deine Rente')).toBeDefined()
}

describe('QA-02: "Weiß ich nicht" on step 1', () => {
  it('continues with an unknown age and keeps the result open', () => {
    const props = setup()
    change('Jahreseinkommen brutto (€)', '50000')
    unknown('Dein Alter')
    expect(screen.getByTestId('onboarding-age-unknown-hint').textContent).toContain('Noch offen')
    next()
    expect(screen.queryByText('Bitte gib dein Alter an.')).not.toBeInTheDocument()
    expect(screen.getByText('2 von 2 · Deine Rente')).toBeDefined()
    fireEvent.click(screen.getByLabelText('Später ergänzen'))
    complete()
    const result = props.onComplete.mock.calls[0][0] as Scenario
    expect(result.assumptions.inputStatus?.['profile.age']).toBe('unknown')
    expect(blockingCodes(result)).toContain('age-unknown')
  })

  it('an unknown age cannot feed the rough career estimate', () => {
    const props = setup()
    change('Jahreseinkommen brutto (€)', '50000')
    unknown('Dein Alter')
    next()
    fireEvent.click(screen.getByLabelText('Ohne Unterlagen grob schätzen'))
    change('Mit welchem Alter hast du angefangen zu arbeiten?', '22')
    expect(screen.getByText('Für die Schätzung brauchen wir dein Alter.')).toBeDefined()
    expect(screen.queryByRole('region', { name: 'Deine Rentenangabe' })).not.toBeInTheDocument()
    complete()
    const result = props.onComplete.mock.calls[0][0] as Scenario
    expect(result.assumptions.inputStatus?.['statutoryPension.currentEntgeltpunkte']).toBe('unknown')
  })

  it('an unknown Rentenbeginn uses the stated default and shows it before continuing', () => {
    const props = setup()
    change('Dein Alter', '45')
    change('Jahreseinkommen brutto (€)', '50000')
    const hint = screen.getByTestId('onboarding-retirement-age-assumed')
    expect(hint.textContent).toContain(`${ASSUMED_RETIREMENT_AGE} Jahren`)
    openDisclosure('Rentenalter & weitere Angaben')
    unknown('Rentenbeginn mit')
    expect(screen.getByTestId('onboarding-retirement-age-assumed').textContent).toContain(`${ASSUMED_RETIREMENT_AGE} Jahren`)
    next()
    expect(screen.queryByText('Bitte gib an, mit welchem Alter du in Rente gehen möchtest.')).not.toBeInTheDocument()
    expect(screen.getByText('2 von 2 · Deine Rente')).toBeDefined()
    fireEvent.click(screen.getByLabelText('Später ergänzen'))
    complete()
    const result = props.onComplete.mock.calls[0][0] as Scenario
    expect(result.profile.retirementAge).toBe(ASSUMED_RETIREMENT_AGE)
    expect(result.assumptions.inputStatus?.['profile.retirementAge']).toBe('assumed')
    expect(blockingCodes(result)).not.toContain('retirement-age-unknown')
  })

  it('an entered Rentenbeginn hides the assumption line', () => {
    setup()
    openDisclosure('Rentenalter & weitere Angaben')
    change('Rentenbeginn mit', '63')
    expect(screen.queryByTestId('onboarding-retirement-age-assumed')).not.toBeInTheDocument()
  })
})

describe('QA-04: "Weiß ich nicht" on step 2 defers the pension', () => {
  function expectDeferred(props: ReturnType<typeof setup>) {
    expect(screen.getByTestId('onboarding-pension-deferred').textContent).toContain('Noch offen')
    complete()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(props.onComplete).toHaveBeenCalledOnce()
    const result = props.onComplete.mock.calls[0][0] as Scenario
    expect(result.assumptions.statutoryPension.pensionEntryMethod).toEqual({ kind: 'skipped' })
    expect(blockingCodes(result)).toContain('pension-entry-skipped')
  }

  it('unknown work start', () => {
    const props = setup()
    toPensionStep()
    fireEvent.click(screen.getByLabelText('Ohne Unterlagen grob schätzen'))
    unknown('Mit welchem Alter hast du angefangen zu arbeiten?')
    expectDeferred(props)
  })

  it('unknown statement amount', () => {
    const props = setup()
    toPensionStep()
    fireEvent.click(screen.getByLabelText('Renteninformation liegt vor'))
    unknown('Monatsrente aus deiner Renteninformation (€ brutto)')
    expectDeferred(props)
  })

  it('unknown contribution years', () => {
    const props = setup()
    toPensionStep()
    fireEvent.click(screen.getByLabelText('Ohne Unterlagen grob schätzen'))
    openDisclosure('Ich kenne meine Beitragsjahre')
    fireEvent.click(screen.getByRole('button', { name: 'Beitragsjahre direkt eingeben' }))
    unknown('Bisherige Beitragsjahre')
    expectDeferred(props)
  })

  it('unknown pension points', () => {
    const props = setup()
    toPensionStep()
    fireEvent.click(screen.getByLabelText('Ohne Unterlagen grob schätzen'))
    openDisclosure('Entgeltpunkte direkt eingeben')
    fireEvent.click(screen.getByRole('button', { name: 'Entgeltpunkte verwenden' }))
    unknown('Bisherige Entgeltpunkte')
    expectDeferred(props)
  })

  it.each([['Beamtenversorgung', 'beamtenpension'], ['Versorgungswerk', 'versorgungswerk']])('unknown %s amount', (_label, system) => {
    const props = setup()
    toPensionStep()
    openDisclosure('Andere Altersversorgung')
    fireEvent.change(screen.getByLabelText('Deine Altersversorgung'), { target: { value: system } })
    unknown('Voraussichtliche Monatsversorgung (€ brutto)')
    expectDeferred(props)
  })

  it('an empty, un-declined field still asks for the number', () => {
    const props = setup()
    toPensionStep()
    fireEvent.click(screen.getByLabelText('Renteninformation liegt vor'))
    complete()
    expect(screen.getByRole('alert')).toBeDefined()
    expect(props.onComplete).not.toHaveBeenCalled()
  })
})

describe('QA-08: Rentenbeginn before the earliest statutory pension', () => {
  it('says on step 1 that work stops but the statutory pension starts at 63 at the earliest', () => {
    setup()
    change('Dein Alter', '45')
    openDisclosure('Rentenalter & weitere Angaben')
    change('Rentenbeginn mit', '61')
    const hint = screen.getByTestId('onboarding-retirement-before-grv').textContent?.replace(/\s+/g, ' ')
    // Review Sol-r3-1: both routes, each with its own condition, and the start left open.
    // Review Sol-r4-1: the 35 years are tied to the named langjährig route,
    // never stated as a condition for every statutory pension.
    expect(hint).toContain('Die Altersrente für langjährig Versicherte beginnt frühestens mit 63, wenn du 35 Jahre Wartezeit hast (oder ab dem späteren Alter, in dem du sie erreichst).')
    expect(hint).not.toMatch(/gesetzliche Rente beginnt[^.]*nur mit 35/)
    expect(hint).toContain('Die Regelaltersrente gibt es ab der Regelaltersgrenze, wenn die allgemeine Wartezeit erfüllt ist.')
    expect(hint).toContain('Welcher Beginn für dich gilt, lässt sich aus deinen Angaben nicht bestimmen.')
    expect(hint).toContain('mit 61 auf zu arbeiten')
    change('Rentenbeginn mit', '63')
    expect(screen.queryByTestId('onboarding-retirement-before-grv')).toBeNull()
  })
})
