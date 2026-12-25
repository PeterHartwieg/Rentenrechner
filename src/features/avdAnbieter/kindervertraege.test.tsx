// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import rawTable from '../publicPages/altersvorsorgedepot-anbieter.table.json'
import { alphaKey, parseAnbieterTable } from './anbieterTable'
import bzst from './bzstZertifikate.json'
import raw from './kindervertraege.json'
import { parseKindervertraege } from './kindervertraege'
import { KindervertragTabelle } from './KindervertragTabelle'

afterEach(cleanup)

const table = parseAnbieterTable(rawTable)
const [first, ...rest] = raw.eintraege
const withFirst = (change: Record<string, unknown>) => ({ eintraege: [{ ...first, ...change }, ...rest] })

describe('kindervertraege.json', () => {
  it('lists known providers A–Z, whatever the order in the file', () => {
    const names = parseKindervertraege({ eintraege: [...raw.eintraege].reverse() }, table).map((r) => r.anbieter)
    expect(names).toHaveLength(raw.eintraege.length)
    expect(names.map(alphaKey)).toEqual(names.map(alphaKey).sort())
  })

  it('is not newer than its own Stand', () => {
    for (const entry of raw.eintraege) expect(entry.stand <= raw.stand, entry.slug).toBe(true)
  })

  it('quotes certificate numbers that are assigned to the same provider', () => {
    for (const entry of raw.eintraege) {
      for (const nr of entry.angabe.match(/\b\d{6}\b/g) ?? []) {
        expect(table.rows.find((r) => r.slug === entry.slug)?.zertifikat_nr, entry.slug).toContain(nr)
        expect(bzst.zertifikate.find((z) => z.nr === nr)?.produkt).toMatch(/Frühstart/)
      }
    }
  })

  it('rejects unknown providers, duplicates, extra keys and entries without a source', () => {
    expect(() => parseKindervertraege(withFirst({ slug: 'gibt-es-nicht' }), table)).toThrow(/slug/)
    expect(() => parseKindervertraege({ eintraege: [first, first] }, table)).toThrow(/duplicate/)
    expect(() => parseKindervertraege(withFirst({ note: 1 }), table)).toThrow(/keys/)
    expect(() => parseKindervertraege(withFirst({ source_url: '' }), table)).toThrow(/source_url/)
    expect(() => parseKindervertraege(withFirst({ start: '' }), table)).toThrow(/start/)
  })
})

describe('KindervertragTabelle', () => {
  it('renders every entry with date and a plain nofollow source link', () => {
    const { container } = render(<KindervertragTabelle data={raw} table={rawTable} />)
    expect(container.querySelectorAll('tbody tr')).toHaveLength(raw.eintraege.length)
    const links = Array.from(container.querySelectorAll('a'))
    expect(links.map((a) => a.getAttribute('href')).sort()).toEqual(raw.eintraege.map((e) => e.source_url).sort())
    for (const a of links) expect(a.getAttribute('rel')).toBe('nofollow noopener')
    expect(container.textContent).toContain('kein Termin genannt')
    expect(container.textContent).not.toMatch(/Testsieger|Empfehlung|bester/i)
  })
})
