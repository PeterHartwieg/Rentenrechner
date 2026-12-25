import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import './anbieter.css'
import { formatCurrency, formatPercent } from '../../utils/format'
import {
  EMPTY_FILTERS,
  defaultOrder,
  filterAnchor,
  filterRows,
  groupRows,
  isFiltered,
  parseAnbieterTable,
  providerLinkRel,
  sortRows,
  statusKurz,
  type AnbieterRow,
  type AnbieterStatus,
  type AnbieterTable,
  type FilterKey,
  type FilterState,
  type SortDirection,
  type SortKey,
} from './anbieterTable'
import { germanDate } from './bzstKennzahlen'

interface Props {
  /** The provider table object (`altersvorsorgedepot-anbieter.table.json`). */
  readonly table: unknown
  /** Longer descriptions for some providers, keyed by slug (`anbieterTexte.json`). */
  readonly texte: Readonly<Record<string, string>>
}

const SORT_LABELS: Readonly<Record<SortKey, string>> = {
  anbieter: 'Anbieter',
  typ_gruppe: 'Typ',
  status: 'Status',
  kosten_pct_jahr: 'Laufende Kosten',
  depotgebuehr_eur_jahr: 'Depotgebühr',
  mindestbeitrag_eur_jahr: 'Mindestbeitrag',
  stand: 'Stand',
}

/** Dates start newest first, everything else ascending. */
const firstDirection = (key: SortKey): SortDirection => (key === 'stand' ? 'desc' : 'asc')

// Progressive enhancement: the server render (and a no-JS reader) gets the
// full list in the default order without controls; the client switches the
// controls on after hydration. `useSyncExternalStore` keeps the first client
// render identical to the prerendered HTML.
const subscribeNoop = () => () => {}
function useIsClient(): boolean {
  return useSyncExternalStore(subscribeNoop, () => true, () => false)
}

function KeineAngabe() {
  return <abbr title="keine Angabe">k. A.</abbr>
}

function kostenProzent(row: AnbieterRow): string | null {
  return row.kosten_pct_jahr === null ? null : formatPercent(row.kosten_pct_jahr / 100, 2)
}

/** Amount as stated; the yearly conversion belongs in the details. */
function mindestbeitragText(row: AnbieterRow): string | null {
  if (row.mindestbeitrag_eur_monat !== null) return `${formatCurrency(row.mindestbeitrag_eur_monat)} im Monat`
  if (row.mindestbeitrag_eur_jahr !== null) return `${formatCurrency(row.mindestbeitrag_eur_jahr)} im Jahr`
  // A stated minimum that is no yearly amount ("Sparrate ab 1 €") stays readable, but unsorted.
  return row.mindestbeitrag
}

/** Cost figures that do not add up to one comparable percentage. */
function hatWeitereKostenzahlen(row: AnbieterRow): boolean {
  return /\d.*[%€]/.test(row.kosten_laut_anbieter)
}

function KostenKurz({ row }: { row: AnbieterRow }) {
  const prozent = kostenProzent(row)
  if (prozent !== null) {
    return <>{prozent} <span className="avd-kostenart">{row.kosten_pct_art}</span></>
  }
  return hatWeitereKostenzahlen(row) ? <>siehe Details</> : <KeineAngabe />
}

/** Longer certificate lists start collapsed so one provider cannot fill a screen. */
const MAX_OPEN_CERTIFICATES = 3

/**
 * BZSt certificate match as plain text. Deliberately neutral: no seal, no
 * icon and no colour — a certificate is not a rating of cost or quality.
 */
function Zertifizierung({ row }: { row: AnbieterRow }) {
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

/** Every fact of a provider; `null` means the figure is not known to us. */
function fakten(row: AnbieterRow, table: AnbieterTable): readonly (readonly [string, ReactNode | null])[] {
  const prozent = kostenProzent(row)
  const mindest = mindestbeitragText(row)
  return [
    ['Status / Anmeldung', table.statusLabels[row.status]],
    ['Produktarten', row.produktarten.length > 0 ? row.produktarten.join(', ') : null],
    ['Kosten laut Anbieter', row.kosten_laut_anbieter],
    ['Laufende Kosten p. a.', prozent === null ? null : (
      <>
        {prozent} <span className="avd-kostenart">{row.kosten_pct_art}</span>
        {row.kosten_pct_hinweis !== null && <span className="avd-notiz"> {row.kosten_pct_hinweis}</span>}
      </>
    )],
    ['Depotgebühr', row.depotgebuehr_eur_jahr === null ? null : `${formatCurrency(row.depotgebuehr_eur_jahr)} im Jahr`],
    ['Mindestbeitrag', mindest === null ? null
      : row.mindestbeitrag_eur_monat !== null && row.mindestbeitrag_eur_jahr !== null
        ? `${mindest} (× 12 = ${formatCurrency(row.mindestbeitrag_eur_jahr)} im Jahr)`
        : mindest],
    ['Anlageauswahl', row.anlageauswahl],
    ['Zertifizierung', <Zertifizierung key="z" row={row} />],
  ]
}

function Anbieter({ row, table, text, mitStatus }: {
  row: AnbieterRow
  table: AnbieterTable
  text: string | undefined
  /** False while the group heading already names the status. */
  mitStatus: boolean
}) {
  const alle = fakten(row, table)
  const fehlend = alle.filter(([, wert]) => wert === null).map(([name]) => name)
  const linkText = row.link_label ?? 'Zur Anbieterseite'
  return (
    <details className="avd-anbieter">
      <summary>
        <h4>{row.anbieter}</h4>
        <span className="avd-meta">
          {row.typ} · {mitStatus && <>{statusKurz(table, row.status)} · </>}{row.zertifizierung_status.split(' (')[0]}
        </span>{' '}
        <span className="avd-kurz">
          <span className="avd-kurz-kosten">
            <span className="avd-kurz-label">Laufende Kosten p. a.: </span><KostenKurz row={row} />
          </span>{' '}
          <span className="avd-kurz-mindest">
            <span className="avd-kurz-label">Mindestbeitrag: </span>{mindestbeitragText(row) ?? <KeineAngabe />}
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
          {row.link_href !== null && (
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
          )}{' '}
          <a href={row.source_url} rel="nofollow noopener" aria-label={`Quelle zu ${row.anbieter} (externe Seite)`}>
            Quelle
          </a>{' '}
          <span>Stand {germanDate(row.stand)}</span>
        </p>
      </div>
    </details>
  )
}

function Auswahl({ label, value, onChange, children }: {
  label: string
  value: string
  onChange: (value: string) => void
  children: ReactNode
}) {
  return (
    <label>
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>{children}</select>
    </label>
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
  const filterViews = useMemo(() => new Map<string, FilterState>([
    ...table.typGruppen.map((g) => [filterAnchor(table, 'typ_gruppe', g), onlyGroup('typ_gruppe', g)] as const),
    ...table.statusOrder.map((s) => [filterAnchor(table, 'status', s), onlyGroup('status', s)] as const),
  ]), [table])

  const enhanced = useIsClient()
  const [sort, setSort] = useState<{ key: SortKey; direction: SortDirection } | null>(null)
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS)
  const resultRef = useRef<HTMLParagraphElement>(null)
  const filterRef = useRef<HTMLDivElement>(null)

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

  const countFor = (key: FilterKey, value: string) => table.rows.filter((r) => r[key] === value).length
  const selected = (key: FilterKey) => [...filters[key]][0] ?? ''
  const select = (key: FilterKey) => (value: string) =>
    setFilters((current) => ({ ...current, [key]: new Set(value === '' ? [] : [value]) }))

  const filterText = [
    ...filters.typ_gruppe,
    ...[...filters.status].map((s) => statusKurz(table, s as AnbieterStatus)),
    ...(filters.suche.trim() === '' ? [] : [`Suche „${filters.suche.trim()}“`]),
  ].join(', ')
  const sortText = sort
    ? `sortiert nach ${SORT_LABELS[sort.key]}, ${sort.direction === 'asc' ? 'aufsteigend' : 'absteigend'}${sort.key === 'kosten_pct_jahr' ? ' innerhalb jeder bekannten Kostenart' : ''}. Einträge ohne Angabe stehen am Ende.`
    : 'nach Status gruppiert, innerhalb jeder Gruppe alphabetisch.'

  return (
    <section className="avd-liste" aria-label="Anbieterliste">
      {/* Landing points for the type links without JavaScript; status groups carry their own. */}
      {table.typGruppen.map((g) => <span key={g} id={filterAnchor(table, 'typ_gruppe', g)} />)}

      {enhanced && (
        <div className="avd-filter" role="search" aria-label="Anbieter suchen und filtern" ref={filterRef}>
          <label className="avd-suche">
            <span>Anbieter oder Produkt suchen</span>
            <input
              type="search"
              value={filters.suche}
              autoComplete="off"
              onChange={(event) => {
                const suche = event.target.value
                setFilters((current) => ({ ...current, suche }))
              }}
            />
          </label>
          <Auswahl label="Typ" value={selected('typ_gruppe')} onChange={select('typ_gruppe')}>
            <option value="">Alle Typen</option>
            {table.typGruppen.map((g) => <option key={g} value={g}>{g} ({countFor('typ_gruppe', g)})</option>)}
          </Auswahl>
          <Auswahl label="Status" value={selected('status')} onChange={select('status')}>
            <option value="">Jeder Status</option>
            {table.statusOrder.map((s) => (
              <option key={s} value={s}>{statusKurz(table, s)} ({countFor('status', s)})</option>
            ))}
          </Auswahl>
          <Auswahl
            label="Sortieren nach"
            value={sort?.key ?? ''}
            onChange={(value) => setSort(value === '' ? null : { key: value as SortKey, direction: firstDirection(value as SortKey) })}
          >
            <option value="">Standardreihenfolge</option>
            {table.sortableColumns.map((k) => <option key={k} value={k}>{SORT_LABELS[k]}</option>)}
          </Auswahl>
          {(sort || isFiltered(filters)) && (
            <div className="avd-filter-knoepfe">
              {sort && (
                <button
                  type="button"
                  onClick={() => setSort({ key: sort.key, direction: sort.direction === 'asc' ? 'desc' : 'asc' })}
                >
                  {sort.direction === 'asc' ? 'Absteigend sortieren' : 'Aufsteigend sortieren'}
                </button>
              )}
              {sort && <button type="button" onClick={() => setSort(null)}>Standardreihenfolge</button>}
              {isFiltered(filters) && (
                <button type="button" onClick={() => setFilters(EMPTY_FILTERS)}>Alle anzeigen</button>
              )}
            </div>
          )}
        </div>
      )}

      <p className="avd-ergebnis" aria-live="polite" tabIndex={-1} ref={resultRef}>
        <strong>{rows.length} von {table.rows.length} Anbietern</strong>{filterText !== '' && ` (${filterText})`}, {sortText}
      </p>
      <p className="avd-kostenhinweis">Laufende Kosten: {table.kostenSortHinweis}. Die Kostenart steht bei jeder Zahl.</p>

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
              mitStatus={sort !== null && sort.key !== 'status'}
            />
          ))}
        </div>
      ))}

      {table.rows.some((r) => r.affiliate) && (
        <p className="avd-legende">
          * Werbelink: Eröffnest du über diesen Link ein Depot, erhält rentenwiki.de möglicherweise
          eine Provision. Für dich ändert sich der Preis nicht. Auf die Reihenfolge und Darstellung
          in der Liste hat das keinen Einfluss.
        </p>
      )}
      <p className="avd-hinweis">{table.hinweis}</p>
    </section>
  )
}
