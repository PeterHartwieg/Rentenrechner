import type { ProduktRowField } from './DProduktRow'
import { formatCurrency, formatNumber, formatPercent } from '../../utils/format'
import { activeRules } from '../../rules'
import { besteuerungsanteilGrv } from '../../rules/legalConstants'

/**
 * Shared GRV-card copy + field builder for `/eingaben/produkte`.
 *
 * The compare-mode and combine-mode panel branches render the same § 1 DRV
 * card. Card copy, the provenance decision, and the calculation-date label
 * used to exist twice as inline literals and had already drifted once, so
 * both branches now consume this module.
 *
 * **Provenance contract** (input-followups plan 3 — honest statutory-pension
 * provenance):
 *  - The card never claims a document was imported, uploaded, or verified.
 *    There is no upload path; the baseline is either the user's own entry or
 *    a model estimate derived from Entgeltpunkte.
 *  - `manualMonthlyGross !== null` means the user typed an explicit value
 *    (including an explicit zero) — labelled "Manuell eingegeben". It is NOT
 *    "lt. Beleg" or "Bestätigt": typing a number proves nothing about a
 *    document.
 *  - Everything projected forward stays "Schätzung", even when the starting
 *    value was entered manually.
 *  - The card carries no `EvidenceState` (evidence flags live on instances;
 *    `statutoryPension` carries none), so no enum is invented and no value is
 *    reinterpreted as evidence — the labels below are static or input-mode
 *    derived only.
 *  - "Berechnungsstand" reports the statutory rule year the calculation uses
 *    (`activeRules.year`). The current browser date is deliberately NOT shown:
 *    it reads like a document date the tool never saw.
 */

/** Section heading. It names the card, so the card carries no title of its own. */
export const GRV_SECTION_TITLE = 'Gesetzliche Rente'

/** Line below the field grid: true for typed values as well. */
export const GRV_CARD_ACCENT = 'Die Prognose bleibt eine Schätzung.'

/** The amount and the point it rests on stay in view; the rest is folded. */
export const GRV_CARD_VISIBLE_FIELDS = 2

/** Status-badge label for the two supported input modes. */
export type GrvProvenanceLabel = 'Manuell eingegeben' | 'Schätzung'

/**
 * Provenance badge for the GRV card, derived only from the input mode —
 * never from the value itself. An explicit `0` counts as manual input.
 */
export function grvProvenanceLabel(
  manualMonthlyGross: number | null | undefined,
): GrvProvenanceLabel {
  return manualMonthlyGross !== null && manualMonthlyGross !== undefined
    ? 'Manuell eingegeben'
    : 'Schätzung'
}

/** Inputs for {@link buildGrvCardFields}. */
export interface GrvCardFieldsInput {
  /** Entgeltpunkte entered by the user (the current baseline). */
  currentEntgeltpunkte: number
  /** Projected EP at retirement; omit when no simulation result is available. */
  projectedEntgeltpunkte?: number
  /** Projected gross monthly pension; omit when no simulation result is available. */
  grossMonthlyPension?: number
  /** §77 SGB VI Zugangsfaktor applied to the gross pension; omit when not applied. */
  zugangsfaktor?: number
  /** True when the manual amount already contains the Zugangsfaktor. */
  zugangsfaktorInAmount?: boolean
  /** True when the statement must be re-entered for the selected Rentenbeginn. */
  statementNeedsUpdate?: boolean
  /** Profile retirement age (drives the projection label + Besteuerungsanteil year). */
  retirementAge: number
  /** Profile current age (drives the Besteuerungsanteil year). */
  age: number
  /**
   * The pension is still open ("Später ergänzen" / "Weiß ich nicht"): the
   * stored points and projections are model fallbacks, so the card shows
   * „Noch offen“ instead of numbers (#506 review).
   */
  pensionOpen?: boolean
}

/**
 * Field rows for the § 1 DRV card. Both panel branches must render exactly
 * these rows; the combine branch passes `undefined` projections when it
 * mounts without a simulation result (inputs-only view → em-dash cells).
 */
export function buildGrvCardFields(
  input: GrvCardFieldsInput,
): readonly ProduktRowField[] {
  const rentenwert = activeRules.socialSecurity.aktuellerRentenwert
  const retirementYear = activeRules.year + (input.retirementAge - input.age)
  const besteuerungsanteil = besteuerungsanteilGrv(retirementYear)

  const zugangsfaktorRow: readonly ProduktRowField[] =
    input.zugangsfaktor !== undefined && !input.pensionOpen
      ? [
          {
            key: 'Zugangsfaktor',
            value:
              input.statementNeedsUpdate
                ? 'Betrag für diesen Rentenbeginn fehlt'
                : input.zugangsfaktor === 0
                ? 'keine Altersrente vor dem frühesten Rentenalter'
                : input.zugangsfaktorInAmount
                  ? 'im eingegebenen Betrag enthalten'
                  : input.zugangsfaktor === 1
                  ? '1,000 (kein Abschlag)'
                  : `${formatNumber(input.zugangsfaktor, 3)} (${input.zugangsfaktor < 1 ? '−' : '+'}${formatPercent(Math.abs(input.zugangsfaktor - 1), 1)})`,
          },
        ]
      : []
  // A missing amount or a claim before the earliest age explains the shown
  // pension, so that row must not sit in the fold.
  const zugangsfaktorInView = Boolean(input.statementNeedsUpdate) || input.zugangsfaktor === 0

  return [
    {
      key: 'Brutto-Rente, geschätzt',
      value:
        input.pensionOpen ? 'Noch offen'
        : input.grossMonthlyPension !== undefined
          ? `${formatCurrency(input.grossMonthlyPension, 0)}/Mon.`
          : '—',
    },
    ...(zugangsfaktorInView ? zugangsfaktorRow : []),
    {
      key: 'Bisherige Entgeltpunkte',
      value: input.pensionOpen ? 'Noch offen' : `${formatNumber(input.currentEntgeltpunkte, 2)} EP`,
    },
    {
      key: `Voraussichtlich mit ${input.retirementAge}`,
      value:
        input.pensionOpen ? 'Noch offen'
        : input.projectedEntgeltpunkte !== undefined
          ? `${formatNumber(input.projectedEntgeltpunkte, 2)} EP`
          : '—',
    },
    ...(zugangsfaktorInView ? [] : zugangsfaktorRow),
    {
      key: 'Heutiger Rentenwert (West)',
      value: formatCurrency(rentenwert, 2),
    },
    {
      key: 'Steuerlich erfasst ab',
      value: `${retirementYear} (${formatPercent(besteuerungsanteil, 0)})`,
    },
    { key: 'Berechnungsstand', value: `Wertejahr ${activeRules.year}` },
  ]
}
