import { describe, expect, it } from 'vitest'
import {
  applyToTable, buildSnapshot, buildSummary, compare, parseCsv, readCertificates, unconfirmedHolders,
} from './avd-bzst.mjs'

const HEADER = 'Ursprünglicher Anbieter;Aktueller Inhaber des Zertifikats;Anbieteranschrift;Produktname;Typ;'
  + 'Zertifizierungs-nummer;wirksam ab;Verzicht ab;Widerruf ab;Rücknahme ab'
const csv = (...lines) => [';;;;;;;;;', HEADER, ...lines].join('\r\n')
const LIST = csv(
  'Alt AG;Alt AG;"Weg 1\n1 Ort";Alter Vertrag;A;000001;01.01.2002;;;',
  'Bank;Bank AG;"Weg 1\n1 Ort";"Depot ""Plus"" ;  neu";A;006702;01.01.2027;;;',
  'Bank;Bank AG;Weg;Depot;A;006701;10.12.2026;;;',
  'Bank;Bank AG;Weg;Basis;B;006703;01.01.2027;;;',
  'Bank;Bank AG;Weg;Weg damit;A;006704;01.01.2027;01.01.2027;;',
)

const row = (slug, zertifikat_nr, zertifizierung = 'nicht_in_liste') => ({ slug, zertifikat_nr, zertifizierung })
const table = (rows) => ({
  hinweis: 'Liste, Stand 03.12.2026, von uns geprüft am 09.12.2026.',
  zertifizierungQuelle: { stand: '2026-12-03', geprueft: '2026-12-09' },
  rows,
})

describe('parseCsv', () => {
  it('handles quotes, separators and line breaks inside fields', () => {
    expect(parseCsv('a;"b;\n""c""";d\r\ne;;')).toEqual([['a', 'b;\n"c"', 'd'], ['e', '', '']])
  })
})

describe('readCertificates', () => {
  it('keeps active Altersvorsorge certificates and separates the rest', () => {
    const fresh = readCertificates(LIST)
    expect(fresh.zertifikate).toEqual([
      { nr: '006701', produkt: 'Depot', inhaber: 'Bank AG', wirksamAb: '2026-12-10' },
      { nr: '006702', produkt: 'Depot "Plus" ; neu', inhaber: 'Bank AG', wirksamAb: '2027-01-01' },
    ])
    expect(fresh.basisrenten).toEqual(['006703'])
    expect(fresh.beendet).toEqual(['006704'])
    expect(fresh.wirksam2027).toBe(3)
  })

  it('finds columns by name, not by position', () => {
    const reordered = 'Zertifizierungsnummer;Typ;Produktname;wirksam ab;Verzicht ab;Widerruf ab;Rücknahme ab;Aktueller Inhaber\n'
      + '006701;A;Depot;01.01.2027;;;;Bank AG'
    expect(readCertificates(reordered).zertifikate[0]).toMatchObject({ nr: '006701', inhaber: 'Bank AG' })
    expect(() => readCertificates('Zertifizierungsnummer;Typ\n006701;A')).toThrow(/column/)
  })
})

describe('compare', () => {
  it('reports unassigned, vanished, duplicate and renamed certificates', () => {
    const snapshot = {
      ausgenommen: { '006600': 'Bausparen' },
      zertifikate: [{ nr: '006701', produkt: 'Alter Name', inhaber: 'Bank AG' }],
    }
    const diff = compare(readCertificates(LIST), snapshot, table([row('a', ['006701', '006650']), row('b', ['006701'])]))
    expect(diff.unassigned.map((z) => z.nr)).toEqual(['006702'])
    expect(diff.vanished).toEqual([{ nr: '006600', slug: '(ausgenommen)' }, { nr: '006650', slug: 'a' }])
    expect(diff.duplicates).toEqual(['006701'])
    expect(diff.renamed.map((c) => c.after.nr)).toEqual(['006701'])
    expect(diff.holderChanged).toEqual([])
  })

  it('keeps a holder change open until exactly that number is confirmed', () => {
    const snapshot = {
      ausgenommen: {},
      zertifikate: [
        { nr: '006701', produkt: 'Depot', inhaber: 'Andere Bank AG' },
        { nr: '006702', produkt: 'Alter Name', inhaber: 'Andere Bank AG' },
      ],
    }
    const diff = compare(readCertificates(LIST), snapshot, table([row('a', ['006701', '006702'])]))
    expect(diff.renamed).toEqual([])
    expect(unconfirmedHolders(diff, []).map((c) => c.after.nr)).toEqual(['006701', '006702'])
    expect(unconfirmedHolders(diff, ['006701']).map((c) => c.after.nr)).toEqual(['006702'])
    expect(unconfirmedHolders(diff, ['006701', '006702'])).toEqual([])
    expect(() => unconfirmedHolders(diff, ['006703'])).toThrow(/006703/)
  })
})

describe('applyToTable', () => {
  const dates = { listDate: '2026-12-23', checked: '2026-12-24' }

  it('refreshes names, status and dates but keeps an unclear match unclear', () => {
    const next = applyToTable(
      table([row('a', ['006702', '006701']), row('b', [], 'unklar'), row('c', [], 'zertifiziert')]),
      readCertificates(LIST), dates,
    )
    expect(next.rows[0]).toMatchObject({
      zertifizierung: 'zertifiziert',
      zertifizierung_status: 'zertifiziert (BZSt, Stand 23.12.2026)',
      zertifikat_nr: ['006701', '006702'],
      zertifikat_produkte: ['Depot', 'Depot "Plus" ; neu'],
      zertifikat_inhaber: ['Bank AG'],
    })
    expect(next.rows.map((r) => r.zertifizierung)).toEqual(['zertifiziert', 'unklar', 'nicht_in_liste'])
    expect(next.hinweis).toBe('Liste, Stand 23.12.2026, von uns geprüft am 24.12.2026.')
    expect(next.zertifizierungQuelle).toMatchObject({ zertifikateWirksam2027: 3, davonAltersvorsorgevertraegeOhneVerzicht: 2 })
  })

  it('keeps the count of effective certificates out of the snapshot', () => {
    const next = buildSnapshot({ ausgenommen: {} }, readCertificates(LIST), dates)
    expect(Object.keys(next)).toEqual(['ausgenommen', 'listeVom', 'geprueft', 'zertifikate', 'basisrenten', 'beendet'])
  })

  it('summarises the figures the pages quote', () => {
    const next = buildSnapshot({ ausgenommen: {} }, readCertificates(LIST), dates)
    expect(buildSummary(next)).toEqual({
      listeVom: '2026-12-23',
      regelstart: '2027-01-01',
      zertifikate: 2,
      vorRegelstart: [{ nr: '006701', wirksamAb: '2026-12-10' }],
    })
  })

  it('refuses a row whose certificate is no longer active', () => {
    expect(() => applyToTable(table([row('a', ['006704'])]), readCertificates(LIST), dates)).toThrow(/006704/)
  })
})
