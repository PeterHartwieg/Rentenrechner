// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { VergleichPage } from './VergleichPage'
import { defaultAssumptions, defaultProfile } from '../../data/defaultScenario'
import type { ProductId, ScenarioAssumptions } from '../../domain'
import { buildAllProductsSimulation } from '../../app/buildAllProductsSimulation'
import { deriveTaxModes } from '../../app/simulationSelectors'
import { de2026Rules } from '../../rules/de2026'
import { formatCurrency } from '../../utils/format'
import { realDeflator } from '../../app/planSummary'

afterEach(cleanup)

function renderResult(assumptions: ScenarioAssumptions) {
  const simulation = buildAllProductsSimulation(defaultProfile, assumptions)
  const result = {
    simulation, monteCarloResult: null, effectiveScenarioId: 'basis',
    selectedScenario: assumptions.returnScenarios.find((scenario) => scenario.id === 'basis'),
    taxModes: deriveTaxModes(defaultProfile, assumptions, de2026Rules),
  }
  render(<VergleichPage profile={defaultProfile} assumptions={assumptions}
    result={result} allProductsSimulation={simulation} selectedScenarioId="basis"
    onAssumptionsChange={() => {}} onSelectScenario={() => {}} />)
  return simulation
}

describe('comparison card duration and real figures', () => {
  const cases: [ProductId, Partial<ScenarioAssumptions>, string][] = [
    ['basisrente', {}, 'Lebenslang'],
    ['bav', { bav: { ...defaultAssumptions.bav, payoutMode: 'leibrente' } }, 'Lebenslang'],
    ['versicherung', { insurance: { ...defaultAssumptions.insurance, payoutMode: 'zeitrente', zeitrenteYears: 12 } }, `Bis Alter ${defaultProfile.retirementAge + 12} (12 Jahre)`],
    ['riester', { riester: { ...defaultAssumptions.riester, payoutMode: 'zeitrente', zeitrenteYears: 18 } }, `Bis Alter ${defaultProfile.retirementAge + 18} (18 Jahre)`],
    ['etf', { retirementEndAge: 94 }, 'Bis Alter 94'],
    ['bav', { bav: { ...defaultAssumptions.bav, payoutMode: 'kapitalverzehr' }, retirementEndAge: 92 }, 'Bis Alter 92'],
    ['altersvorsorgedepot', { altersvorsorgedepot: { ...defaultAssumptions.altersvorsorgedepot, payoutMode: 'certified_payout_plan', payoutPlanEndAge: 91 } }, 'Bis Alter 91'],
    ['altersvorsorgedepot', { altersvorsorgedepot: { ...defaultAssumptions.altersvorsorgedepot, payoutMode: 'lifelong_annuity' } }, 'Lebenslang'],
  ]

  it.each(cases)('%s displays its actual payout duration (%s)', (id, overrides, label) => {
    renderResult({ ...defaultAssumptions, ...overrides, visibleProducts: [id] })
    const card = within(screen.getByTestId(`vergleich-result-${id}`))
    expect(card.getByText(label)).toBeInTheDocument()
  })

  it('deflates the supplied nominal net while retaining fee and contribution assumptions', () => {
    const assumptions = { ...defaultAssumptions, inflationRate: 0.02, visibleProducts: ['etf' as const], equalInputAmountEUR: 257,
      etf: { ...defaultAssumptions.etf, annualAssetFee: 0.0037 } }
    const simulation = renderResult(assumptions)
    const product = simulation.products.find((product) => product.productId === 'etf' && product.scenarioId === 'basis')!
    const card = within(screen.getByTestId('vergleich-result-etf'))
    const deflator = realDeflator(assumptions.inflationRate, defaultProfile.retirementAge - defaultProfile.age)
    expect(card.getByText(formatCurrency(product.netMonthlyPayout * deflator).replaceAll('\u00a0', ' '))).toBeInTheDocument()
    fireEvent.click(card.getByText('Annahmen'))
    expect(card.getByText('Fondskosten 0,37 % p. a.')).toBeInTheDocument()
    expect(card.getByText(`${formatCurrency(simulation.bavFunding.monthlyNetCost, 2).replaceAll('\u00a0', ' ')} / Monat`)).toBeInTheDocument()
    expect(document.querySelector('.vergleich-result-note')).toHaveTextContent('In heutiger Kaufkraft.')
    const nominalButton = screen.getByRole('button', { name: 'Zum Rentenbeginn' })
    expect(nominalButton).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(nominalButton)
    expect(nominalButton).toHaveAttribute('aria-pressed', 'true')
    expect(card.getByText(formatCurrency(product.netMonthlyPayout).replaceAll('\u00a0', ' '))).toBeInTheDocument()
    expect(document.querySelector('.vergleich-result-note')).toHaveTextContent('Zum Rentenbeginn (nominal).')
  })
})
