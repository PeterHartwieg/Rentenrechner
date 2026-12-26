import type { PlanSummary } from '../../app/planSummary'
import { formatCurrency } from '../../utils/format'

export function alternativeTotal(summary: PlanSummary | null): string {
  return summary?.readiness.canShowHouseholdTotal
    ? formatCurrency(summary.netMonthlyTotalReal) : 'Noch offen'
}

export function alternativeDate(stamp: string): string {
  const date = new Date(stamp)
  return Number.isNaN(date.getTime()) ? 'Datum unbekannt'
    : new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium' }).format(date)
}

export const STORAGE_NOTE = 'Nur in diesem Browser gespeichert, ohne Abgleich zwischen Geräten. Browserdaten löschen entfernt sie.'

