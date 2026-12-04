// @vitest-environment jsdom
/**
 * QA-03 (#506): German number notation in the quick estimate.
 *
 * `50.000,50` used to reach the plan as EUR 50 (the browser dropped the comma
 * from `<input type="number">`), `45,5` as age 455. Every listed spelling must
 * now be read as the intended amount or stop the step with the German format
 * instruction — never reach the calculation as ~1/1000 of the typed value.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { InventoryWizard } from './InventoryWizard'
import { createFreshOnboardingScenario } from './onboardingDraft'
import { NUMBER_INPUT_FORMAT_MESSAGE } from '../../utils/parseNumberInput'

afterEach(cleanup)

const SALARY = 'Jahreseinkommen brutto (€)'

function setup() {
  const onComplete = vi.fn()
  render(<InventoryWizard scenario={createFreshOnboardingScenario()} mode="onboarding"
    onComplete={onComplete} onDismiss={vi.fn()} />)
  return onComplete
}
function type(label: string, value: string) {
  const input = screen.getByLabelText(label)
  fireEvent.change(input, { target: { value } })
  fireEvent.blur(input)
}
function next() { fireEvent.click(screen.getByRole('button', { name: 'Weiter' })) }
function finish() {
  fireEvent.click(screen.getByLabelText('Ohne Unterlagen grob schätzen'))
  type('Mit welchem Alter hast du angefangen zu arbeiten?', '22')
  fireEvent.click(screen.getByRole('button', { name: 'Meinen Plan ansehen' }))
}

describe('QA-03: German salary notation in the quick estimate', () => {
  it.each([
    ['50.000,50', 50_000.5],
    ['50.000', 50_000],
    ['50000,50', 50_000.5],
    ['50000.50', 50_000.5],
    ['50000', 50_000],
  ])('reads %s as %d EUR all the way into the committed plan', (typed, expected) => {
    const onComplete = setup()
    type('Dein Alter', '45')
    type(SALARY, typed)
    expect(screen.queryByText(NUMBER_INPUT_FORMAT_MESSAGE)).not.toBeInTheDocument()
    next()
    expect(screen.getByTestId('onboarding-pension-step')).toBeInTheDocument()
    finish()
    expect(onComplete).toHaveBeenCalledOnce()
    const salary = onComplete.mock.calls[0][0].profile.grossSalaryYear
    expect(salary).toBe(expected)
    // Never ~1/1000 of what was typed.
    expect(salary).toBeGreaterThanOrEqual(50_000)
  })

  it('stops with the German format instruction for unreadable notation', () => {
    const onComplete = setup()
    type('Dein Alter', '45')
    type(SALARY, '50,000,50')
    expect(screen.getByText(NUMBER_INPUT_FORMAT_MESSAGE)).toBeVisible()
    const input = screen.getByRole('spinbutton', { name: /^Jahreseinkommen brutto/ })
    expect(input).toHaveAttribute('aria-invalid', 'true')
    // The unreadable text stays visible instead of reverting silently.
    expect(input).toHaveValue('50,000,50')
    next()
    expect(screen.queryByTestId('onboarding-pension-step')).not.toBeInTheDocument()
    expect(onComplete).not.toHaveBeenCalled()
  })

  it('reads a decimal-comma age the same as a decimal-point age (whole years, #494)', () => {
    for (const typed of ['45,5', '45.5']) {
      const onComplete = setup()
      type('Dein Alter', typed)
      type(SALARY, '50000')
      expect(screen.queryByText(/Dein Alter.*zwischen|Wert wird auf/)).not.toBeInTheDocument()
      next()
      finish()
      expect(onComplete.mock.calls[0][0].profile.age).toBe(45)
      cleanup()
    }
  })

  it('reads a decimal-comma retirement age the same as a decimal-point one', () => {
    for (const typed of ['67,5', '67.5']) {
      const onComplete = setup()
      type('Dein Alter', '45')
      type(SALARY, '50000')
      const details = screen.getByText('Rentenalter & weitere Angaben').closest('details')!
      details.open = true
      fireEvent(details, new Event('toggle'))
      type('Rentenbeginn mit', typed)
      next()
      finish()
      expect(onComplete.mock.calls[0][0].profile.retirementAge).toBe(67)
      cleanup()
    }
  })
})
