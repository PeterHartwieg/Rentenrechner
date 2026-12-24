// ---------------------------------------------------------------------------
// kindervertraege.ts — what providers say on their own pages about contracts
// for the Frühstart-Rente. A separate list, so the provider table keeps its
// schema, columns and filters.
//
// A provider that is missing here has made no statement known to us; that is
// not the same as "offers none", and the page text says so.
// ---------------------------------------------------------------------------

import { alphaKey, type AnbieterTable } from './anbieterTable'

export interface Kindervertrag {
  readonly slug: string
  readonly anbieter: string
  /** Start as stated by the provider; null = the provider names none. */
  readonly start: string | null
  readonly angabe: string
  readonly stand: string
  readonly source_url: string
}

const KEYS = ['angabe', 'slug', 'source_url', 'stand', 'start']
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const isText = (value: unknown) => typeof value === 'string' && value.trim() !== ''

/** Validate the list, take names from the provider table and sort A–Z. */
export function parseKindervertraege(data: unknown, table: AnbieterTable): Kindervertrag[] {
  const entries = (data as { eintraege?: unknown } | null)?.eintraege
  if (!Array.isArray(entries)) throw new Error('kindervertraege.json: expected .eintraege to be an array')
  const names = new Map(table.rows.map((row) => [row.slug, row.anbieter]))
  const seen = new Set<string>()
  return entries.map((raw: Record<string, unknown>, index) => {
    const where = `kindervertraege.json eintraege[${index}]`
    if (Object.keys(raw).sort().join() !== KEYS.join()) throw new Error(`${where}: unexpected or missing keys`)
    const { slug, start, angabe, stand, source_url: source } = raw
    const anbieter = names.get(String(slug))
    if (anbieter === undefined || seen.has(String(slug))) throw new Error(`${where}.slug: unknown or duplicate provider`)
    seen.add(String(slug))
    if (!isText(angabe)) throw new Error(`${where}.angabe: expected text`)
    if (start !== null && !isText(start)) throw new Error(`${where}.start: expected text or null`)
    if (!ISO_DATE.test(String(stand))) throw new Error(`${where}.stand: expected YYYY-MM-DD`)
    if (!String(source).startsWith('https://')) throw new Error(`${where}.source_url: expected https`)
    return { ...(raw as unknown as Omit<Kindervertrag, 'anbieter'>), anbieter }
  }).sort((a, b) => (alphaKey(a.anbieter) < alphaKey(b.anbieter) ? -1 : 1))
}
