// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { InventoryWizard, type InventoryWizardProps } from './InventoryWizard'
import { createFreshOnboardingScenario } from './onboardingDraft'
import { hasStartedPlan } from '../../app/portfolioState'
import { defaultWorkspace } from '../../storage'

afterEach(cleanup)
function setup(overrides: Partial<Omit<InventoryWizardProps, 'onComplete' | 'onDismiss'>> = {}) {
  const props = { scenario: createFreshOnboardingScenario(), mode: 'onboarding' as const, onComplete: vi.fn(), onDismiss: vi.fn(), ...overrides }
  render(<InventoryWizard {...props} />)
  return props
}
function change(label: string, value: string) { fireEvent.change(screen.getByLabelText(label), { target: { value } }) }
function next() { fireEvent.click(screen.getByRole('button', { name: 'Weiter' })) }
function complete() { fireEvent.click(screen.getByRole('button', { name: 'Meinen Plan ansehen' })) }

describe('two-step onboarding', () => {
  it('commits age, income and a career estimate as a Scenario with provenance and no contracts', () => {
    const props = setup()
    expect(screen.getByText('1 von 2 · Über dich')).toBeDefined()
    change('Dein Alter', '40')
    change('Jahreseinkommen brutto (€)', '65000')
    next()
    expect(props.onComplete).not.toHaveBeenCalled()
    expect(screen.getByText('2 von 2 · Deine Rente')).toBeDefined()
    fireEvent.click(screen.getByLabelText('Ohne Unterlagen grob schätzen'))
    change('Mit welchem Alter hast du angefangen zu arbeiten?', '21')
    complete()
    const result = props.onComplete.mock.calls[0][0]
    expect(result.profile.age).toBe(40)
    expect(result.profile.grossSalaryYear).toBe(65000)
    expect(result.assumptions.statutoryPension.pensionEntryMethod).toEqual({ kind: 'career', careerStartAge: 21, pauseYears: 0 })
    expect(result.assumptions.inputStatus).toMatchObject({ 'profile.age': 'entered', 'profile.grossSalaryYear': 'entered', 'statutoryPension.currentEntgeltpunkte': 'assumed' })
    expect(result.assumptions.etf).toEqual([])
    expect(hasStartedPlan({ ...defaultWorkspace, baseline: result })).toBe(true)
  })

  it('requires fresh profile answers and a career start before completing onboarding', () => {
    const props = setup()
    expect(screen.getByPlaceholderText('z. B. 35')).toHaveValue('')
    expect(screen.getByPlaceholderText('z. B. 60000')).toHaveValue('')
    expect(screen.queryByText('Bitte eintragen.')).not.toBeInTheDocument()
    expect(document.querySelector('[aria-invalid="true"]')).toBeNull()
    next()
    expect(screen.getByRole('alert')).toHaveTextContent('Bitte eintragen.')
    expect(screen.getByRole('alert')).toHaveFocus()
    for (const label of ['Dein Alter', 'Jahreseinkommen brutto (€)']) {
      expect(within(screen.getByRole('group', { name: `Angabe: ${label}` })).getByText('Bitte eintragen.')).toBeVisible()
    }
    expect(screen.queryByTestId('onboarding-pension-step')).not.toBeInTheDocument()
    expect(props.onComplete).not.toHaveBeenCalled()
    change('Dein Alter', '35')
    change('Jahreseinkommen brutto (€)', '60000')
    next()
    expect(screen.getByPlaceholderText('z. B. 22')).toHaveValue('')
    expect(screen.queryByText('Bitte eintragen.')).not.toBeInTheDocument()
    expect(document.querySelector('[aria-invalid="true"]')).toBeNull()
    complete()
    expect(screen.getByRole('alert')).toHaveTextContent('Bitte eintragen.')
    expect(screen.getByRole('alert')).toHaveFocus()
    expect(props.onComplete).not.toHaveBeenCalled()
    change('Mit welchem Alter hast du angefangen zu arbeiten?', '22')
    complete()
    expect(props.onComplete).toHaveBeenCalledOnce()
  })

  it('reveals only a populated blurred field before submit, including an entered zero', () => {
    setup()
    const age = screen.getByLabelText('Dein Alter')
    const ageGroup = screen.getByRole('group', { name: 'Angabe: Dein Alter' })
    fireEvent.blur(age)
    expect(ageGroup).not.toHaveAttribute('aria-invalid')
    change('Dein Alter', '0')
    expect(ageGroup).not.toHaveAttribute('aria-invalid')
    fireEvent.blur(age)
    expect(ageGroup).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('group', { name: 'Angabe: Jahreseinkommen brutto (€)' })).not.toHaveAttribute('aria-invalid')
    expect(screen.queryByText('Bitte eintragen.')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    change('Dein Alter', '35')
    expect(ageGroup).not.toHaveAttribute('aria-invalid')
  })

  it('waits for a populated pension blur and keeps newly selected fields pristine', () => {
    setup()
    change('Dein Alter', '35')
    change('Jahreseinkommen brutto (€)', '60000')
    next()
    const label = 'Mit welchem Alter hast du angefangen zu arbeiten?'
    const career = screen.getByLabelText(label)
    const careerGroup = screen.getByRole('group', { name: `Angabe: ${label}` })
    fireEvent.blur(career)
    expect(careerGroup).not.toHaveAttribute('aria-invalid')
    change(label, '40')
    expect(careerGroup).not.toHaveAttribute('aria-invalid')
    fireEvent.blur(career)
    expect(careerGroup).toHaveAttribute('aria-invalid', 'true')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    fireEvent.click(screen.getByLabelText('Renteninformation liegt vor'))
    expect(document.querySelector('[aria-invalid="true"]')).toBeNull()
    expect(screen.queryByText('Bitte eintragen.')).not.toBeInTheDocument()
    complete()
    expect(screen.getByRole('alert')).toHaveFocus()
    expect(screen.getByRole('group', { name: 'Angabe: Monatsrente aus deiner Renteninformation (€ brutto)' })).toHaveAttribute('aria-invalid', 'true')
  })

  it('shows stored assumed values in edit mode', () => {
    const { scenario } = setup({ mode: 'edit' })
    expect(screen.getByLabelText('Dein Alter')).toHaveValue(String(scenario.profile.age))
    expect(screen.getByLabelText('Jahreseinkommen brutto (€)')).toHaveValue(String(scenario.profile.grossSalaryYear))
  })

  it('skipped pension keeps engine values and marks the pension inputs unknown', () => {
    const props = setup()
    change('Dein Alter', '35')
    change('Jahreseinkommen brutto (€)', '60000')
    next()
    fireEvent.click(screen.getByLabelText('Später ergänzen'))
    expect(screen.getByText(/Die Gesamtrente bleibt offen/)).toBeDefined()
    complete()
    const result = props.onComplete.mock.calls[0][0]
    expect(result.assumptions.statutoryPension.pensionEntryMethod).toEqual({ kind: 'skipped' })
    expect(result.assumptions.inputStatus).toMatchObject({ 'statutoryPension.currentEntgeltpunkte': 'unknown', 'statutoryPension.manualMonthlyGross': 'unknown' })
    expect(result.assumptions.statutoryPension.currentEntgeltpunkte).toBe(props.scenario.assumptions.statutoryPension.currentEntgeltpunkte)
  })

  it('saves an unknown PKV premium without replacing its engine value with zero', () => {
    const props = setup()
    change('Dein Alter', '35')
    change('Jahreseinkommen brutto (€)', '60000')
    change('Krankenversicherung', 'pkv')
    fireEvent.click(screen.getByLabelText('Private Krankenversicherung (€/Monat): Weiß ich nicht'))
    fireEvent.click(screen.getByLabelText('Private Pflegeversicherung (€/Monat): Weiß ich nicht'))
    expect(screen.getByText('Ohne Beitrag bleibt dein Netto-Ergebnis offen.')).toBeDefined()
    next()
    fireEvent.click(screen.getByLabelText('Später ergänzen'))
    complete()
    const result = props.onComplete.mock.calls[0][0]
    expect(result.profile.publicHealthInsurance).toBe(false)
    expect(result.profile.pkvMonthlyPremium).toBe(props.scenario.profile.pkvMonthlyPremium)
    expect(result.assumptions.inputStatus).toMatchObject({ 'profile.pkvMonthlyPremium': 'unknown', 'profile.pPVMonthlyPremium': 'unknown' })
  })

  it('lets a user who does not know their salary continue to the plan (#504)', () => {
    const props = setup()
    change('Dein Alter', '40')
    fireEvent.click(screen.getByLabelText('Jahreseinkommen brutto (€): Weiß ich nicht'))
    expect(screen.getByText(/du kannst trotzdem weitermachen/)).toBeDefined()
    next()
    expect(screen.queryByText('Bitte eintragen.')).not.toBeInTheDocument()
    expect(screen.getByText('2 von 2 · Deine Rente')).toBeDefined()
    // The default career estimate cannot run without a salary and says so.
    fireEvent.click(screen.getByLabelText('Ohne Unterlagen grob schätzen'))
    change('Mit welchem Alter hast du angefangen zu arbeiten?', '22')
    expect(screen.getByText('Für die Schätzung brauchen wir dein Jahreseinkommen brutto.')).toBeDefined()
    expect(screen.queryByRole('region', { name: 'Deine Rentenangabe' })).not.toBeInTheDocument()
    complete()
    expect(props.onComplete).toHaveBeenCalledOnce()
    const result = props.onComplete.mock.calls[0][0]
    // Missing, never zero: the engine value stays and the status keeps the
    // household total open (resultReadiness `salary-unknown`).
    expect(result.profile.grossSalaryYear).toBe(props.scenario.profile.grossSalaryYear)
    expect(result.assumptions.inputStatus).toMatchObject({
      'profile.grossSalaryYear': 'unknown',
      'statutoryPension.currentEntgeltpunkte': 'unknown',
    })
  })

  it('typing zero after unknown restores an entered value', () => {
    const props = setup()
    change('Dein Alter', '35')
    fireEvent.click(screen.getByLabelText('Jahreseinkommen brutto (€): Weiß ich nicht'))
    change('Jahreseinkommen brutto (€)', '0')
    next()
    fireEvent.click(screen.getByLabelText('Später ergänzen'))
    complete()
    expect(props.onComplete.mock.calls[0][0].assumptions.inputStatus['profile.grossSalaryYear']).toBe('entered')
    expect(props.onComplete.mock.calls[0][0].profile.grossSalaryYear).toBe(0)
  })

  it('preserves raw profile values on back and switches the self-employed income label', () => {
    setup()
    change('Dein Alter', '35')
    change('Deine Tätigkeit', 'self_employed')
    change('Gewinn vor Steuern pro Jahr (€)', '72000')
    next()
    expect(screen.getByLabelText('Deine Altersversorgung')).toBeDefined()
    fireEvent.click(screen.getByRole('button', { name: 'Zurück zu deinen Angaben' }))
    expect((screen.getByLabelText('Gewinn vor Steuern pro Jahr (€)') as HTMLInputElement).value).toBe('72000')
  })

  it('rejects blank age without confirming it as zero', () => {
    const props = setup()
    change('Dein Alter', '')
    next()
    expect(screen.getByRole('alert')).toBe(document.activeElement)
    expect(props.onComplete).not.toHaveBeenCalled()
    expect(screen.queryByText('2 von 2 · Deine Rente')).toBeNull()
    expect((screen.getByLabelText('Dein Alter') as HTMLInputElement).value).toBe('')
  })

  it('retains partner, tax and children pass-throughs when editing a profile', async () => {
    const scenario = createFreshOnboardingScenario()
    scenario.profile.childBirthYears = [2010, 2015]
    scenario.profile.taxClass = 3
    scenario.partner = { ...scenario.profile, grossSalaryYear: 20000 }
    const props = setup({ scenario, mode: 'edit' })
    fireEvent.click(screen.getByText('Rentenalter & weitere Angaben'))
    await waitFor(() => expect(screen.getByLabelText('Kirchensteuer')).toBeDefined())
    fireEvent.click(screen.getByLabelText('Kirchensteuer'))
    fireEvent.click(screen.getByRole('button', { name: 'Angaben übernehmen' }))
    const result = props.onComplete.mock.calls[0][0]
    expect(result.profile.childBirthYears).toEqual([2010, 2015])
    expect(result.profile.taxClass).toBe(3)
    expect(result.partner).toEqual(scenario.partner)
    expect(result.profile.churchTax).toBe(!scenario.profile.churchTax)
  })
})
