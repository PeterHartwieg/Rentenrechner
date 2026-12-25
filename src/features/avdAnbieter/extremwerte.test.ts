import { describe, expect, it } from 'vitest'
import rawTable from '../publicPages/altersvorsorgedepot-anbieter.table.json'
import { parseAnbieterTable, type AnbieterRow } from './anbieterTable'
import { EXTREM_SPALTEN, extremwerte, type ExtremSpalte } from './extremwerte'

const table = parseAnbieterTable(rawTable)

/** A row without any figure; every test sets only what it is about. */
const EMPTY: AnbieterRow = {
  ...table.rows[0],
  kosten_pct_jahr: null,
  kosten_pct_art: null,
  depotgebuehr_eur_jahr: null,
  mindestbeitrag: null,
  mindestbeitrag_eur_jahr: null,
  mindestbeitrag_eur_monat: null,
}
const row = (slug: string, values: Partial<AnbieterRow>): AnbieterRow => ({ ...EMPTY, slug, ...values })
const cost = (slug: string, art: string | null, pct: number | null) =>
  row(slug, { kosten_pct_art: art, kosten_pct_jahr: pct })

/** Slug → mark of one column, unmarked rows left out. */
const marksOf = (rows: readonly AnbieterRow[], spalte: ExtremSpalte) =>
  Object.fromEntries([...extremwerte(rows)].flatMap(([slug, marken]) =>
    marken[spalte] === undefined ? [] : [[slug, marken[spalte]]]))

describe('extremwerte: laufende Kosten', () => {
  it('compares within each cost type, never across types', () => {
    expect(marksOf([
      cost('a', 'TER', 0.1), cost('b', 'TER', 0.2), cost('c', 'TER', 0.3),
      cost('d', 'Gesamtkosten', 0.5), cost('e', 'Gesamtkosten', 0.9),
    ], 'kosten_pct_jahr')).toEqual({ a: 'niedrigster', c: 'hoechster', d: 'niedrigster', e: 'hoechster' })
  })

  it('marks nothing for a cost type with a single figure', () => {
    expect(marksOf([
      cost('a', 'TER', 0.1), cost('b', 'TER', null), cost('c', 'TER (Höchstwert)', 0.2),
    ], 'kosten_pct_jahr')).toEqual({})
  })

  it('never marks an unknown cost type, not even among themselves', () => {
    expect(marksOf([
      cost('a', 'laufende Kosten (Art k. A.)', 0.1), cost('b', 'laufende Kosten (Art k. A.)', 0.9),
      cost('c', null, 0.05), cost('d', null, 2),
    ], 'kosten_pct_jahr')).toEqual({})
  })

  it('marks all tied values', () => {
    expect(marksOf([
      cost('a', 'TER', 0), cost('b', 'TER', 0), cost('c', 'TER', 0.1), cost('d', 'TER', 0.2), cost('e', 'TER', 0.2),
    ], 'kosten_pct_jahr')).toEqual({ a: 'niedrigster', b: 'niedrigster', d: 'hoechster', e: 'hoechster' })
  })

  it('marks nothing when all figures are the same: they would be lowest and highest at once', () => {
    expect(marksOf([cost('a', 'TER', 0), cost('b', 'TER', 0)], 'kosten_pct_jahr')).toEqual({})
  })
})

describe('extremwerte: Depotgebühr and Mindestbeitrag', () => {
  it('compares yearly fees and skips unknown ones', () => {
    expect(marksOf([
      row('a', { depotgebuehr_eur_jahr: 0 }), row('b', { depotgebuehr_eur_jahr: 12 }), row('c', {}),
    ], 'depotgebuehr_eur_jahr')).toEqual({ a: 'niedrigster', b: 'hoechster' })
  })

  it('compares minimums as yearly amounts only, never a monthly with a yearly one', () => {
    expect(marksOf([
      row('beides', { mindestbeitrag: '€10/Monat', mindestbeitrag_eur_monat: 10, mindestbeitrag_eur_jahr: 120 }),
      row('jahr', { mindestbeitrag: '€60/Jahr', mindestbeitrag_eur_jahr: 60 }),
      row('nur-monat', { mindestbeitrag: '€1/Monat', mindestbeitrag_eur_monat: 1 }),
      row('text', { mindestbeitrag: 'Sparrate ab 1 €' }),
    ], 'mindestbeitrag_eur_jahr')).toEqual({ jahr: 'niedrigster', beides: 'hoechster' })
  })
})

describe('extremwerte: published table', () => {
  const marken = extremwerte(table.rows)

  it('marks only figures that exist, and no unknown cost type', () => {
    for (const r of table.rows) {
      for (const spalte of EXTREM_SPALTEN) {
        if (marken.get(r.slug)?.[spalte] !== undefined) expect(r[spalte], `${r.slug} ${spalte}`).not.toBeNull()
      }
      if (r.kosten_pct_art?.includes('k. A.')) expect(marken.get(r.slug)?.kosten_pct_jahr, r.slug).toBeUndefined()
    }
  })

  it('does not depend on affiliate flags or link fields', () => {
    const flipped = table.rows.map((r): AnbieterRow => ({ ...r, affiliate: !r.affiliate, link_href: null, url: null }))
    expect(extremwerte(flipped)).toEqual(marken)
  })
})
