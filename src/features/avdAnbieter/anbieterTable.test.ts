import { describe, expect, it } from 'vitest'
import rawTable from '../publicPages/altersvorsorgedepot-anbieter.table.json'
import {
  EMPTY_FILTERS,
  SORT_KEYS,
  alphaKey,
  defaultOrder,
  filterAnchor,
  filterRows,
  groupRows,
  parseAnbieterTable,
  sortRows,
  type AnbieterRow,
} from './anbieterTable'

const table = parseAnbieterTable(rawTable)
const base = defaultOrder(table)

function clone(): Record<string, unknown> & { rows: Record<string, unknown>[] } {
  return JSON.parse(JSON.stringify(rawTable))
}

describe('anbieter table data (refresh 2027-01-01, BZSt list 23.12.2026)', () => {
  it('is an object with 104 rows and the handoff metadata', () => {
    expect(Array.isArray(rawTable)).toBe(false)
    expect(table.rows).toHaveLength(104)
    expect(table.stand).toBe('2027-01-01')
    const counts = Object.fromEntries(table.statusOrder.map((s) => [s, table.rows.filter((r) => r.status === s).length]))
    expect(counts).toEqual({ live: 12, waitlist: 28, announced: 59, rumoured: 5 })
    expect(table.rows.filter((r) => r.status === 'live').map((r) => r.slug).sort()).toEqual([
      'allianz', 'apobank', 'comdirect', 'consorsbank', 'dkb', 'finanzguru', 'raisin', 'ruv', 'scalable-capital',
      'trade-republic', 'trading-212', 'wuerttembergische',
    ])
    // 08:32 input update: Debeka's 1 % is the statutory Standarddepot cap, not its price.
    expect(table.rows.find((r) => r.slug === 'debeka')?.kosten_pct_jahr).toBeNull()
    expect(table.rows.filter((r) => r.kosten_pct_jahr !== null)).toHaveLength(15)
    expect(table.rows.find((r) => r.slug === 'growney')).toMatchObject({ status: 'waitlist', link_href: '/go/growney' })
    expect(table.typGruppen).toHaveLength(6)
    expect(table.statusOrder).toEqual(['live', 'waitlist', 'announced', 'rumoured'])
    expect([...table.sortableColumns].sort()).toEqual([...SORT_KEYS].sort())
  })

  it('dates and sources the status check of 01.01.2027 apart from costs and product facts', () => {
    for (const row of table.rows) {
      expect(row.status_stand, row.slug).toBe(row.status === 'live' ? '2027-01-01' : null)
      expect(row.status_source_url !== null, row.slug).toBe(row.status === 'live')
    }
    // Only these live rows had their other facts checked at the start as well.
    expect(table.rows.filter((r) => r.stand >= '2027-01-01').map((r) => r.slug).sort()).toEqual(['apobank', 'finanzguru', 'raisin'])
    // The help article backs the status only; the cost claim is on the product page.
    expect(table.rows.find((r) => r.slug === 'scalable-capital')).toMatchObject({
      stand: '2026-11-07', source_url: 'https://de.scalable.capital/altersvorsorgedepot',
    })

    const live = rawTable.rows.findIndex((r) => r.status === 'live')
    for (const [key, value, message] of [
      ['status_source_url', null, /both be set or null/],
      ['status_source_url', 'http://example.de', /status_source_url: expected https/],
      ['status_stand', '01.01.2027', /status_stand: expected YYYY-MM-DD/],
    ] as const) {
      const bad = clone()
      bad.rows[live][key] = value
      expect(() => parseAnbieterTable(bad)).toThrow(message)
    }
  })

  it('keeps every link plain: affiliate false, /go/<slug> only, no logging', () => {
    expect(table.linkPolicy.affiliateAktiv).toBe(false)
    expect(table.linkPolicy.goClickLogging).toBe(false)
    for (const row of table.rows) {
      expect(row.affiliate).toBe(false)
      if (row.link_href !== null) expect(row.link_href).toBe(`/go/${row.slug}`)
    }
  })

  it('contains no partner-network hosts or tracking parameters in any row', () => {
    // linkPolicy.netzwerke names candidate networks as a decision record;
    // the rows (the only thing rendered or redirected to) must not.
    const text = JSON.stringify(table.rows).toLowerCase()
    for (const needle of ['financeads', 'awin', 'impact.com', 'financequality', 'partners.', '?ref=', 'utm_']) {
      expect(text).not.toContain(needle)
    }
  })

  it('rejects unknown or missing row keys and wrong field types', () => {
    const extra = clone()
    extra.rows[0].bewertung = 1
    expect(() => parseAnbieterTable(extra)).toThrow(/keys differ/)
    const missing = clone()
    delete missing.rows[0].stand
    expect(() => parseAnbieterTable(missing)).toThrow(/keys differ/)
    const stringNumber = clone()
    stringNumber.rows[0].kosten_pct_jahr = '0,1'
    expect(() => parseAnbieterTable(stringNumber)).toThrow(/kosten_pct_jahr/)
    expect(() => parseAnbieterTable(clone().rows)).toThrow(/object with \.rows/)
  })

  it('accepts the six BZSt certificate fields and validates them', () => {
    const counts = Object.fromEntries(['zertifiziert', 'nicht_in_liste', 'unklar']
      .map((z) => [z, table.rows.filter((r) => r.zertifizierung === z).length]))
    expect(counts).toEqual({ zertifiziert: 86, nicht_in_liste: 14, unklar: 4 })
    expect(table.rows.find((r) => r.slug === 'trade-republic')).toMatchObject({
      zertifizierung: 'zertifiziert',
      zertifizierung_status: 'zertifiziert (BZSt, Stand 23.12.2026)',
      zertifikat_inhaber: ['Trade Republic Bank GmbH'],
    })
    // Certificate numbers and product names are parallel lists.
    for (const row of table.rows) expect(row.zertifikat_produkte).toHaveLength(row.zertifikat_nr.length)

    const badEnum = clone()
    badEnum.rows[0].zertifizierung = 'empfohlen'
    expect(() => parseAnbieterTable(badEnum)).toThrow(/zertifizierung: expected zertifizierung/)
    const badList = clone()
    badList.rows[0].zertifikat_nr = '006622'
    expect(() => parseAnbieterTable(badList)).toThrow(/zertifikat_nr/)
    const emptyHinweis = clone()
    emptyHinweis.rows[0].zertifizierung_hinweis = ''
    expect(() => parseAnbieterTable(emptyHinweis)).toThrow(/zertifizierung_hinweis/)
    const missing = clone()
    delete missing.rows[0].zertifikat_inhaber
    expect(() => parseAnbieterTable(missing)).toThrow(/keys differ/)
  })

  it('fails on any Werbelink while affiliates are off, and always for insurers', () => {
    const active = clone()
    const nonInsurer = active.rows.findIndex((r) => r.typ !== 'Versicherer')
    active.rows[nonInsurer].affiliate = true
    active.rows[nonInsurer].versicherungsprodukt = false
    expect(() => parseAnbieterTable(active)).toThrow(/affiliateAktiv/)

    const insurer = clone()
    ;(insurer.linkPolicy as Record<string, unknown>).affiliateAktiv = true
    const idx = insurer.rows.findIndex((r) => r.typ === 'Versicherer')
    insurer.rows[idx].affiliate = true
    insurer.rows[idx].versicherungsprodukt = false
    expect(() => parseAnbieterTable(insurer)).toThrow(/insurers/)
  })

  it('rejects link targets other than the own /go/ redirect', () => {
    const bad = clone()
    const idx = bad.rows.findIndex((r) => r.link_href !== null)
    bad.rows[idx].link_href = 'https://partner.example/?id=1'
    expect(() => parseAnbieterTable(bad)).toThrow(/link_href/)
  })
})

describe('default order', () => {
  it('groups by status, then A–Z with umlauts expanded, independent of the JSON row order', () => {
    // Data refreshes append new and re-classified rows to the end of
    // their status group, so the rendered order is computed, not the source order.
    expect([...base.map((r) => r.slug)].sort()).toEqual([...table.rows.map((r) => r.slug)].sort())
    const statusIndex = base.map((r) => table.statusOrder.indexOf(r.status))
    expect(statusIndex).toEqual([...statusIndex].sort((a, b) => a - b))
    for (let i = 1; i < base.length; i++) {
      if (base[i].status !== base[i - 1].status) continue
      expect(alphaKey(base[i - 1].anbieter) <= alphaKey(base[i].anbieter), base[i].slug).toBe(true)
    }
    expect(base[0].slug).toBe('allianz')
  })

  it('sorts Ö as Oe', () => {
    expect(alphaKey('Öffentliche Braunschweig')).toBe('oeffentliche braunschweig')
  })
})

describe('sortRows', () => {
  const numericKeys = ['depotgebuehr_eur_jahr', 'mindestbeitrag_eur_jahr'] as const

  it.each(numericKeys)('%s puts nulls last in both directions', (key) => {
    for (const dir of ['asc', 'desc'] as const) {
      const sorted = sortRows(table, base, key, dir)
      const values = sorted.map((r) => r[key])
      const firstNull = values.indexOf(null)
      expect(firstNull).toBeGreaterThan(0)
      expect(values.slice(firstNull).every((v) => v === null)).toBe(true)
      const numbers = values.slice(0, firstNull) as number[]
      const expected = [...numbers].sort((a, b) => (dir === 'asc' ? a - b : b - a))
      expect(numbers).toEqual(expected)
    }
  })

  it('orders costs only within the same cost type, never across types', () => {
    for (const dir of ['asc', 'desc'] as const) {
      const sorted = sortRows(table, base, 'kosten_pct_jahr', dir)
      const priced = sorted.filter((r) => r.kosten_pct_jahr !== null)
      // Nulls last: the priced rows are exactly the first ones.
      expect(sorted.slice(0, priced.length)).toEqual(priced)
      const all = groupRows(table, priced, 'kosten_pct_jahr')
      expect(all.flatMap((g) => g.rows)).toEqual(priced)
      // The unknown cost type comes last and has its own test below.
      const groups = all.slice(0, -1)
      expect(all.at(-1)?.titel).toMatch(/^Kostenart nicht bekannt/)
      expect(groups.length).toBeGreaterThan(1)
      expect(new Set(groups.map((g) => g.titel)).size).toBe(groups.length)
      // Each type is one contiguous block, in the same A–Z order for both directions.
      const types = groups.map((g) => alphaKey(g.rows[0].kosten_pct_art ?? ''))
      expect(types).toEqual([...types].sort())
      for (const { titel, rows } of groups) {
        expect(new Set(rows.map((r) => r.kosten_pct_art)).size, titel).toBe(1)
        const values = rows.map((r) => r.kosten_pct_jahr as number)
        expect(values, titel).toEqual([...values].sort((a, b) => (dir === 'asc' ? a - b : b - a)))
      }
    }
  })

  it('does not rank providers with an unknown cost type by cost, in either direction', () => {
    const unknown = base.filter((r) => r.kosten_pct_art?.includes('k. A.'))
    // Guards the test itself: with equal figures any order would pass.
    expect(new Set(unknown.map((r) => r.kosten_pct_jahr)).size).toBeGreaterThan(1)
    for (const dir of ['asc', 'desc'] as const) {
      const groups = groupRows(table, sortRows(table, base, 'kosten_pct_jahr', dir), 'kosten_pct_jahr')
      const group = groups.find((g) => g.titel === 'Kostenart nicht bekannt (nicht nach Höhe sortiert)')
      expect(group?.rows.map((r) => r.slug), dir).toEqual(unknown.map((r) => r.slug))
    }
  })

  it('breaks ties by the default order', () => {
    const sorted = sortRows(table, base, 'depotgebuehr_eur_jahr', 'asc')
    const zeroFee = sorted.filter((r) => r.depotgebuehr_eur_jahr === 0).map((r) => r.slug)
    expect(zeroFee).toEqual(base.filter((r) => r.depotgebuehr_eur_jahr === 0).map((r) => r.slug))
  })

  it('does not depend on affiliate flags or link fields', () => {
    const flipped = {
      ...table,
      rows: table.rows.map((r): AnbieterRow => ({ ...r, affiliate: !r.affiliate, link_href: null, url: null })),
    }
    const flippedBase = defaultOrder(flipped)
    expect(flippedBase.map((r) => r.slug)).toEqual(base.map((r) => r.slug))
    for (const key of SORT_KEYS) {
      for (const dir of ['asc', 'desc'] as const) {
        expect(sortRows(flipped, flippedBase, key, dir).map((r) => r.slug))
          .toEqual(sortRows(table, base, key, dir).map((r) => r.slug))
      }
    }
  })
})

describe('groupRows', () => {
  it('heads the default order with the status and keeps every row and its position', () => {
    const groups = groupRows(table, base, null)
    expect(groups.map((g) => g.titel)).toEqual([
      'Abschließbar', 'Warteliste / Vormerkung', 'Angekündigt', 'Unbestätigt (nur allgemeine Info oder Medienbericht)',
    ])
    expect(groups.flatMap((g) => g.rows)).toEqual(base)
  })

  it.each(SORT_KEYS)('sorted by %s, groups stay contiguous', (key) => {
    const sorted = sortRows(table, base, key, 'asc')
    expect(groupRows(table, sorted, key).flatMap((g) => g.rows)).toEqual(sorted)
  })
})

describe('filter anchors', () => {
  it('are short, unique and never collide with a provider anchor', () => {
    expect(filterAnchor(table, 'typ_gruppe', 'Bank / Direktbank')).toBe('typ-bank-direktbank')
    expect(filterAnchor(table, 'status', 'rumoured')).toBe('status-unbestaetigt')
    const anchors = [
      ...table.typGruppen.map((g) => filterAnchor(table, 'typ_gruppe', g)),
      ...table.statusOrder.map((status) => filterAnchor(table, 'status', status)),
      ...table.rows.map((r) => r.slug),
    ]
    expect(new Set(anchors).size).toBe(anchors.length)
  })
})

describe('filterRows', () => {
  it('shows all rows without a selection', () => {
    expect(filterRows(base, EMPTY_FILTERS)).toHaveLength(104)
  })

  it('combines Typ and Status filters and keeps the current order', () => {
    const filtered = filterRows(base, {
      typ_gruppe: new Set(['Online-Broker']),
      status: new Set(['waitlist']),
      suche: '',
    })
    expect(filtered.length).toBeGreaterThan(0)
    expect(filtered.every((r) => r.typ_gruppe === 'Online-Broker' && r.status === 'waitlist')).toBe(true)
    const order = base.map((r) => r.slug)
    const idx = filtered.map((r) => order.indexOf(r.slug))
    expect(idx).toEqual([...idx].sort((a, b) => a - b))
  })

  it('has no sortable cost for unweighted ranges or separate fund costs, but keeps the published figures', () => {
    const ranges = {
      consorsbank: ['0,10 %', '0,12 %'],
      flatex: ['0,06 %', '0,07 %'],
      targobank: ['0,14 %', '0,15 %'],
      unitplus: ['0,49 %', '0,55 %'],
    }
    const sorted = sortRows(table, base, 'kosten_pct_jahr', 'asc')
    const priced = base.filter((r) => r.kosten_pct_jahr !== null).length
    for (const [slug, figures] of Object.entries(ranges)) {
      const row = base.find((r) => r.slug === slug)
      expect(row, slug).toMatchObject({ kosten_pct_jahr: null, kosten_pct_art: null, kosten_pct_hinweis: null })
      for (const figure of figures) expect(row?.kosten_laut_anbieter, slug).toContain(figure)
      expect(sorted.findIndex((r) => r.slug === slug), slug).toBeGreaterThanOrEqual(priced)
    }
  })

  it('derives no single cost from "ab" values', () => {
    const row = base.find((r) => r.slug === 'ruv')
    expect(row?.kosten_pct_jahr).toBeNull()
    expect(row?.kosten_laut_anbieter).toContain('ab 0,73 %')
  })

  it('never claims that a provider has published nothing', () => {
    for (const row of base) expect(row.kosten_laut_anbieter, row.slug).not.toMatch(/nicht veröffentlicht|Keine Angaben/)
  })

  it('searches provider, product, holder and certificate number, ignoring case, umlauts and punctuation', () => {
    const search = (suche: string) => filterRows(base, { ...EMPTY_FILTERS, suche }).map((r) => r.slug).sort()
    expect(search('   ')).toHaveLength(104)
    expect(search('ampega')).toEqual(['fnz-bank'])
    expect(search('Oeffentliche Oldenburg')).toEqual(['oeffentliche-oldenburg'])
    expect(search('öffentliche oldenburg')).toEqual(['oeffentliche-oldenburg'])
    expect(search('1822 DIREKT')).toEqual(['1822direkt'])
    expect(search('006868')).toEqual(['unitplus'])
    expect(search('finax')).toEqual(['unitplus'])
    expect(search('nichtvorhanden')).toEqual([])
  })

  it('does not search costs, notes or links', () => {
    const search = (suche: string) => filterRows(base, { ...EMPTY_FILTERS, suche })
    expect(search('www')).toEqual([])
    expect(search('erstattet')).toEqual([])
  })
})
