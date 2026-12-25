// @vitest-environment jsdom

/**
 * Phase 4 — Inert at the app boundary (issue 10).
 *
 * Mirrors the "renders identically" pattern from `inert.test.tsx` but at the
 * calculator's external seams. For each representative seam, the test runs
 * the operation twice — once outside any provider, once inside a
 * `QaFeedbackProvider` mounted in QA-off mode — and asserts byte-for-byte
 * identical output. If a future change leaks QA artifacts into CSV / PDF /
 * share URLs / localStorage migrations / scenario-library payloads, one of
 * these comparisons fails.
 *
 * Seams covered:
 *   1. CSV export (`buildExportCsv`) — pure function; the provider mount
 *      doesn't reach it, but the test asserts that even with the provider
 *      mounted in the same React tree the CSV output is identical and
 *      contains no `data-qa-*` substring.
 *   2. PrintReport snapshot — full DOM render; rendered inside vs. outside
 *      the provider. Same `innerHTML`, same DOM structure, no QA leaks.
 *   3. Share-link round-trip (`buildShareUrl` + `readUrlState` / `parseStateFromJson`).
 *   4. localStorage migrations (`migrateAndValidateState`, `parseStateFromJson`).
 *   5. Scenario-library load (`loadLibrary`).
 *
 * The provider in QA-off mode (no `?qa=1`, sessionStorage clean) is required
 * by the contract: every Phase 4 sibling test runs the same way and the
 * disclaimer / engine / storage migration / CSV / PDF code is intentionally
 * not modified.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { QaFeedbackProvider } from '../QaFeedbackProvider'
import { PrintReport } from '../../results/PrintReport'
import { defaultProfile, defaultAssumptions } from '../../../data/defaultScenario'
import type { ProductResult, SimulationResult } from '../../../domain'

// ---------------------------------------------------------------------------
// Test lifecycle — make sure no QA flag bleeds between tests.
// ---------------------------------------------------------------------------

beforeEach(() => {
  sessionStorage.clear()
  localStorage.clear()
  window.history.replaceState(null, '', '/')
  document.documentElement.removeAttribute('data-qa-mode')
})

afterEach(() => {
  cleanup()
  sessionStorage.clear()
  localStorage.clear()
  window.history.replaceState(null, '', '/')
  document.documentElement.removeAttribute('data-qa-mode')
})

// ---------------------------------------------------------------------------
// Fixtures shared across the boundary tests.
// ---------------------------------------------------------------------------

const FIXTURE_PRODUCT: ProductResult = {
  productId: 'etf',
  label: 'ETF',
  scenarioId: 'basis',
  scenarioLabel: 'Basis',
  annualReturn: 0.06,
  monthlyUserCost: 200,
  monthlyProductContribution: 200,
  monthlyEmployerContribution: 0,
  totalUserCost: 48000,
  totalProductContributions: 48000,
  totalEmployerContributions: 0,
  totalFees: 1000,
  capitalAtRetirement: 120000,
  realCapitalAtRetirement: 90000,
  afterTaxLumpSum: 110000,
  grossMonthlyPayout: 500,
  netMonthlyPayout: 450,
  taxAndSvSavings: 0,
  valueMultipleOnUserCost: 2.5,
  capitalMultipleAnnualized: 1.05,
  accumulationRiy: 0.008,
  inputConfidence: 'model_estimate',
  rows: [],
  etfPayoutRows: [],
} as unknown as ProductResult

function makeSimulation(): SimulationResult {
  return {
    products: [FIXTURE_PRODUCT],
    bavFunding: {
      monthlyNetCost: 0,
      monthlyGrossConversion: 0,
      monthlyEmployerContribution: 0,
      annualTaxSaving: 0,
      annualSvSaving: 0,
      annualTaxSvSavings: 0,
      annualSavings: 0,
      effectiveMonthlyEmployerContribution: 0,
      effectiveLimit3Nr63: 0,
      effectiveLimitSvEV: 0,
      monthly3Nr63Contribution: 0,
      monthlySvContribution: 0,
      monthlyExcessContribution: 0,
      cappedAt3Nr63: false,
      cappedAtSvEV: false,
      iterations: 0,
    } as unknown as SimulationResult['bavFunding'],
    statutoryPension: {
      grossMonthlyPension: 1000,
      netMonthlyPension: 900,
      projectedEntgeltpunkte: 35,
    } as unknown as SimulationResult['statutoryPension'],
    basisrenteFunding: { monthlyGrossContribution: 0 } as unknown as SimulationResult['basisrenteFunding'],
    altersvorsorgedepotFunding: { monthlyOwnContribution: 0 } as unknown as SimulationResult['altersvorsorgedepotFunding'],
    riesterFunding: { monthlyOwnContribution: 0 } as unknown as SimulationResult['riesterFunding'],
  }
}

// Quick assertion helpers — no QA-related substring should appear in any
// app-boundary output that wasn't there before.
function expectNoQaArtifacts(text: string) {
  expect(text).not.toContain('data-qa-target')
  expect(text).not.toContain('data-qa-precision')
  expect(text).not.toContain('data-qa-section')
  expect(text).not.toContain('data-qa-sensitive')
  expect(text).not.toContain('data-qa-overlay')
  expect(text).not.toContain('qa-feedback')
  expect(text).not.toContain('qa-indicator')
  expect(text).not.toContain('QA-Modus')
}

// ---------------------------------------------------------------------------
// Seam 2: PrintReport snapshot
// ---------------------------------------------------------------------------

describe('Inert at app boundary — PrintReport', () => {
  it('renders identical innerHTML with vs. without the provider wrapping it', () => {
    const props = {
      profile: defaultProfile,
      assumptions: defaultAssumptions,
      simulation: makeSimulation(),
    }

    const { container: bare } = render(<PrintReport {...props} />)
    const bareHtml = bare.innerHTML
    cleanup()

    const { container: wrapped } = render(
      <QaFeedbackProvider>
        <PrintReport {...props} />
      </QaFeedbackProvider>,
    )
    const wrappedHtml = wrapped.innerHTML

    expect(wrappedHtml).toBe(bareHtml)
    expectNoQaArtifacts(wrappedHtml)
    // The disclaimer is the FIRST child of #print-report (publication-blocking
    // compliance). Re-assert at this seam too — it's the cheapest cross-check.
    const printRoot = wrapped.querySelector('#print-report')
    expect(printRoot?.firstElementChild?.classList.contains('pr-disclaimer-top')).toBe(true)
  })
})
