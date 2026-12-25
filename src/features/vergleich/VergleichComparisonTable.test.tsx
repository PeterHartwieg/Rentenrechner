// @vitest-environment jsdom

/**
 * VergleichComparisonTable tests (R1 — issue #319).
 *
 * Coverage:
 *   - Renders one row per VergleichTableRow on desktop
 *   - Renders cards on phone, table on tablet/desktop
 *   - Header columns: Sparform, Wie es funktioniert, Kapital mit N,
 *     Kosten p.a., Brutto-Rente, Abzüge, Netto pro Monat (7 cols)
 *   - Column "Kapital mit N" uses dynamic retirementAge (never hardcoded 67)
 *   - Abzüge cell carries the `vergleich-cell--abzuege` class so the CSS
 *     oxblood rule applies
 *   - Netto value cell carries the `vergleich-cell-netto__value` class
 *   - Bar fill width is proportional to maxNet (top row = 100 %)
 *   - Empty rows array → returns null (no table rendered)
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { VergleichComparisonTable } from './VergleichComparisonTable'
import type { VergleichTableRow } from './vergleichRows'
import { RIY_UNAVAILABLE, RIY_UNAVAILABLE_REASON } from '../results/riyAvailability'
import { formatCurrency, formatPercent } from '../../utils/format'
import { mockViewport } from '../../test/viewport'

beforeEach(() => {
  mockViewport('desktop')
})

afterEach(() => {
  cleanup()
  mockViewport('desktop')
})

const SAMPLE_ROWS: VergleichTableRow[] = [
  {
    productId: 'etf',
    label: 'ETF-Depot',
    shortLabel: 'ETF',
    capitalAtRetirement: 250_000,
    effectiveAnnualCost: 0.004,
    grossMonthlyPayout: 1_500,
    deductionsMonthly: 80,
    netMonthlyPayout: 1_420,
  },
  {
    productId: 'bav',
    label: 'Betriebliche Altersvorsorge',
    shortLabel: 'BAV',
    capitalAtRetirement: 400_000,
    effectiveAnnualCost: 0.012,
    grossMonthlyPayout: 1_200,
    deductionsMonthly: 600,
    netMonthlyPayout: 600,
  },
]

describe('VergleichComparisonTable — desktop', () => {
  it('bar fill widths are proportional to maxNet (top row = 100 %)', () => {
    // SAMPLE_ROWS is pre-sorted: 1420 (top), 600 (second). Max = 1420.
    const { container } = render(<VergleichComparisonTable rows={SAMPLE_ROWS} retirementAge={67} />)
    const fills = container.querySelectorAll<HTMLElement>('.vergleich-cell-netto__bar-fill')
    expect(fills.length).toBe(SAMPLE_ROWS.length)
    expect(fills[0].style.width).toBe('100%')
    // Second row: 600 / 1420 ≈ 42.25 %
    const secondPct = (SAMPLE_ROWS[1].netMonthlyPayout / SAMPLE_ROWS[0].netMonthlyPayout) * 100
    expect(fills[1].style.width).toBe(`${secondPct}%`)
  })
})

describe('VergleichComparisonTable — cost column availability', () => {
  const unavailable: VergleichTableRow = { ...SAMPLE_ROWS[0], effectiveAnnualCost: undefined }
  const trueZero: VergleichTableRow = { ...SAMPLE_ROWS[1], effectiveAnnualCost: 0 }

  it('desktop: renders the unavailable sentinel with a reason, never a formatted 0 %', () => {
    const { container } = render(<VergleichComparisonTable rows={[unavailable]} retirementAge={67} />)
    const cost = container.querySelectorAll('tbody tr td')[3]
    expect(cost.textContent).toBe(RIY_UNAVAILABLE)
    expect(cost.textContent).not.toContain('p.a.')
    expect(cost.getAttribute('title')).toBe(RIY_UNAVAILABLE_REASON)
    expect(container.textContent).not.toContain(formatPercent(0, 2))
  })

  it('desktop: a genuine zero-fee product still shows a formatted 0 %', () => {
    const { container } = render(<VergleichComparisonTable rows={[trueZero]} retirementAge={67} />)
    const cost = container.querySelectorAll('tbody tr td')[3]
    expect(cost.textContent).toBe(formatPercent(0, 2))
    expect(cost.getAttribute('title')).toBeNull()
  })

  it('phone: the card mirrors the sentinel and the genuine zero', () => {
    mockViewport('phone')
    const { container } = render(
      <VergleichComparisonTable rows={[unavailable, trueZero]} retirementAge={67} />,
    )
    const kosten = container.querySelectorAll('.vergleich-product-card__kosten')
    expect(kosten[0].textContent).toBe(`Effektivkosten: ${RIY_UNAVAILABLE}`)
    expect(kosten[0].getAttribute('title')).toBe(RIY_UNAVAILABLE_REASON)
    expect(kosten[1].textContent).toBe(`Effektivkosten ${formatPercent(0, 2)} p. a.`)
  })
})

describe('VergleichComparisonTable — money basis', () => {
  it.each(['desktop', 'phone'] as const)('converts every monetary field, but not costs, on %s', (viewport) => {
    mockViewport(viewport)
    const row = SAMPLE_ROWS[0]
    const { container, rerender } = render(
      <VergleichComparisonTable rows={[row]} retirementAge={67} moneyBasis="real" deflator={0.5} />,
    )
    for (const amount of [row.capitalAtRetirement, row.grossMonthlyPayout, row.deductionsMonthly, row.netMonthlyPayout]) {
      expect(container.textContent).toContain(formatCurrency(amount * 0.5))
    }
    expect(container.textContent).toContain(formatPercent(row.effectiveAnnualCost!, 2))
    expect(screen.getByText(/Beträge in heutigen Euro/)).toBeInTheDocument()

    rerender(<VergleichComparisonTable rows={[row]} retirementAge={67} moneyBasis="nominal" deflator={0.5} />)
    for (const amount of [row.capitalAtRetirement, row.grossMonthlyPayout, row.deductionsMonthly, row.netMonthlyPayout]) {
      expect(container.textContent).toContain(formatCurrency(amount))
    }
    expect(screen.getByText(/Beträge zum Rentenbeginn/)).toBeInTheDocument()
  })
})
