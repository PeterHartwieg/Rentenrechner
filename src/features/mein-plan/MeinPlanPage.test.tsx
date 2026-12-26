// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ROUTES } from '../../app/useRoute'
import { MeinPlanPage } from './MeinPlanPage'
import { selectPlanOffers } from './planOffers'
import { selectPlanSummary } from '../../app/planSummary'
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

/**
 * Build a minimal combine-mode workspace seed with one active bAV + one
 * active ETF instance so the sensitivity-row "ETF +100 €" branch has a
 * target. The workspace mode is set to `'combine'`.
 *
 * Note: the receipt no longer reads from storage via `useAngabenState` — it
 * receives `profile` and `assumptions` directly from `MeinPlanPage` props.
 * This helper therefore does NOT need to seed `STORAGE_KEY_V2` for the
 * receipt to display correct data. The `buildProps` helper passes the
 * workspace directly as a prop.
 */
function buildCombineWorkspace(): Workspace {
  let ws: Workspace = JSON.parse(JSON.stringify(defaultWorkspace))
  ws = { ...ws, mode: 'combine' }
  ws = addInstanceToWorkspace(ws, 'bav')
  ws = addInstanceToWorkspace(ws, 'etf')
  return ws
}

function buildProps(workspace: Workspace = buildCombineWorkspace()) {
  const bundle = runCombineSimulation(workspace, de2026Rules)
  const basis = workspace.baseline.assumptions.returnScenarios.find((s) => s.id === 'basis')!
  return {
    workspace,
    perInstance: bundle.perInstance,
    selectedScenarioId: basis.id,
    selectedScenarioLabel: basis.label,
    combinedForScenario: bundle.combinedByScenarioId[basis.id],
    rules: de2026Rules,
  }
}

describe('MeinPlanPage — Sober D combine-mode surface', () => {
  it('labels the actual clamped retirement age consistently in summary and row', () => {
    const ws = buildCombineWorkspace()
    ws.baseline.assumptions.retirementEndAge = 70
    const spy = vi.spyOn(sensitivitySelectors, 'sensitivityIfRetirementAge').mockReturnValue({
      headlineDelta: 99999, perturbedProjectedMonthly: 100000, perInstanceDelta: {}, note: 'retirement_age_clamped',
    })
    try {
      const { container, getByRole } = render(<MeinPlanPage {...buildProps(ws)} />)
      expect(getByRole('region', { name: 'Wie belastbar ist diese Zahl?' }).textContent)
        .toContain('Renteneintritt mit 69 Jahren')
      expect(container.querySelector('[data-row-id="renteneintritt-70"]')?.textContent)
        .toContain('du mit 69 Jahren in Rente gehst')
    } finally {
      spy.mockRestore()
    }
  })
})

function buildOverviewProps(workspace = buildCombineWorkspace()) {
  workspace = { ...workspace, baseline: { ...workspace.baseline,
    assumptions: { ...workspace.baseline.assumptions, inflationRate: 0.02 } } }
  const props = buildProps(workspace)
  const summary = selectPlanSummary(workspace, runCombineSimulation(workspace, de2026Rules), props.selectedScenarioId)
  return { ...props, summary, readiness: summary.readiness, planNotStarted: false }
}

describe('MeinPlanPage — default overview', () => {
  it('mounts the overview in real euros without the legacy headline or receipt', () => {
    const props = buildOverviewProps()
    const spy = vi.spyOn(sensitivitySelectors, 'sensitivityIfReturnScenario')
    const { container } = render(<MeinPlanPage {...props} />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Dein Ergebnis')
    expect(container.querySelector('.plan-overview__number')).toHaveTextContent(formatCurrency(props.summary.netMonthlyTotalReal).replace(/\u00a0/g, ' '))
    expect(screen.getByRole('list', { name: 'Deine Rentenquellen' })).toBeVisible()
    expect(container.querySelector('.mein-plan-headline')).toBeNull()
    expect(container.querySelector('.rw-right-rail')).toBeNull()
    expect(screen.getByText('Weitere Auswertungen').closest('details')).not.toHaveAttribute('open')
    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
  })

  it('renders the not-started screen and only opens onboarding on demand', () => {
    const onEditProfile = vi.fn()
    render(<MeinPlanPage {...buildOverviewProps(defaultWorkspace)} planNotStarted onEditProfile={onEditProfile} />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Noch kein Ergebnis')
    expect(screen.queryByText('Weitere Auswertungen')).not.toBeInTheDocument()
    expect(onEditProfile).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Rente berechnen' }))
    expect(onEditProfile).toHaveBeenCalledOnce()
  })

  it('opens the duration view, routes the shared horizon and returns to the plan', () => {
    const navigate = vi.fn()
    render(<MeinPlanPage {...buildOverviewProps()} navigate={navigate} />)
    fireEvent.click(screen.getByRole('button', { name: 'Dauer ansehen →' }))
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Wie lange kommt welches Geld?')
    expect(screen.queryByText('Dein Ergebnis')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Gemeinsame Entnahmedauer ändern' }))
    expect(navigate).toHaveBeenCalledWith(ROUTES.eingaben, undefined, '#renteneintritt')
    fireEvent.click(screen.getByRole('button', { name: 'Kapital im Verlauf ansehen →' }))
    expect(navigate).toHaveBeenLastCalledWith(ROUTES.kapital, '?scenario=basis')
    fireEvent.click(screen.getByRole('button', { name: '← Zurück zum Ergebnis' }))
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Dein Ergebnis')
  })

  it.each([2400, 0])('saves an explicitly entered target of %s euros', (value) => {
    const onSetTarget = vi.fn()
    render(<MeinPlanPage {...buildOverviewProps()} onSetTarget={onSetTarget} />)
    fireEvent.click(screen.getByRole('button', { name: 'Rentenlücke berechnen' }))
    expect(onSetTarget).not.toHaveBeenCalled()
    const input = screen.getByRole('spinbutton', { name: 'Deine Wunschrente (€)' })
    expect(input).toHaveFocus()
    fireEvent.change(input, { target: { value: String(value) } })
    fireEvent.click(screen.getByRole('button', { name: 'Lücke berechnen' }))
    expect(onSetTarget).toHaveBeenCalledWith(value)
    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument()
  })

  it('removes a target as undefined and cancels edits without a write', () => {
    const onSetTarget = vi.fn()
    render(<MeinPlanPage {...buildOverviewProps()} onSetTarget={onSetTarget} />)
    fireEvent.click(screen.getByRole('button', { name: 'Rentenlücke berechnen' }))
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '2500' } })
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }))
    expect(onSetTarget).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Rentenlücke berechnen' }))
    // Nothing to remove while no target is stored.
    expect(screen.queryByRole('button', { name: 'Wunschrente entfernen' })).not.toBeInTheDocument()
    cleanup()
    const workspace = buildCombineWorkspace()
    render(<MeinPlanPage {...buildOverviewProps({ ...workspace, baseline: { ...workspace.baseline,
      profile: { ...workspace.baseline.profile, desiredNetMonthlyPension: 9000 } } })} onSetTarget={onSetTarget} />)
    fireEvent.click(screen.getByRole('button', { name: 'Wunschrente ändern' }))
    expect(screen.getByRole('spinbutton')).toHaveValue('9000')
    fireEvent.click(screen.getByRole('button', { name: 'Wunschrente entfernen' }))
    expect(onSetTarget).toHaveBeenCalledWith(undefined)
  })

  it('does not silently save blank or negative target drafts', () => {
    const onSetTarget = vi.fn()
    render(<MeinPlanPage {...buildOverviewProps()} onSetTarget={onSetTarget} />)
    fireEvent.click(screen.getByRole('button', { name: 'Rentenlücke berechnen' }))
    for (const value of ['', '-1']) {
      fireEvent.change(screen.getByRole('spinbutton'), { target: { value } })
      expect(screen.getByRole('button', { name: 'Lücke berechnen' })).toBeDisabled()
    }
    expect(onSetTarget).not.toHaveBeenCalled()
  })

  it('opens and scrolls the sensitivity disclosure for the existing deep link', () => {
    window.history.replaceState(null, '', '/#mein-plan-sensitivitaet')
    render(<MeinPlanPage {...buildOverviewProps()} />)
    expect(screen.getByText('Weitere Auswertungen').closest('details')).toHaveAttribute('open')
    expect(document.getElementById('mein-plan-sensitivitaet')).toBeVisible()
    expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalled()
    expect(document.querySelectorAll('.mein-plan-sens-row').length).toBeGreaterThan(0)
  })

  it('calculates sensitivity only when the disclosure opens', async () => {
    const spy = vi.spyOn(sensitivitySelectors, 'sensitivityIfReturnScenario')
    render(<MeinPlanPage {...buildOverviewProps()} />)
    expect(spy).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Weitere Auswertungen'))
    await waitFor(() => expect(document.querySelectorAll('.mein-plan-sens-row').length).toBeGreaterThan(0))
    expect(spy).toHaveBeenCalledOnce()
    spy.mockRestore()
  })

  it('renders the host-supplied undo notification', () => {
    // Phase 4a: removal happens on `/vertrag/:id/bearbeiten` and redirects
    // here, so the plan is where "Rückgängig" has to appear.
    const onUndo = vi.fn()
    const props = buildOverviewProps(buildCombineWorkspace())
    render(<MeinPlanPage {...props} notification={{ message: 'Vertrag entfernt', onUndo }} />)
    expect(screen.getByRole('status')).toHaveTextContent('Vertrag entfernt')
    fireEvent.click(screen.getByRole('button', { name: 'Rückgängig' }))
    expect(onUndo).toHaveBeenCalledOnce()
  })

  it('routes edits and alternative actions and preserves the money basis across duration views', () => {
    const props = buildOverviewProps({ ...buildCombineWorkspace(), whatIfs: [{ id: 'whatif-test' } as Workspace['whatIfs'][number]] })
    const navigate = vi.fn()
    const onEditSource = vi.fn()
    const onAddContract = vi.fn()
    const onEditProfile = vi.fn()
    render(<MeinPlanPage {...props} {...{ navigate, onEditSource, onAddContract, onEditProfile }} />)
    fireEvent.click(screen.getByRole('button', { name: /Gesetzliche Rente/ }))
    expect(onEditSource).toHaveBeenCalledWith(props.summary.rows[0])
    for (const [name, callback] of [
      ['Vorsorge hinzufügen', onAddContract], ['Angaben ändern', onEditProfile],
    ] as const) {
      fireEvent.click(screen.getByRole('button', { name }))
      expect(callback).toHaveBeenCalledOnce()
    }
    fireEvent.click(screen.getByRole('button', { name: 'Änderung ausprobieren' }))
    expect(navigate).toHaveBeenLastCalledWith(ROUTES.alternativen)
    fireEvent.click(screen.getByRole('button', { name: 'Gespeicherte Alternativen (1)' }))
    expect(navigate).toHaveBeenLastCalledWith(ROUTES.alternativen)
    fireEvent.click(screen.getByText('Angaben & Annahmen prüfen'))
    fireEvent.click(screen.getByRole('button', { name: 'Weitere Annahmen & Rechenweg' }))
    expect(navigate).toHaveBeenLastCalledWith(ROUTES.methode)
    fireEvent.click(screen.getByRole('button', { name: 'Alle Eingaben' }))
    expect(navigate).toHaveBeenLastCalledWith(ROUTES.eingaben)
    const presentValueButton = screen.getByRole('button', { name: 'Heutige Kaufkraft' })
    const nominalButton = screen.getByRole('button', { name: 'Zum Rentenbeginn' })
    expect(presentValueButton).toHaveAttribute('aria-pressed', 'true')
    expect(document.querySelector('.plan-overview__number')).toHaveTextContent(formatCurrency(props.summary.netMonthlyTotalReal).replace(/\u00a0/g, ' '))
    fireEvent.click(nominalButton)
    expect(nominalButton).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Dauer ansehen →' }))
    fireEvent.click(screen.getByRole('button', { name: '← Zurück zum Ergebnis' }))
    expect(screen.getByRole('button', { name: 'Zum Rentenbeginn' })).toHaveAttribute('aria-pressed', 'true')
    expect(document.querySelector('.plan-overview__number')).toHaveTextContent(formatCurrency(props.summary.netMonthlyTotalNominal).replace(/\u00a0/g, ' '))
  })

  it('honours blocking readiness and routes reasons with their anchor', () => {
    const props = buildOverviewProps()
    const navigate = vi.fn()
    const reason = { code: 'pension-entry-skipped' as const, severity: 'blocking' as const,
      label: 'Rentenangabe fehlt', target: { route: ROUTES.eingaben, anchor: 'renteneintritt' } }
    render(<MeinPlanPage {...props} navigate={navigate} readiness={{ status: 'incomplete', canShowHouseholdTotal: false,
      reasons: [reason], blocking: [reason], assumptions: [] }} />)
    expect(screen.getByText('Noch offen')).toBeVisible()
    expect(document.querySelector('.plan-overview__number')).toBeNull()
    expect(document.querySelectorAll('.mein-plan-sens-row')).toHaveLength(0)
    expect(screen.getByText(reason.label)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Angabe ergänzen' }))
    expect(navigate).toHaveBeenCalledWith(ROUTES.eingaben, undefined, '#renteneintritt')
  })

  it('answers a missing pension in the form when the host offers it, not on another page', () => {
    const props = buildOverviewProps()
    const navigate = vi.fn()
    const onEditPension = vi.fn()
    const reason = { code: 'pension-entry-skipped' as const, severity: 'blocking' as const,
      label: 'Rentenangabe fehlt', target: { route: ROUTES.eingaben } }
    render(<MeinPlanPage {...props} navigate={navigate} onEditPension={onEditPension} readiness={{ status: 'incomplete',
      canShowHouseholdTotal: false, reasons: [reason], blocking: [reason], assumptions: [] }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Angabe ergänzen' }))
    expect(onEditPension).toHaveBeenCalledOnce()
    expect(navigate).not.toHaveBeenCalled()
  })

  it('keeps blocked readiness on the duration view: durations render, source amounts do not', () => {
    // The overview and the duration view share one readiness guard. The
    // summary rows still carry nets from the last simulation, so the duration
    // view must be told explicitly that they may not be shown.
    const props = buildOverviewProps()
    expect(props.summary.rows.some((row) => Number.isFinite(row.netMonthlyReal) && row.netMonthlyReal !== 0)).toBe(true)
    const reason = { code: 'pension-entry-skipped' as const, severity: 'blocking' as const,
      label: 'Rentenangabe fehlt', target: { route: ROUTES.eingaben, anchor: 'renteneintritt' } }
    render(<MeinPlanPage {...props} readiness={{ status: 'incomplete', canShowHouseholdTotal: false,
      reasons: [reason], blocking: [reason], assumptions: [] }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Dauer ansehen →' }))
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Wie lange kommt welches Geld?')
    const table = screen.getByTestId('plan-duration-checkpoints')
    const amountCells = Array.from(table.querySelectorAll('tbody td.plan-duration-summary__num:first-of-type')).map((td) => td.textContent)
    expect(amountCells.length).toBe(props.summary.rows.length)
    expect(amountCells.every((cell) => cell === '—')).toBe(true)
    expect(screen.queryByTestId('plan-duration-cutoff')?.textContent ?? '').not.toContain('pro Monat in heutigen Euro')
  })
})


describe('MeinPlanPage — Kapital scenario drill-in', () => {
  it('opens the editable retirement horizon from the readiness chip', () => {
    const navigate = vi.fn()
    render(<MeinPlanPage {...buildOverviewProps()} selectedScenarioId="konservativ" navigate={navigate} />)
    fireEvent.click(screen.getByRole('button', { name: /Entnahmen laufen bis zum gemeinsam angenommenen Alter/ }))
    expect(navigate).toHaveBeenCalledWith(ROUTES.eingaben, undefined, '#renteneintritt')
  })

  it('carries the selected scenario from the overview duration view', () => {
    const navigate = vi.fn()
    render(<MeinPlanPage {...buildOverviewProps()} selectedScenarioId="konservativ" navigate={navigate} />)
    fireEvent.click(screen.getByRole('button', { name: 'Dauer ansehen →' }))
    fireEvent.click(screen.getByRole('button', { name: 'Kapital im Verlauf ansehen →' }))
    expect(navigate).toHaveBeenCalledWith(ROUTES.kapital, '?scenario=konservativ')
  })
})

describe('offers on the plan (audit F04)', () => {
  it('lists an offered contract under Angebote, keeps it out of the sources, and routes its actions', () => {
    let ws = buildCombineWorkspace()
    ws = addInstanceToWorkspace(ws, 'versicherung')
    const offer = ws.baseline.assumptions.insurance[0]
    offer.status = 'offered'
    offer.label = 'Audit Brokerangebot'
    offer.monthlyContribution = 270
    const props = buildProps(ws)
    const summary = selectPlanSummary(ws, runCombineSimulation(ws, de2026Rules), props.selectedScenarioId, { rules: de2026Rules })
    const navigate = vi.fn()
    const onReviewOffer = vi.fn()
    render(<MeinPlanPage {...props} navigate={navigate} summary={summary} onReviewOffer={onReviewOffer} />)
    expect(selectPlanOffers(ws)).toEqual([expect.objectContaining({ instanceId: offer.instanceId, label: 'Audit Brokerangebot', contributionMonthly: 270 })])
    const section = screen.getByTestId('plan-offers')
    expect(section).toHaveTextContent('Audit Brokerangebot')
    expect(section).toHaveTextContent('Beitrag lt. Angebot: 270')
    expect(screen.queryByRole('button', { name: 'Audit Brokerangebot bearbeiten' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Angebot prüfen: Audit Brokerangebot' }))
    expect(onReviewOffer).toHaveBeenCalledWith(offer.instanceId)
    fireEvent.click(screen.getByRole('button', { name: 'Angebot bearbeiten: Audit Brokerangebot' }))
    expect(navigate).toHaveBeenCalledWith(ROUTES.vertragBearbeiten(offer.instanceId))
  })

  it.each([
    { label: 'two counted overrides', bavStatus: 'active', bavReturn: 0.07, etfStatus: 'paid_up', etfReturn: 0, annotation: ' · 2 Verträge mit eigener Rendite' },
    { label: 'one counted override, offer ignored', bavStatus: 'active', bavReturn: 0.02, etfStatus: 'offered', etfReturn: 0.07, annotation: ' · 1 Vertrag mit eigener Rendite' },
    { label: 'no overrides', bavStatus: 'active', bavReturn: undefined, etfStatus: 'active', etfReturn: undefined, annotation: '' },
  ] as const)('annotates the live overview return with contract returns: $label', ({ bavStatus, bavReturn, etfStatus, etfReturn, annotation }) => {
    const workspace = buildCombineWorkspace()
    Object.assign(workspace.baseline.assumptions.bav[0], { status: bavStatus, expectedReturn: bavReturn })
    Object.assign(workspace.baseline.assumptions.etf[0], { status: etfStatus, expectedReturn: etfReturn })
    const props = buildProps(workspace)
    // Production path: Calculator always passes a summary from selectPlanSummary.
    const summary = selectPlanSummary(workspace, runCombineSimulation(workspace, de2026Rules), props.selectedScenarioId, { rules: de2026Rules })
    render(<MeinPlanPage {...props} summary={summary} readiness={summary.readiness} planNotStarted={false} />)
    const basis = workspace.baseline.assumptions.returnScenarios.find((s) => s.id === 'basis')!
    const line = screen.getByTestId('plan-assumption-line')
    const returnSpan = Array.from(line.querySelectorAll('span')).find((el) => el.textContent?.startsWith('Rendite '))
    expect(returnSpan?.textContent).toBe(`Rendite ${formatPercent(basis.annualReturn, 1)} p. a. (${basis.label})${annotation}`)
    const detail = Array.from(document.querySelectorAll('.plan-overview__details p'))
      .find((el) => el.textContent?.startsWith('Rendite: '))
    expect(detail?.textContent).toBe(`Rendite: ${formatPercent(basis.annualReturn)} pro Jahr (Szenario „${basis.label}“)${annotation}`)
  })
})
