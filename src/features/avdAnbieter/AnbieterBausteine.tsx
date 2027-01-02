import { providerLinkRel, type AnbieterRow, type AnbieterTable } from './anbieterTable'
import { germanDate } from './bzstKennzahlen'

/** Status, with its own date and source when it was checked apart from the other facts. */
export function Status({ row, table }: { row: AnbieterRow; table: AnbieterTable }) {
  return (
    <>
      {table.statusLabels[row.status]}
      {row.status_stand !== null && row.status_source_url !== null && (
        <span className="avd-notiz">
          {' '}Status geprüft am {germanDate(row.status_stand)},{' '}
          <a
            href={row.status_source_url}
            rel="nofollow noopener"
            aria-label={`Quelle zum Status von ${row.anbieter} (externe Seite)`}
          >
            Quelle zum Status
          </a>
        </span>
      )}
    </>
  )
}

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
