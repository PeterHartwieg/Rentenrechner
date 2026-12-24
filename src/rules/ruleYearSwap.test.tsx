// @vitest-environment jsdom
/**
 * Permanent guard for the annual swap: runs user-facing surfaces with the
 * OTHER compiled year active. A surface that hardcodes the year fails here
 * long before 1 January. The full rehearsal is `npm run test:rollover`.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runCombineSimulation } from '../app/useCombineSimulation'
import { defaultAssumptions, defaultProfile } from '../data/defaultScenario'
import { simulateRetirementComparison } from '../engine/simulate'
import { PrintReport } from '../features/results/PrintReport'
import { DisclaimerBanner } from '../features/workspace/DisclaimerBanner'
import { migrateV1ToV2 } from '../storage'
import { buildCombinePortfolioCsv, buildExportCsv } from '../utils/csvExport'
import { activeRules, activeRulesMetadata, de2026Rules, de2027Rules, RULES_YEAR, ruleValueYear } from './index'

vi.mock('./active', async (importOriginal) => {
  const shipped = await importOriginal<typeof import('./active')>()
  const { de2026Rules, de2026RulesMetadata } = await import('./de2026')
  const { de2027Rules, de2027RulesMetadata } = await import('./de2027')
  return shipped.activeRules.year === 2026
    ? { activeRules: de2027Rules, activeRulesMetadata: de2027RulesMetadata }
    : { activeRules: de2026Rules, activeRulesMetadata: de2026RulesMetadata }
})

const OTHER_YEAR = RULES_YEAR === 2027 ? 2026 : 2027
const v1 = () => [structuredClone(defaultProfile), structuredClone(defaultAssumptions)] as unknown as
  [Record<string, unknown>, Record<string, unknown>]

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it('swaps rules, metadata and RULES_YEAR together', () => {
  expect(activeRules.year).toBe(RULES_YEAR)
  expect(activeRulesMetadata.ruleYear).toBe(RULES_YEAR)
})

describe('exports and disclaimers name the active rule year', () => {
  /** The disclaimer block: first section of the file, one cell per line. */
  const disclaimerCells = (csv: string) => csv.split('\n').slice(0, 4).map(line => line.replace(/^"|"$/g, ''))

  function expectDisclaimer(cells: string[]) {
    expect(cells[0]).toBe('Hinweis')
    expect(cells[2]).toBe(`Diese Berechnung ist eine Modellrechnung mit Stand ${RULES_YEAR} und ersetzt keine individuelle Beratung.`)
    expect(cells[3]).toContain(`auf den Stand ${RULES_YEAR} fixiert`)
  }

  it('compare-mode CSV', () => {
    expectDisclaimer(disclaimerCells(buildExportCsv({
      products: [], bavAnnualTaxSvSavings: 0, bavProfile: defaultProfile, bavKvdrMember: true,
      bavOtherAnnualIncome: 0, insuranceTaxMode: 'halbeinkuenfte', equityPartialExemption: 0.3,
      insuranceOtherAnnualIncome: 0, rules: activeRules, inflationRate: 0.02,
    })))
  })

  it('combine-mode CSV', () => {
    const bundle = runCombineSimulation(migrateV1ToV2(...v1()), activeRules)
    expectDisclaimer(disclaimerCells(buildCombinePortfolioCsv({
      perInstance: bundle.perInstance, combinedByScenarioId: bundle.combinedByScenarioId, scenarioLabels: { basis: 'Basis' },
    })))
  })

  it.each([false, true])('print report (combineMode: %s), disclaimer first', (combineMode) => {
    const bundle = runCombineSimulation(migrateV1ToV2(...v1()), activeRules)
    const { container } = render(
      <PrintReport
        profile={defaultProfile}
        assumptions={defaultAssumptions}
        simulation={simulateRetirementComparison(defaultProfile, defaultAssumptions, activeRules)}
        combineMode={combineMode}
        portfolio={{ perInstance: bundle.perInstance, combinedByScenarioId: bundle.combinedByScenarioId, scenarioLabels: { basis: 'Basis' } }}
      />,
    )
    const report = container.querySelector('#print-report')!
    expect(report.firstElementChild!.classList.contains('pr-disclaimer-top')).toBe(true)
    expect(report.firstElementChild!.textContent).toContain(`Stand ${RULES_YEAR}`)
    expect(report.textContent).toContain(`RentenWiki.de Deutschland ${RULES_YEAR}`)
    expect(report.textContent).toContain(`Rechtsstand ${RULES_YEAR}`)
    expect(report.textContent).not.toMatch(new RegExp(`(Stand|stand|Deutschland) ${OTHER_YEAR}`))
  })

  it('disclaimer banner', () => {
    render(<DisclaimerBanner />)
    fireEvent.click(screen.getByRole('button', { name: /Weitere Details/ }))
    expect(screen.getByRole('note').textContent).toContain(`Stand ${RULES_YEAR}`)
  })
})

describe('saved v1 state', () => {
  it('starts migrated contracts in the rule year, not the calendar year', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    for (const calendarYear of [RULES_YEAR - 1, RULES_YEAR + 1]) {
      vi.setSystemTime(new Date(`${calendarYear}-06-15T12:00:00`))
      const { bav, etf, altersvorsorgedepot } = migrateV1ToV2(...v1()).baseline.assumptions
      expect([bav[0], etf[0], altersvorsorgedepot[0]].map(c => c.contractStartYear))
        .toEqual([RULES_YEAR, RULES_YEAR, RULES_YEAR])
    }
  })
})

describe('ruleValueYear', () => {
  it('dates a carried-forward value to the year it was set for', () => {
    // 2027 carries the 2026 Basiszins until the BMF publishes the new one.
    const basiszins = (r: typeof de2026Rules) => r.capitalGains.basiszins
    const expected = basiszins(de2027Rules) === basiszins(de2026Rules) ? 2026 : 2027
    expect(ruleValueYear(basiszins, de2027Rules)).toBe(expected)
    expect(ruleValueYear(basiszins, de2026Rules)).toBe(2026)
  })

  it('dates a changed value to its own year', () => {
    expect(ruleValueYear(r => r.socialSecurity.pensionCapYear, de2027Rules)).toBe(2027)
  })
})
