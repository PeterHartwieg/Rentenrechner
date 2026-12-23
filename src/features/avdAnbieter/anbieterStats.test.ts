import { describe, expect, it } from 'vitest'
import rawTable from '../publicPages/altersvorsorgedepot-anbieter.table.json'
import anbieterFaq from '../publicPages/altersvorsorgedepot-anbieter.faq.json'
import { AVD_ANBIETER_PAGE_COPY, AVD_GESETZ_PAGE_COPY } from '../../content/avdDraftPageCopy'
import bzst from './bzstZertifikate.json'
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

describe('literals outside the page bodies quote the same numbers', () => {
  const certificates = `vom ${stats.BZST_LIST_DATE} sind ${stats.BZST_CERTIFICATES} Altersvorsorgeprodukte`

  it('page summaries', () => {
    expect(AVD_ANBIETER_PAGE_COPY.summary).toContain(certificates)
    expect(AVD_ANBIETER_PAGE_COPY.summary).toContain(`Zum Stand ${stats.TABLE_DATE}`)
    expect(AVD_ANBIETER_PAGE_COPY.summary).toContain(`${stats.ANBIETER_TOTAL} Anbieter`)
    expect(AVD_GESETZ_PAGE_COPY.summary)
      .toContain(`zum ${stats.BZST_LIST_DATE} bereits ${stats.BZST_CERTIFICATES} Altersvorsorgeprodukte`)
  })

  it('provider FAQ', () => {
    const text = anbieterFaq.map((f) => f.a).join(' ')
    expect(text).toContain(certificates)
    expect(text).toContain(`zum Stand ${stats.TABLE_DATE} ${stats.ANBIETER_TOTAL} Anbieter`)
    expect(text).toContain(`${stats.ANBIETER_WAITLIST} mit Warteliste oder Vormerkung`)
    expect(text).toContain(`${stats.ANBIETER_ANNOUNCED} mit angekündigtem Angebot oder Zertifikat`)
    expect(text).toContain(`${stats.ANBIETER_RUMOURED} unbestätigte Einträge`)
  })
})
