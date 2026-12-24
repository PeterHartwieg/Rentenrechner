import type { DurationDescriptor, PlanSourceRow } from '../../app/planSummary'
import { firstAgeBelowTarget, retirementIncomeAt, type RetirementIncomeTimeline } from '../../engine/retirementIncomeTimeline'
import { formatCurrency } from '../../utils/format'
import { checkpointAges, isPayingAt } from './durationCheckpoints'
import { statutoryNotPayableRowText } from './statutoryStartCopy'
import './PlanOverview.css'

/** Shared copy component: duration is supplied by state, never inferred from product. */
export function PlanDurationText({ duration }: { duration: DurationDescriptor }) {
  switch (duration.kind) {
    case 'lifelong': return <>Lebenslang</>
    case 'fixed-term': return <>Für {duration.years} Jahre · bis Alter {duration.endAge}</>
    case 'drawdown-shared-horizon': return <>Entnahme geplant bis Alter {duration.endAge} · gemeinsame Annahme</>
    case 'avd-plan': return <>Auszahlplan bis Alter {duration.endAge}</>
  }
}

export interface PlanDurationSummaryProps {
  rows: readonly PlanSourceRow[]
  onEditSharedHorizon: () => void
  onOpenKapital: () => void
  /** Adds the retirement age as the first checkpoint column. */
  retirementAge?: number
  /** Wunschrente in heutigen Euro, shown next to the checkpoints for orientation. */
  targetMonthly?: number
  /**
   * Whether per-source euro amounts may appear at all. The caller derives this
   * from the household readiness (`canShowHouseholdTotal` and no error /
   * incomplete state), the same guard `PlanOverview` uses. Row nets are the
   * output of one household-level tax + KV/PV run, so they are meaningless
   * while that run is blocked, even when individual rows carry a number.
   */
  canShowAmounts: boolean
  /** Household net per age. Omitted when it cannot be stated honestly; the view then names sources only. */
  incomeTimeline?: RetirementIncomeTimeline
}

/**
 * Which money keeps coming, and until when.
 *
 * The household total is one aggregate tax + KV/PV run (`planSummary.ts`
 * invariant 1), so the income left after a source ends is not the total minus
 * that source's row. The totals per age therefore come from `incomeTimeline`,
 * which repeats that run per age, and never from adding up rows here. Without
 * a timeline the table only names the sources still paying at each age.
 *
 * Amounts are gated by `canShowAmounts` only; the duration text and the
 * paying / ended markers stay useful without them.
 */
export function PlanDurationSummary({ rows, onEditSharedHorizon, onOpenKapital, retirementAge, targetMonthly, canShowAmounts, incomeTimeline }: PlanDurationSummaryProps) {
  const sharedRows = rows.filter((row) => row.duration.kind === 'drawdown-shared-horizon')
  const ages = checkpointAges(retirementAge)
  const ending = rows
    .filter((row) => row.duration.kind !== 'lifelong' && !row.notPayableAtRetirement)
    .map((row) => ({ row, endAge: (row.duration as Exclude<DurationDescriptor, { kind: 'lifelong' }>).endAge }))
    .sort((a, b) => a.endAge - b.endAge)
  const firstEnding = ending[0]
  const rowAmount = (row: PlanSourceRow): number | null =>
    canShowAmounts && row.status !== 'unknown' && !row.notPayableAtRetirement && Number.isFinite(row.netMonthlyReal) ? row.netMonthlyReal : null
  const firstEndingAmount = firstEnding ? rowAmount(firstEnding.row) : null
  const timeline = canShowAmounts ? incomeTimeline : undefined
  const netAt = (age: number): string => {
    const point = timeline && retirementIncomeAt(timeline, age)
    return point ? formatCurrency(point.netMonthlyReal) : '—'
  }
  const targetMissedAge = timeline && targetMonthly ? firstAgeBelowTarget(timeline, targetMonthly) : null
  return (
    <section className="plan-overview plan-duration-summary">
      <h1>Wie lange kommt welches Geld?</h1>
      <p>Der Gesamtbetrag gilt nicht automatisch ein Leben lang.</p>
      <ul className="plan-overview__sources">
        {rows.map((row) => <li key={row.key} className="plan-duration-summary__row">
          <strong>{row.label}</strong>
          <span>{row.notPayableAtRetirement ? statutoryNotPayableRowText(row.notPayableAtRetirement) : <PlanDurationText duration={row.duration} />}</span>
          <small>{row.notPayableAtRetirement
            ? 'Bei diesem Rentenbeginn rechnen wir ohne gesetzliche Rente.'
            : row.duration.kind === 'lifelong'
            ? 'Eine lebenslange Auszahlung ist hier angenommen.'
            : 'Danach endet diese Auszahlung.'}</small>
        </li>)}
      </ul>
      {firstEnding && <div className="plan-overview__notice" role="note" data-testid="plan-duration-cutoff">
        <p><strong>Ab Alter {firstEnding.endAge} fällt {firstEnding.row.label} weg</strong>
          {firstEndingAmount !== null
            ? <> ({formatCurrency(firstEndingAmount)} pro Monat in heutigen Euro, Stand Rentenbeginn)</>
            : null}.
          {' '}{timeline && retirementIncomeAt(timeline, firstEnding.endAge)
            ? <>Zusammen bleiben dann rund {netAt(firstEnding.endAge)} netto pro Monat in heutigen Euro. Steuer und Krankenversicherung sind dafür neu berechnet.</>
            : <>Was danach netto bleibt, hängt von Steuer und Krankenversicherung auf die übrigen Einkünfte ab. Diese Summe rechnen wir hier nicht aus; die Tabelle zeigt, welche Quellen dann noch zahlen.</>}</p>
      </div>}
      {timeline && targetMonthly !== undefined && targetMissedAge !== null && targetMissedAge > timeline.retirementAge
        && <div className="plan-overview__notice" role="note" data-testid="plan-duration-target-missed">
          <p>Dein Wunsch von {formatCurrency(targetMonthly)} wird ab Alter {targetMissedAge} nicht mehr erreicht.</p>
        </div>}
      {rows.length > 0 && <div className="plan-duration-summary__scroll" role="region" aria-label="Quellen je Alter" tabIndex={0}>
        <table className="plan-duration-summary__table" data-testid="plan-duration-checkpoints">
          <caption>Welche Quelle zahlt noch? Beträge pro Monat in heutigen Euro, Stand Rentenbeginn.</caption>
          <thead>
            <tr>
              <th scope="col">Quelle</th>
              <th scope="col" className="plan-duration-summary__num">Ab Rentenbeginn</th>
              {ages.map((age) => <th key={age} scope="col" className="plan-duration-summary__num">Mit {age}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const amount = rowAmount(row)
              return <tr key={row.key}>
              <th scope="row">{row.label}</th>
              <td className="plan-duration-summary__num">{amount !== null ? formatCurrency(amount) : '—'}</td>
              {ages.map((age) => {
                // QA-08: a statutory pension the model cannot start is never "zahlt".
                const paying = !row.notPayableAtRetirement && isPayingAt(row.duration, age)
                return <td key={age} className="plan-duration-summary__num" data-paying={paying ? 'true' : 'false'}>
                  <span aria-hidden="true">{paying ? '●' : '–'}</span>
                  <span className="plan-duration-summary__sr">{paying ? 'zahlt' : row.notPayableAtRetirement ? 'nicht eingerechnet' : 'endet vorher'}</span>
                </td>
              })}
              </tr>
            })}
          </tbody>
          {(timeline || (targetMonthly !== undefined && targetMonthly > 0)) && <tfoot>
            {timeline && <tr data-testid="plan-duration-household-net">
              <th scope="row">Zusammen netto im jeweiligen Alter</th>
              <td className="plan-duration-summary__num">{netAt(timeline.retirementAge)}</td>
              {ages.map((age) => <td key={age} className="plan-duration-summary__num">{netAt(age)}</td>)}
            </tr>}
            {targetMonthly !== undefined && targetMonthly > 0 && <tr>
              <th scope="row">Dein Wunsch</th>
              <td className="plan-duration-summary__num">{formatCurrency(targetMonthly)}</td>
              {ages.map((age) => <td key={age} className="plan-duration-summary__num"><span aria-hidden="true">●</span><span className="plan-duration-summary__sr">gilt weiter</span></td>)}
            </tr>}
          </tfoot>}
        </table>
      </div>}
      {sharedRows.length > 0 && <div className="plan-overview__notice">
        <p>Die gemeinsame Entnahmedauer gilt für {sharedRows.map((row) => row.label).join(', ')}.</p>
        <button type="button" className="plan-overview__link" onClick={onEditSharedHorizon}>Gemeinsame Entnahmedauer ändern</button>
      </div>}
      <button type="button" className="plan-overview__link" onClick={onOpenKapital}>Kapital im Verlauf ansehen →</button>
    </section>
  )
}
