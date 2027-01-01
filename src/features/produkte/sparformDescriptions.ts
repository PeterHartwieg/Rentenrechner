import type { PensionEntryMethod } from '../../domain/inputStatus'

/** Same method labels as the plan summary; a missing method is only an assumption. */
export const pensionEntryLabels: Record<PensionEntryMethod['kind'] | 'assumed', string> = {
  career: 'Grob aus Berufsstart geschätzt',
  document: 'lt. Renteninformation',
  years: 'Beitragsjahre angegeben',
  points: 'Entgeltpunkte angegeben',
  'projected-gross': 'Prognose angegeben',
  skipped: 'Noch offen',
  assumed: 'Angenommen',
}
