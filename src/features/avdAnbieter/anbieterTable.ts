// ---------------------------------------------------------------------------
// anbieterTable.ts — data contract, default order, sorting and filtering for
// the AV-Depot provider list (`/altersvorsorgedepot-anbieter`).
//
// The handoff ships `altersvorsorgedepot-anbieter.table.json` as an OBJECT
// (`stand`, `hinweis`, `statusLabels`, `statusOrder`, `columns`,
// `columns_neu`, `filters`, `typGruppen`, `sortableColumns`, `defaultSort`,
// `linkPolicy`, `rows`, ...), not a bare array. `parseAnbieterTable` is the
// only way into the renderer: it rejects unknown or missing row keys and
// wrong types, and it refuses any active Werbelink while the link policy
// keeps affiliates off.
//
// Neutrality rules (spec §4): the comparators and filters never read
// `affiliate`, `link_typ`, `link_href` or `url`. Ties always fall back to the
// published default order, so no hidden criterion can move a row.
// ---------------------------------------------------------------------------

import { slugify } from '../../utils/slugify'

export type AnbieterStatus = 'live' | 'waitlist' | 'announced' | 'rumoured'

/** Match against the BZSt certificate list (Liste der Zertifikate). */
export type AnbieterZertifizierung = 'zertifiziert' | 'nicht_in_liste' | 'unklar'

export interface AnbieterRow {
  readonly slug: string
  readonly anbieter: string
  readonly typ: string
  readonly status: AnbieterStatus
  /** Date and page of a separate status check; null when `stand` and `source_url` cover the status too. */
  readonly status_stand: string | null
  readonly status_source_url: string | null
  readonly produktarten: readonly string[]
  readonly kosten_laut_anbieter: string
  readonly mindestbeitrag: string | null
  /** Last check of costs, minimum and product facts, backed by `source_url`. */
  readonly stand: string
  readonly source_url: string
  readonly typ_gruppe: string
  readonly anlageauswahl: string | null
  readonly depotgebuehr_eur_jahr: number | null
  /** Percent units as stated by the provider (0.15 = 0,15 % p. a.). */
  readonly kosten_pct_jahr: number | null
  readonly kosten_pct_art: string | null
  readonly kosten_pct_hinweis: string | null
  readonly mindestbeitrag_eur_jahr: number | null
  readonly mindestbeitrag_eur_monat: number | null
  readonly url: string | null
  readonly link_href: string | null
  readonly affiliate: boolean
  readonly link_typ: string
  readonly link_label: string | null
  readonly versicherungsprodukt: boolean | null
  readonly affiliate_sperre: string
  /** Neutral fact from the BZSt list; never a rating of cost or quality. */
  readonly zertifizierung: AnbieterZertifizierung
  readonly zertifizierung_status: string
  readonly zertifikat_nr: readonly string[]
  readonly zertifikat_produkte: readonly string[]
  readonly zertifikat_inhaber: readonly string[]
  readonly zertifizierung_hinweis: string | null
}

export interface AnbieterLinkPolicy {
  readonly affiliateAktiv: boolean
  readonly relDirekt: string
  readonly relWerbelink: string
  readonly werbelinkLabel: string
  readonly goRedirect: boolean
  readonly goClickLogging: boolean
}

export interface AnbieterTable {
  readonly stand: string
  readonly hinweis: string
  readonly statusLabels: Readonly<Record<AnbieterStatus, string>>
  readonly statusOrder: readonly AnbieterStatus[]
  readonly typGruppen: readonly string[]
  readonly sortableColumns: readonly SortKey[]
  readonly kostenSortHinweis: string
  readonly linkPolicy: AnbieterLinkPolicy
  readonly rows: readonly AnbieterRow[]
}

export const SORT_KEYS = [
  'anbieter',
  'typ_gruppe',
  'status',
  'kosten_pct_jahr',
  'depotgebuehr_eur_jahr',
  'mindestbeitrag_eur_jahr',
  'stand',
] as const
export type SortKey = typeof SORT_KEYS[number]
export type SortDirection = 'asc' | 'desc'
export interface SortState {
  readonly key: SortKey
  readonly direction: SortDirection
}

export const SORT_LABELS: Readonly<Record<SortKey, string>> = {
  anbieter: 'Anbieter',
  typ_gruppe: 'Typ',
  status: 'Status',
  kosten_pct_jahr: 'Laufende Kosten',
  depotgebuehr_eur_jahr: 'Depotgebühr',
  mindestbeitrag_eur_jahr: 'Mindestbeitrag',
  stand: 'Stand',
}

export type FilterKey = 'typ_gruppe' | 'status'

const STATUSES: readonly AnbieterStatus[] = ['live', 'waitlist', 'announced', 'rumoured']
const ZERTIFIZIERUNGEN: readonly AnbieterZertifizierung[] = ['zertifiziert', 'nicht_in_liste', 'unklar']

type FieldKind =
  | 'string' | 'string?' | 'number?' | 'boolean' | 'boolean?' | 'string[]' | 'status' | 'zertifizierung'

const ROW_SCHEMA: Readonly<Record<keyof AnbieterRow, FieldKind>> = {
  slug: 'string',
  anbieter: 'string',
  typ: 'string',
  status: 'status',
  status_stand: 'string?',
  status_source_url: 'string?',
  produktarten: 'string[]',
  kosten_laut_anbieter: 'string',
  mindestbeitrag: 'string?',
  stand: 'string',
  source_url: 'string',
  typ_gruppe: 'string',
  anlageauswahl: 'string?',
  depotgebuehr_eur_jahr: 'number?',
  kosten_pct_jahr: 'number?',
  kosten_pct_art: 'string?',
  kosten_pct_hinweis: 'string?',
  mindestbeitrag_eur_jahr: 'number?',
  mindestbeitrag_eur_monat: 'number?',
  url: 'string?',
  link_href: 'string?',
  affiliate: 'boolean',
  link_typ: 'string',
  link_label: 'string?',
  versicherungsprodukt: 'boolean?',
  affiliate_sperre: 'string',
  zertifizierung: 'zertifizierung',
  zertifizierung_status: 'string',
  zertifikat_nr: 'string[]',
  zertifikat_produkte: 'string[]',
  zertifikat_inhaber: 'string[]',
  zertifizierung_hinweis: 'string?',
}

function fieldMatches(kind: FieldKind, value: unknown): boolean {
  switch (kind) {
    case 'string': return typeof value === 'string' && value.trim() !== ''
    case 'string?': return value === null || (typeof value === 'string' && value.trim() !== '')
    case 'number?': return value === null || (typeof value === 'number' && Number.isFinite(value))
    case 'boolean': return typeof value === 'boolean'
    case 'boolean?': return value === null || typeof value === 'boolean'
    case 'string[]': return Array.isArray(value) && value.every((v) => typeof v === 'string')
    case 'status': return typeof value === 'string' && (STATUSES as readonly string[]).includes(value)
    case 'zertifizierung':
      return typeof value === 'string' && (ZERTIFIZIERUNGEN as readonly string[]).includes(value)
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * Validate the handoff table object and return it typed. Throws with the
 * offending row index/key so a bad data refresh fails the build (prerender
 * imports the page) instead of rendering a wrong cell.
 */
export function parseAnbieterTable(data: unknown, filename = 'anbieter-table.json'): AnbieterTable {
  if (!isRecord(data)) throw new Error(`${filename}: expected an object with .rows`)
  const { rows, statusLabels, statusOrder, typGruppen, sortableColumns, linkPolicy } = data
  if (!Array.isArray(rows)) throw new Error(`${filename}: expected .rows to be an array`)
  if (typeof data.stand !== 'string' || !ISO_DATE.test(data.stand)) throw new Error(`${filename}: bad .stand`)
  if (typeof data.hinweis !== 'string') throw new Error(`${filename}: bad .hinweis`)
  if (typeof data.kostenSortHinweis !== 'string') throw new Error(`${filename}: bad .kostenSortHinweis`)
  if (!isRecord(statusLabels) || !STATUSES.every((s) => typeof statusLabels[s] === 'string')) {
    throw new Error(`${filename}: .statusLabels must label every status`)
  }
  if (!Array.isArray(statusOrder) || statusOrder.length !== STATUSES.length
    || !STATUSES.every((s) => statusOrder.includes(s))) {
    throw new Error(`${filename}: .statusOrder must list every status once`)
  }
  if (!Array.isArray(typGruppen) || !typGruppen.every((g) => typeof g === 'string')) {
    throw new Error(`${filename}: bad .typGruppen`)
  }
  if (!Array.isArray(sortableColumns)
    || !sortableColumns.every((c) => (SORT_KEYS as readonly unknown[]).includes(c))) {
    throw new Error(`${filename}: .sortableColumns contains an unsupported column`)
  }
  if (!isRecord(linkPolicy)
    || typeof linkPolicy.affiliateAktiv !== 'boolean'
    || typeof linkPolicy.relDirekt !== 'string'
    || typeof linkPolicy.relWerbelink !== 'string'
    || typeof linkPolicy.werbelinkLabel !== 'string'
    || typeof linkPolicy.goRedirect !== 'boolean'
    || typeof linkPolicy.goClickLogging !== 'boolean') {
    throw new Error(`${filename}: bad .linkPolicy`)
  }

  const expectedKeys = Object.keys(ROW_SCHEMA).sort()
  const seenSlugs = new Set<string>()
  rows.forEach((row: unknown, index) => {
    const where = `${filename} rows[${index}]`
    if (!isRecord(row)) throw new Error(`${where}: expected an object`)
    const keys = Object.keys(row).sort()
    if (keys.join() !== expectedKeys.join()) {
      throw new Error(`${where}: keys differ from the row schema`)
    }
    for (const [key, kind] of Object.entries(ROW_SCHEMA)) {
      if (!fieldMatches(kind, row[key])) throw new Error(`${where}.${key}: expected ${kind}`)
    }
    const r = row as unknown as AnbieterRow
    if (!SLUG.test(r.slug) || seenSlugs.has(r.slug)) throw new Error(`${where}.slug: invalid or duplicate`)
    seenSlugs.add(r.slug)
    if (!ISO_DATE.test(r.stand)) throw new Error(`${where}.stand: expected YYYY-MM-DD`)
    if ((r.status_stand === null) !== (r.status_source_url === null)) {
      throw new Error(`${where}: status_stand and status_source_url must both be set or null`)
    }
    if (r.status_stand !== null && !ISO_DATE.test(r.status_stand)) throw new Error(`${where}.status_stand: expected YYYY-MM-DD`)
    if (r.status_source_url !== null && !r.status_source_url.startsWith('https://')) {
      throw new Error(`${where}.status_source_url: expected https`)
    }
    if (!typGruppen.includes(r.typ_gruppe)) throw new Error(`${where}.typ_gruppe: not in .typGruppen`)
    if (!r.source_url.startsWith('https://')) throw new Error(`${where}.source_url: expected https`)
    if (r.url !== null && !r.url.startsWith('https://')) throw new Error(`${where}.url: expected https`)
    // Links only ever point at our own redirect, keyed by slug — never at a
    // partner target. A row without a provider URL renders no link.
    if ((r.url === null) !== (r.link_href === null)) throw new Error(`${where}: url and link_href must both be set or null`)
    if (r.link_href !== null && r.link_href !== goHref(r.slug)) {
      throw new Error(`${where}.link_href: must be ${goHref(r.slug)}`)
    }
    if (r.affiliate) {
      if (r.typ === 'Versicherer' || r.versicherungsprodukt !== false) {
        throw new Error(`${where}: insurers and unchecked rows never get a Werbelink`)
      }
      if (!linkPolicy.affiliateAktiv) {
        throw new Error(`${where}: affiliate is true but linkPolicy.affiliateAktiv is false`)
      }
    }
  })

  return data as unknown as AnbieterTable
}

/** Outbound path for a provider row. Only the slug is stored in the repo. */
export function goHref(slug: string): string {
  return `/go/${slug}`
}

/** `rel` for a provider link, from the table's own link policy. */
export function providerLinkRel(row: AnbieterRow, policy: AnbieterLinkPolicy): string {
  return row.affiliate ? policy.relWerbelink : policy.relDirekt
}

/**
 * Alphabetical key with umlauts expanded (Ö = Oe, ß = ss), case-insensitive,
 * matching the handoff's default order (OPEN-QUESTIONS 23).
 */
export function alphaKey(name: string): string {
  return name
    .replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue')
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .toLowerCase()
}

type Comparable = string | number | null

function sortValue(table: AnbieterTable, row: AnbieterRow, key: SortKey): Comparable {
  switch (key) {
    case 'anbieter': return alphaKey(row.anbieter)
    case 'typ_gruppe': return table.typGruppen.indexOf(row.typ_gruppe)
    case 'status': return table.statusOrder.indexOf(row.status)
    case 'kosten_pct_jahr': return row.kosten_pct_jahr
    case 'depotgebuehr_eur_jahr': return row.depotgebuehr_eur_jahr
    case 'mindestbeitrag_eur_jahr': return row.mindestbeitrag_eur_jahr
    case 'stand': return row.stand
  }
}

function compareValues(a: Comparable, b: Comparable): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0
}

/** The published default order: status group, then A–Z (spec §4). */
const DEFAULT_ORDER: readonly SortKey[] = ['status', 'anbieter']

/** Rows in the published default order, source order as last resort. */
export function defaultOrder(table: AnbieterTable): AnbieterRow[] {
  const indexed = table.rows.map((row, index) => ({ row, index }))
  indexed.sort((a, b) => {
    for (const key of DEFAULT_ORDER) {
      const diff = compareValues(sortValue(table, a.row, key), sortValue(table, b.row, key))
      if (diff !== 0) return diff
    }
    return a.index - b.index
  })
  return indexed.map(({ row }) => row)
}

/** False for "laufende Kosten (Art k. A.)": the label is no shared cost basis. */
function kostenartBekannt(row: AnbieterRow): boolean {
  return row.kosten_pct_art !== null && !row.kosten_pct_art.includes('k. A.')
}

/** Order of the cost-type blocks: known types A–Z, then all unknown ones as one block. */
function compareKostenart(a: AnbieterRow, b: AnbieterRow): number {
  const bekannt = kostenartBekannt(a)
  if (bekannt !== kostenartBekannt(b)) return bekannt ? -1 : 1
  return bekannt ? compareValues(alphaKey(a.kosten_pct_art ?? ''), alphaKey(b.kosten_pct_art ?? '')) : 0
}

/**
 * Sort by one key. Null values come last in both directions; ties keep the
 * default order (stable).
 *
 * Costs are only ordered within the same cost type: a TER and a total cost
 * figure are not comparable, so the types come one after the other (A–Z, in
 * both directions) and the direction applies inside each type. Figures whose
 * cost type is unknown are comparable with nothing, not even each other: they
 * follow the known types in the default order, whatever the direction.
 */
export function sortRows(
  table: AnbieterTable,
  base: readonly AnbieterRow[],
  key: SortKey,
  direction: SortDirection,
): AnbieterRow[] {
  const position = new Map(base.map((row, index) => [row.slug, index]))
  const sign = direction === 'asc' ? 1 : -1
  return [...base].sort((a, b) => {
    const va = sortValue(table, a, key)
    const vb = sortValue(table, b, key)
    if (va === null || vb === null) {
      if (va !== null) return -1
      if (vb !== null) return 1
    } else {
      const byCostType = key === 'kosten_pct_jahr' ? compareKostenart(a, b) : 0
      if (byCostType !== 0) return byCostType
      const comparable = key !== 'kosten_pct_jahr' || kostenartBekannt(a)
      const diff = comparable ? compareValues(va, vb) : 0
      if (diff !== 0) return sign * diff
    }
    return (position.get(a.slug) ?? 0) - (position.get(b.slug) ?? 0)
  })
}

export interface AnbieterGruppe {
  readonly titel: string
  readonly rows: readonly AnbieterRow[]
}

const KOSTENART_UNBEKANNT = 'Kostenart nicht bekannt (nicht nach Höhe sortiert)'

function gruppenTitel(table: AnbieterTable, row: AnbieterRow, key: SortKey | null): string {
  switch (key) {
    case null:
    case 'status': return table.statusLabels[row.status]
    case 'typ_gruppe': return row.typ_gruppe
    case 'kosten_pct_jahr':
      if (row.kosten_pct_jahr === null) return 'Ohne einzelne Prozentzahl'
      return kostenartBekannt(row) ? `Kostenart: ${row.kosten_pct_art}` : KOSTENART_UNBEKANNT
    case 'depotgebuehr_eur_jahr': return row.depotgebuehr_eur_jahr === null ? 'Depotgebühr: k. A.' : 'Depotgebühr bekannt'
    case 'mindestbeitrag_eur_jahr':
      return row.mindestbeitrag_eur_jahr === null ? 'Kein Betrag im Jahr oder Monat bekannt' : 'Mindestbeitrag bekannt'
    case 'anbieter': return 'Nach Name'
    case 'stand': return 'Nach Stand'
  }
}

/** Split sorted rows into headed groups; `null` is the default order. */
export function groupRows(
  table: AnbieterTable,
  rows: readonly AnbieterRow[],
  key: SortKey | null,
): AnbieterGruppe[] {
  const groups = new Map<string, AnbieterRow[]>()
  for (const row of rows) {
    const titel = gruppenTitel(table, row, key)
    groups.set(titel, [...(groups.get(titel) ?? []), row])
  }
  return [...groups].map(([titel, members]) => ({ titel, rows: members }))
}

/** "Warteliste / Vormerkung" → "Warteliste", for places with little room. */
export function statusKurz(table: AnbieterTable, status: AnbieterStatus): string {
  return table.statusLabels[status].split(/ [/(]/)[0]
}

/** Anchor of a filtered view, e.g. `typ-versicherer` or `status-warteliste`. */
export function filterAnchor(table: AnbieterTable, key: FilterKey, value: string): string {
  return key === 'status'
    ? `status-${slugify(statusKurz(table, value as AnbieterStatus))}`
    : `typ-${slugify(value)}`
}

export interface FilterState {
  readonly typ_gruppe: ReadonlySet<string>
  readonly status: ReadonlySet<string>
  /** Free text over provider and certificate names; blank means no search. */
  readonly suche: string
}

export const EMPTY_FILTERS: FilterState = { typ_gruppe: new Set(), status: new Set(), suche: '' }

/** Search terms compare like the A–Z order, ignoring spaces and punctuation. */
function searchKey(text: string): string {
  return alphaKey(text).replace(/[^a-z0-9]+/g, '')
}

/** Names a reader may know an offer by: provider, certified product, holder, number. */
function matchesSearch(row: AnbieterRow, suche: string): boolean {
  const terms = suche.split(/\s+/).map(searchKey).filter(Boolean)
  if (terms.length === 0) return true
  const names = [row.anbieter, ...row.zertifikat_produkte, ...row.zertifikat_inhaber, ...row.zertifikat_nr]
    .map(searchKey)
  return terms.every((term) => names.some((name) => name.includes(term)))
}

/** Empty selection means "Alle". Reads type, status and names, never links or costs. */
export function filterRows(rows: readonly AnbieterRow[], filters: FilterState): AnbieterRow[] {
  return rows.filter((row) =>
    (filters.typ_gruppe.size === 0 || filters.typ_gruppe.has(row.typ_gruppe))
    && (filters.status.size === 0 || filters.status.has(row.status))
    && matchesSearch(row, filters.suche))
}

export function isFiltered(filters: FilterState): boolean {
  return filters.typ_gruppe.size > 0 || filters.status.size > 0 || filters.suche.trim() !== ''
}
