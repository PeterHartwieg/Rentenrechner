import type { ReactNode } from 'react'
import { formatCurrency, formatPercent } from '../../utils/format'
import { Wert, Zertifizierung } from './AnbieterBausteine'
import type { AnbieterRow, AnbieterTable } from './anbieterTable'
import type { Marken } from './extremwerte'

export function kostenProzent(row: AnbieterRow): string | null {
  return row.kosten_pct_jahr === null ? null : formatPercent(row.kosten_pct_jahr / 100, 2)
}

/** Amount as stated; the yearly conversion belongs in the details. */
export function mindestbeitragText(row: AnbieterRow): string | null {
  if (row.mindestbeitrag_eur_monat !== null) return `${formatCurrency(row.mindestbeitrag_eur_monat)} im Monat`
  if (row.mindestbeitrag_eur_jahr !== null) return `${formatCurrency(row.mindestbeitrag_eur_jahr)} im Jahr`
  // A stated minimum that is no yearly amount ("Sparrate ab 1 €") stays readable, but unsorted.
  return row.mindestbeitrag
}

/** Cost figures that do not add up to one comparable percentage. */
export function hatWeitereKostenzahlen(row: AnbieterRow): boolean {
  return /\d.*[%€]/.test(row.kosten_laut_anbieter)
}

/** Every fact of a provider; `null` means the figure is not known to us. */
export function fakten(
  row: AnbieterRow,
  table: AnbieterTable,
  marken: Marken,
): readonly (readonly [string, ReactNode | null])[] {
  const prozent = kostenProzent(row)
  const mindest = mindestbeitragText(row)
  return [
    ['Status / Anmeldung', table.statusLabels[row.status]],
    ['Produktarten', row.produktarten.length > 0 ? row.produktarten.join(', ') : null],
    ['Kosten laut Anbieter', row.kosten_laut_anbieter],
    ['Laufende Kosten p. a.', prozent === null ? null : (
      <>
        <Wert marke={marken.kosten_pct_jahr} spalte="kosten_pct_jahr">{prozent}</Wert>{' '}
        <span className="avd-kostenart">{row.kosten_pct_art}</span>
        {row.kosten_pct_hinweis !== null && <span className="avd-notiz"> {row.kosten_pct_hinweis}</span>}
      </>
    )],
    ['Depotgebühr', row.depotgebuehr_eur_jahr === null ? null : (
      <Wert marke={marken.depotgebuehr_eur_jahr} spalte="depotgebuehr_eur_jahr">
        {`${formatCurrency(row.depotgebuehr_eur_jahr)} im Jahr`}
      </Wert>
    )],
    ['Mindestbeitrag', mindest === null ? null : (
      <>
        <Wert marke={marken.mindestbeitrag_eur_jahr} spalte="mindestbeitrag_eur_jahr">{mindest}</Wert>
        {row.mindestbeitrag_eur_monat !== null && row.mindestbeitrag_eur_jahr !== null
          && ` (× 12 = ${formatCurrency(row.mindestbeitrag_eur_jahr)} im Jahr)`}
      </>
    )],
    ['Anlageauswahl', row.anlageauswahl],
    ['Zertifizierung', <Zertifizierung key="z" row={row} />],
  ]
}
