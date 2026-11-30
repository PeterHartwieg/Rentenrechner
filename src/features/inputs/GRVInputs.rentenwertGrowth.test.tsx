// @vitest-environment jsdom
/**
 * #495: the stored Rentenwert-growth range is wider than the field so that
 * migrated legacy rates keep their exact real equivalent. A typed value must
 * still be clamped to the field's −5…10 % range.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { useState } from 'react'
import { GRVInputs } from './GRVInputs'
import { defaultAssumptions, defaultProfile } from '../../data/defaultScenario'
import { projectStatutoryPension } from '../../engine/grv'
import { de2026Rules } from '../../rules/de2026'
import type { ScenarioAssumptions } from '../../domain'

afterEach(cleanup)

function Harness({ onState, base }: { onState: (a: ScenarioAssumptions) => void; base: ScenarioAssumptions }) {
  const [assumptions, setAssumptions] = useState(base)
  onState(assumptions)
  return (
    <GRVInputs
      assumptions={assumptions}
      onAssumptionsChange={setAssumptions}
      statutoryPensionResult={projectStatutoryPension(defaultProfile, de2026Rules, assumptions.statutoryPension, 0, 2065)}
      retirementAge={defaultProfile.retirementAge}
    />
  )
}

function growthInput(container: HTMLElement): HTMLInputElement {
  const label = Array.from(container.querySelectorAll('label, .field'))
    .find((el) => el.textContent?.includes('Rentenwert-Wachstum über Inflation'))
  const input = label?.querySelector('input')
  if (!input) throw new Error('Rentenwert growth input not found')
  return input as HTMLInputElement
}

describe('GRVInputs — Rentenwert growth bounds', () => {
  it('clamps a typed 15 % to the 10 % field ceiling', () => {
    let last: ScenarioAssumptions = defaultAssumptions
    const { container } = render(<Harness base={defaultAssumptions} onState={(a) => { last = a }} />)
    const input = growthInput(container)
    fireEvent.change(input, { target: { value: '15' } })
    fireEvent.blur(input)
    expect(last.statutoryPension.rentenwertGrowthRate).toBe(0.1)
  })

  it('keeps an exact migrated rate outside the field range until the user edits it', () => {
    const migrated = {
      ...defaultAssumptions,
      statutoryPension: { ...defaultAssumptions.statutoryPension, rentenwertGrowthRate: 0.96 / 1.02 - 1 },
    }
    let last: ScenarioAssumptions = migrated
    render(<Harness base={migrated} onState={(a) => { last = a }} />)
    expect(last.statutoryPension.rentenwertGrowthRate).toBeCloseTo(0.96 / 1.02 - 1, 12)
  })
})
