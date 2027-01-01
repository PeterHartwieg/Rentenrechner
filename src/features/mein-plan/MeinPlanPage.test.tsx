// @vitest-environment jsdom
//
// The result page: figures, charts and controls on one page. What these pin:
//
//   - a blocked total is never shown as a number, on the figures, in the
//     sources, in the contract cards or in "Erweitert";
//   - all figures of the page share one money basis and add up;
//   - "Erweitert" costs nothing until it is opened;
//   - the page only reports edits; the host applies them.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ROUTES } from '../../app/useRoute'
import { MeinPlanPage, type MeinPlanPageProps } from './MeinPlanPage'
import { selectPlanOffers } from './planOffers'
import { selectPlanSummary } from '../../app/planSummary'
import type { ReadinessReason } from '../../app/resultReadiness'
import { formatCurrency, formatPercent } from '../../utils/format'
import { defaultWorkspace } from '../../storage'
import { addInstanceToWorkspace } from '../inventory/inventoryHelpers'
import { runCombineSimulation } from '../../app/useCombineSimulation'
import { de2026Rules } from '../../rules/de2026'
import type { Workspace } from '../../domain/workspace'
import * as sensitivitySelectors from './sensitivitySelectors'

beforeEach(() => {
  localStorage.clear()
  window.history.pushState(null, '', '/')
  HTMLElement.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const plain = (text: string) => text.replace(/\u00a0/g, ' ')
const money = (value: number) => plain(formatCurrency(value))
const euros = (text: string | null | undefined) => Number((text ?? '').replace(/[^\d]/g, ''))

/** A combine workspace with one active bAV and one active ETF, inflation 2 %. */
function buildWorkspace(patch: (workspace: Workspace) => void = () => {}): Workspace {
  let ws = structuredClone(defaultWorkspace)
  ws = { ...ws, mode: 'combine' }
  ws = addInstanceToWorkspace(ws, 'bav')
  ws = addInstanceToWorkspace(ws, 'etf')
  ws = structuredClone(ws)
  ws.baseline.assumptions.inflationRate = 0.02
  patch(ws)
  return ws
}

type SummaryPatch = Partial<MeinPlanPageProps['summary']>

function buildProps(workspace = buildWorkspace(), overrides: Partial<MeinPlanPageProps> = {}, summaryPatch: SummaryPatch = {}): MeinPlanPageProps {
  const bundle = runCombineSimulation(workspace, de2026Rules)
  const summary = selectPlanSummary(workspace, bundle, 'basis', { rules: de2026Rules })
  return {
    workspace, bundle, scenarioId: 'basis', rules: de2026Rules,
    summary: { ...summary, ...summaryPatch },
    navigate: vi.fn(), moneyBasis: 'real', onMoneyBasisChange: vi.fn(), planNotStarted: false,
    onQuickStart: vi.fn(), onEditDrafts: vi.fn(() => null), onSetTarget: vi.fn(),
    onAddContract: vi.fn(), onEstimateContracts: vi.fn(), onChangeContract: vi.fn(), onRemoveContract: vi.fn(),
    onEditProfile: vi.fn(), onEditPension: vi.fn(), onReviewOffer: vi.fn(),
    assumptionControls: <p>Annahmen-Felder</p>, recommendation: <p>Beitragsrat</p>, details: <p>Exporte</p>,
    ...overrides,
  }
}

const PENSION_REASON: ReadinessReason = {
  code: 'pension-entry-skipped', severity: 'blocking', label: 'Rentenangabe fehlt', target: { route: ROUTES.eingaben },
}
function blockedBy(...reasons: ReadinessReason[]): SummaryPatch {
  return { readiness: { status: 'incomplete', canShowHouseholdTotal: false, reasons, blocking: reasons, assumptions: [] } }
}

const total = () => screen.getByTestId('plan-total')
/** jsdom fires the `toggle` event of a <details> asynchronously. */
async function openAdvanced() {
  fireEvent.click(screen.getByText('Erweitert'))
  await screen.findByRole('heading', { name: 'Annahmen' })
}
const advanced = () => document.getElementById('erweitert') as HTMLDetailsElement

describe('MeinPlanPage: the result', () => {
  it('shows the net pension, the gap, the Vorsorge and the income chart without a click', () => {
    const props = buildProps()
    render(<MeinPlanPage {...props} />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Dein Ergebnis')
    expect(total()).toHaveTextContent(money(props.summary.netMonthlyTotalReal))
    expect(screen.getByTestId('plan-gap')).toHaveTextContent(/Wunschrente/)
    expect(screen.getByRole('heading', { name: 'So viel hast du im Monat' })).toBeVisible()
    expect(screen.getByRole('img', { name: (name) => plain(name).startsWith(
      `Einkommen nach Alter. Ab 67: ${money(props.summary.netMonthlyTotalReal)} netto im Monat`) })).toBeVisible()
    expect(advanced().open).toBe(false)
  })

  it('lists sources that add up to the total, and what the contracts add', () => {
    const props = buildProps()
    render(<MeinPlanPage {...props} />)
    const items = within(screen.getByRole('list', { name: 'Deine Rentenquellen' })).getAllByRole('listitem')
    const sources = items.filter((item) => !item.textContent!.startsWith('Fehlt zum Wunsch'))
    expect(sources).toHaveLength(3)
    const amounts = sources.map((item) => euros(item.querySelector('strong')!.textContent))
    // Each figure is rounded for display, so the sum may be off by a euro or two.
    expect(Math.abs(amounts.reduce((sum, amount) => sum + amount, 0) - euros(total().textContent))).toBeLessThanOrEqual(2)
    const contracts = euros(screen.getByTestId('plan-contracts-effect').querySelector('.plan-kpi__value')!.textContent)
    expect(Math.abs(amounts[1] + amounts[2] - contracts)).toBeLessThanOrEqual(2)
    expect(screen.getByTestId('plan-contracts-effect')).toHaveTextContent('aus 2 Verträgen')
  })

  // Shares of the total are not what the contracts add: a share carries part of
  // the private insurance cost, and a bAV can lower the statutory pension.
  it.each([
    { label: 'private health insurance', product: 'etf', patch: (ws: Workspace) => {
      Object.assign(ws.baseline.profile, { publicHealthInsurance: false, pkvMonthlyPremium: 600, pPVMonthlyPremium: 80 })
    } },
    { label: 'a bAV that lowers the statutory pension', product: 'bav', patch: (ws: Workspace) => {
      ws.baseline.assumptions.statutoryPension.includeGrvReduction = true
    } },
  ] as const)('says the same increase in "Vorsorge bringt" and in the notice: $label', ({ product, patch }) => {
    const bare = structuredClone(defaultWorkspace)
    bare.mode = 'combine'
    Object.assign(bare.baseline.profile, { age: 35, grossSalaryYear: 60_000 })
    bare.baseline.assumptions.inflationRate = 0.02
    patch(bare)
    const workspace = structuredClone(addInstanceToWorkspace(bare, product))
    const props = buildProps(workspace)
    const before = buildProps(bare).summary
    const instanceId = props.summary.rows.find((row) => row.instanceId)!.instanceId!
    const page = <MeinPlanPage {...props} notification={{ message: 'Hinzugefügt', contract: { kind: 'added', instanceId, totalsBefore: before } }} />
    const { rerender } = render(page)
    for (const real of [true, false]) {
      rerender(<MeinPlanPage {...page.props} moneyBasis={real ? 'real' : 'nominal'} />)
      const added = real ? Math.round(props.summary.netMonthlyTotalReal) - Math.round(before.netMonthlyTotalReal)
        : Math.round(props.summary.netMonthlyTotalNominal) - Math.round(before.netMonthlyTotalNominal)
      expect(added).toBeGreaterThan(0)
      expect(screen.getByTestId('plan-contracts-effect').querySelector('.plan-kpi__value')).toHaveTextContent(money(added))
      expect(screen.getByTestId('plan-change-effect')).toHaveTextContent(`(+${money(added)})`)
      const share = props.summary.rows.find((row) => row.instanceId)!
      // The card keeps the share, and this case is one where the two differ.
      const card = euros(screen.getByRole('list', { name: 'Deine Verträge' }).querySelector('header strong')!.textContent)
      expect(Math.abs(card - added)).toBeGreaterThan(5)
      expect(card).toBeLessThanOrEqual(Math.round(real ? share.netMonthlyReal : share.netMonthlyNominal))
    }
  })

  it('states no later income of 0 € when the statutory pension is not counted (QA-08)', async () => {
    const workspace = structuredClone(defaultWorkspace)
    workspace.mode = 'combine'
    Object.assign(workspace.baseline.profile, { age: 35, retirementAge: 62, grossSalaryYear: 50_000 })
    const props = buildProps(structuredClone(addInstanceToWorkspace(workspace, 'etf')))
    render(<MeinPlanPage {...props} />)
    const note = 'Ohne gesetzliche Rente gerechnet, sie beginnt frühestens mit 63.'
    expect(screen.getByText(`${note} Ab 90 endet eine Auszahlung.`)).toBeVisible()
    expect(screen.queryByText(/Dann bleiben/)).toBeNull()
    const chart = plain(screen.getByRole('img', { name: /^Einkommen nach Alter/ }).getAttribute('aria-label')!)
    expect(chart).toContain(note)
    expect(chart).not.toMatch(/: 0 €/)

    await openAdvanced()
    const table = screen.getByTestId('plan-income-table')
    expect(within(table).getByRole('columnheader', { name: 'Zusammen, ohne gesetzliche Rente' })).toBeVisible()
    for (const row of within(table).getAllByRole('row').slice(1)) {
      expect(row.querySelector('td')).toHaveTextContent('nicht eingerechnet')
      expect(plain(row.querySelector('td:last-child')!.textContent!)).not.toBe('0 €')
    }
  })

  it('keeps a monthly deficit in the table when the statutory pension is not counted', async () => {
    const workspace = structuredClone(defaultWorkspace)
    workspace.mode = 'combine'
    Object.assign(workspace.baseline.profile, { age: 35, retirementAge: 62, grossSalaryYear: 60_000,
      publicHealthInsurance: false, pkvMonthlyPremium: 600, pPVMonthlyPremium: 80 })
    workspace.baseline.assumptions.inflationRate = 0.02
    const props = buildProps(structuredClone(addInstanceToWorkspace(workspace, 'etf')))
    expect(props.summary.netMonthlyTotalReal).toBeLessThan(-1)
    render(<MeinPlanPage {...props} />)
    await openAdvanced()
    const rows = within(screen.getByTestId('plan-income-table')).getAllByRole('row').slice(1)
    const totals = rows.map((row) => plain(row.querySelector('td:last-child')!.textContent!))
    expect(totals[0]).toBe(money(props.summary.netMonthlyTotalReal))
    // The ETF pays less every year, so the deficit grows, also after it ends.
    const deficits = totals.map(euros)
    expect(deficits.length).toBeGreaterThan(2)
    expect(totals.every((text) => /^[-−]\d/.test(text))).toBe(true)
    expect(deficits).toEqual([...deficits].sort((a, b) => a - b))
    for (const row of rows) expect(row.querySelector('td')).toHaveTextContent('nicht eingerechnet')
  })

  it('keeps figures, target and gap on one money basis', () => {
    const workspace = buildWorkspace((ws) => { ws.baseline.profile.desiredNetMonthlyPension = 9000 })
    const props = buildProps(workspace)
    const { rerender } = render(<MeinPlanPage {...props} />)
    const gap = () => euros(screen.getByTestId('plan-gap').querySelector('.plan-kpi__value')!.textContent)
    expect(screen.getByTestId('plan-gap')).toHaveTextContent(`bis ${money(9000)} Wunschrente`)
    expect(screen.getByTestId('plan-gap')).not.toHaveTextContent('Vorschlag')
    expect(Math.abs(gap() - (9000 - props.summary.netMonthlyTotalReal))).toBeLessThanOrEqual(1)

    rerender(<MeinPlanPage {...props} moneyBasis="nominal" />)
    const target = 9000 / props.summary.deflator
    expect(total()).toHaveTextContent(money(props.summary.netMonthlyTotalNominal))
    expect(screen.getByTestId('plan-gap')).toHaveTextContent(`bis ${money(target)} Wunschrente`)
    expect(Math.abs(gap() - (target - props.summary.netMonthlyTotalNominal))).toBeLessThanOrEqual(1)
    expect(screen.getByText(/Zum Rentenbeginn \(nominal\)/)).toBeVisible()
  })

  it('says when the total is above the Wunschrente', () => {
    render(<MeinPlanPage {...buildProps(buildWorkspace((ws) => { ws.baseline.profile.desiredNetMonthlyPension = 500 }))} />)
    expect(screen.getByTestId('plan-gap')).toHaveTextContent('Über deinem Wunsch')
    expect(screen.queryByText('Fehlt zum Wunsch')).toBeNull()
  })

  it('explains a Rentenbeginn before the statutory pension can start (QA-08)', () => {
    const props = buildProps()
    const rows = props.summary.rows.map((row) => row.key === 'statutory' ? { ...row, netMonthlyNominal: 0, netMonthlyReal: 0,
      notPayableAtRetirement: { earliestClaimAgeYears: 63, regelaltersgrenzeMonths: 804 } } : row)
    render(<MeinPlanPage {...props} summary={{ ...props.summary, rows }}
      workspace={buildWorkspace((ws) => { ws.baseline.profile.retirementAge = 46 })} />)
    const note = screen.getByTestId('plan-statutory-start')
    expect(note).toHaveTextContent('Arbeit endet mit 46. Eine gesetzliche Altersrente gibt es frühestens mit 63')
    expect(note).toHaveTextContent('Ohne sie gibt es die Regelaltersrente ab 67 Jahre, wenn du die allgemeine Wartezeit erfüllst.')
    // Whether the 35 years are ever reached is open, so no definite gap.
    expect(note).toHaveTextContent('mindestens 17 Jahre bis 63, wenn du bis dahin die 35 Jahre Wartezeit erreichst.')
    expect(note).not.toHaveTextContent('21 Jahre')
    cleanup()
    render(<MeinPlanPage {...buildProps()} />)
    expect(screen.queryByTestId('plan-statutory-start')).toBeNull()
  })

  it.each([
    { label: 'two counted overrides', bavStatus: 'active', bavReturn: 0.07, etfStatus: 'paid_up', etfReturn: 0, annotation: ' · 2 Verträge mit eigener Rendite' },
    { label: 'one counted override, offer ignored', bavStatus: 'active', bavReturn: 0.02, etfStatus: 'offered', etfReturn: 0.07, annotation: ' · 1 Vertrag mit eigener Rendite' },
    { label: 'no overrides', bavStatus: 'active', bavReturn: undefined, etfStatus: 'active', etfReturn: undefined, annotation: '' },
  ] as const)('states the return used, with contract returns: $label', ({ bavStatus, bavReturn, etfStatus, etfReturn, annotation }) => {
    const workspace = buildWorkspace((ws) => {
      Object.assign(ws.baseline.assumptions.bav[0], { status: bavStatus, expectedReturn: bavReturn })
      Object.assign(ws.baseline.assumptions.etf[0], { status: etfStatus, expectedReturn: etfReturn })
    })
    render(<MeinPlanPage {...buildProps(workspace)} />)
    const basis = workspace.baseline.assumptions.returnScenarios.find((s) => s.id === 'basis')!
    expect(screen.getByTestId('plan-assumption-line')).toHaveTextContent(
      plain(`Rendite ${formatPercent(basis.annualReturn, 1)} vor Kosten${annotation} · Inflation ${formatPercent(0.02, 1)}`))
  })

  it('names an assumed Rentenbeginn and growth rates, and no return without a contract', () => {
    const workspace = structuredClone(defaultWorkspace)
    workspace.mode = 'combine'
    const { assumptions } = workspace.baseline
    assumptions.inputStatus = { ...assumptions.inputStatus, 'profile.retirementAge': 'assumed' }
    Object.assign(assumptions.statutoryPension, { annualSalaryGrowthRate: 0.01, rentenwertGrowthRate: 0.005 })
    render(<MeinPlanPage {...buildProps(workspace)} />)
    const line = screen.getByTestId('plan-assumption-line')
    expect(line).toHaveTextContent('Rente ab 67')
    expect(line).toHaveTextContent('Einkommen 1 % pro Jahr über Durchschnittslohn')
    expect(line).toHaveTextContent('Rentenwert 0,5 % pro Jahr über Inflation')
    expect(line).not.toHaveTextContent('Rendite')
  })
})

describe('MeinPlanPage: before the first answer', () => {
  it('asks for age and income only, and shows no figure', () => {
    const props = buildProps(structuredClone(defaultWorkspace), { planNotStarted: true })
    render(<MeinPlanPage {...props} />)
    expect(screen.queryByTestId('plan-total')).toBeNull()
    expect(screen.queryByText('Erweitert')).toBeNull()
    expect(screen.getAllByRole('spinbutton')).toHaveLength(2)

    fireEvent.click(screen.getByRole('button', { name: 'Rente berechnen' }))
    expect(props.onQuickStart).not.toHaveBeenCalled()
    expect(screen.getAllByRole('alert')).toHaveLength(2)
    expect(screen.getByRole('spinbutton', { name: 'Dein Alter' })).toHaveFocus()

    fireEvent.change(screen.getByRole('spinbutton', { name: 'Dein Alter' }), { target: { value: '35' } })
    fireEvent.change(screen.getByRole('spinbutton', { name: /^Brutto pro Jahr/ }), { target: { value: '60.000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Rente berechnen' }))
    expect(props.onQuickStart).toHaveBeenCalledWith({ age: 35, grossSalaryYear: 60_000 })
  })
})

describe('MeinPlanPage: an open answer', () => {
  it('shows no amount anywhere and leads to the missing answer', async () => {
    const props = buildProps(buildWorkspace(), {}, blockedBy(PENSION_REASON))
    render(<MeinPlanPage {...props} />)
    const open = screen.getByTestId('plan-open')
    expect(open).toHaveTextContent('Noch offen')
    expect(open).toHaveTextContent(PENSION_REASON.label)
    expect(screen.queryByTestId('plan-total')).toBeNull()
    expect(screen.queryByTestId('plan-gap')).toBeNull()
    expect(screen.queryByRole('list', { name: 'Deine Rentenquellen' })).toBeNull()
    expect(screen.queryByRole('img')).toBeNull()
    // The contracts stay editable, without a net amount that would be a guess.
    const cards = within(screen.getByRole('list', { name: 'Deine Verträge' })).getAllByRole('listitem')
    expect(cards.map((card) => card.querySelector('header strong')!.textContent)).toEqual(['Noch offen', 'Noch offen'])

    await openAdvanced()
    expect(document.querySelectorAll('.mein-plan-sens-row')).toHaveLength(0)
    expect(screen.queryByTestId('plan-income-table')).toBeNull()
    expect(screen.queryByTestId('plan-statutory-bridge')).toBeNull()

    fireEvent.click(within(open).getByRole('button', { name: 'Angabe ergänzen' }))
    expect(props.onEditPension).toHaveBeenCalledOnce()
    expect(props.navigate).not.toHaveBeenCalled()
  })

  it('offers an estimate for what a contract lacks, on the result and on the contract', () => {
    const workspace = buildWorkspace()
    const etf = workspace.baseline.assumptions.etf[0]
    const props = buildProps(workspace, {}, blockedBy({ ...PENSION_REASON, code: 'instance-tax-basis-unknown', instanceId: etf.instanceId }))
    render(<MeinPlanPage {...props} />)
    fireEvent.click(within(screen.getByTestId('plan-open')).getByRole('button', { name: 'Mit Schätzung rechnen' }))
    expect(props.onEstimateContracts).toHaveBeenLastCalledWith([etf.instanceId])
    const card = screen.getByRole('heading', { name: etf.label! }).closest('li')!
    fireEvent.click(within(card).getByRole('button', { name: etf.label! }))
    fireEvent.click(within(card).getByRole('button', { name: 'Mit Schätzung rechnen' }))
    expect(props.onEstimateContracts).toHaveBeenCalledTimes(2)
  })

  it('links every missing answer to where it can be given', () => {
    const age: ReadinessReason = { ...PENSION_REASON, code: 'age-unknown', label: 'Dein Alter fehlt' }
    const other: ReadinessReason = { ...PENSION_REASON, code: 'assumed-fees', label: 'Anderes', target: { route: ROUTES.eingaben, anchor: 'renteneintritt' } }
    const props = buildProps(buildWorkspace(), {}, blockedBy(PENSION_REASON, age, other))
    render(<MeinPlanPage {...props} />)
    fireEvent.click(screen.getByRole('button', { name: age.label }))
    expect(props.onEditProfile).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: PENSION_REASON.label }))
    expect(props.onEditPension).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: other.label }))
    expect(props.navigate).toHaveBeenCalledWith(ROUTES.eingaben, undefined, '#renteneintritt')
  })

  it('keeps the result without the blocking contract visible, labelled as partial (QA-10)', () => {
    const base = buildProps()
    const etf = base.workspace.baseline.assumptions.etf[0]
    const partial = { ...base.summary, netMonthlyTotalReal: 1513, netMonthlyTotalNominal: 2101 }
    const props = { ...base, summary: { ...base.summary, ...blockedBy({ ...PENSION_REASON, code: 'instance-tax-basis-unknown', instanceId: etf.instanceId }) },
      partialSummary: { summary: partial, excluded: [{ instanceId: etf.instanceId, label: 'Mein Depot', reasons: ['x'] }] } }
    const { rerender } = render(<MeinPlanPage {...props} />)
    expect(screen.getByTestId('plan-partial')).toHaveTextContent(`Ohne „Mein Depot“: ${money(1513)} netto im Monat`)
    rerender(<MeinPlanPage {...props} moneyBasis="nominal" />)
    expect(screen.getByTestId('plan-partial')).toHaveTextContent(money(2101))
  })

  it('distinguishes a failed calculation from a missing answer', () => {
    const base = buildProps()
    render(<MeinPlanPage {...base} summary={{ ...base.summary,
      readiness: { ...base.summary.readiness, status: 'error', canShowHouseholdTotal: false } }} />)
    expect(screen.getByTestId('plan-open')).toHaveTextContent('Berechnung nicht möglich')
    expect(screen.queryByText('Noch offen', { selector: 'h2' })).toBeNull()
  })
})

describe('MeinPlanPage: controls', () => {
  it('reports a new Wunschrente and removes it at 0', async () => {
    const props = buildProps()
    render(<MeinPlanPage {...props} />)
    const field = screen.getByRole('spinbutton', { name: /^Wunschrente netto/ })
    fireEvent.change(field, { target: { value: '2.400' } })
    fireEvent.blur(field)
    await waitFor(() => expect(props.onSetTarget).toHaveBeenLastCalledWith(2400))
    fireEvent.change(field, { target: { value: '0' } })
    fireEvent.blur(field)
    await waitFor(() => expect(props.onSetTarget).toHaveBeenLastCalledWith(undefined))
  })

  it('saves no blank, unreadable or out-of-range Wunschrente while typing', () => {
    vi.useFakeTimers()
    try {
      const props = buildProps()
      render(<MeinPlanPage {...props} />)
      const field = screen.getByRole('spinbutton', { name: /^Wunschrente netto/ })
      for (const value of ['', '-1', 'viel']) {
        fireEvent.change(field, { target: { value } })
        vi.advanceTimersByTime(2000)
      }
      expect(props.onSetTarget).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows why an answer was not taken', () => {
    render(<MeinPlanPage {...buildProps(buildWorkspace(), { onEditDrafts: () => 'Dein Rentenbeginn liegt vor deinem Alter.' })} />)
    const field = screen.getByRole('spinbutton', { name: /^Rente ab Alter/ })
    fireEvent.change(field, { target: { value: '66' } })
    fireEvent.blur(field)
    expect(screen.getByRole('alert')).toHaveTextContent('Dein Rentenbeginn liegt vor deinem Alter.')
  })

  it('reports adding, changing and removing a contract', () => {
    const props = buildProps()
    const etf = props.workspace.baseline.assumptions.etf[0]
    render(<MeinPlanPage {...props} suggestedProduct="riester" />)
    fireEvent.click(screen.getByRole('button', { name: /^Riester.* hinzufügen$/ }))
    expect(props.onAddContract).toHaveBeenCalledWith('riester')
    const card = document.getElementById(`vertrag-${etf.instanceId}`) ?? screen.getByRole('heading', { name: etf.label! }).closest('li')!
    fireEvent.click(within(card as HTMLElement).getByRole('button', { name: etf.label! }))
    const field = within(card as HTMLElement).getByRole('spinbutton', { name: /^Monatliche Sparrate/ })
    fireEvent.change(field, { target: { value: '275' } })
    fireEvent.blur(field)
    expect(props.onChangeContract).toHaveBeenCalledWith('etf', etf.instanceId, 'monthlyContribution', 275)
    fireEvent.click(screen.getByRole('button', { name: `${etf.label} entfernen` }))
    expect(props.onRemoveContract).toHaveBeenCalledWith('etf', etf.instanceId)
  })

  it('shows the last change with its undo', () => {
    const onUndo = vi.fn()
    render(<MeinPlanPage {...buildProps(buildWorkspace(), { notification: { message: 'Vertrag entfernt', onUndo } })} />)
    expect(screen.getByRole('status')).toHaveTextContent('Vertrag entfernt')
    fireEvent.click(screen.getByRole('button', { name: 'Rückgängig' }))
    expect(onUndo).toHaveBeenCalledOnce()
    // The button that was pressed is gone; focus stays on the section.
    expect(screen.getByRole('heading', { name: 'Deine Vorsorge' })).toHaveFocus()
  })

  it('offers a topic arrival as a banner, with an add button only for a single product', () => {
    const intent = { productLabel: 'Private Rentenversicherung', onAddProduct: vi.fn(), onCompareExample: vi.fn(), onDismiss: vi.fn() }
    render(<MeinPlanPage {...buildProps(buildWorkspace(), { topicIntent: intent })} />)
    const banner = screen.getByTestId('plan-topic-intent')
    fireEvent.click(within(banner).getByRole('button', { name: 'Private Rentenversicherung hinzufügen' }))
    fireEvent.click(within(banner).getByRole('button', { name: 'Beispiel vergleichen' }))
    fireEvent.click(within(banner).getByRole('button', { name: 'Ausblenden' }))
    for (const callback of [intent.onAddProduct, intent.onCompareExample, intent.onDismiss]) expect(callback).toHaveBeenCalledOnce()
    cleanup()
    render(<MeinPlanPage {...buildProps(buildWorkspace(), { topicIntent: { onCompareExample: vi.fn(), onDismiss: vi.fn() } })} />)
    expect(within(screen.getByTestId('plan-topic-intent')).queryByRole('button', { name: /hinzufügen$/ })).toBeNull()
  })
})

describe('MeinPlanPage: jump bar', () => {
  it('leads to every part of the page, marks it and moves the focus there', async () => {
    render(<MeinPlanPage {...buildProps()} />)
    const bar = within(screen.getByRole('navigation', { name: 'Auf dieser Seite' }))
    const links = bar.getAllByRole('link')
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['#ergebnis', '#vorsorge', '#angaben', '#erweitert'])
    for (const link of links) expect(document.getElementById(link.getAttribute('href')!.slice(1))).not.toBeNull()
    expect(bar.getByRole('link', { name: 'Ergebnis' })).toHaveAttribute('aria-current', 'location')

    fireEvent.click(bar.getByRole('link', { name: 'Angaben' }))
    expect(bar.getByRole('link', { name: 'Angaben' })).toHaveAttribute('aria-current', 'location')
    expect(bar.getByRole('link', { name: 'Ergebnis' })).not.toHaveAttribute('aria-current')
    expect(document.getElementById('angaben')).toHaveFocus()
    // Scrolling the page there does not change the choice; scrolling by hand does.
    fireEvent.scroll(window)
    expect(bar.getByRole('link', { name: 'Angaben' })).toHaveAttribute('aria-current', 'location')
    fireEvent.wheel(window)
    fireEvent.scroll(window)
    expect(bar.getByRole('link', { name: 'Ergebnis' })).toHaveAttribute('aria-current', 'location')

    fireEvent.click(bar.getByRole('link', { name: 'Mehr' }))
    await waitFor(() => expect(advanced().open).toBe(true))
  })
})

describe('MeinPlanPage: Erweitert', () => {
  it('simulates the what-if rows only once it is opened', async () => {
    const spy = vi.spyOn(sensitivitySelectors, 'sensitivityIfReturnScenario')
    render(<MeinPlanPage {...buildProps()} />)
    expect(spy).not.toHaveBeenCalled()
    expect(screen.queryByText('Annahmen-Felder')).toBeNull()
    await openAdvanced()
    await waitFor(() => expect(document.querySelectorAll('.mein-plan-sens-row').length).toBeGreaterThan(0))
    expect(spy).toHaveBeenCalledOnce()
    for (const slot of ['Annahmen-Felder', 'Beitragsrat', 'Exporte']) expect(screen.getByText(slot)).toBeVisible()
  })

  it('opens for the existing deep link', () => {
    window.history.replaceState(null, '', '/#mein-plan-sensitivitaet')
    render(<MeinPlanPage {...buildProps()} />)
    expect(advanced().open).toBe(true)
    expect(document.getElementById('mein-plan-sensitivitaet')).toBeVisible()
    expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalled()
    expect(document.querySelectorAll('.mein-plan-sens-row').length).toBeGreaterThan(0)
  })

  it('opens from "Annahmen ändern"', async () => {
    render(<MeinPlanPage {...buildProps()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Annahmen ändern' }))
    await waitFor(() => expect(advanced().open).toBe(true))
  })

  it('states the income by age as a table with a matching total', async () => {
    const props = buildProps()
    render(<MeinPlanPage {...props} />)
    await openAdvanced()
    const table = screen.getByTestId('plan-income-table')
    const rows = Array.from(table.querySelectorAll('tbody tr'))
    expect(rows[0].querySelector('td:last-child')).toHaveTextContent(money(props.summary.netMonthlyTotalReal))
    // Every row shows the ETF payout the engine calculated for that year.
    const etf = props.workspace.baseline.assumptions.etf[0]
    const column = within(table).getAllByRole('columnheader').findIndex((header) => header.textContent === etf.label)
    const result = props.bundle.perInstance[etf.instanceId].find((r) => r.scenarioId === 'basis')!
    const payouts = 'etfPayoutRows' in result ? result.etfPayoutRows : []
    for (const row of rows.slice(0, -1)) {
      const payout = payouts.find(({ age }) => age === Number(row.querySelector('th')!.textContent!.split(' ')[0]))!
      expect(row.children[column]).toHaveTextContent(money(payout.netMonthlyPayout * props.summary.deflator))
    }
    // It ends with the shared horizon: a dash, never 0 € or a sum.
    expect(rows.at(-1)!.children[column]).toHaveTextContent('–')
  })

  it('bridges the statutory gross figure to the net one, in today\'s euros on both bases', async () => {
    const props = buildProps(buildWorkspace(), { moneyBasis: 'nominal' })
    render(<MeinPlanPage {...props} />)
    await openAdvanced()
    const statutory = props.summary.rows.find((row) => row.key === 'statutory')!
    expect(screen.getByTestId('plan-statutory-bridge')).toHaveTextContent(
      `${money(props.bundle.statutoryPension.grossMonthlyPension)} brutto sind ${money(statutory.netMonthlyReal)} netto, in heutigen Euro.`)
  })

  it('switches the money basis, and offers no switch without inflation', async () => {
    const props = buildProps()
    render(<MeinPlanPage {...props} />)
    await openAdvanced()
    fireEvent.click(screen.getByRole('button', { name: 'Zum Rentenbeginn' }))
    expect(props.onMoneyBasisChange).toHaveBeenCalledWith('nominal')
    cleanup()
    render(<MeinPlanPage {...buildProps(buildWorkspace((ws) => { ws.baseline.assumptions.inflationRate = 0 }))} />)
    expect(screen.getByText(/Inflation 0 %: Beträge zum Rentenbeginn = heutige Euro/)).toBeVisible()
    await openAdvanced()
    expect(screen.queryByRole('group', { name: 'Beträge anzeigen' })).toBeNull()
  })

  it('links the detailed pages and carries the scenario to Kapital', async () => {
    const props = buildProps(buildWorkspace((ws) => { ws.whatIfs = [{ id: 'whatif-test' } as Workspace['whatIfs'][number]] }), { scenarioId: 'konservativ' })
    render(<MeinPlanPage {...props} />)
    await openAdvanced()
    const follow = (name: string) => fireEvent.click(screen.getByRole('link', { name }))
    follow('Kapital im Verlauf')
    expect(props.navigate).toHaveBeenLastCalledWith(ROUTES.kapital, '?scenario=konservativ')
    follow('Alle Angaben')
    expect(vi.mocked(props.navigate).mock.lastCall![0]).toEqual(ROUTES.eingaben)
    follow('So rechnen wir')
    expect(vi.mocked(props.navigate).mock.lastCall![0]).toEqual(ROUTES.methode)
    follow('Gespeicherte Alternativen (1)')
    expect(vi.mocked(props.navigate).mock.lastCall![0]).toEqual(ROUTES.alternativen)
  })

  it('labels the actual clamped retirement age in its row', async () => {
    vi.spyOn(sensitivitySelectors, 'sensitivityIfRetirementAge').mockReturnValue({
      headlineDelta: 99999, perturbedProjectedMonthly: 100000, perInstanceDelta: {}, note: 'retirement_age_clamped',
    })
    const { container } = render(<MeinPlanPage {...buildProps(buildWorkspace((ws) => { ws.baseline.assumptions.retirementEndAge = 70 }))} />)
    await openAdvanced()
    expect(container.querySelector('[data-row-id="renteneintritt-70"]')?.textContent).toContain('du mit 69 Jahren in Rente gehst')
  })

  it('lists an offer under Angebote, keeps it out of the result, and routes its actions (audit F04)', async () => {
    const workspace = structuredClone(addInstanceToWorkspace(buildWorkspace(), 'versicherung'))
    const offer = workspace.baseline.assumptions.insurance[0]
    Object.assign(offer, { status: 'offered', label: 'Audit Brokerangebot', monthlyContribution: 270 })
    const props = buildProps(workspace)
    render(<MeinPlanPage {...props} />)
    expect(selectPlanOffers(workspace)).toEqual([expect.objectContaining({ instanceId: offer.instanceId, label: 'Audit Brokerangebot', contributionMonthly: 270 })])
    expect(screen.queryByText('Audit Brokerangebot')).toBeNull()
    await openAdvanced()
    const section = screen.getByTestId('plan-offers')
    expect(section).toHaveTextContent('Audit Brokerangebot')
    expect(section).toHaveTextContent(`${money(270)} im Monat`)
    fireEvent.click(screen.getByRole('button', { name: 'Angebot prüfen: Audit Brokerangebot' }))
    expect(props.onReviewOffer).toHaveBeenCalledWith(offer.instanceId)
    fireEvent.click(screen.getByRole('link', { name: 'Angebot bearbeiten: Audit Brokerangebot' }))
    expect(vi.mocked(props.navigate).mock.lastCall![0]).toEqual(ROUTES.vertragBearbeiten(offer.instanceId))
  })
})
