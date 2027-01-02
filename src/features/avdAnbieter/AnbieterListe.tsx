import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { Maximize2 } from 'lucide-react'
import './anbieter.css'
import { AnbieterLink, Farblegende, Hinweise, KeineAngabe, Kostenhinweis, QuelleLink, Wert } from './AnbieterBausteine'
import { AnbieterFilter } from './AnbieterFilter'
import { AnbieterVollbild } from './AnbieterVollbild'
import { fakten, hatWeitereKostenzahlen, kostenProzent, mindestbeitragText } from './anbieterFakten'
import {
  EMPTY_FILTERS,
  SORT_LABELS,
  defaultOrder,
  filterAnchor,
  filterRows,
  groupRows,
  parseAnbieterTable,
  sortRows,
  statusKurz,
  type AnbieterRow,
  type AnbieterStatus,
  type AnbieterTable,
  type FilterKey,
  type FilterState,
  type SortState,
} from './anbieterTable'
import { germanDate } from './bzstKennzahlen'
import { extremwerte, type Marken } from './extremwerte'

interface Props {
  /** The provider table object (`altersvorsorgedepot-anbieter.table.json`). */
  readonly table: unknown
  /** Longer descriptions for some providers, keyed by slug (`anbieterTexte.json`). */
  readonly texte: Readonly<Record<string, string>>
}

// Progressive enhancement: the server render (and a no-JS reader) gets the
// full list in the default order without controls; the client switches the
// controls on after hydration. `useSyncExternalStore` keeps the first client
// render identical to the prerendered HTML.
const subscribeNoop = () => () => {}
function useIsClient(): boolean {
  return useSyncExternalStore(subscribeNoop, () => true, () => false)
}

function KostenKurz({ row, marken }: { row: AnbieterRow; marken: Marken }) {
  const prozent = kostenProzent(row)
  if (prozent !== null) {
    return (
      <>
        <Wert marke={marken.kosten_pct_jahr} spalte="kosten_pct_jahr">{prozent}</Wert>{' '}
        <span className="avd-kostenart">{row.kosten_pct_art}</span>
      </>
    )
  }
  return hatWeitereKostenzahlen(row) ? <>siehe Details</> : <KeineAngabe />
}

function Anbieter({ row, table, text, marken, mitStatus }: {
  row: AnbieterRow
  table: AnbieterTable
  text: string | undefined
  marken: Marken
  /** False while the group heading already names the status. */
  mitStatus: boolean
}) {
  const alle = fakten(row, table, marken)
  const mindest = mindestbeitragText(row)
  const fehlend = alle.filter(([, wert]) => wert === null).map(([name]) => name)
  return (
    <details className="avd-anbieter">
      <summary>
        <h4>{row.anbieter}</h4>
        <span className="avd-meta">
          {row.typ} · {mitStatus && <>{statusKurz(table, row.status)} · </>}{row.zertifizierung_status.split(' (')[0]}
        </span>{' '}
        <span className="avd-kurz">
          <span className="avd-kurz-kosten">
            <span className="avd-kurz-label">Laufende Kosten p. a.: </span><KostenKurz row={row} marken={marken} />
          </span>{' '}
          <span className="avd-kurz-mindest">
            <span className="avd-kurz-label">Mindestbeitrag: </span>
            {mindest === null ? <KeineAngabe /> : (
              <Wert marke={marken.mindestbeitrag_eur_jahr} spalte="mindestbeitrag_eur_jahr">{mindest}</Wert>
            )}
          </span>
        </span>
      </summary>
      {/* The anchor sits inside the details so that browsers open it for #slug even without JavaScript. */}
      <div className="avd-details" id={row.slug}>
        <dl>
          {alle.filter(([, wert]) => wert !== null).map(([name, wert]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{wert}</dd>
            </div>
          ))}
          {text !== undefined && (
            <div>
              <dt>Zusammenfassung</dt>
              <dd>{text}</dd>
            </div>
          )}
        </dl>
        {fehlend.length > 0 && <p className="avd-fehlend"><KeineAngabe /> zu: {fehlend.join(', ')}</p>}
        <p className="avd-links">
          <AnbieterLink row={row} table={table} />{' '}
          <QuelleLink row={row} />{' '}
          <span>Stand {germanDate(row.stand)}</span>
        </p>
      </div>
    </details>
  )
}

/** Filter that shows exactly one group, e.g. for `#typ-versicherer`. */
const onlyGroup = (key: FilterKey, value: string): FilterState => ({ ...EMPTY_FILTERS, [key]: new Set([value]) })

/**
 * AV-Depot provider list: one native disclosure per provider, grouped under
 * headings, with search, filters and sorting. No request, no storage, no
 * tracking.
 *
 * It also resolves the page's anchors: `#ing` opens that provider,
 * `#typ-…` / `#status-…` filter the list, and an anchor in or right before a
 * collapsed section opens that section.
 */
export function AnbieterListe({ table: rawTable, texte }: Props) {
  const table = useMemo(() => parseAnbieterTable(rawTable), [rawTable])
  const baseRows = useMemo(() => defaultOrder(table), [table])
  // Over all providers, whatever is filtered: a filter must not create a new "lowest".
  const marken = useMemo(() => extremwerte(table.rows), [table])
  const filterViews = useMemo(() => new Map<string, FilterState>([
    ...table.typGruppen.map((g) => [filterAnchor(table, 'typ_gruppe', g), onlyGroup('typ_gruppe', g)] as const),
    ...table.statusOrder.map((s) => [filterAnchor(table, 'status', s), onlyGroup('status', s)] as const),
  ]), [table])

  const enhanced = useIsClient()
  const [sort, setSort] = useState<SortState | null>(null)
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS)
  const resultRef = useRef<HTMLParagraphElement>(null)
  const filterRef = useRef<HTMLDivElement>(null)
  const [vollbild, setVollbild] = useState(false)
  const vollbildRef = useRef<HTMLButtonElement>(null)

  const schliesseVollbild = useCallback(() => {
    // The page behind is inert until the dialog has left the DOM.
    flushSync(() => setVollbild(false))
    vollbildRef.current?.focus()
    // The button is hidden when the window became narrow in the meantime.
    if (document.activeElement !== vollbildRef.current) resultRef.current?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    if (!enhanced) return

    function revealHash() {
      const id = window.location.hash.slice(1)
      if (id === '') return
      const view = filterViews.get(id)
      if (view) {
        flushSync(() => setFilters(view))
        resultRef.current?.focus({ preventScroll: true })
        filterRef.current?.scrollIntoView()
        return
      }
      const isProvider = table.rows.some((row) => row.slug === id)
      if (isProvider && !document.getElementById(id)) flushSync(() => setFilters(EMPTY_FILTERS))

      const target = document.getElementById(id)
      const next = target?.nextElementSibling
      const closed: HTMLDetailsElement[] = []
      if (next instanceof HTMLDetailsElement) closed.push(next)
      for (let el = target?.closest('details'); el; el = el.parentElement?.closest('details')) closed.push(el)
      for (const el of closed) el.open = true
      if (isProvider) target?.closest('details')?.scrollIntoView()
      else if (closed.length > 0) target?.scrollIntoView()
    }

    // A second click on the link for the current hash fires no hashchange.
    function onClick(event: MouseEvent) {
      const link = event.target instanceof Element ? event.target.closest('a[href^="#"]') : null
      if (link && link.getAttribute('href') === window.location.hash) revealHash()
    }

    // Deferred: the filter views set state, and the layout's own scroll to the hash runs first.
    const initial = window.setTimeout(revealHash, 0)
    window.addEventListener('hashchange', revealHash)
    document.addEventListener('click', onClick)
    return () => {
      window.clearTimeout(initial)
      window.removeEventListener('hashchange', revealHash)
      document.removeEventListener('click', onClick)
    }
  }, [enhanced, table, filterViews])

  const rows = useMemo(() => {
    const sorted = sort ? sortRows(table, baseRows, sort.key, sort.direction) : baseRows
    return filterRows(sorted, filters)
  }, [table, baseRows, sort, filters])
  const groups = groupRows(table, rows, sort?.key ?? null)

  const filterText = [
    ...filters.typ_gruppe,
    ...[...filters.status].map((s) => statusKurz(table, s as AnbieterStatus)),
    ...(filters.suche.trim() === '' ? [] : [`Suche „${filters.suche.trim()}“`]),
  ].join(', ')
  const sortText = sort
    ? `sortiert nach ${SORT_LABELS[sort.key]}, ${sort.direction === 'asc' ? 'aufsteigend' : 'absteigend'}${sort.key === 'kosten_pct_jahr' ? ' innerhalb jeder bekannten Kostenart' : ''}. Einträge ohne Angabe stehen am Ende.`
    : 'nach Status gruppiert, innerhalb jeder Gruppe alphabetisch.'
  const ergebnis = (
    <>
      <strong>{rows.length} von {table.rows.length} Anbietern</strong>{filterText !== '' && ` (${filterText})`}, {sortText}
    </>
  )
  const filterProps = { table, filters, setFilters, sort, setSort }

  return (
    <section className="avd-liste" aria-label="Anbieterliste">
      {/* Landing points for the type links without JavaScript; status groups carry their own. */}
      {table.typGruppen.map((g) => <span key={g} id={filterAnchor(table, 'typ_gruppe', g)} />)}

      {enhanced && (
        <>
          <AnbieterFilter {...filterProps} ref={filterRef} />
          <button type="button" className="avd-vollbild-oeffnen" ref={vollbildRef} onClick={() => setVollbild(true)}>
            <Maximize2 size={16} aria-hidden="true" />
            Vollbild: alle Anbieter und Spalten
          </button>
        </>
      )}

      <p className="avd-ergebnis" aria-live="polite" tabIndex={-1} ref={resultRef}>{ergebnis}</p>
      <p className="avd-kostenhinweis"><Kostenhinweis table={table} /></p>
      <Farblegende table={table} />

      {rows.length === 0 && <p className="avd-leer">Keine Einträge für diese Auswahl.</p>}

      {groups.map((group) => (
        <div className="avd-gruppe" key={group.titel}>
          <h3 id={sort === null ? filterAnchor(table, 'status', group.rows[0].status) : undefined}>
            {group.titel} <span className="avd-gruppe-anzahl">{group.rows.length}</span>
          </h3>
          <div className="avd-spalten" aria-hidden="true">
            <span>Anbieter</span><span>Laufende Kosten p. a.</span><span>Mindestbeitrag</span>
          </div>
          {group.rows.map((row) => (
            <Anbieter
              key={row.slug}
              row={row}
              table={table}
              text={texte[row.slug]}
              marken={marken.get(row.slug) ?? {}}
              mitStatus={sort !== null && sort.key !== 'status'}
            />
          ))}
        </div>
      ))}

      <Hinweise table={table} />

      {vollbild && (
        <AnbieterVollbild
          table={table}
          texte={texte}
          groups={groups}
          marken={marken}
          filter={<AnbieterFilter {...filterProps} />}
          ergebnis={ergebnis}
          onClose={schliesseVollbild}
        />
      )}
    </section>
  )
}
