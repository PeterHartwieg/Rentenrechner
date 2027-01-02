import type { ReactNode } from 'react'
import './anbieter.css'
import { formatCurrency } from '../../utils/format'
import {
  AVD_GUARANTEE_FULL, AVD_GUARANTEE_PARTIAL, AVD_MINIMUM_OWN_CONTRIBUTION, AVD_STANDARD_COST_CAP,
} from '../publicPages/avdDraftRuleCopy'
import type { AnbieterStatus } from './anbieterTable'
import {
  ANBIETER_CERTIFIED, ANBIETER_LIVE, ANBIETER_NOT_LISTED, ANBIETER_TOTAL, ANBIETER_UNCLEAR, BZST_LIST_DATE,
  COST_PCT_KNOWN, GUARANTEE_PROVIDERS, MINIMUM_HIGHEST, MINIMUM_KNOWN, MINIMUM_LOWEST, PRODUCT_TYPE_UNKNOWN, STATUS_GROUPS,
  TABLE_DATE, TYPE_GROUPS,
} from './anbieterStats'

// Overview above the provider list. Every count comes from anbieterStats.ts;
// the links open the list filtered to that group (see AnbieterListe).

const STATUS_TEXT: Readonly<Record<AnbieterStatus, string>> = {
  live: 'Die eigene Seite des Anbieters sagt, dass du dort jetzt eröffnen oder beantragen kannst.',
  waitlist: 'Du kannst dich beim Anbieter vormerken lassen.',
  announced: 'Der Anbieter hat ein Angebot genannt oder ein Zertifikat. Eine Vormerkung kennen wir nicht.',
  rumoured: 'Es gibt nur allgemeine Informationen oder einen Medienbericht.',
}

/** How far the providers are: one line per status. */
export function StatusUebersicht() {
  return (
    <dl className="avd-status">
      {STATUS_GROUPS.map(({ status, label, count, anchor }) => (
        <div key={status}>
          <dt>
            <span className="avd-status-count">{count}</span>{' '}
            {count > 0 ? <a href={`#${anchor}`}>{label}</a> : label}
          </dt>
          <dd>{STATUS_TEXT[status]}</dd>
        </div>
      ))}
    </dl>
  )
}

const TYPE_TEXT: Readonly<Record<string, string>> = {
  'Bank / Direktbank': 'Filialbanken, Direktbanken und Neobanken',
  'Fondsgesellschaft / Fondsplattform': 'Fondsgesellschaften und Plattformen für Fonds',
  'Online-Broker': 'Broker und Neobroker',
  'Robo-Advisor / Vermögensverwaltung': 'Robo-Advisor und Vermögensverwalter',
  'Sonstige (Fintech/App)': 'Fintechs, Finanz-Apps und weitere Anbieter',
  Versicherer: 'Versicherungsunternehmen',
}

/** Provider types with counts, in the fixed alphabetical order. */
export function TypUebersicht() {
  return (
    <ul className="avd-typen">
      {TYPE_GROUPS.map(({ name, count, waitlist, guarantee, anchor }) => (
        <li key={name}>
          <a href={`#${anchor}`}>{name}</a>{' '}
          <span className="avd-typen-count">{count} Anbieter</span>{' '}
          <span className="avd-typen-text">{TYPE_TEXT[name]}</span>{' '}
          <span className="avd-typen-text">
            {waitlist} mit Warteliste{guarantee > 0 && `, ${guarantee} mit bekanntem Garantieprodukt`}
          </span>
        </li>
      ))}
    </ul>
  )
}

function Punkt({ titel, children }: { titel: string; children: ReactNode }) {
  return (
    <div>
      <dt>{titel}</dt>
      <dd>{children}</dd>
    </div>
  )
}

/** What a reader can compare, and how much is known about it today. */
export function Vergleichspunkte() {
  return (
    <dl className="avd-punkte">
      <Punkt titel="Kosten">
        Beim Standarddepot dürfen die Effektivkosten höchstens {AVD_STANDARD_COST_CAP}&nbsp;Prozent im
        Jahr betragen. Von {COST_PCT_KNOWN} Anbietern kennen
        wir eine einzelne Prozentzahl. Manche nennen nur die ETF-Kosten (TER), andere die Gesamtkosten; diese Zahlen
        sind nicht direkt vergleichbar. <a href="#kosten-worauf-es-beim-vergleich-ankommt">Mehr zu den Kosten</a>
      </Punkt>
      <Punkt titel="Mindestbeitrag">
        Für die Zulagen musst du mindestens {AVD_MINIMUM_OWN_CONTRIBUTION}&nbsp;€ im Jahr selbst
        einzahlen. Von {MINIMUM_KNOWN} Anbietern kennen wir einen eigenen Mindestbeitrag im Monat oder Jahr. Er liegt
        umgerechnet zwischen {formatCurrency(MINIMUM_LOWEST)} und {formatCurrency(MINIMUM_HIGHEST)} im Jahr.
      </Punkt>
      <Punkt titel="Produktart">
        Es gibt Standarddepots, AV-Depots ohne Garantie und Garantieprodukte ({AVD_GUARANTEE_PARTIAL} oder{' '}
        {AVD_GUARANTEE_FULL} Prozent). {GUARANTEE_PROVIDERS} Anbieter nennen ein Garantieprodukt. Bei {PRODUCT_TYPE_UNKNOWN} Anbietern kennen wir die
        Produktart noch nicht.
      </Punkt>
      <Punkt titel="Zertifizierung">
        {ANBIETER_CERTIFIED} von {ANBIETER_TOTAL} Anbietern haben mindestens ein Zertifikat laut Liste des
        Bundeszentralamts für Steuern (BZSt) vom {BZST_LIST_DATE}. {ANBIETER_NOT_LISTED} stehen nicht in der Liste, bei{' '}
        {ANBIETER_UNCLEAR} ist die Zuordnung unklar. Ein Zertifikat ist keine Bewertung von Kosten oder Qualität.{' '}
        <a href="#methode">Mehr zur Zuordnung</a>
      </Punkt>
      <Punkt titel="Start">
        Altersvorsorgedepots können seit dem 01.01.2027 abgeschlossen werden, nur mit zertifizierten Produkten.
        Am {TABLE_DATE} führen wir {ANBIETER_LIVE} Anbieter als abschließbar.
      </Punkt>
    </dl>
  )
}

const SECTIONS: readonly (readonly [anchor: string, label: string])[] = [
  ['anbietertypen', 'Anbietertypen'],
  ['vergleichspunkte', 'Was du vergleichen kannst'],
  ['anbietertabelle', 'Alle Anbieter'],
  ['kosten-worauf-es-beim-vergleich-ankommt', 'Kosten'],
  ['fuer-wen', 'Förderung in Beispielen'],
  ['kindervertraege', 'Kinderverträge'],
  ['faq', 'Häufige Fragen'],
  ['methode', 'Methodik'],
]

/** Section links for screens on which ArticleLayout hides its contents rail. */
export function SeitenNavigation() {
  return (
    <nav className="avd-seitennav" aria-label="Auf dieser Seite">
      <ul>
        {SECTIONS.map(([anchor, label]) => <li key={anchor}><a href={`#${anchor}`}>{label}</a></li>)}
      </ul>
    </nav>
  )
}
