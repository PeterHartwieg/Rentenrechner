import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { FocusTrap } from '../../ui/FocusTrap'
import { AnbieterLink, Farblegende, Hinweise, KeineAngabe, Kostenhinweis, QuelleLink } from './AnbieterBausteine'
import { fakten, hatWeitereKostenzahlen } from './anbieterFakten'
import type { AnbieterGruppe, AnbieterRow, AnbieterTable } from './anbieterTable'
import { germanDate } from './bzstKennzahlen'
import type { Marken } from './extremwerte'

interface Props {
  readonly table: AnbieterTable
  readonly texte: Readonly<Record<string, string>>
  /** The rows of the list, already filtered, sorted and grouped. */
  readonly groups: readonly AnbieterGruppe[]
  /** Lowest and highest known values over all providers, by slug. */
  readonly marken: ReadonlyMap<string, Marken>
  readonly filter: ReactNode
  readonly ergebnis: ReactNode
  /** Must be stable: the focus trap restarts when it changes. */
  readonly onClose: () => void
}

/** Columns after the provider name, with their width in rem. Together they fit a 1920 px wide screen. */
const SPALTEN = [
  ['Typ', 7.5],
  ['Status / Anmeldung', 6.5],
  ['Zertifizierung', 12.5],
  ['Produktarten', 8],
  ['Laufende Kosten p. a.', 8],
  ['Kosten laut Anbieter', 12.5],
  ['Depotgebühr', 6.5],
  ['Mindestbeitrag', 7.25],
  ['Anlageauswahl', 10],
  ['Stand', 5.75],
  ['Link / Quelle', 7.5],
  ['Zusammenfassung', 15],
] as const

const ANBIETER_BREITE = 10
const GESAMTBREITE = SPALTEN.reduce((summe, [, breite]) => summe + breite, ANBIETER_BREITE)

function Zeile({ row, table, text, marken }: {
  row: AnbieterRow
  table: AnbieterTable
  text: string | undefined
  marken: Marken
}) {
  const werte = new Map<string, ReactNode>([
    ...fakten(row, table, marken),
    ['Typ', row.typ],
    ['Stand', germanDate(row.stand)],
    ['Link / Quelle', (
      <span className="avd-vollbild-links">
        <AnbieterLink row={row} table={table} />
        <QuelleLink row={row} />
      </span>
    )],
    // Only some providers have one, so an empty cell is not a missing fact.
    ['Zusammenfassung', text ?? ''],
  ])
  if (row.kosten_pct_jahr === null && hatWeitereKostenzahlen(row)) {
    werte.set('Laufende Kosten p. a.', 'siehe „Kosten laut Anbieter“')
  }
  return (
    <tr>
      <th scope="row">{row.anbieter}</th>
      {SPALTEN.map(([name]) => <td key={name}>{werte.get(name) ?? <KeineAngabe />}</td>)}
    </tr>
  )
}

/**
 * Every provider and every fact of the list in one table across the whole
 * viewport. A modal `<dialog>` keeps the page behind inert and sits above
 * everything else. Same rows, order and groups as the list, so costs stay
 * separated by cost type here too.
 */
export function AnbieterVollbild({ table, texte, groups, marken, filter, ergebnis, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titelId = useId()

  // Before the focus trap's effect, which can only focus something visible.
  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal()
      else dialog.setAttribute('open', '')
    }
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previousOverflow
    }
  }, [])

  return (
    <FocusTrap onEscape={onClose}>
      <dialog
        ref={dialogRef}
        className="avd-vollbild"
        aria-modal="true"
        aria-labelledby={titelId}
        onCancel={(event) => {
          event.preventDefault()
          onClose()
        }}
        onClose={onClose}
      >
        <header className="avd-vollbild-kopf">
          <h2 id={titelId}>Alle Anbieter und Spalten</h2>
          <button type="button" className="avd-vollbild-schliessen" onClick={onClose}>
            <X size={16} aria-hidden="true" />
            Vollbild schließen
          </button>
        </header>
        {filter}
        <p className="avd-ergebnis" aria-live="polite">{ergebnis}</p>
        {/* The dialog covers the site-wide disclaimer banner, so the notice is repeated here. */}
        <p className="avd-kostenhinweis">
          <Kostenhinweis table={table} /> Keine Anlage-, Steuer- oder Rechtsberatung.
        </p>
        <Farblegende table={table} />

        {/* Focusable so that the arrow keys scroll it. */}
        <div className="avd-vollbild-scroll" role="region" aria-label="Anbietertabelle" tabIndex={0}>
          {groups.length === 0 ? (
            <p className="avd-leer">Keine Einträge für diese Auswahl.</p>
          ) : (
            <table style={{ minWidth: `${GESAMTBREITE}rem` }}>
              <colgroup>
                <col style={{ width: `${ANBIETER_BREITE}rem` }} />
                {SPALTEN.map(([name, breite]) => <col key={name} style={{ width: `${breite}rem` }} />)}
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">Anbieter</th>
                  {SPALTEN.map(([name]) => <th key={name} scope="col">{name}</th>)}
                </tr>
              </thead>
              {groups.map((group) => (
                <tbody key={group.titel}>
                  <tr className="avd-vollbild-gruppe">
                    <th scope="rowgroup" colSpan={SPALTEN.length + 1}>
                      <span>{group.titel} <span className="avd-gruppe-anzahl">{group.rows.length}</span></span>
                    </th>
                  </tr>
                  {group.rows.map((row) => (
                    <Zeile
                      key={row.slug}
                      row={row}
                      table={table}
                      text={texte[row.slug]}
                      marken={marken.get(row.slug) ?? {}}
                    />
                  ))}
                </tbody>
              ))}
            </table>
          )}
          <div className="avd-vollbild-hinweise"><Hinweise table={table} /></div>
        </div>
      </dialog>
    </FocusTrap>
  )
}
