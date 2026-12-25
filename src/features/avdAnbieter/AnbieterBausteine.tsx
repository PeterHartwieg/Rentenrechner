import type { ReactNode } from 'react'
import { providerLinkRel, type AnbieterRow, type AnbieterTable } from './anbieterTable'
import type { Extrem, ExtremSpalte } from './extremwerte'

export function KeineAngabe() {
  return <abbr title="keine Angabe">k. A.</abbr>
}

/** Longer certificate lists start collapsed so one provider cannot fill a screen. */
const MAX_OPEN_CERTIFICATES = 3

/**
 * BZSt certificate match as plain text. Deliberately neutral: no seal, no
 * icon and no colour — a certificate is not a rating of cost or quality.
 */
export function Zertifizierung({ row }: { row: AnbieterRow }) {
  const count = row.zertifikat_nr.length
  const list = count > 0 && (
    <ul className="avd-zertifikate">
      {row.zertifikat_nr.map((nr, index) => (
        <li key={nr}>
          Nr. {nr}
          {row.zertifikat_produkte[index] !== undefined && <>: {row.zertifikat_produkte[index]}</>}
        </li>
      ))}
    </ul>
  )
  return (
    <>
      {row.zertifizierung_status}
      {count > MAX_OPEN_CERTIFICATES ? (
        <details className="avd-zertifikate-mehr">
          <summary>{count} Zertifikate anzeigen</summary>
          {list}
        </details>
      ) : list}
      {row.zertifizierung_hinweis !== null && <span className="avd-notiz"> {row.zertifizierung_hinweis}</span>}
    </>
  )
}

/** Link to the provider's own page; nothing when we know none. */
export function AnbieterLink({ row, table }: { row: AnbieterRow; table: AnbieterTable }) {
  if (row.link_href === null) return null
  const linkText = row.link_label ?? 'Zur Anbieterseite'
  return (
    <span>
      <a
        href={row.link_href}
        rel={providerLinkRel(row, table.linkPolicy)}
        aria-label={`${linkText} von ${row.anbieter} (externe Seite)`}
      >
        {linkText}
      </a>
      {row.affiliate && <span className="avd-werbelink"> {table.linkPolicy.werbelinkLabel}</span>}
    </span>
  )
}

export function QuelleLink({ row }: { row: AnbieterRow }) {
  return (
    <a href={row.source_url} rel="nofollow noopener" aria-label={`Quelle zu ${row.anbieter} (externe Seite)`}>
      Quelle
    </a>
  )
}

/** Stays visible wherever cost figures of several providers are shown. */
export function Kostenhinweis({ table }: { table: AnbieterTable }) {
  return <>Laufende Kosten: {table.kostenSortHinweis}. Die Kostenart steht bei jeder Zahl.</>
}

const EXTREM_BEZUG: Readonly<Record<ExtremSpalte, string>> = {
  kosten_pct_jahr: 'in dieser Kostenart',
  depotgebuehr_eur_jahr: 'bei der Depotgebühr im Jahr',
  mindestbeitrag_eur_jahr: 'beim Mindestbeitrag im Jahr',
}

/**
 * A figure, tinted when it is the lowest or highest known one of its column.
 * Green and red only tell the two apart: no icon, no judgement, the same words for both.
 */
export function Wert({ marke, spalte, children }: {
  marke: Extrem | undefined
  spalte: ExtremSpalte
  children: ReactNode
}) {
  if (marke === undefined) return <>{children}</>
  return (
    <span className={`avd-extrem avd-extrem-${marke}`}>
      {children}
      <span className="avd-nur-vorlesen">
        {` (${marke === 'niedrigster' ? 'niedrigster' : 'höchster'} bekannter Einzelwert ${EXTREM_BEZUG[spalte]})`}
      </span>
    </span>
  )
}

/** Explains the tints; stands above the list and above the full-screen table. */
export function Farblegende({ table }: { table: AnbieterTable }) {
  return (
    <p className="avd-farblegende">
      <span className="avd-extrem avd-extrem-niedrigster">Hellgrün, Linie unten</span>: niedrigster bekannter
      Einzelwert. <span className="avd-extrem avd-extrem-hoechster">Hellrot, Linie oben</span>: höchster bekannter
      Einzelwert. Keine Bewertung.{' '}
      <span className="avd-farblegende-regeln">
        Verglichen werden immer alle {table.rows.length} Anbieter, auch wenn du filterst: laufende Kosten nur innerhalb
        derselben Kostenart, Depotgebühr und Mindestbeitrag als Betrag im Jahr. Spannen, Angaben in Textform (zum
        Beispiel „Sparrate ab 1 €“) und Angaben ohne bekannte Kostenart sind nicht markiert; dort können niedrigere oder
        höhere Zahlen stehen.
      </span>
    </p>
  )
}

/** Notes below the list and below the full-screen table. */
export function Hinweise({ table }: { table: AnbieterTable }) {
  return (
    <>
      {table.rows.some((r) => r.affiliate) && (
        <p className="avd-legende">
          * Werbelink: Eröffnest du über diesen Link ein Depot, erhält rentenwiki.de möglicherweise
          eine Provision. Für dich ändert sich der Preis nicht. Auf die Reihenfolge und Darstellung
          in der Liste hat das keinen Einfluss.
        </p>
      )}
      <p className="avd-hinweis">{table.hinweis}</p>
    </>
  )
}
