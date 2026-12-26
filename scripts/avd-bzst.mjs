// ---------------------------------------------------------------------------
// avd-bzst.mjs — keep the AV-Depot provider table in step with the BZSt list
// of certificates ("Liste aller erteilten Zertifikate", CSV download).
//
//   node scripts/avd-bzst.mjs check <liste.csv>
//   node scripts/avd-bzst.mjs apply <liste.csv> --list-date YYYY-MM-DD --checked YYYY-MM-DD
//        [--confirm-holder 006701,006702]
//
// `check` reports what changed and exits 1 if a human has to decide something.
// `apply` refreshes product names, holders and status texts, but never assigns
// a certificate to a provider: that stays a reviewed edit of `zertifikat_nr` in
// the table (or of `ausgenommen` in the snapshot). A certificate that moved to
// another holder also stops both commands until its number is confirmed, because
// the row it belongs to may have changed. The CSV is downloaded by
// hand and passed as a file; this script makes no network request.
// Usage notes: docs/avd-bzst-sync.md
// ---------------------------------------------------------------------------

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const TABLE_PATH = path.join(ROOT, 'src/features/publicPages/altersvorsorgedepot-anbieter.table.json')
export const SNAPSHOT_PATH = path.join(ROOT, 'src/features/avdAnbieter/bzstZertifikate.json')
export const SUMMARY_PATH = path.join(ROOT, 'src/features/avdAnbieter/bzstKennzahlen.json')

/** Certificates under the 2027 rules were issued with effect from autumn 2026 on. */
const FIRST_RELEVANT_DATE = '2026-10-01'
/** The 2027 rules apply from this day; a few certificates took effect earlier. */
const RULES_START = '2027-01-01'

/** Columns are found by header text: the BZSt has already reordered them once. */
const HEADERS = {
  inhaber: /^Aktueller Inhaber/,
  produkt: /^Produktname/,
  typ: /^Typ/,
  nr: /^Zertifizierungs-?nummer/,
  wirksamAb: /^wirksam ab/i,
  verzichtAb: /^Verzicht ab/i,
  widerrufAb: /^Widerruf ab/i,
  ruecknahmeAb: /^R(ü|ue)cknahme ab/i,
}

/** Semicolon CSV with quoted fields that may contain line breaks and `""`. */
export function parseCsv(text) {
  const rows = []
  let row = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c !== '"') field += c
      else if (text[i + 1] === '"') { field += '"'; i++ }
      else quoted = false
    } else if (c === '"') quoted = true
    else if (c === ';') { row.push(field); field = '' }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = '' }
    else if (c !== '\r') field += c
  }
  if (field !== '' || row.length > 0) { row.push(field); rows.push(row) }
  return rows
}

const clean = (value) => (value ?? '').replace(/\s+/g, ' ').trim()

function isoDate(value) {
  const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(clean(value))
  return match ? `${match[3]}-${match[2]}-${match[1]}` : null
}

export function germanDate(iso) {
  const [y, m, d] = iso.split('-')
  return `${d}.${m}.${y}`
}

/**
 * All certificates effective from autumn 2026 on, split by whether they count.
 * `wirksam2027` counts those of every kind that take effect on or after 01.01.2027.
 */
export function readCertificates(csvText) {
  const rows = parseCsv(csvText)
  const headerIndex = rows.findIndex((r) => r.some((cell) => HEADERS.nr.test(clean(cell))))
  if (headerIndex < 0) throw new Error('BZSt CSV: header row not found')
  const header = rows[headerIndex].map(clean)
  const column = Object.fromEntries(Object.entries(HEADERS).map(([key, pattern]) => {
    const index = header.findIndex((cell) => pattern.test(cell))
    if (index < 0) throw new Error(`BZSt CSV: column "${key}" not found`)
    return [key, index]
  }))

  const result = { zertifikate: [], basisrenten: [], beendet: [], wirksam2027: 0 }
  for (const cells of rows.slice(headerIndex + 1)) {
    const wirksamAb = isoDate(cells[column.wirksamAb])
    if (wirksamAb === null || wirksamAb < FIRST_RELEVANT_DATE) continue
    const nr = clean(cells[column.nr])
    if (!/^\d{6}$/.test(nr)) throw new Error(`BZSt CSV: bad certificate number "${nr}"`)
    if (wirksamAb >= RULES_START) result.wirksam2027++
    const ended = [column.verzichtAb, column.widerrufAb, column.ruecknahmeAb].some((i) => clean(cells[i]) !== '')
    if (clean(cells[column.typ]) !== 'A') result.basisrenten.push(nr)
    else if (ended) result.beendet.push(nr)
    else {
      result.zertifikate.push({
        nr,
        produkt: clean(cells[column.produkt]),
        inhaber: clean(cells[column.inhaber]),
        wirksamAb,
      })
    }
  }
  result.zertifikate.sort((a, b) => a.nr.localeCompare(b.nr))
  result.basisrenten.sort()
  result.beendet.sort()
  return result
}

/** Differences between a fresh list, the committed snapshot and the table. */
export function compare(fresh, snapshot, table) {
  const current = new Map(fresh.zertifikate.map((z) => [z.nr, z]))
  const before = new Map(snapshot.zertifikate.map((z) => [z.nr, z]))
  const assigned = new Map()
  const duplicates = []
  for (const row of table.rows) {
    for (const nr of row.zertifikat_nr) {
      if (assigned.has(nr)) duplicates.push(nr)
      assigned.set(nr, row.slug)
    }
  }
  const excluded = new Set(Object.keys(snapshot.ausgenommen))
  const changes = fresh.zertifikate
    .filter((z) => before.has(z.nr))
    .map((z) => ({ before: before.get(z.nr), after: z }))
  return {
    unassigned: fresh.zertifikate.filter((z) => !assigned.has(z.nr) && !excluded.has(z.nr)),
    vanished: [...assigned.keys(), ...excluded].filter((nr) => !current.has(nr)).sort()
      .map((nr) => ({ nr, slug: assigned.get(nr) ?? '(ausgenommen)' })),
    duplicates: [...new Set([...duplicates, ...[...excluded].filter((nr) => assigned.has(nr))])].sort(),
    holderChanged: changes.filter((c) => c.before.inhaber !== c.after.inhaber),
    renamed: changes.filter((c) => c.before.inhaber === c.after.inhaber && c.before.produkt !== c.after.produkt),
  }
}

/**
 * Holder changes nobody has confirmed yet. Throws on a confirmed number without
 * a holder change, so a list from an earlier run cannot be passed on by mistake.
 */
export function unconfirmedHolders(diff, confirmed) {
  const changed = new Set(diff.holderChanged.map((c) => c.after.nr))
  const stray = confirmed.filter((nr) => !changed.has(nr))
  if (stray.length > 0) throw new Error(`--confirm-holder: no holder change for ${stray.join(', ')}`)
  return diff.holderChanged.filter((c) => !confirmed.includes(c.after.nr))
}

/** Refresh certificate names, holders, status texts and dates in the table. */
export function applyToTable(table, fresh, { listDate, checked }) {
  const byNr = new Map(fresh.zertifikate.map((z) => [z.nr, z]))
  const source = table.zertifizierungQuelle
  const stand = germanDate(listDate)
  const werte = {
    zertifiziert: `zertifiziert (BZSt, Stand ${stand})`,
    nicht_in_liste: `nicht in BZSt-Liste (Stand ${stand})`,
    unklar: `Zuordnung unklar (BZSt, Stand ${stand})`,
  }
  return {
    ...table,
    hinweis: table.hinweis
      .replace(`Stand ${germanDate(source.stand)}`, `Stand ${stand}`)
      .replace(`geprüft am ${germanDate(source.geprueft)}`, `geprüft am ${germanDate(checked)}`),
    zertifizierungQuelle: {
      ...source,
      stand: listDate,
      geprueft: checked,
      zertifikateWirksam2027: fresh.wirksam2027,
      davonAltersvorsorgevertraegeOhneVerzicht: fresh.zertifikate.length,
      werte,
    },
    rows: table.rows.map((row) => {
      const certificates = [...row.zertifikat_nr].sort().map((nr) => {
        const certificate = byNr.get(nr)
        if (!certificate) throw new Error(`${row.slug}: certificate ${nr} is not active in the list`)
        return certificate
      })
      const zertifizierung = certificates.length > 0 ? 'zertifiziert'
        : row.zertifizierung === 'unklar' ? 'unklar' : 'nicht_in_liste'
      return {
        ...row,
        zertifizierung,
        zertifizierung_status: werte[zertifizierung],
        zertifikat_nr: certificates.map((z) => z.nr),
        zertifikat_produkte: certificates.map((z) => z.produkt),
        zertifikat_inhaber: [...new Set(certificates.map((z) => z.inhaber))].sort(),
      }
    }),
  }
}

export function buildSnapshot(snapshot, fresh, { listDate, checked }) {
  const { zertifikate, basisrenten, beendet } = fresh
  return { ...snapshot, listeVom: listDate, geprueft: checked, zertifikate, basisrenten, beendet }
}

/** The figures both pages quote (`bzstKennzahlen.ts`), without the full list. */
export function buildSummary(snapshot) {
  return {
    listeVom: snapshot.listeVom,
    regelstart: RULES_START,
    zertifikate: snapshot.zertifikate.length,
    vorRegelstart: snapshot.zertifikate.filter((z) => z.wirksamAb < RULES_START)
      .map(({ nr, wirksamAb }) => ({ nr, wirksamAb })),
  }
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

function writeJson(file, data) {
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`)
}

function report(diff, confirmed) {
  const openHolders = unconfirmedHolders(diff, confirmed)
  const line = (z) => `  ${z.nr}  ${z.inhaber} — ${z.produkt}`
  const print = (title, lines) => {
    console.log(`${title}: ${lines.length}`)
    for (const text of lines) console.log(text)
  }
  print('Ohne Zuordnung (Zeile oder „ausgenommen“ ergänzen)', diff.unassigned.map(line))
  print('Nicht mehr aktiv (aus der Zuordnung entfernen)', diff.vanished.map((v) => `  ${v.nr}  ${v.slug}`))
  print('Doppelt zugeordnet', diff.duplicates.map((nr) => `  ${nr}`))
  const change = (c) => `${line(c.before)}\n    → ${c.after.inhaber} — ${c.after.produkt}`
  print('Inhaber geändert (Zuordnung prüfen, dann --confirm-holder <Nummern>)', openHolders.map(change))
  print('Nur Produktname geändert (zur Information)', diff.renamed.map(change))
  return diff.unassigned.length + diff.vanished.length + diff.duplicates.length + openHolders.length
}

function option(args, name) {
  const value = args[args.indexOf(name) + 1]
  if (!args.includes(name) || !/^\d{4}-\d{2}-\d{2}$/.test(value ?? '')) throw new Error(`${name} YYYY-MM-DD is required`)
  return value
}

function confirmedHolders(args) {
  if (!args.includes('--confirm-holder')) return []
  const numbers = (args[args.indexOf('--confirm-holder') + 1] ?? '').split(',')
  if (!numbers.every((nr) => /^\d{6}$/.test(nr))) throw new Error('--confirm-holder needs certificate numbers, e.g. 006701,006702')
  return numbers
}

function main([command, file, ...args]) {
  if (!['check', 'apply'].includes(command) || !file) {
    throw new Error('Usage: node scripts/avd-bzst.mjs check|apply <liste.csv> [--list-date YYYY-MM-DD --checked YYYY-MM-DD] [--confirm-holder 006701,006702]')
  }
  const fresh = readCertificates(new TextDecoder('windows-1252').decode(fs.readFileSync(file)))
  const snapshot = readJson(SNAPSHOT_PATH)
  const table = readJson(TABLE_PATH)
  const open = report(compare(fresh, snapshot, table), confirmedHolders(args))
  if (open > 0) {
    if (command === 'apply') console.error('Nichts geschrieben: erst die offenen Punkte klären.')
    process.exitCode = 1
    return
  }
  if (command === 'check') return
  const dates = { listDate: option(args, '--list-date'), checked: option(args, '--checked') }
  writeJson(TABLE_PATH, applyToTable(table, fresh, dates))
  const nextSnapshot = buildSnapshot(snapshot, fresh, dates)
  writeJson(SNAPSHOT_PATH, nextSnapshot)
  writeJson(SUMMARY_PATH, buildSummary(nextSnapshot))
  console.log('Tabelle, Snapshot und Kennzahlen aktualisiert. Texte, `stand` und Changelog der Seite bitte von Hand nachziehen.')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2))
