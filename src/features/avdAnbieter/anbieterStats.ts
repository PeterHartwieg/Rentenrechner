// ---------------------------------------------------------------------------
// anbieterStats.ts — counts and dates quoted in the text of
// `/altersvorsorgedepot-anbieter`, derived from the provider table so prose and
// table cannot drift apart.
//
// Import this only from the lazily loaded provider page body: it pulls in the
// whole table. Other pages use `bzstKennzahlen.ts`. The route registry quotes the same numbers as literals, pinned by
// `anbieterStats.test.ts`.
// ---------------------------------------------------------------------------

import rawTable from '../publicPages/altersvorsorgedepot-anbieter.table.json'
import bzst from './bzstZertifikate.json'
import {
  filterAnchor, parseAnbieterTable, statusKurz,
  type AnbieterRow, type AnbieterStatus, type AnbieterZertifizierung,
} from './anbieterTable'
import { BZST_CERTIFICATES, germanDate } from './bzstKennzahlen'

export { BZST_CERTIFICATES, BZST_EFFECTIVE_2027, BZST_EFFECTIVE_SPLIT, BZST_LIST_DATE } from './bzstKennzahlen'

const table = parseAnbieterTable(rawTable)

const countStatus = (status: AnbieterStatus) => table.rows.filter((r) => r.status === status).length
const countMatch = (match: AnbieterZertifizierung) => table.rows.filter((r) => r.zertifizierung === match).length

export const ANBIETER_TOTAL = table.rows.length
export const ANBIETER_LIVE = countStatus('live')
export const ANBIETER_WAITLIST = countStatus('waitlist')
export const ANBIETER_ANNOUNCED = countStatus('announced')
export const ANBIETER_RUMOURED = countStatus('rumoured')
export const ANBIETER_CERTIFIED = countMatch('zertifiziert')
export const ANBIETER_NOT_LISTED = countMatch('nicht_in_liste')
export const ANBIETER_UNCLEAR = countMatch('unklar')

export const BZST_CHECKED_DATE = germanDate(bzst.geprueft)
export const BZST_EXCLUDED = Object.keys(bzst.ausgenommen).length
export const BZST_ASSIGNED = BZST_CERTIFICATES - BZST_EXCLUDED
export const BZST_BASISRENTEN = bzst.basisrenten.length
export const BZST_WITHDRAWN = bzst.beendet.length
export const TABLE_DATE = germanDate(table.stand)

const countRows = (test: (row: AnbieterRow) => boolean) => table.rows.filter(test).length
const hasGuarantee = (row: AnbieterRow) => row.produktarten.some((art) => art.startsWith('Garantie'))

/** Status groups in the published order, with the wording of the table. */
export const STATUS_GROUPS = table.statusOrder.map((status) => ({
  status,
  label: statusKurz(table, status),
  count: countStatus(status),
  anchor: filterAnchor(table, 'status', status),
}))

/** Provider types in the published (alphabetical) order. */
export const TYPE_GROUPS = table.typGruppen.map((name) => ({
  name,
  count: countRows((r) => r.typ_gruppe === name),
  waitlist: countRows((r) => r.typ_gruppe === name && r.status === 'waitlist'),
  guarantee: countRows((r) => r.typ_gruppe === name && hasGuarantee(r)),
  anchor: filterAnchor(table, 'typ_gruppe', name),
}))

export const COST_PCT_KNOWN = countRows((r) => r.kosten_pct_jahr !== null)
export const PRODUCT_TYPE_UNKNOWN = countRows((r) => r.produktarten.length === 0)
export const GUARANTEE_PROVIDERS = countRows(hasGuarantee)

const minimums = table.rows.flatMap((r) => (r.mindestbeitrag_eur_jahr === null ? [] : [r.mindestbeitrag_eur_jahr]))
/** Own minimum contributions stated per year or month, in Euro a year. */
export const MINIMUM_KNOWN = minimums.length
export const MINIMUM_LOWEST = Math.min(...minimums)
export const MINIMUM_HIGHEST = Math.max(...minimums)
