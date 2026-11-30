export type MoneyBasis = 'real' | 'nominal'

/** Retirement-year amounts are deflated only at the display boundary. */
export function displayAtMoneyBasis(nominal: number, basis: MoneyBasis, deflator: number): number {
  return basis === 'real' ? nominal * deflator : nominal
}

/**
 * Money-basis caption for the household total. With inflation at 0 % the
 * nominal contract payouts and the statutory pension in today's euros
 * coincide, and the caption says so instead of calling the total "nominal".
 */
export function planMoneyBasisLabel(hasInflation: boolean, moneyBasis: MoneyBasis): string {
  if (!hasInflation) return 'Inflation 0 %: Beträge zum Rentenbeginn = heutige Euro'
  return moneyBasis === 'real' ? 'In heutigen Euro' : 'Zum Rentenbeginn (nominal)'
}

/** How the plan mixes engine units; shown under "Angaben & Annahmen prüfen". */
export const PLAN_MONEY_BASIS_NOTE =
  'Gesetzliche Rente und private Krankenversicherung rechnen wir in heutigen Euro (heutiger Rentenwert, heutige Beiträge). '
  + 'Auszahlungen aus Verträgen wachsen mit der nominalen Rendite und werden mit deiner Inflationsannahme in heutige Euro umgerechnet. '
  + 'Gesamtbetrag und Wunschrente nutzen dieselbe Basis.'
