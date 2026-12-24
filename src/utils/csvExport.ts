import type { GermanRules, InsuranceTaxMode, PersonalProfile, ProductResult, StatutoryPensionResult } from '../domain'
import {
  buildCombineExportProjection,
  buildCompareExportProjection,
  type InstanceTaxModes,
} from '../engine/exportProjection'
import type { WorkspaceAssumptionsV2 } from '../domain/workspace'
import type { CombinedResult } from '../engine/portfolioCombine'
import type { RetirementIncomeTimeline } from '../engine/retirementIncomeTimeline'
import { householdAtRetirementNominal, realDeflator } from '../engine/moneyBasis'
import { formatExportProvenance } from '../features/results/provenanceHelpers'

// Re-export so existing call-sites (`useDerivedViews.ts`, `combineCsvWiring.ts`)
// keep working without a sweeping import-path change. Canonical home is
// `src/engine/exportProjection.ts`.
export type { InstanceTaxModes } from '../engine/exportProjection'

interface ExportOptions {
  statutoryPension?: StatutoryPensionResult
  products: ProductResult[]
  bavAnnualTaxSvSavings: number
  bavProfile: PersonalProfile
  bavKvdrMember: boolean
  bavOtherAnnualIncome: number
  insuranceTaxMode: InsuranceTaxMode
  equityPartialExemption: number
  insuranceOtherAnnualIncome: number
  /** Other annual retirement income used in the §22 Nr. 5 marginal-tax calc for
   *  AVD capital lump-sum rows. Corresponds to
   *  `altersvorsorgedepot.monthlyOtherRetirementIncome * 12`.
   *  Defaults to 0 when omitted. */
  avdOtherAnnualIncome?: number
  /** Other annual retirement income used in the §22 Nr. 5 marginal-tax calc for
   *  Riester capital lump-sum rows. Corresponds to
   *  `riester.monthlyOtherRetirementIncome * 12`.
   *  Defaults to 0 when omitted. */
  riesterOtherAnnualIncome?: number
  rules: GermanRules
  inflationRate?: number
}

function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') {
    // Neutralize formula injection (Excel / LibreOffice)
    if (/^[=+\-@\t\r]/.test(value)) value = "'" + value
    // Quote cells that contain commas, double-quotes, or newlines
    if (/[",\n]/.test(value)) return '"' + value.replace(/"/g, '""') + '"'
    return value
  }
  return String(value)
}

function csvRow(...cells: (string | number | null | undefined)[]): string {
  return cells.map(csvCell).join(',')
}

function n(v: number): string {
  return v.toFixed(2)
}

function nn(v: number | null): string {
  return v === null ? '' : v.toFixed(2)
}

// Embedded as the first block of every CSV export per the publication
// guardrails — keeps the disclaimer attached to the data even when the file
// is forwarded without the surrounding UI. Mirrors the PDF report header.
const DISCLAIMER_LINES: readonly string[] = [
  'Modellrechnung. Keine Anlage-, Steuer- oder Rechtsberatung.',
  'Diese Berechnung ist eine Modellrechnung mit Stand 2026 und ersetzt keine individuelle Beratung.',
  'Steuersätze, Sozialversicherungsbeiträge und Rentenwert sind auf den Stand 2026 fixiert; tatsächliche Werte zum Renteneintritt können erheblich abweichen.',
  'Annahmen (Rendite, Inflation, Gehaltsentwicklung, Lebenserwartung, Rentenfaktor, Vertragskosten) sind Schätzungen — kleine Abweichungen können das Ergebnis und die Reihenfolge der Produkte ändern.',
] as const

function addActiveAssumptions(lines: string[], inflationRate: number | undefined): void {
  lines.push('Aktive Annahmen')
  lines.push(csvRow('Inflation p.a. (%)', n((inflationRate ?? 0) * 100)))
  lines.push('')
}

export function buildExportCsv(opts: ExportOptions): string {
  const lines: string[] = []

  // Section 0: Disclaimer (first block of every export)
  lines.push('Hinweis')
  for (const text of DISCLAIMER_LINES) {
    lines.push(csvCell(text))
  }
  lines.push('')
  addActiveAssumptions(lines, opts.inflationRate)

  if (opts.statutoryPension && !opts.bavProfile.publicHealthInsurance) {
    lines.push('Private Kranken- und Pflegeversicherung im Ruhestand')
    lines.push(csvRow('PKV/PV abzgl. Zuschuss §106 SGB VI mtl. (EUR)', n(opts.statutoryPension.pkvRetirementMonthlyCost)))
    lines.push(csvRow('Gesetzl. Rente netto nach privater KV/PV mtl. (EUR)', n(opts.statutoryPension.netMonthlyPension)))
    lines.push('Heutige Beiträge unverändert fortgeschrieben; keine Beitragserhöhungen modelliert.')
    lines.push('')
  }

  const projection = buildCompareExportProjection({
    products: opts.products,
    bavAnnualTaxSvSavings: opts.bavAnnualTaxSvSavings,
    bavProfile: opts.bavProfile,
    bavKvdrMember: opts.bavKvdrMember,
    bavOtherAnnualIncome: opts.bavOtherAnnualIncome,
    insuranceTaxMode: opts.insuranceTaxMode,
    equityPartialExemption: opts.equityPartialExemption,
    insuranceOtherAnnualIncome: opts.insuranceOtherAnnualIncome,
    avdOtherAnnualIncome: opts.avdOtherAnnualIncome,
    riesterOtherAnnualIncome: opts.riesterOtherAnnualIncome,
    rules: opts.rules,
  })

  // Section 1: Summary
  lines.push('Detailvergleich — Kapital und Rentenbeträge zum Rentenbeginn (nominal)')
  lines.push(csvRow('Produkt', 'Szenario', 'Nettoaufwand mtl. (EUR)', 'Beitrag mtl. (EUR)', 'Kapital (EUR)', 'Kapital nach Steuer (EUR)', 'Netto-Rente mtl. (EUR)', 'Kosten gesamt (EUR)', 'Wert-Faktor', 'Datenqualität'))
  for (const row of projection.summary) {
    lines.push(csvRow(
      row.label,
      row.scenarioLabel,
      n(row.monthlyUserCost),
      n(row.monthlyProductContribution),
      n(row.capitalAtRetirement),
      nn(row.afterTaxLumpSum),
      n(row.netMonthlyPayout),
      n(row.totalFees),
      row.valueMultipleOnUserCost === null ? '' : row.valueMultipleOnUserCost.toFixed(2),
      formatExportProvenance(undefined, row.inputConfidence),
    ))
  }

  // Section 2: Yearly cashflows (all products)
  lines.push('')
  lines.push('Jahres-Cashflows')
  lines.push(csvRow('Produkt', 'Szenario', 'Alter', 'Nettoaufwand p.a. (EUR)', 'Beitrag p.a. (EUR)', 'AG-Anteil p.a. (EUR)', 'Steuer-/SV-Ersparnis p.a. (EUR)', 'Gebühren p.a. (EUR)', 'Kum. Gebühren (EUR)', 'Kapital (EUR)', 'Kapital n. St. (EUR)', 'Reales Kapital (EUR)', 'Real n. St. (EUR)'))
  for (const row of projection.yearly) {
    lines.push(csvRow(
      row.label,
      row.scenarioLabel,
      row.age,
      n(row.yearlyUserCost),
      n(row.yearlyProductContribution),
      n(row.yearlyEmployerContribution),
      row.annualTaxSvSavings !== null && row.annualTaxSvSavings > 0 ? n(row.annualTaxSvSavings) : '',
      n(row.yearlyFees),
      n(row.cumulativeFees),
      n(row.balance),
      nn(row.afterTaxBalance),
      n(row.realBalance),
      nn(row.realAfterTaxBalance),
    ))
  }

  // Section 3: ETF payout schedule
  if (projection.etfPayouts.length > 0) {
    lines.push('')
    lines.push('Rentenphase (ETF-Entnahme)')
    lines.push(csvRow('Szenario', 'Alter', 'Kapital Anfang (EUR)', 'Brutto p.a. (EUR)', 'Steuerpfl. Gewinn (EUR)', 'Sparerpauschb. (EUR)', 'Steuer (EUR)', 'Netto mtl. (EUR)', 'Kapital Ende (EUR)'))
    for (const row of projection.etfPayouts) {
      lines.push(csvRow(
        row.scenarioLabel,
        row.age,
        n(row.capitalAtStart),
        n(row.grossAnnualPayout),
        n(row.taxableGain),
        n(row.saverAllowanceUsed),
        n(row.taxDue),
        n(row.netMonthlyPayout),
        n(row.capitalAtEnd),
      ))
    }
  }

  return lines.join('\n')
}

// ---------------------------------------------------------------------------
// Combine-mode CSV builder (Group G issue 11).
//
// Drives "Mein Plan" exports off `simulatePortfolio` + `combinePortfolio`
// output rather than singleton compare-mode data. Disclaimer remains the
// first block per the publication guardrails (CLAUDE.md). Produces up
// to six sections — at parity with compare-mode `buildExportCsv`:
//   - Section 0: Disclaimer (verbatim shared with the compare-mode export)
//   - Section 1: Combined retirement income (per scenario) — the headline
//     monthly net the dashboard shows
//   - Section 2: Per-instance detail (per instance × scenario × line) —
//     mirror of compare-mode "Detailvergleich" but keyed by `instanceId`
//   - Section 3: Jahres-Cashflows je Instanz — per-instance yearly rows
//     from `r.rows[]`, same column set as compare-mode "Jahres-Cashflows"
//   - Section 4: Rentenphase (ETF-Entnahme) je ETF-Instanz — per ETF
//     instance yearly payout schedule, same columns as compare-mode section
//   - Section 5: Haushaltseinkommen nach Alter — household net per retirement
//     year, re-taxed over the contracts still paying (combine-mode only)
// ---------------------------------------------------------------------------

export interface CombinePortfolioCsvOptions {
  /** Original contract/scenario inputs; return disclosure stays blank when unavailable. */
  assumptions?: WorkspaceAssumptionsV2
  /** Per-instance ProductResults keyed by instanceId, all scenarios. */
  perInstance: Record<string, ProductResult[]>
  /** CombinedResult per scenario id. */
  combinedByScenarioId: Record<string, CombinedResult>
  /** Scenario labels keyed by id (for human-readable rows). */
  scenarioLabels: Record<string, string>
  /**
   * Per-instance tax modes for Section 3 after-tax capital columns.
   * When absent (or missing for a given instance), after-tax columns are
   * emitted as blank rather than throwing.
   */
  perInstanceTaxModes?: Record<string, InstanceTaxModes>
  /** Shared rules (default: caller must supply de2026Rules). */
  rules?: GermanRules
  /** Shared personal profile (used by bAV lump-sum KV/PV helper). */
  profile?: PersonalProfile
  /** Explicit household joint-filing state; never inferred from tax class. */
  jointFiling?: boolean
  /** Active modeled inflation assumption for export disclosure. */
  inflationRate?: number
  /**
   * Household income by age per scenario id (`selectRetirementTimelines`).
   * Section 5 is omitted when absent.
   */
  incomeTimelineByScenarioId?: Record<string, RetirementIncomeTimeline>
  /**
   * Set by the caller when `selectResultReadiness` says the household total may
   * not be shown (`canShowHouseholdTotal === false`). Every net retirement-income
   * cell is then emitted **blank** — never 0, never a placeholder — and one
   * Hinweis line names the missing inputs (lead decision §10.3). That covers the
   * combined Netto-Einkommen, the statutory-pension net beside it and the
   * per-instance Netto-Rente column: those are components of the same blocked
   * total, and exporting one of them still hands the user an approximated
   * figure for a plan the app has declared incomplete (issue #395). The PDF
   * mirror in `PrintReport.tsx` renders '—' instead of an empty cell for the
   * same state: an empty printed cell reads as a layout bug, a dash in a CSV as
   * data.
   *
   * `reasonLabels` are the German blocking-reason labels; pass
   * `householdTotalBlockedLabels(readiness)` from `app/resultReadiness.ts`.
   */
  householdTotalBlocked?: { reasonLabels: string[] }
}

/**
 * The Hinweis line emitted when a blocked household total is suppressed.
 * Exported so the print mirror and the tests share one string.
 */
export function householdTotalSuppressedNotice(reasonLabels: string[]): string {
  const labels = reasonLabels.length > 0 ? reasonLabels.join('; ') : 'unvollständige Angaben'
  return `Netto-Gesamtrente nicht berechnet – fehlende Angaben: ${labels}`
}

export function buildCombinePortfolioCsv(opts: CombinePortfolioCsvOptions): string {
  const { combinedByScenarioId, scenarioLabels } = opts
  const lines: string[] = []

  // Section 0: Disclaimer (mirror compare-mode export so legal notice is the
  // first block, identically worded).
  lines.push('Hinweis')
  for (const text of DISCLAIMER_LINES) {
    lines.push(csvCell(text))
  }
  const blocked = opts.householdTotalBlocked
  if (blocked) {
    lines.push(csvCell(householdTotalSuppressedNotice(blocked.reasonLabels)))
  }
  lines.push('')
  addActiveAssumptions(lines, opts.inflationRate)

  // Section 1: Combined retirement income per scenario. When the readiness
  // selector blocks the household total, the Netto-Einkommen cell stays blank
  // rather than exporting a number that would read as reliable.
  lines.push('Kombiniertes Renteneinkommen')
  lines.push(csvRow('Szenario', 'Netto-Einkommen mtl. (EUR nominal)', opts.profile?.publicHealthInsurance === false ? 'Gesetzl. Rente vor privater KV/PV mtl. (EUR nominal)' : 'Gesetzl. Rente netto mtl. (EUR nominal)', 'Private KV/PV abzgl. Zuschuss §106 SGB VI mtl. (EUR nominal)'))
  // #495: the statutory pension and PKV cost are in today's euros; restate
  // them (and the total) in euros of the retirement year so the "nominal"
  // columns match the Mein Plan nominal view.
  const deflator = opts.profile
    ? realDeflator(opts.inflationRate ?? 0, opts.profile.retirementAge - opts.profile.age)
    : 1
  for (const [scenarioId, combined] of Object.entries(combinedByScenarioId)) {
    const nominal = householdAtRetirementNominal(combined, deflator)
    lines.push(csvRow(
      scenarioLabels[scenarioId] ?? scenarioId,
      blocked ? '' : n(nominal.monthlyNetIncome),
      blocked ? '' : n(nominal.statutoryPensionMonthlyNet),
      blocked ? '' : n(nominal.pkvRetirementMonthlyCost),
    ))
  }

  const projection = buildCombineExportProjection({
    assumptions: opts.assumptions,
    perInstance: opts.perInstance,
    combinedByScenarioId: opts.combinedByScenarioId,
    scenarioLabels: opts.scenarioLabels,
    perInstanceTaxModes: opts.perInstanceTaxModes,
    rules: opts.rules,
    profile: opts.profile,
    jointFiling: opts.jointFiling,
  })

  // Section 2: Per-instance detail (one row per instance × scenario).
  lines.push('')
  lines.push('Mein Plan — Detail je Instanz')
  lines.push(csvRow('Instanz', 'Produkt', 'Szenario', 'Nettoaufwand mtl. (EUR)', 'Beitrag mtl. (EUR)', 'Kapital zum Rentenbeginn (EUR nominal)', 'Brutto-Rente mtl. (EUR nominal)', 'Netto-Rente mtl. (EUR nominal)', 'Kosten gesamt (EUR)', 'Datenqualität', 'Marktrendite p. a. (Annahme)'))
  for (const row of projection.summary) {
    lines.push(csvRow(
      row.instanceId,
      row.label,
      row.scenarioLabel,
      n(row.monthlyUserCost),
      n(row.monthlyProductContribution),
      n(row.capitalAtRetirement),
      n(row.grossMonthlyPayout),
      blocked ? '' : n(row.netMonthlyPayout),
      n(row.totalFees),
      formatExportProvenance(undefined, row.inputConfidence),
      row.marketReturnAssumption === null ? '' : `${n(row.marketReturnAssumption * 100)} %`,
    ))
  }

  // Section 3: Per-instance yearly cashflows — same columns as compare-mode
  // "Jahres-Cashflows", including per-instance after-tax capital columns when
  // `perInstanceTaxModes` is supplied (otherwise blank, never throws).
  lines.push('')
  lines.push('Jahres-Cashflows je Instanz')
  lines.push(csvRow('Instanz', 'Produkt', 'Szenario', 'Alter', 'Nettoaufwand p.a. (EUR)', 'Beitrag p.a. (EUR)', 'AG-Anteil p.a. (EUR)', 'Gebühren p.a. (EUR)', 'Kum. Gebühren (EUR)', 'Kapital (EUR)', 'Kapital n. St. (EUR)', 'Reales Kapital (EUR)', 'Real n. St. (EUR)', 'Marktrendite p. a. (Annahme)'))
  for (const row of projection.yearly) {
    lines.push(csvRow(
      row.instanceId,
      row.label,
      row.scenarioLabel,
      row.age,
      n(row.yearlyUserCost),
      n(row.yearlyProductContribution),
      n(row.yearlyEmployerContribution),
      n(row.yearlyFees),
      n(row.cumulativeFees),
      n(row.balance),
      blocked ? '' : nn(row.afterTaxBalance),
      n(row.realBalance),
      blocked ? '' : nn(row.realAfterTaxBalance),
      row.marketReturnAssumption === null ? '' : `${n(row.marketReturnAssumption * 100)} %`,
    ))
  }

  // Section 4: ETF payout schedule per ETF instance — same columns as
  // compare-mode "Rentenphase (ETF-Entnahme)".
  if (projection.etfPayouts.length > 0) {
    lines.push('')
    lines.push('Rentenphase (ETF-Entnahme) je ETF-Instanz')
    lines.push(csvRow('Instanz', 'Produkt', 'Szenario', 'Alter', 'Kapital Anfang (EUR)', 'Brutto p.a. (EUR)', 'Steuerpfl. Gewinn (EUR)', 'Sparerpauschb. (EUR)', 'Steuer (EUR)', 'Netto mtl. (EUR)', 'Kapital Ende (EUR)'))
    for (const row of projection.etfPayouts) {
      lines.push(csvRow(
        row.instanceId,
        row.label,
        row.scenarioLabel,
        row.age,
        n(row.capitalAtStart),
        n(row.grossAnnualPayout),
        blocked ? '' : n(row.taxableGain),
        blocked ? '' : n(row.saverAllowanceUsed),
        blocked ? '' : n(row.taxDue),
        blocked ? '' : n(row.netMonthlyPayout),
        n(row.capitalAtEnd),
      ))
    }
  }

  if (opts.incomeTimelineByScenarioId) addIncomeTimeline(lines, opts, opts.incomeTimelineByScenarioId)

  return lines.join('\n')
}

// Section 5: household net per retirement year. Real columns are in today's
// euros, the nominal column in euros of the year the age is reached.
function addIncomeTimeline(
  lines: string[],
  opts: CombinePortfolioCsvOptions,
  timelines: Record<string, RetirementIncomeTimeline>,
): void {
  const blocked = opts.householdTotalBlocked !== undefined
  const target = opts.profile?.desiredNetMonthlyPension ?? 0
  lines.push('')
  lines.push('Haushaltseinkommen nach Alter')
  lines.push(csvCell('Steuer und KV/PV je Alter neu berechnet auf die dann noch laufenden Zahlungen. Steuertarif, Beitragssätze und Kaufkraft der gesetzlichen Rente unverändert angenommen.'))
  lines.push(csvRow('Szenario', 'Alter', 'Netto mtl. (EUR nominal im jeweiligen Jahr)', 'Netto mtl. (heutige EUR)', 'davon gesetzl. Rente abzgl. private KV/PV (heutige EUR)', 'davon Verträge (heutige EUR)', 'Wunschrente mtl. (heutige EUR)', 'Fehlbetrag mtl. (heutige EUR)', 'Zahlende Verträge'))
  for (const [scenarioId, timeline] of Object.entries(timelines)) {
    for (const point of timeline.points) {
      lines.push(csvRow(
        opts.scenarioLabels[scenarioId] ?? scenarioId,
        point.age,
        blocked ? '' : n(point.netMonthlyNominal),
        blocked ? '' : n(point.netMonthlyReal),
        blocked ? '' : n(point.statutoryNetMonthlyReal),
        blocked ? '' : n(point.contractsNetMonthlyReal),
        target > 0 ? n(target) : '',
        blocked || target <= 0 ? '' : n(Math.max(0, target - point.netMonthlyReal)),
        point.payingInstanceIds.join('; '),
      ))
    }
  }
}

export function downloadCsv(filename: string, content: string): void {
  const blob = new Blob(['﻿' + content], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
