import { useMemo, type ReactNode } from 'react'
import type { GermanRules } from '../../domain'
import type { Workspace } from '../../domain/workspace'
import type { CombinedResult } from '../../engine/portfolioCombine'
import { formatCurrency, formatPercent } from '../../utils/format'
import {
  sensitivityIfReturnScenario,
  sensitivityIfRetirementAge,
  sensitivityIfInflation,
  sensitivityIfEtfBump,
  type SensitivityRowResult,
} from './sensitivitySelectors'
import {
  SENSITIVITY_RETURN_KONSERVATIV_ID,
  SENSITIVITY_RETIREMENT_AGE_DELAY,
  SENSITIVITY_INFLATION_RATE,
  SENSITIVITY_ETF_CONTRIBUTION_BUMP_EUR,
} from './sensitivityConfig'
import './SensitivitySection.css'

export interface SensitivitySectionProps {
  workspace: Workspace
  baselineCombined: CombinedResult
  rules: GermanRules
  scenarioId: string
}

/**
 * What one changed assumption does to the total. Every row is its own full
 * simulation, so the host mounts this only while it is on screen.
 */
export function SensitivitySection(props: SensitivitySectionProps) {
  const { workspace, baselineCombined, rules, scenarioId } = props
  const rows = useMemo(
    () => buildSensitivityRows({ workspace, baselineCombined, rules, scenarioId }),
    [workspace, baselineCombined, rules, scenarioId],
  )
  return (
    <>
      <p className="mein-plan-sens-intro">Änderung pro Monat in heutigen Euro, wenn …</p>
      <ul className="mein-plan-sens-list">
        {rows.map((row) => <SensitivityRowView key={row.id} row={row} />)}
      </ul>
    </>
  )
}

interface SensitivityRow {
  id: string
  /** What the user sees: "… die Börse über die gesamte Laufzeit nur 3 % p.a. bringt". */
  condition: ReactNode
  /** Result of the perturbation. Caller renders the sign + value. */
  result: SensitivityRowResult
}

/**
 * Build the ordered row list for the sensitivity list. Each row pairs a
 * human-readable German condition clause with the result of one sensitivity
 * selector call (from `sensitivitySelectors.ts`). Rows that do not apply to
 * the current workspace (e.g. ETF bump when no ETF instance exists, or
 * Rendite-konservativ when the selected scenario already IS konservativ) are
 * suppressed. Cost is O(N × rows) on active workspace instances — bounded to
 * ≤4 rows in the default configuration via the per-condition guards.
 */
function buildSensitivityRows({
  workspace,
  baselineCombined,
  rules,
  scenarioId,
}: SensitivitySectionProps): SensitivityRow[] {
  const wsa = workspace.baseline.assumptions
  const out: SensitivityRow[] = []

  // Row 1: Rendite konservativ
  const konservativScenario = wsa.returnScenarios.find(
    (s) => s.id === SENSITIVITY_RETURN_KONSERVATIV_ID,
  )
  if (konservativScenario && scenarioId !== SENSITIVITY_RETURN_KONSERVATIV_ID) {
    out.push({
      id: 'rendite-konservativ',
      condition: (
        <>
          … die Märkte über die gesamte Laufzeit nur{' '}
          <strong>{formatPercent(konservativScenario.annualReturn, 1)}</strong>{' '}
          p. a. erwirtschaften (Szenario „{konservativScenario.label}")
        </>
      ),
      result: sensitivityIfReturnScenario(
        workspace,
        baselineCombined,
        rules,
        scenarioId,
        SENSITIVITY_RETURN_KONSERVATIV_ID,
      ),
    })
  }

  // Row 2: Renteneintritt 70 statt aktuell
  const currentAge = workspace.baseline.profile.retirementAge
  const testedRetirementAge = Math.min(SENSITIVITY_RETIREMENT_AGE_DELAY, wsa.retirementEndAge - 1)
  if (currentAge !== SENSITIVITY_RETIREMENT_AGE_DELAY) {
    out.push({
      id: 'renteneintritt-70',
      condition: (
        <>
          … du mit <strong>{testedRetirementAge} Jahren</strong>{' '}
          in Rente gehst (statt aktuell {currentAge})
        </>
      ),
      result: sensitivityIfRetirementAge(
        workspace,
        baselineCombined,
        rules,
        scenarioId,
        SENSITIVITY_RETIREMENT_AGE_DELAY,
      ),
    })
  }

  // Row 3: Inflation 3 % statt aktuell
  if (wsa.inflationRate !== SENSITIVITY_INFLATION_RATE) {
    out.push({
      id: 'inflation-3',
      condition: (
        <>
          … die Inflation dauerhaft{' '}
          <strong>{formatPercent(SENSITIVITY_INFLATION_RATE, 1)}</strong>{' '}
          beträgt (statt aktuell {formatPercent(wsa.inflationRate, 1)})
        </>
      ),
      result: sensitivityIfInflation(
        workspace,
        baselineCombined,
        rules,
        scenarioId,
        SENSITIVITY_INFLATION_RATE,
      ),
    })
  }

  // Row 4: ETF-Beitrag +100 €/Monat
  out.push({
    id: 'etf-bump',
    condition: (
      <>
        … du den ersten ETF-Sparplan um{' '}
        <strong>{formatCurrency(SENSITIVITY_ETF_CONTRIBUTION_BUMP_EUR, 0)}/Monat</strong>{' '}
        erhöhst
      </>
    ),
    result: sensitivityIfEtfBump(
      workspace,
      baselineCombined,
      rules,
      scenarioId,
      SENSITIVITY_ETF_CONTRIBUTION_BUMP_EUR,
    ),
  })

  return out
}

/**
 * Single item in the the sensitivity list list. Colors the delta chip by sign:
 * green for positive (more retirement income), red for negative, neutral grey
 * for deltas below 1 €/Mon. (floating-point noise threshold). Renders the
 * optional `note` caption below the condition when the perturbation was
 * constrained (e.g. retirement age clamped to `retirementEndAge − 1`).
 */
function SensitivityRowView({ row }: { row: SensitivityRow }) {
  const delta = row.result.headlineDelta
  const note = row.result.note
  // Delta sign drives the color class. Treat a tiny absolute delta (< 1 €/Mon.)
  // as neutral so floating-point noise on cohort tax rounding does not push
  // a row into red or green for cosmetic reasons.
  const sign: 'pos' | 'neg' | 'neutral' =
    Math.abs(delta) < 1 ? 'neutral' : delta > 0 ? 'pos' : 'neg'
  // No number when the perturbation cannot be computed (#494): "—", not ±0.
  const formatted = note === 'grv_statement_age_specific' ? '—' : formatDelta(delta)
  const noteText = formatNote(note)
  return (
    <li className="mein-plan-sens-row" data-row-id={row.id}>
      <span className="mein-plan-sens-cond">
        {row.condition}
        {noteText !== null && (
          <span className="mein-plan-sens-cond-note">{noteText}</span>
        )}
      </span>
      <span
        className={`mein-plan-sens-delta mein-plan-sens-delta--${sign}`}
        aria-label={formatted === '—' ? 'nicht berechenbar' : `${formatted} pro Monat`}
      >
        {formatted}
      </span>
    </li>
  )
}

/**
 * Format a EUR/month delta for the sensitivity chip. Treats |delta| < 1 as
 * zero to suppress floating-point noise (cohort tax rounding can produce
 * sub-euro differences that are not user-meaningful). Sign uses a Unicode
 * minus `−` (U+2212) for negative values to match typographic conventions.
 */
function formatDelta(deltaEUR: number): string {
  if (Math.abs(deltaEUR) < 1) return '±0 €/Mon.'
  const sign = deltaEUR > 0 ? '+' : '−'
  return `${sign}${formatCurrency(Math.abs(deltaEUR), 0)} / Mon.`
}

/**
 * Map a `SensitivityNote` to a user-facing German caption, or `null` when no
 * extra copy is needed. `'unchanged'` returns `null` because the `±0 €/Mon.`
 * delta chip is already self-explanatory adjacent to the condition text.
 *
 * Complete switch over all `SensitivityNote` values — no fallthrough.
 */
function formatNote(note: SensitivityRowResult['note']): string | null {
  if (!note) return null
  switch (note) {
    case 'no_etf_instance':
      return 'Noch kein ETF-Sparplan im Plan — kein Vergleich möglich.'
    case 'etf_paid_up_only':
      return 'ETF-Vertrag vorhanden, aber beitragsfrei — Aufstockung würde einen neuen aktiven Vertrag erfordern.'
    case 'retirement_age_clamped':
      return 'Renteneintritt auf das Modell-Endalter − 1 begrenzt.'
    case 'contract_returns_fixed':
      return 'Vertragsspezifische Renditen bleiben in allen Szenarien unverändert; nur Verträge ohne eigene Rendite folgen dem Szenariowert.'
    case 'grv_statement_age_specific':
      return 'Dein Rentenbetrag gilt nur für den aktuellen Rentenbeginn und lässt sich nicht eindeutig umrechnen — für dieses Alter bräuchte es eine eigene Rentenauskunft.'
    case 'unchanged':
      // 'unchanged' has no extra copy; the ±0 €/Mon. delta chip is
      // self-explanatory adjacent to the condition text.
      return null
  }
}
