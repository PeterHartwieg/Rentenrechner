// Head/H1/summary copy for the two AV-Depot article pages, verbatim from the
// handoff v2 front matter, H1 and "Kurz gesagt" paragraphs (Stand
// 2026-11-07); only the title brand suffix follows the RentenWiki.de rule.
// The years and dates are fixed facts (AVD start 2027, BGBl. 2026, date of
// the provider check), not rule-year copy, so they must not roll with
// RULES_YEAR. They live here rather than in publicRouteRegistry.ts so the
// registry's rule-year freshness scan stays strict for the copy it owns.
// Statutory amounts read from src/rules (P0: no statutory literals).

import { activeRules } from '../rules'

const AVD_BASIC_ALLOWANCE_MAX = activeRules.altersvorsorgedepot.basicAllowanceMax.toLocaleString('de-DE')
const AVD_CHILD_ALLOWANCE_MAX = activeRules.altersvorsorgedepot.childAllowanceMax.toLocaleString('de-DE')

export const AVD_ANBIETER_PAGE_COPY = {
  title: 'Altersvorsorgedepot Anbieter 2027: Kosten & Status im Vergleich | RentenWiki.de',
  metaDescription:
    'AV-Depot-Anbieter 2027 im Vergleich: Status, Kosten laut Anbieter und Produktarten von ' +
    'Trade Republic, ING, Scalable, Deka u. a. Ohne Ranking. Mit Quellen.',
  h1: 'Altersvorsorgedepot-Anbieter 2027 im Vergleich: Kosten, Status, Quellen',
  summary:
    'Seit dem 1. Januar 2027 kannst du ein gefördertes Altersvorsorgedepot (AV-Depot) ' +
    'abschließen. Zum Stand 01.01.2027 führen wir 12 Anbieter als abschließbar: Ihre eigene ' +
    'Seite sagt, dass du dort jetzt eröffnen oder beantragen kannst. Bei den übrigen ' +
    'Anbietern haben wir das nicht auf deren eigener Seite bestätigt. Nach der Liste des ' +
    'Bundeszentralamts für Steuern (BZSt) vom 23.12.2026 sind 262 Altersvorsorgeprodukte ' +
    'zertifiziert, davon 261 ab dem 01.01.2027 und eines (Upvest, 006843) bereits seit dem ' +
    '10.12.2026 wirksam. Unsere Übersicht zeigt 104 Anbieter und nennt für jeden den Status, ' +
    'den Zertifizierungsstatus laut BZSt, den Stand, die Kosten laut Anbieter und die Quelle. ' +
    'Wir bewerten und rangieren keine Anbieter.',
} as const

export const AVD_GESETZ_PAGE_COPY = {
  title: 'Altersvorsorgedepot-Gesetz: Was ab 1.1.2027 gilt | RentenWiki.de',
  metaDescription:
    'Altersvorsorgereformgesetz (BGBl. 2026 I Nr. 156) erklärt: Zeitplan, Förderung, ' +
    'Standarddepot, Garantie, Auszahlung, Riester-Übertrag. AV-Depot ab 2027.',
  h1: 'Altersvorsorgedepot-Gesetz 2027 verständlich erklärt',
  summary:
    'Das Altersvorsorgereformgesetz reformiert ab dem 1. Januar 2027 die staatlich geförderte ' +
    'private Altersvorsorge (bisher Riester). Erstmals werden auch Depots mit Fonds und ETFs ' +
    'ohne Garantie gefördert: das Altersvorsorgedepot (AV-Depot). ' +
    `Der Staat zahlt bis zu ${AVD_BASIC_ALLOWANCE_MAX} Euro Grundzulage und bis zu ` +
    `${AVD_CHILD_ALLOWANCE_MAX} Euro Kinderzulage je Kind im Jahr. Das Gesetz ist am 29.05.2026 ` +
    'im Bundesgesetzblatt verkündet worden. Einige Details, etwa Verordnungen, sind noch ' +
    'offen. Das BZSt hat zum 23.12.2026 bereits 262 Altersvorsorgeprodukte zertifiziert. Die ' +
    'Frühstart-Rente für Kinder regelt ein eigenes Gesetz, das am 11.12.2026 verkündet wurde.',
} as const
