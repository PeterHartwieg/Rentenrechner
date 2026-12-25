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
import { parseAnbieterTable, type AnbieterStatus, type AnbieterZertifizierung } from './anbieterTable'
import { BZST_CERTIFICATES, germanDate } from './bzstKennzahlen'

export { BZST_CERTIFICATES, BZST_EFFECTIVE_2027, BZST_EFFECTIVE_SPLIT, BZST_LIST_DATE } from './bzstKennzahlen'

const table = parseAnbieterTable(rawTable)

const countStatus = (status: AnbieterStatus) => table.rows.filter((r) => r.status === status).length
const countMatch = (match: AnbieterZertifizierung) => table.rows.filter((r) => r.zertifizierung === match).length

export const ANBIETER_TOTAL = table.rows.length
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

/** "1 Zertifikat" / "3 Zertifikate" for a provider's detail section. */
export function certificateCount(slug: string): string {
  const row = table.rows.find((r) => r.slug === slug)
  if (!row) throw new Error(`anbieterStats: unknown provider "${slug}"`)
  const count = row.zertifikat_nr.length
  return count === 1 ? '1 Zertifikat' : `${count} Zertifikate`
}
