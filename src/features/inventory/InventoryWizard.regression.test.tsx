// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { InventoryWizard, type InventoryWizardProps } from './InventoryWizard'
import { createFreshOnboardingScenario } from './onboardingDraft'

afterEach(cleanup)
function setup(overrides: Partial<Omit<InventoryWizardProps, 'onComplete' | 'onDismiss'>> = {}) {
  const props = { scenario: createFreshOnboardingScenario(), mode: 'edit' as const, section: 'pension' as const, onComplete: vi.fn(), onDismiss: vi.fn(), ...overrides }
  const view = render(<InventoryWizard {...props} />)
  return { ...props, ...view }
}
function change(label: string, value: string) { fireEvent.change(screen.getByLabelText(label), { target: { value } }) }
function save() { fireEvent.click(screen.getByRole('button', { name: 'Angaben übernehmen' })) }
async function disclose(title: string, fieldLabel: string) {
  fireEvent.click(screen.getByText(title))
  await waitFor(() => expect(screen.getByLabelText(fieldLabel)).toBeDefined())
}

describe('profile and pension editing', () => {
  it.each(['profile', 'pension'] as const)('opens the form for %s; dismiss leaves the scenario untouched', (section) => {
    const props = setup({ section })
    const before = JSON.stringify(props.scenario)
    // Both sections stay on screen; `section` only decides where focus starts.
    const region = screen.getByRole('region', { name: section === 'profile' ? 'Über dich' : 'Deine Rente' })
    expect(region).toContainElement(document.activeElement as HTMLElement)
    if (section === 'profile') change('Dein Alter', '42')
    else { fireEvent.click(screen.getByLabelText('Aus der Renteninformation')); change('Monatsrente aus deiner Renteninformation (€ brutto)', '2400') }
    fireEvent.click(screen.getByRole('button', { name: 'Zurück zum Ergebnis' }))
    expect(props.onDismiss).toHaveBeenCalledOnce()
    expect(props.onComplete).not.toHaveBeenCalled()
    expect(JSON.stringify(props.scenario)).toBe(before)
  })

  it('commits the document method and provides checked DRV help', async () => {
    const props = setup()
    fireEvent.click(screen.getByLabelText('Aus der Renteninformation'))
    change('Monatsrente aus deiner Renteninformation (€ brutto)', '2345')
    fireEvent.click(screen.getByText('Welche Zahl ist gemeint?'))
    await waitFor(() => expect(screen.getByText(/als zweiten Betrag/)).toBeDefined())
    save()
    const result = props.onComplete.mock.calls[0][0]
    expect(result.assumptions.statutoryPension.pensionEntryMethod).toEqual({ kind: 'document', monthlyGrossEUR: 2345 })
    expect(result.assumptions.inputStatus['statutoryPension.manualMonthlyGross']).toBe('document')
  })

  it('blocks negative career pauses, keeps the invalid value and focuses the summary', async () => {
    const props = setup()
    fireEvent.click(screen.getByLabelText('Grob schätzen'))
    await disclose('Pausen oder genaue Werte', 'Jahre ohne Arbeit (grob)')
    change('Jahre ohne Arbeit (grob)', '-3')
    save()
    expect(props.onComplete).not.toHaveBeenCalled()
    expect((screen.getByLabelText('Jahre ohne Arbeit (grob)') as HTMLInputElement).value).toBe('-3')
    expect(screen.getByRole('alert')).toBe(document.activeElement)
    expect(screen.getByText('Pausen können nicht negativ sein.')).toBeVisible()
    // The summary names the field and leads to it.
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: /^Jahre ohne Arbeit/ }))
    expect(screen.getByLabelText('Jahre ohne Arbeit (grob)')).toHaveFocus()
    change('Jahre ohne Arbeit (grob)', '1')
    save()
    expect(props.onComplete).toHaveBeenCalledOnce()
  })

  it('QA-13: an unknown work gap states the 0 years it uses and commits 0 pause years', async () => {
    const props = setup()
    fireEvent.click(screen.getByLabelText('Grob schätzen'))
    change('Berufsstart mit Alter', '22')
    await disclose('Pausen oder genaue Werte', 'Jahre ohne Arbeit (grob)')
    fireEvent.click(screen.getByLabelText('Jahre ohne Arbeit (grob): Weiß ich nicht'))
    expect(screen.getByText('Ohne Angaben rechnen wir mit 0 Jahren Pause.')).toBeDefined()
    save()
    expect(props.onComplete).toHaveBeenCalledOnce()
    expect(props.onComplete.mock.calls[0][0].assumptions.statutoryPension.pensionEntryMethod)
      .toEqual({ kind: 'career', careerStartAge: 22, pauseYears: 0 })
  })

  it('rejects a start after current age and negative direct years without clipping', async () => {
    const props = setup()
    fireEvent.click(screen.getByLabelText('Grob schätzen'))
    change('Berufsstart mit Alter', String(props.scenario.profile.age + 1))
    save()
    expect(props.onComplete).not.toHaveBeenCalled()
    change('Berufsstart mit Alter', '20')
    fireEvent.click(screen.getByText('Pausen oder genaue Werte'))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Beitragsjahre direkt eingeben' })).toBeDefined())
    fireEvent.click(screen.getByRole('button', { name: 'Beitragsjahre direkt eingeben' }))
    change('Bisherige Beitragsjahre', '-2')
    save()
    expect(props.onComplete).not.toHaveBeenCalled()
    expect((screen.getByLabelText('Bisherige Beitragsjahre') as HTMLInputElement).value).toBe('-2')
  })

  it('retains career and document raw values when switching methods', () => {
    setup()
    fireEvent.click(screen.getByLabelText('Grob schätzen'))
    change('Berufsstart mit Alter', '19')
    fireEvent.click(screen.getByLabelText('Aus der Renteninformation'))
    change('Monatsrente aus deiner Renteninformation (€ brutto)', '1900')
    fireEvent.click(screen.getByLabelText('Grob schätzen'))
    expect((screen.getByLabelText('Berufsstart mit Alter') as HTMLInputElement).value).toBe('19')
    fireEvent.click(screen.getByLabelText('Aus der Renteninformation'))
    expect((screen.getByLabelText('Monatsrente aus deiner Renteninformation (€ brutto)') as HTMLInputElement).value).toBe('1900')
  })

  it.each(['beamtenpension', 'versorgungswerk', 'none'] as const)('supports %s for an employee without forcing GRV', async (system) => {
    const props = setup()
    await disclose('Andere Altersversorgung', 'Deine Altersversorgung')
    change('Deine Altersversorgung', system)
    if (system !== 'none') change('Voraussichtliche Monatsversorgung (€ brutto)', '2700')
    if (system === 'versorgungswerk') {
      change('Eigener Beitrag zum Versorgungswerk (€/Monat)', '600')
      change('Arbeitgeberbeitrag zum Versorgungswerk (€/Monat)', '300')
    }
    save()
    const pension = props.onComplete.mock.calls[0][0].assumptions.statutoryPension
    expect(pension.pensionBaselineType).toBe(system)
    if (system === 'none') expect(pension.pensionEntryMethod).toBeUndefined()
    else expect(pension.pensionEntryMethod).toEqual({ kind: 'projected-gross', monthlyGrossEUR: 2700 })
    if (system === 'versorgungswerk') expect(pension).toMatchObject({ versorgungswerkMonthlyContribution: 600, versorgungswerkEmployerMonthly: 300 })
  })

  it('does not reseed an in-flight draft when the same scenario id rerenders', () => {
    const props = setup({ section: 'profile' })
    change('Dein Alter', '48')
    props.rerender(<InventoryWizard scenario={{ ...props.scenario }} mode="edit" section="profile" onComplete={props.onComplete} onDismiss={vi.fn()} />)
    expect((screen.getByLabelText('Dein Alter') as HTMLInputElement).value).toBe('48')
    save()
    expect(props.onComplete.mock.calls[0][0].profile.age).toBe(48)
  })
})
