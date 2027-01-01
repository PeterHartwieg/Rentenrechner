import { describe, expect, it } from 'vitest'
import rawTable from '../publicPages/altersvorsorgedepot-anbieter.table.json'
import anbieterFaq from '../publicPages/altersvorsorgedepot-anbieter.faq.json'
import { AVD_ANBIETER_PAGE_COPY, AVD_GESETZ_PAGE_COPY } from '../../content/avdDraftPageCopy'
import bzst from './bzstZertifikate.json'
import kennzahlen from './bzstKennzahlen.json'
import { parseAnbieterTable } from './anbieterTable'
import * as stats from './anbieterStats'

const table = parseAnbieterTable(rawTable)
const byNr = new Map(bzst.zertifikate.map((z) => [z.nr, z]))
const excluded = Object.keys(bzst.ausgenommen)

describe('provider table and BZSt snapshot agree', () => {
  it('assigns every active certificate to exactly one row or excludes it', () => {
    const used = [...table.rows.flatMap((r) => r.zertifikat_nr), ...excluded].sort()
    expect(used).toEqual(bzst.zertifikate.map((z) => z.nr).sort())
  })

  it('shows product names and holders exactly as listed by the BZSt', () => {
    for (const row of table.rows) {
      const listed = row.zertifikat_nr.map((nr) => byNr.get(nr))
      expect(row.zertifikat_produkte, row.slug).toEqual(listed.map((z) => z?.produkt))
      expect(row.zertifikat_inhaber, row.slug).toEqual([...new Set(listed.map((z) => z?.inhaber))].sort())
      expect(row.zertifizierung === 'zertifiziert', row.slug).toBe(row.zertifikat_nr.length > 0)
    }
  })

  it('excludes only Bauspar products', () => {
    for (const nr of excluded) {
      expect(byNr.get(nr)?.inhaber, nr).toMatch(/bauspar|Sparkassen- und Giroverband/i)
    }
  })

  it('uses one list date everywhere', () => {
    expect(rawTable.zertifizierungQuelle.stand).toBe(bzst.listeVom)
    for (const row of table.rows) expect(row.zertifizierung_status).toContain(stats.BZST_LIST_DATE)
  })

  it('never calls a certificate holder unconfirmed', () => {
    for (const row of table.rows) {
      if (row.zertifizierung === 'zertifiziert') expect(row.status, row.slug).not.toBe('rumoured')
    }
  })
})

describe('effective dates', () => {
  it('keeps the small figures file in step with the snapshot', () => {
    expect(kennzahlen).toEqual({
      listeVom: bzst.listeVom,
      regelstart: '2027-01-01',
      zertifikate: bzst.zertifikate.length,
      vorRegelstart: bzst.zertifikate.filter((z) => z.wirksamAb < '2027-01-01')
        .map(({ nr, wirksamAb }) => ({ nr, wirksamAb })),
    })
  })

  it('has one certificate effective before 2027, as the page text says', () => {
    const early = bzst.zertifikate.filter((z) => z.wirksamAb < '2027-01-01')
    expect(early).toEqual([
      { nr: '006843', produkt: 'Standarddepot', inhaber: 'Upvest Securities GmbH', wirksamAb: '2026-12-10' },
    ])
    expect(stats.BZST_EFFECTIVE_SPLIT)
      .toBe('davon 261 ab dem 01.01.2027 und eines (Upvest, 006843) bereits seit dem 10.12.2026 wirksam')
  })

  it('counts certificates in the table source as documented in docs/avd-bzst-sync.md', () => {
    const source = rawTable.zertifizierungQuelle
    expect(source.davonAltersvorsorgevertraegeOhneVerzicht).toBe(stats.BZST_CERTIFICATES)
    expect(source.zertifikateWirksam2027)
      .toBe(stats.BZST_EFFECTIVE_2027 + stats.BZST_BASISRENTEN + stats.BZST_WITHDRAWN)
  })
})

describe('overview counts', () => {
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)

  it('status and type groups each add up to all providers', () => {
    expect(sum(stats.STATUS_GROUPS.map((g) => g.count))).toBe(table.rows.length)
    expect(sum(stats.TYPE_GROUPS.map((g) => g.count))).toBe(table.rows.length)
    expect(sum(stats.TYPE_GROUPS.map((g) => g.waitlist))).toBe(stats.ANBIETER_WAITLIST)
    expect(sum(stats.TYPE_GROUPS.map((g) => g.guarantee))).toBe(stats.GUARANTEE_PROVIDERS)
  })

  it('known values are counted from the rows', () => {
    const minimums = table.rows.flatMap((r) => r.mindestbeitrag_eur_jahr ?? [])
    expect(stats.MINIMUM_KNOWN).toBe(minimums.length)
    expect([stats.MINIMUM_LOWEST, stats.MINIMUM_HIGHEST]).toEqual([Math.min(...minimums), Math.max(...minimums)])
    expect(stats.COST_PCT_KNOWN).toBe(table.rows.filter((r) => r.kosten_pct_jahr !== null).length)
    expect(stats.PRODUCT_TYPE_UNKNOWN).toBe(table.rows.filter((r) => r.produktarten.length === 0).length)
  })
})

describe('literals outside the page bodies quote the same numbers', () => {
  const certificates = `vom ${stats.BZST_LIST_DATE} sind ${stats.BZST_CERTIFICATES} Altersvorsorgeprodukte zertifiziert, ${stats.BZST_EFFECTIVE_SPLIT}`

  it('page summaries', () => {
    expect(AVD_ANBIETER_PAGE_COPY.summary).toContain(certificates)
    expect(AVD_ANBIETER_PAGE_COPY.summary).toContain(`Zum Stand ${stats.TABLE_DATE}`)
    expect(AVD_ANBIETER_PAGE_COPY.summary).toContain(`führen wir ${stats.ANBIETER_LIVE} Anbieter als abschließbar`)
    expect(AVD_ANBIETER_PAGE_COPY.summary).toContain(`${stats.ANBIETER_TOTAL} Anbieter`)
    expect(AVD_GESETZ_PAGE_COPY.summary)
      .toContain(`zum ${stats.BZST_LIST_DATE} bereits ${stats.BZST_CERTIFICATES} Altersvorsorgeprodukte`)
  })

  it('provider FAQ', () => {
    const text = anbieterFaq.map((f) => f.a).join(' ')
    expect(text).toContain(certificates)
    expect(text).toContain(`zum Stand ${stats.TABLE_DATE} ${stats.ANBIETER_TOTAL} Anbieter`)
    expect(text).toContain(`Zum Stand ${stats.TABLE_DATE} führen wir ${stats.ANBIETER_LIVE} Anbieter als abschließbar`)
    expect(text).toContain(`${stats.ANBIETER_TOTAL} Anbieter: ${stats.ANBIETER_LIVE} abschließbare`)
    expect(text).toContain(`${stats.ANBIETER_WAITLIST} mit Warteliste oder Vormerkung`)
    expect(text).toContain(`${stats.ANBIETER_ANNOUNCED} mit angekündigtem Angebot oder Zertifikat`)
    expect(text).toContain(`${stats.ANBIETER_RUMOURED} unbestätigte Einträge`)
  })
})
