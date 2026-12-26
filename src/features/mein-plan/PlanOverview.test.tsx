// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { PlanSummary } from '../../app/planSummary'
import type { ReadinessReason } from '../../app/resultReadiness'
import { formatCurrency } from '../../utils/format'
import { PlanOverview, type PlanOverviewProps } from './PlanOverview'

afterEach(cleanup)

const money = (value: number) => formatCurrency(value).replace(/\u00a0/g, ' ')

const reason: ReadinessReason = {
  code: 'pension-entry-skipped', severity: 'blocking', label: 'Deine Rentenangabe fehlt.',
  target: { route: { kind: 'home' } },
}
const assumption: ReadinessReason = {
  code: 'assumed-fees', severity: 'assumption', label: 'Kosten für dein Depot sind angenommen.',
  target: { route: { kind: 'home' } },
}
const summary: PlanSummary = {
  pkvRetirementMonthlyCost: 0,
  // Statutory pension is in today's euros (#495): 1440 today, re-inflated to
  // 2000 at retirement; only the ETF row (500 nominal) is deflated.
  netMonthlyTotalNominal: 2500, netMonthlyTotalReal: 1800, deflator: 0.72, yearsUntilRetirement: 25,
  householdSplit: { todayMonthly: 1440, retirementYearMonthly: 500 },
  rows: [
    { key: 'statutory', label: 'Gesetzliche Rente', netMonthlyNominal: 2000, netMonthlyReal: 1440, amountBasis: 'today', status: 'document', duration: { kind: 'lifelong' }, contributionMonthly: null, contributionStatus: null, contributionLabel: '', provenanceLabel: 'lt. Renteninformation' },
    { key: 'etf-1', instanceId: 'etf-1', label: 'Mein Depot', netMonthlyNominal: 500, netMonthlyReal: 360, amountBasis: 'retirement-year', status: 'assumed', duration: { kind: 'drawdown-shared-horizon', endAge: 92, sharedWith: [] }, contributionMonthly: 250, contributionStatus: 'entered', contributionLabel: 'Sparrate', provenanceLabel: 'Angenommen' },
  ],
  readiness: { status: 'estimated', reasons: [assumption], blocking: [], assumptions: [assumption], canShowHouseholdTotal: true },
}

function props(overrides: Partial<PlanOverviewProps> = {}): PlanOverviewProps {
  return {
    summary, retirementAge: 67, hasStarted: true, hasContracts: true, savedAlternativeCount: 2,
    moneyBasis: 'real', assumptions: { age: 42, grossSalaryYear: 60000, retirementAge: 67, pensionMethodLabel: 'lt. Renteninformation', inflationRate: 0.02 },
    onMoneyBasisChange: vi.fn(), onStart: vi.fn(), onAddContract: vi.fn(), onTryAlternative: vi.fn(),
    onOpenSavedAlternatives: vi.fn(), onEditProfile: vi.fn(), onEditTarget: vi.fn(),
    onEditSource: vi.fn(), onNavigateReason: vi.fn(), onOpenDuration: vi.fn(), onOpenKapital: vi.fn(),
    onOpenMethode: vi.fn(), onOpenEingaben: vi.fn(), ...overrides,
  }
}

describe('PlanOverview', () => {
  it('suppresses totals, sources and gap when incomplete and leads to the missing answer', () => {
    const p = props({ summary: { ...summary, gap: { targetMonthly: 2000, gapNominal: 278, gapReal: 200 }, readiness: {
      status: 'incomplete', canShowHouseholdTotal: false, reasons: [reason], blocking: [reason], assumptions: [],
    } } })
    render(<PlanOverview {...p} />)
    expect(screen.getByText('Noch offen')).toBeVisible()
    expect(screen.getByText(reason.label)).toBeVisible()
    expect(screen.getByRole('list', { name: 'Deine Rentenquellen' })).toBeVisible()
    expect(screen.queryByText(money(1800))).not.toBeInTheDocument()
    expect(screen.queryByText(money(1440))).not.toBeInTheDocument()
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
    expect(screen.getAllByText('—')).toHaveLength(2)
    // The missing answer is the one primary action; adding a contract is not.
    const primary = screen.getByRole('button', { name: 'Angabe ergänzen' })
    expect(primary).toHaveClass('plan-overview__primary')
    expect(document.querySelectorAll('.plan-overview__primary')).toHaveLength(1)
    fireEvent.click(primary)
    expect(p.onNavigateReason).toHaveBeenCalledWith(reason)
  })

  it('links each reason when several answers are missing', () => {
    const second: ReadinessReason = { ...reason, code: 'age-unknown', label: 'Dein Alter fehlt.' }
    const p = props({ summary: { ...summary, readiness: {
      status: 'incomplete', canShowHouseholdTotal: false, reasons: [reason, second], blocking: [reason, second], assumptions: [],
    } } })
    render(<PlanOverview {...p} />)
    fireEvent.click(screen.getByRole('button', { name: second.label }))
    expect(p.onNavigateReason).toHaveBeenLastCalledWith(second)
    fireEvent.click(screen.getByRole('button', { name: reason.label }))
    expect(p.onNavigateReason).toHaveBeenLastCalledWith(reason)
  })

  it('QA-10: keeps the statutory amount visible as a labelled partial result while an ETF blocks the total', () => {
    const etfReason: ReadinessReason = {
      code: 'instance-tax-basis-unknown', severity: 'blocking', instanceId: 'etf-1',
      label: 'Historische Steuerdaten von „Mein Depot“ fehlen (Anschaffungskosten / Beiträge und Vorabpauschalen).',
      target: { route: { kind: 'home' } },
    }
    const blocked: PlanSummary = { ...summary, readiness: { status: 'incomplete', canShowHouseholdTotal: false, reasons: [etfReason], blocking: [etfReason], assumptions: [] } }
    const partialSummary: PlanSummary = {
      ...summary, netMonthlyTotalReal: 1513, netMonthlyTotalNominal: 2101,
      rows: [{ ...summary.rows[0], netMonthlyReal: 1513, netMonthlyNominal: 2101 }],
    }
    render(<PlanOverview {...props({ summary: blocked, partial: { summary: partialSummary, excluded: [{ instanceId: 'etf-1', label: 'Mein Depot', reasons: [etfReason.label] }] } })} />)
    expect(screen.getAllByText('Noch offen')).toHaveLength(2)
    expect(screen.getByTestId('plan-partial')).toHaveTextContent(`Teilergebnis ohne „Mein Depot“: ${money(1513)}`)
    // The partial result has the same choice of money basis as a full one (#531).
    expect(screen.getByRole('button', { name: 'Zum Rentenbeginn' })).toBeVisible()
    expect(screen.getByTestId('plan-partial')).toHaveTextContent('Alle Beträge unten sind ohne diesen Vertrag gerechnet.')
    expect(within(screen.getByRole('button', { name: 'Gesetzliche Rente bearbeiten' })).getByText(money(1513))).toBeVisible()
    expect(within(screen.getByRole('button', { name: 'Mein Depot bearbeiten' })).getByText('Noch offen')).toBeVisible()
    expect(screen.getByText(etfReason.label)).toBeVisible()
  })

  it('QA-08: explains a Rentenbeginn before 63 instead of a lifelong 0 € statutory pension', () => {
    const notPayable = { earliestClaimAgeYears: 63, regelaltersgrenzeMonths: 804 }
    const rows = summary.rows.map((row) => row.key === 'statutory'
      ? { ...row, netMonthlyNominal: 0, netMonthlyReal: 0, notPayableAtRetirement: notPayable }
      : row)
    const p = props({ retirementAge: 61, summary: { ...summary, rows } })
    render(<PlanOverview {...p} />)
    const source = screen.getByRole('button', { name: 'Gesetzliche Rente bearbeiten' })
    expect(source).not.toHaveTextContent('Lebenslang')
    expect(source).toHaveTextContent('Frühestens ab 63, nur mit 35 Jahren Wartezeit · hier nicht eingerechnet')
    expect(within(source).getByText('—')).toBeVisible()
    const note = screen.getByTestId('plan-statutory-start')
    expect(note).toHaveTextContent('Arbeit endet mit 61. Eine gesetzliche Altersrente gibt es frühestens mit 63: die Altersrente für langjährig Versicherte, mit 35 Jahren Wartezeit.')
    expect(note).not.toHaveTextContent('Die gesetzliche Rente beginnt frühestens mit 63, und nur mit 35')
    expect(note).toHaveTextContent('Ohne sie gibt es die Regelaltersrente ab 67 Jahre, wenn du die allgemeine Wartezeit erfüllst.')
    expect(note).toHaveTextContent('mindestens 2 Jahre bis 63, wenn du bis dahin die 35 Jahre Wartezeit erreichst.')
    expect(screen.getByTestId('plan-statutory-start-assumption')).toHaveTextContent('Bei Rentenbeginn mit 61 ist sie nicht eingerechnet.')
    fireEvent.click(within(note).getByRole('button', { name: 'Rentenbeginn ändern' }))
    expect(p.onEditProfile).toHaveBeenCalledOnce()
  })

  it('QA-08: for a stop at 46 the start at 63 stays conditional on the Wartezeit (review Sol-r1-2)', () => {
    // Work from 22 to 46 gives about 24 contribution years: the model cannot
    // confirm the 35-year Wartezeit, so 63 must not read as the start date.
    const notPayable = { earliestClaimAgeYears: 63, regelaltersgrenzeMonths: 804 }
    const rows = summary.rows.map((row) => row.key === 'statutory'
      ? { ...row, netMonthlyNominal: 0, netMonthlyReal: 0, notPayableAtRetirement: notPayable }
      : row)
    render(<PlanOverview {...props({ retirementAge: 46, summary: { ...summary, rows } })} />)
    const note = screen.getByTestId('plan-statutory-start')
    expect(note).toHaveTextContent('Ob und wann du diese Zeiten erreichst, können wir aus deinen Angaben nicht prüfen, also auch nicht, wann deine gesetzliche Rente tatsächlich beginnt.')
    // 17 years is only the shortest gap; the 35 years may be reached later
    // (review Sol-r2-1), so no definite fallback gap is stated.
    expect(note).toHaveTextContent('mindestens 17 Jahre bis 63, wenn du bis dahin die 35 Jahre Wartezeit erreichst. Wie lang die Lücke bei dir tatsächlich ist, bleibt offen.')
    expect(note).toHaveTextContent('Erreichst du die 35 Jahre erst später, zum Beispiel durch weitere Beiträge, kann sie ab dann beginnen.')
    expect(note).not.toHaveTextContent('21 Jahre')
    expect(note).not.toHaveTextContent('sonst erst ab der Regelaltersgrenze')
    const assumption = screen.getByTestId('plan-statutory-start-assumption')
    // Review Sol-r3-1: the 35-year route and the Regelaltersrente are separate,
    // and the regular pension is conditional on the allgemeine Wartezeit.
    expect(assumption).toHaveTextContent('mit 35 Jahren Wartezeit frühestens ab 63 oder ab dem späteren Alter, in dem du sie erreichst.')
    expect(assumption).toHaveTextContent('Die Regelaltersrente gibt es ab der Regelaltersgrenze, nur wenn die allgemeine Wartezeit erfüllt ist.')
    expect(assumption).toHaveTextContent('Ob und wann das bei dir zutrifft, können wir aus deinen Angaben nicht bestimmen.')
    expect(assumption).not.toHaveTextContent('oder ab der Regelaltersgrenze')
  })

  it('QA-08: shows no start-date note when the statutory pension is payable', () => {
    render(<PlanOverview {...props()} />)
    expect(screen.queryByTestId('plan-statutory-start')).toBeNull()
  })

  it('QA-13: states the work-gap years a career estimate used in the assumptions', () => {
    const base = props().assumptions
    const { unmount } = render(<PlanOverview {...props({ assumptions: { ...base, careerPauseYears: 0 } })} />)
    expect(screen.getByTestId('plan-career-pauses')).toHaveTextContent('Jahre ohne Arbeit: 0 · Ohne Angaben rechnen wir mit 0 Jahren Pause.')
    unmount()
    render(<PlanOverview {...props({ assumptions: { ...base, careerPauseYears: 2.5 } })} />)
    expect(screen.getByTestId('plan-career-pauses')).toHaveTextContent('Jahre ohne Arbeit: 2,5')
    expect(screen.getByTestId('plan-career-pauses')).not.toHaveTextContent('Ohne Angaben')
  })

  it.each([0, 250.75])('shows a formatted monthly contribution of %s independently of the payout money basis', (contributionMonthly) => {
    const p = props({ summary: { ...summary, rows: [summary.rows[0], { ...summary.rows[1], contributionMonthly }] } })
    const { rerender } = render(<PlanOverview {...p} />)
    const depot = screen.getByRole('button', { name: 'Mein Depot bearbeiten' })
    expect(within(depot).getByText(`Sparrate: ${money(contributionMonthly)} / Monat`)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Gesetzliche Rente bearbeiten' }).textContent).not.toMatch(/\/ Monat/)
    rerender(<PlanOverview {...p} moneyBasis="nominal" />)
    expect(within(depot).getByText(`Sparrate: ${money(contributionMonthly)} / Monat`)).toBeVisible()
  })

  it.each([null, 250])('shows an unknown contribution instead of the stored amount %s', (contributionMonthly) => {
    render(<PlanOverview {...props({ summary: { ...summary, rows: [{
      ...summary.rows[1], contributionMonthly, contributionStatus: 'unknown', contributionLabel: 'Eigenbeitrag',
    }] } })} />)
    const depot = screen.getByRole('button', { name: 'Mein Depot bearbeiten' })
    expect(within(depot).getByText('Eigenbeitrag: unbekannt')).toBeVisible()
    expect(depot).not.toHaveTextContent('/ Monat')
  })

  it('omits the contribution line for a contract without a monthly contribution', () => {
    render(<PlanOverview {...props({ summary: { ...summary, rows: [{
      ...summary.rows[1], contributionMonthly: null, contributionStatus: null,
    }] } })} />)
    expect(screen.getByRole('button', { name: 'Mein Depot bearbeiten' })).not.toHaveTextContent('Sparrate:')
  })

  it('uses the career-estimate provenance instead of the statutory row status', () => {
    render(<PlanOverview {...props({ summary: { ...summary, rows: [{
      ...summary.rows[0], status: 'assumed', provenanceLabel: 'Grob aus Berufsstart geschätzt',
    }] } })} />)
    const pension = screen.getByRole('button', { name: 'Gesetzliche Rente bearbeiten' })
    expect(within(pension).getByText('Grob aus Berufsstart geschätzt')).toBeVisible()
    expect(pension).not.toHaveTextContent('Angenommen')
  })

  it('keeps the target and gap on the same money basis as the headline', () => {
    const p = props({ summary: { ...summary, gap: { targetMonthly: 2000, gapNominal: 278, gapReal: 200 } } })
    const { rerender } = render(<PlanOverview {...p} />)
    const aside = screen.getByRole('complementary')
    expect(screen.getByText(money(1800))).toBeVisible()
    expect(aside).toHaveTextContent(`Wunschrente: ${money(2000)}`)
    expect(aside).toHaveTextContent(`${money(200)}fehlen rechnerisch pro Monat`)
    fireEvent.click(within(aside).getByRole('button', { name: 'Wunschrente ändern' }))
    expect(p.onEditTarget).toHaveBeenCalledOnce()
    rerender(<PlanOverview {...p} moneyBasis="nominal" />)
    expect(screen.getByText(money(2500))).toBeVisible()
    expect(aside).toHaveTextContent(`Wunschrente: ${money(2000 / summary.deflator)}`)
    expect(aside).toHaveTextContent(`${money(278)}fehlen rechnerisch pro Monat`)
    expect(screen.getByText('Zum Rentenbeginn (nominal)')).toBeVisible()
    expect(screen.queryByText('In heutigen Euro')).not.toBeInTheDocument()
  })

  it.each(['real', 'nominal'] as const)('shows an achieved target on the %s basis', (moneyBasis) => {
    render(<PlanOverview {...props({ moneyBasis, summary: {
      ...summary, gap: { targetMonthly: 1800, gapReal: 0, gapNominal: 0 },
    } })} />)
    const aside = screen.getByRole('complementary')
    expect(aside).toHaveTextContent('Dein Wunsch ist in dieser Schätzung erreicht.')
    expect(aside).not.toHaveTextContent('fehlen rechnerisch')
  })

  it.each([0, -1])('does not re-inflate the target with an invalid deflator of %s', (deflator) => {
    render(<PlanOverview {...props({ moneyBasis: 'nominal', summary: {
      ...summary, deflator, gap: { targetMonthly: 2000, gapReal: 200, gapNominal: 278 },
    } })} />)
    const aside = screen.getByRole('complementary')
    expect(aside).toHaveTextContent('Wunschrente: —')
    expect(aside).toHaveTextContent(`${money(278)}fehlen rechnerisch pro Monat`)
  })

  it.each(['real', 'nominal'] as const)('labels zero inflation as one shared basis and hides the toggle for %s', (moneyBasis) => {
    const p = props({ moneyBasis })
    render(<PlanOverview {...p} assumptions={{ ...p.assumptions, inflationRate: 0 }} />)
    // Inflation 0 %: nominal contract payouts and the statutory pension in
    // today's euros coincide, and the caption says so (#495).
    expect(screen.getByText('Inflation 0 %: Beträge zum Rentenbeginn = heutige Euro')).toBeVisible()
    expect(screen.queryByText('In heutigen Euro')).not.toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Beträge anzeigen' })).not.toBeInTheDocument()
  })

  it('distinguishes a simulation error from missing input', () => {
    render(<PlanOverview {...props({ summary: { ...summary, readiness: { ...summary.readiness, status: 'error', canShowHouseholdTotal: false } } })} />)
    expect(screen.getByText('Berechnung nicht möglich')).toBeVisible()
    expect(screen.queryByText('Noch offen')).not.toBeInTheDocument()
  })
})

describe('PlanOverview — offers, topic intent and assumptions (audit F04 / F12 / F18)', () => {
  it('keeps a topic arrival as a banner with add, compare and dismiss actions', () => {
    const intent = { productLabel: 'Private Rentenversicherung', onAddProduct: vi.fn(), onCompareExample: vi.fn(), onDismiss: vi.fn() }
    render(<PlanOverview {...props({ topicIntent: intent })} />)
    const banner = screen.getByTestId('plan-topic-intent')
    expect(banner).toHaveTextContent('Das ist dein gespeichertes Ergebnis.')
    expect(banner).toHaveTextContent('Füge Private Rentenversicherung hinzu oder vergleiche ein Beispiel.')
    fireEvent.click(within(banner).getByRole('button', { name: 'Private Rentenversicherung hinzufügen' }))
    fireEvent.click(within(banner).getByRole('button', { name: 'Beispiel vergleichen' }))
    fireEvent.click(within(banner).getByRole('button', { name: 'Ausblenden' }))
    expect(intent.onAddProduct).toHaveBeenCalledOnce()
    expect(intent.onCompareExample).toHaveBeenCalledOnce()
    expect(intent.onDismiss).toHaveBeenCalledOnce()
  })

  it('offers only the comparison when the topic names no single product, and nothing before the plan started', () => {
    const intent = { onCompareExample: vi.fn(), onDismiss: vi.fn() }
    render(<PlanOverview {...props({ topicIntent: intent })} />)
    const banner = screen.getByTestId('plan-topic-intent')
    expect(within(banner).queryByRole('button', { name: /hinzufügen$/ })).not.toBeInTheDocument()
    expect(within(banner).getByRole('button', { name: 'Beispiel vergleichen' })).toBeVisible()
    cleanup()
    render(<PlanOverview {...props({ topicIntent: intent, hasStarted: false, hasContracts: false, summary: null })} />)
    expect(screen.queryByTestId('plan-topic-intent')).not.toBeInTheDocument()
  })

  it('keeps the key assumptions next to the result and bridges the statutory gross figure to today\'s money', () => {
    const p = props({ assumptions: {
      ...props().assumptions, returnRate: 0.05, returnScenarioLabel: 'Basis', retirementEndAge: 90,
      salaryGrowthRate: 0, pensionValueGrowthRate: 0, statutoryGrossMonthly: 2400,
    } })
    render(<PlanOverview {...p} />)
    const line = screen.getByTestId('plan-assumption-line')
    expect(line).toHaveTextContent('Rendite 5 % p. a. (Basis)')
    expect(line).toHaveTextContent('Inflation 2 %')
    expect(line).toHaveTextContent('Entnahme bis 90')
    // Zero growth is the default and stated in the disclosure below.
    expect(line).not.toHaveTextContent('Rentenwert')
    const bridge = screen.getByTestId('plan-statutory-bridge')
    // The statutory pension is valued at today's Rentenwert: gross and net are
    // today's euros; the nominal figure is the one re-inflated (#495).
    const statutory = p.summary!.rows.find((row) => row.key === 'statutory')!
    expect(bridge).toHaveTextContent(`${money(2400)} brutto`)
    expect(bridge).toHaveTextContent(`${money(statutory.netMonthlyReal)} netto nach Steuern und Kranken-/Pflegeversicherung, in heutigen Euro`)
    expect(bridge).toHaveTextContent(`etwa ${money(statutory.netMonthlyNominal)} in Euro des Rentenbeginns (nominal)`)
    expect(bridge).toHaveTextContent('heutigen Rentenwert')
    expect(screen.getByTestId('plan-money-basis-note')).toHaveTextContent('Gesamtbetrag und Wunschrente nutzen dieselbe Basis')
    const details = screen.getByText('Angaben & Annahmen prüfen').closest('details')
    expect(details).not.toHaveAttribute('open')
    fireEvent.click(within(line).getByRole('button', { name: 'Alle Annahmen' }))
    expect(details).toHaveAttribute('open')
    expect(details).toHaveTextContent('beides ohne Wachstum angesetzt')
  })

  it('names an assumed Rentenbeginn and any growth rate, and skips contract assumptions without a contract', () => {
    render(<PlanOverview {...props({ hasContracts: false, assumptions: {
      ...props().assumptions, retirementAgeAssumed: true, returnRate: 0.05, retirementEndAge: 90,
      salaryGrowthRate: 0.01, pensionValueGrowthRate: 0.005,
    } })} />)
    const line = screen.getByTestId('plan-assumption-line')
    expect(line).toHaveTextContent('Rentenbeginn mit 67')
    expect(line).toHaveTextContent('Einkommen 1 % p. a. über Durchschnittslohn')
    expect(line).toHaveTextContent('Rentenwert 0,5 % p. a. über Inflation')
    expect(line).not.toHaveTextContent('Rendite')
    expect(line).not.toHaveTextContent('Entnahme')
  })

  it('suppresses the assumption line and the bridge while the total is blocked', () => {
    render(<PlanOverview {...props({ assumptions: { ...props().assumptions, statutoryGrossMonthly: 2400 }, summary: { ...summary, readiness: {
      status: 'incomplete', canShowHouseholdTotal: false, reasons: [reason], blocking: [reason], assumptions: [],
    } } })} />)
    expect(screen.queryByTestId('plan-assumption-line')).not.toBeInTheDocument()
    expect(screen.queryByTestId('plan-statutory-bridge')).not.toBeInTheDocument()
  })
})
