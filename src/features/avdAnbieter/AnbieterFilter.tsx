import type { Dispatch, ReactNode, Ref, SetStateAction } from 'react'
import {
  EMPTY_FILTERS,
  SORT_LABELS,
  isFiltered,
  statusKurz,
  type AnbieterTable,
  type FilterKey,
  type FilterState,
  type SortDirection,
  type SortKey,
  type SortState,
} from './anbieterTable'

/** Dates start newest first, everything else ascending. */
const firstDirection = (key: SortKey): SortDirection => (key === 'stand' ? 'desc' : 'asc')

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

export interface AnbieterFilterProps {
  readonly table: AnbieterTable
  readonly filters: FilterState
  readonly setFilters: Dispatch<SetStateAction<FilterState>>
  readonly sort: SortState | null
  readonly setSort: (sort: SortState | null) => void
}

/** Search, filters and sorting; the list and the full-screen table share one state. */
export function AnbieterFilter({ table, filters, setFilters, sort, setSort, ref }: AnbieterFilterProps & {
  ref?: Ref<HTMLDivElement>
}) {
  const countFor = (key: FilterKey, value: string) => table.rows.filter((r) => r[key] === value).length
  const selected = (key: FilterKey) => [...filters[key]][0] ?? ''
  const select = (key: FilterKey) => (value: string) =>
    setFilters((current) => ({ ...current, [key]: new Set(value === '' ? [] : [value]) }))

  return (
    <div className="avd-filter" role="search" aria-label="Anbieter suchen und filtern" ref={ref}>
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
  )
}
