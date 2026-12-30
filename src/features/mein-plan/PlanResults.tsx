import type { RefObject } from 'react'
import type { IncomeByAge } from '../../app/incomeByAge'
import type { PlanTarget } from '../../app/planTarget'
import { formatCurrency } from '../../utils/format'
import { statutoryNotCountedText } from './statutoryStartCopy'
import type { MoneyBasis } from '../../ui/moneyBasis'
import { IncomeByAgeChart } from './IncomeByAgeChart'
import { sourceColor } from './planColors'

export interface PlanResultsProps {
  retirementAge: number
  income: IncomeByAge
  /** Household net per month at the Rentenbeginn, in the chosen money basis. */
  total: number
  /** What the total gains through all contracts, in the chosen money basis. */
  contractsMonthly: number
  contractCount: number
  target: PlanTarget | null
  /** The target in the chosen money basis. */
  targetMonthly: number | null
  /** Net income today in the chosen money basis. */
  netToday: number | null
  moneyBasis: MoneyBasis
  basisLabel: string
  kpiRef: RefObject<HTMLDivElement | null>
}

/** The answer: three figures, what the pension is made of, and how it runs. */
export function PlanResults({
  retirementAge, income, total, target, targetMonthly, netToday, moneyBasis, basisLabel,
  contractsMonthly, contractCount, kpiRef,
}: PlanResultsProps) {
  const gap = targetMonthly === null ? null : targetMonthly - total
  const start = income.phases[0]
  const amounts = moneyBasis === 'real' ? start.real : start.nominal
  const shown = income.sources.filter(({ key }) => (amounts[key] ?? 0) >= 0.5)
  const firstEnd = income.phases[1]
  const notCounted = statutoryNotCountedText(income)
  return (
    <>
      <div className="plan-kpis" ref={kpiRef}>
        <div className="plan-kpi plan-kpi--main">
          <p className="plan-kpi__label">Deine Rente ab {retirementAge}</p>
          <p className="plan-kpi__value" data-testid="plan-total">{formatCurrency(total)}</p>
          <p className="plan-kpi__note">netto im Monat · {basisLabel}</p>
        </div>
        <div className="plan-kpi" data-testid="plan-gap">
          {gap === null || target === null ? <>
            <p className="plan-kpi__label">Deine Lücke</p>
            <p className="plan-kpi__value">—</p>
            <p className="plan-kpi__note">Trag deine Wunschrente ein.</p>
          </> : <>
            <p className="plan-kpi__label">{gap > 0.5 ? 'Dir fehlen' : 'Über deinem Wunsch'}</p>
            <p className="plan-kpi__value">{formatCurrency(Math.abs(gap))}</p>
            <p className="plan-kpi__note">{gap > 0.5 ? 'bis' : 'mehr als'} {formatCurrency(targetMonthly!)} Wunschrente{target.suggested ? ' (Vorschlag)' : ''}</p>
          </>}
        </div>
        <div className="plan-kpi" data-testid="plan-contracts-effect">
          <p className="plan-kpi__label">Vorsorge bringt</p>
          <p className="plan-kpi__value">{formatCurrency(contractsMonthly)}</p>
          <p className="plan-kpi__note">{contractCount === 0 ? 'Noch keine hinzugefügt.'
            : `aus ${contractCount === 1 ? 'einem Vertrag' : `${contractCount} Verträgen`}`}</p>
        </div>
      </div>

      <section className="plan-card" aria-labelledby="plan-income-title">
        <header className="plan-card__head">
          <h2 id="plan-income-title">So viel hast du im Monat</h2>
          {/* Without the statutory pension, "what remains" would be a figure nobody will live on. */}
          {notCounted ? <p>{notCounted}{firstEnd && ` Ab ${firstEnd.fromAge} endet eine Auszahlung.`}</p>
            : firstEnd && <p>Ab {firstEnd.fromAge} endet eine Auszahlung. Dann bleiben {formatCurrency(moneyBasis === 'real' ? firstEnd.totalReal : firstEnd.totalNominal)}.</p>}
        </header>
        <IncomeByAgeChart income={income} moneyBasis={moneyBasis} netToday={netToday} target={targetMonthly} />
        <IncomeMix sources={shown} amounts={amounts} total={total} gap={gap} />
        <p className="plan-card__foot">
          Preise {moneyBasis === 'real' ? 'von heute' : 'zum Rentenbeginn'}; Preissteigerungen nach dem Rentenbeginn sind nicht eingerechnet.
        </p>
      </section>
    </>
  )
}

/** One bar from 0 to the Wunschrente: every source, then what is missing. It is the legend, too. */
function IncomeMix({ sources, amounts, total, gap }: {
  sources: IncomeByAge['sources']
  amounts: Record<string, number>
  total: number
  gap: number | null
}) {
  const missing = gap !== null && gap > 0.5 ? gap : 0
  const scale = Math.max(1, total + missing)
  const share = (amount: number) => `${(Math.max(0, amount) / scale) * 100}%`
  return (
    <div className="plan-mix">
      <h3>Zu Rentenbeginn</h3>
      <div className="plan-mix__bar" aria-hidden="true">
        {sources.map((source) => <span key={source.key} style={{ width: share(amounts[source.key]), background: sourceColor(source) }} />)}
        {missing > 0 && <span className="plan-mix__gap" style={{ width: share(missing) }} />}
      </div>
      <ul className="plan-legend plan-legend--amounts" aria-label="Deine Rentenquellen">
        {sources.map((source) => <li key={source.key}>
          <i className="plan-swatch" style={{ background: sourceColor(source) }} aria-hidden="true" />
          <span>{source.label}</span><strong>{formatCurrency(amounts[source.key])}</strong>
        </li>)}
        {missing > 0 && <li>
          <i className="plan-swatch plan-mix__gap" aria-hidden="true" />
          <span>Fehlt zum Wunsch</span><strong>{formatCurrency(missing)}</strong>
        </li>}
      </ul>
    </div>
  )
}
