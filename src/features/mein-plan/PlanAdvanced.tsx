import { useEffect, type ReactNode } from 'react'
import type { GermanRules } from '../../domain'
import type { Workspace } from '../../domain/workspace'
import type { CombinedResult } from '../../engine/portfolioCombine'
import type { IncomeByAge } from '../../app/incomeByAge'
import type { PlanSummary } from '../../app/planSummary'
import type { ReadinessReason } from '../../app/resultReadiness'
import { ROUTES, type Route } from '../../app/useRoute'
import { RouteLink } from '../../ui/chrome/RouteLink'
import { MoneyBasisSelector } from '../../ui/MoneyBasisSelector'
import { PLAN_MONEY_BASIS_NOTE, type MoneyBasis } from '../../ui/moneyBasis'
import { formatCurrency } from '../../utils/format'
import { selectPlanOffers } from './planOffers'
import { SensitivitySection } from './SensitivitySection'

export interface PlanAdvancedProps {
  open: boolean
  onToggle: (open: boolean) => void
  workspace: Workspace
  summary: PlanSummary
  canShow: boolean
  income: IncomeByAge | null
  combined: CombinedResult | undefined
  /** Gross statutory pension at the Rentenbeginn in today's euros. */
  statutoryGrossMonthly: number
  rules: GermanRules
  scenarioId: string
  moneyBasis: MoneyBasis
  onMoneyBasisChange: (basis: MoneyBasis) => void
  navigate: (target: Route, search?: string, hash?: string) => void
  assumptionControls: ReactNode
  recommendation: ReactNode
  onReviewOffer: (instanceId: string) => void
  onAnswer: (reason: ReadinessReason) => void
  details: ReactNode
}

/**
 * The one place for everything a first look does not need: assumptions, what-if
 * questions, offers, tables, exports and the links to the detailed pages. Its
 * content mounts on open, so the extra simulations cost nothing before.
 */
export function PlanAdvanced(props: PlanAdvancedProps) {
  const { open, workspace, summary, canShow, income, combined, navigate, moneyBasis } = props
  const hasContracts = summary.rows.some((row) => row.instanceId !== undefined)
  const offers = selectPlanOffers(workspace)
  useEffect(() => {
    if (open && window.location.hash === '#mein-plan-sensitivitaet') {
      document.getElementById('mein-plan-sensitivitaet')?.scrollIntoView?.()
    }
  }, [open])
  const statutory = summary.rows.find((row) => row.key === 'statutory')
  return (
    <details className="plan-advanced" id="erweitert" data-motion="advanced" open={open} onToggle={(event) => props.onToggle(event.currentTarget.open)}>
      <summary>
        <strong>Erweitert</strong>
        <small>Annahmen, Was-wäre-wenn, Tabellen, Export</small>
      </summary>
      {open && <div className="plan-advanced__body">
        <section aria-labelledby="plan-advanced-assumptions">
          <h2 id="plan-advanced-assumptions">Annahmen</h2>
          {/* Without inflation both bases are the same amount. */}
          {workspace.baseline.assumptions.inflationRate !== 0
            && <MoneyBasisSelector value={moneyBasis} onChange={props.onMoneyBasisChange} />}
          {props.assumptionControls}
          {summary.readiness.assumptions.length > 0 && <ul className="plan-reasons" aria-label="Verwendete Annahmen">
            {summary.readiness.assumptions.map((reason, index) => <li key={`${reason.code}-${reason.instanceId ?? index}`}>
              <button type="button" className="plan-link" onClick={() => props.onAnswer(reason)}>{reason.label}</button>
            </li>)}
          </ul>}
          {canShow && statutory && props.statutoryGrossMonthly > 0 && <p className="plan-muted" data-testid="plan-statutory-bridge">
            {statutory.label}: {formatCurrency(props.statutoryGrossMonthly)} brutto sind {formatCurrency(statutory.netMonthlyReal)} netto, in heutigen Euro.
          </p>}
          <p className="plan-muted">{PLAN_MONEY_BASIS_NOTE}</p>
        </section>

        <section id="mein-plan-sensitivitaet" aria-labelledby="plan-advanced-what-if">
          <h2 id="plan-advanced-what-if">Was wäre, wenn …?</h2>
          {canShow && hasContracts && combined
            ? <SensitivitySection workspace={workspace} baselineCombined={combined} rules={props.rules} scenarioId={props.scenarioId} />
            : <p className="plan-muted">{canShow ? 'Füge zuerst eine Vorsorge hinzu.' : 'Dafür fehlen noch Angaben.'}</p>}
          {props.recommendation}
          {(hasContracts || workspace.whatIfs.length > 0) && <p>
            <RouteLink to={ROUTES.alternativen} navigate={navigate}>
              {workspace.whatIfs.length > 0 ? `Gespeicherte Alternativen (${workspace.whatIfs.length})` : 'Größere Änderung ausprobieren'}
            </RouteLink>
          </p>}
        </section>

        {offers.length > 0 && <section aria-labelledby="plan-advanced-offers" data-testid="plan-offers">
          <h2 id="plan-advanced-offers">Angebote</h2>
          <p className="plan-muted">Noch nicht abgeschlossen, zählen nicht mit.</p>
          <ul className="plan-offers">
            {offers.map((offer) => <li key={offer.instanceId}>
              <span><strong>{offer.label}</strong>{offer.contributionMonthly !== null && <> · {formatCurrency(offer.contributionMonthly)} im Monat</>}</span>
              <span className="plan-actions">
                <button type="button" className="plan-button" aria-label={`Angebot prüfen: ${offer.label}`} onClick={() => props.onReviewOffer(offer.instanceId)}>Angebot prüfen</button>
                <RouteLink to={ROUTES.vertragBearbeiten(offer.instanceId)} navigate={navigate} aria-label={`Angebot bearbeiten: ${offer.label}`}>Bearbeiten</RouteLink>
              </span>
            </li>)}
          </ul>
        </section>}

        <section aria-labelledby="plan-advanced-tables">
          <h2 id="plan-advanced-tables">Tabellen und Export</h2>
          {income && <IncomeTable income={income} moneyBasis={moneyBasis} />}
          {props.details}
        </section>

        <nav aria-label="Ausführliche Seiten" className="plan-advanced__links">
          <RouteLink to={ROUTES.eingaben} navigate={navigate}>Alle Angaben</RouteLink>
          <RouteLink to={ROUTES.eingabenProdukte} navigate={navigate}>Alle Vertragsfelder</RouteLink>
          <RouteLink to={ROUTES.kapital} search={`?scenario=${encodeURIComponent(props.scenarioId)}`} navigate={navigate}>Kapital im Verlauf</RouteLink>
          <RouteLink to={ROUTES.methode} navigate={navigate}>So rechnen wir</RouteLink>
        </nav>
      </div>}
    </details>
  )
}

/** The income chart as a table: one row per stretch of years that shows the same amounts. */
function IncomeTable({ income, moneyBasis }: { income: IncomeByAge; moneyBasis: MoneyBasis }) {
  const { sources, years, statutoryNotCounted } = income
  const rows: { from: number; to: number; cells: string[] }[] = []
  for (const year of years) {
    const by = moneyBasis === 'real' ? year.real : year.nominal
    const total = moneyBasis === 'real' ? year.totalReal : year.totalNominal
    const cells = [
      ...sources.map(({ key }) => key === 'statutory' && statutoryNotCounted ? 'nicht eingerechnet'
        : by[key] === undefined ? '–' : formatCurrency(by[key])),
      // Nothing left but a pension that is not counted: no figure, not 0 €. A
      // cost without income (private health insurance) is a figure and stays.
      statutoryNotCounted && Math.abs(total) < 0.5 ? '–' : formatCurrency(total),
    ]
    const last = rows.at(-1)
    if (last && last.cells.every((cell, index) => cell === cells[index])) last.to = year.age
    else rows.push({ from: year.age, to: year.age, cells })
  }
  return (
    <div className="plan-table-scroll" role="region" aria-label="Einkommen nach Alter, Tabelle" tabIndex={0}>
      <table className="plan-table" data-testid="plan-income-table">
        <caption>Netto im Monat nach Alter</caption>
        <thead><tr>
          <th scope="col">Alter</th>
          {sources.map((source) => <th scope="col" key={source.key}>{source.label}</th>)}
          <th scope="col">{statutoryNotCounted ? 'Zusammen, ohne gesetzliche Rente' : 'Zusammen'}</th>
        </tr></thead>
        <tbody>
          {rows.map(({ from, to, cells }, index) => <tr key={from}>
            <th scope="row">{index === rows.length - 1 ? `ab ${from}` : from === to ? from : `${from} bis ${to}`}</th>
            {cells.map((cell, column) => <td key={sources[column]?.key ?? 'total'}>{cell}</td>)}
          </tr>)}
        </tbody>
      </table>
    </div>
  )
}
