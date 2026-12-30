import { ProductIcon } from '../../ui/ProductIcon'
import { useViewport } from '../../ui/chrome/useViewport'
import { formatCurrency, formatPercent } from '../../utils/format'
import { RIY_UNAVAILABLE, RIY_UNAVAILABLE_REASON } from '../results/riyAvailability'
import { productTaglines } from './productTaglines'
import type { VergleichTableRow } from './vergleichRows'
import { displayAtMoneyBasis, type MoneyBasis } from '../../ui/moneyBasis'

const COST_EXPLANATION = 'Effektivkosten zeigen, um wie viele Prozentpunkte pro Jahr die Kosten deine Rendite in der Ansparphase mindern. Sie berücksichtigen alle angesetzten Gebühren; Steuern und Kosten während der Auszahlung sind nicht enthalten.'

/** Cost cell content + hover reason. A genuine 0 % stays "0,00 %". */
function costDisplay(row: VergleichTableRow): { text: string; title: string | undefined } {
  if (row.effectiveAnnualCost === undefined) {
    return { text: RIY_UNAVAILABLE, title: RIY_UNAVAILABLE_REASON }
  }
  return { text: formatPercent(row.effectiveAnnualCost, 2), title: undefined }
}

interface Props {
  rows: ReadonlyArray<VergleichTableRow>
  /** User's configured retirement age — used for the "Kapital mit N" column label. */
  retirementAge: number
  moneyBasis?: MoneyBasis
  deflator?: number
}

/**
 * Vergleich 6-product comparison table (R1 rewrite).
 *
 * Desktop: 7-column table — Sparform | Wie es funktioniert | Kapital mit N |
 * Kosten p.a. | Brutto-Rente | Abzüge | Netto pro Monat.
 * Tablet: same 7 columns minus "Wie es funktioniert".
 * Phone: vertical product cards with the same six monetary fields (mirrors
 * `MVergleich` in `responsive-views.jsx`).
 *
 * Neutral: no winner highlight, no ranking badges, no row tint. The bar inside
 * the netto cell is a visual aid scaled to the row with the highest net
 * payout in the current set; the top-sorted row's bar reaches the right edge
 * as a natural consequence, not a special case. Rows arrive pre-sorted by
 * net payout desc from the parent page.
 *
 * Color guard: oxblood (`var(--rw-accent)`) is applied ONLY to the Abzüge
 * cell. The Netto value stays in default ink — direction-d treats the table
 * as a sober register, not a headline figure.
 */
export function VergleichComparisonTable({ rows, retirementAge, moneyBasis = 'nominal', deflator = 1 }: Props) {
  const viewport = useViewport()

  if (rows.length === 0) {
    return null
  }

  // Bar denominator uses the visible max; floor at 1 to keep the bar div
  // healthy even when every product produces a zero payout (synthetic test
  // edge case).
  const displayRows = rows.map((row) => ({
    ...row,
    capitalAtRetirement: displayAtMoneyBasis(row.capitalAtRetirement, moneyBasis, deflator),
    grossMonthlyPayout: displayAtMoneyBasis(row.grossMonthlyPayout, moneyBasis, deflator),
    deductionsMonthly: displayAtMoneyBasis(row.deductionsMonthly, moneyBasis, deflator),
    netMonthlyPayout: displayAtMoneyBasis(row.netMonthlyPayout, moneyBasis, deflator),
  }))
  const maxNet = Math.max(1, ...displayRows.map((r) => r.netMonthlyPayout))
  const moneyLabel = moneyBasis === 'real' ? 'Beträge in heutigen Euro.' : 'Beträge zum Rentenbeginn (nominal).'

  if (viewport === 'phone') {
    return (
      <>
      <p>{moneyLabel} {COST_EXPLANATION}</p>
      <ul className="vergleich-product-cards" aria-label="Produktvergleich">
        {displayRows.map((row) => (
          <ProductCard key={row.productId} row={row} maxNet={maxNet} retirementAge={retirementAge} />
        ))}
      </ul>
      </>
    )
  }

  return (
    <>
    <p>{moneyLabel} {COST_EXPLANATION}</p>
    <table className="vergleich-comparison-table" aria-label="Produktvergleich">
      <thead>
        <tr>
          <th scope="col">Sparform</th>
          <th scope="col" className="vergleich-col-tagline">Wie es funktioniert</th>
          <th scope="col" className="vergleich-cell--num">{`Kapital mit ${retirementAge}`}</th>
          <th scope="col" className="vergleich-cell--num">Effektivkosten p. a.</th>
          <th scope="col" className="vergleich-cell--num">Brutto-Rente</th>
          <th scope="col" className="vergleich-cell--num">Abzüge</th>
          <th scope="col" className="vergleich-cell--num vergleich-col-netto">Netto pro Monat</th>
        </tr>
      </thead>
      <tbody>
        {displayRows.map((row) => {
          const cost = costDisplay(row)
          return (
          <tr key={row.productId}>
            <td>
              <div className="vergleich-cell-product">
                <span className="vergleich-cell-product__name"><ProductIcon kind={row.productId} size="sm" />{row.label}</span>
                <span className="vergleich-cell-product__short">{row.shortLabel}</span>
              </div>
            </td>
            <td className="vergleich-cell-tagline vergleich-col-tagline">{productTaglines[row.productId]}</td>
            <td className="vergleich-cell--num">{formatCurrency(row.capitalAtRetirement, 0)}</td>
            <td className="vergleich-cell--num" title={cost.title}>{cost.text}</td>
            <td className="vergleich-cell--num">{formatCurrency(row.grossMonthlyPayout, 0)}</td>
            <td className="vergleich-cell--num vergleich-cell--abzuege">
              −{formatCurrency(row.deductionsMonthly, 0)}
            </td>
            <td className="vergleich-cell--num vergleich-col-netto">
              <div className="vergleich-cell-netto">
                <span className="vergleich-cell-netto__value">{formatCurrency(row.netMonthlyPayout, 0)}</span>
                <span className="vergleich-cell-netto__bar" aria-hidden="true">
                  <span
                    className="vergleich-cell-netto__bar-fill"
                    style={{ width: `${(row.netMonthlyPayout / maxNet) * 100}%` }}
                  />
                </span>
              </div>
            </td>
          </tr>
          )
        })}
      </tbody>
    </table>
    </>
  )
}

interface CardProps {
  row: VergleichTableRow
  maxNet: number
  retirementAge: number
}

/**
 * Phone variant: vertical card per product. Matches `MVergleich` in
 * `responsive-views.jsx` — name + short tag on the left, large mono Netto on
 * the right, full-width bar below, tagline as a single sentence, no
 * monetary-grid table columns.
 */
function ProductCard({ row, maxNet, retirementAge }: CardProps) {
  const cost = costDisplay(row)
  return (
    <li className="vergleich-product-card" data-product={row.productId}>
      <div className="vergleich-product-card__head">
        <div>
          <div className="vergleich-product-card__name"><ProductIcon kind={row.productId} size="sm" />{row.label}</div>
          <div className="vergleich-product-card__short">{row.shortLabel}</div>
        </div>
        <div>
          <div className="vergleich-product-card__netto">{formatCurrency(row.netMonthlyPayout, 0)}</div>
          <div className="vergleich-product-card__kosten" title={cost.title}>
            {row.effectiveAnnualCost === undefined ? `Effektivkosten: ${cost.text}` : `Effektivkosten ${cost.text} p. a.`}
          </div>
        </div>
      </div>
      <div className="vergleich-product-card__bar" aria-hidden="true">
        <div
          className="vergleich-product-card__bar-fill"
          style={{ width: `${(row.netMonthlyPayout / maxNet) * 100}%` }}
        />
      </div>
      <p className="vergleich-product-card__tagline">{productTaglines[row.productId]}</p>
      <dl className="vergleich-product-card__grid">
        <div>
          <dt>{`Kapital mit ${retirementAge}`}</dt>
          <dd>{formatCurrency(row.capitalAtRetirement, 0)}</dd>
        </div>
        <div>
          <dt>Brutto-Rente</dt>
          <dd>{formatCurrency(row.grossMonthlyPayout, 0)}</dd>
        </div>
        <div>
          <dt>Abzüge</dt>
          <dd className="vergleich-cell--abzuege">−{formatCurrency(row.deductionsMonthly, 0)}</dd>
        </div>
      </dl>
    </li>
  )
}
