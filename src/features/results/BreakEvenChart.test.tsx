// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { StrictMode } from 'react'
import { cleanup, render } from '@testing-library/react'
import { BreakEvenChart } from './BreakEvenChart'
import { formatLifecycleAxisEuro } from '../../utils/format'
import { lifecyclePickerLabel } from './lifecycleLabels'
import type { LifecycleSeriesResult } from './breakEvenSeries'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function lifecycleResult(productId: string, label: string): LifecycleSeriesResult {
  return {
    productId,
    label,
    rows: [],
    monthlyUserCost: 0,
    totalUserCost: 0,
    capitalAtRetirement: 0,
    grossMonthlyPayout: 0,
    netMonthlyPayout: 0,
  }
}

describe('formatLifecycleAxisEuro', () => {
  it('uses familiar euro labels across thousand and million ticks', () => {
    expect(formatLifecycleAxisEuro(0)).toBe('0 €')
    expect(formatLifecycleAxisEuro(250_000)).toBe('250 Tsd. €')
    expect(formatLifecycleAxisEuro(1_000_000)).toBe('1 Mio. €')
    expect(formatLifecycleAxisEuro(1_500_000)).toBe('1,5 Mio. €')
  })
})

describe('lifecyclePickerLabel', () => {
  it('preserves grouped portfolio product labels with contract counts', () => {
    expect(lifecyclePickerLabel(lifecycleResult('bav', 'bAV (2 Verträge)'))).toBe(
      'bAV (2 Verträge)',
    )
  })

  it('uses compact product labels for regular compare-mode products', () => {
    expect(lifecyclePickerLabel(lifecycleResult('versicherung', 'Private Rentenversicherung'))).toBe(
      'Private Rente',
    )
  })
})

// ---------------------------------------------------------------------------
// BreakEvenChart GRV contribution series
// ---------------------------------------------------------------------------

const minimalEtfResult: LifecycleSeriesResult = {
  productId: 'etf',
  label: 'ETF',
  rows: [{ age: 40, balance: 1000 }],
  monthlyUserCost: 200,
  totalUserCost: 48_000,
  capitalAtRetirement: 100_000,
  grossMonthlyPayout: 1000,
  netMonthlyPayout: 900,
}

const PRODUCT_COLORS: Record<string, string> = { etf: '#3b82f6' }

it('mounts without invalid-size warnings before layout is available', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const { container } = render(
    <StrictMode>
      <BreakEvenChart
        selectedResults={[minimalEtfResult]}
        productColors={PRODUCT_COLORS}
        startAge={40}
        retirementAge={67}
        retirementEndAge={85}
      />
    </StrictMode>,
  )
  const messages = [...warn.mock.calls, ...error.mock.calls].flat().join(' ')
  expect(messages).not.toContain('width(-1)')
  expect(container.querySelector('.chart-size-placeholder')).not.toBeNull()
  expect(container.querySelector('.recharts-surface')).toBeNull()
  expect(container.querySelector('table.sr-only')).not.toBeNull()
})

const sampleGrvContribTimeline = [
  { ageYears: 40, employeeAnnualEUR: 5_580 },
  { ageYears: 41, employeeAnnualEUR: 5_580 },
  { ageYears: 42, employeeAnnualEUR: 5_580 },
]

describe('BreakEvenChart – GRV contribution series', () => {
  it('does not render the GRV contribution legend entry when grvContributionTimeline is empty', () => {
    const { queryByText } = render(
      <BreakEvenChart
        selectedResults={[minimalEtfResult]}
        productColors={PRODUCT_COLORS}
        startAge={40}
        retirementAge={67}
        retirementEndAge={85}
        pensionBaselineType="grv"
        grvContributionTimeline={[]}
      />,
    )
    expect(queryByText('Gesetzliche Rente (zum Vergleich): eigene Beiträge kumuliert')).toBeNull()
  })
})

describe('BreakEvenChart – statutory pension reference (QA-14)', () => {
  it('names the statutory pension in full, marks it as a reference and explains it', () => {
    const { container, getByTestId } = render(
      <BreakEvenChart
        selectedResults={[minimalEtfResult]}
        productColors={PRODUCT_COLORS}
        startAge={40}
        retirementAge={67}
        retirementEndAge={85}
        singleSelection
        pensionBaselineType="grv"
        grvNetMonthlyPension={1200}
        grvContributionTimeline={sampleGrvContribTimeline}
      />,
    )
    const legend = container.querySelector('.lifecycle-legend--overlay')!
    expect(legend.textContent).not.toMatch(/\bGRV\b/)
    expect(legend.textContent).toContain('Gesetzliche Rente (zum Vergleich): Netto-Auszahlung kumuliert')
    expect(legend.textContent).toContain('Gesetzliche Rente (zum Vergleich): eigene Beiträge kumuliert')
    expect(getByTestId('lifecycle-baseline-note').textContent).toBe(
      'Die grauen Linien zeigen nur zum Vergleich deine eigenen Beiträge zur gesetzlichen Rentenversicherung bis zum Rentenbeginn '
      + 'und die Netto-Auszahlungen deiner gesetzlichen Rente ab Rentenbeginn. '
      + 'Sie gehören nicht zum ausgewählten Produkt und sind in dessen Beträgen nicht enthalten.',
    )
  })

  it('shows no reference note when no statutory pension line is drawn', () => {
    const { queryByTestId } = render(
      <BreakEvenChart
        selectedResults={[minimalEtfResult]}
        productColors={PRODUCT_COLORS}
        startAge={40}
        retirementAge={67}
        retirementEndAge={85}
        pensionBaselineType="grv"
      />,
    )
    expect(queryByTestId('lifecycle-baseline-note')).toBeNull()
  })
})
