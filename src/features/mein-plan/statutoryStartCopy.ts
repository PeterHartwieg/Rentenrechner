import type { PlanSourceRow } from '../../app/planSummary'
import { legalConstants } from '../../rules/legalConstants'
import { formatAgeMonths } from '../inputs/grvClaimHint'

type NotPayable = NonNullable<PlanSourceRow['notPayableAtRetirement']>

const WARTEZEIT_EARLY = legalConstants.grvAltersrente.wartezeitLangjaehrigYears

/** Short row text instead of "Lebenslang" (QA-08). */
export function statutoryNotPayableRowText(info: NotPayable): string {
  return `Frühestens ab ${info.earliestClaimAgeYears}, nur mit ${WARTEZEIT_EARLY} Jahren Wartezeit · hier nicht eingerechnet`
}

/** Bold lead of the plan note (QA-08): 63 is a conditional earliest age, never a start date. */
export function statutoryNotPayableHeadline(info: NotPayable, retirementAge: number): string {
  return `Arbeit endet mit ${Math.floor(retirementAge)}. Die gesetzliche Rente beginnt frühestens mit ` +
    `${info.earliestClaimAgeYears}, und nur mit ${WARTEZEIT_EARLY} Jahren Wartezeit.`
}

/** One line for "Angaben & Annahmen prüfen" (QA-08). */
export function statutoryNotPayableAssumption(info: NotPayable, retirementAge: number): string {
  return `Gesetzliche Rente: frühestens ab ${info.earliestClaimAgeYears} möglich, und nur mit ${WARTEZEIT_EARLY} Jahren Wartezeit; ` +
    `sonst ab der Regelaltersgrenze. Bei Rentenbeginn mit ${Math.floor(retirementAge)} ist sie nicht eingerechnet.`
}

/**
 * QA-08: separate the requested stop age from the earliest statutory payment
 * and say what the result does with the gap. The model has one start age for
 * every source; before the earliest claiming age it counts no GRV at all
 * (`grvClaim.claimable === false`), so the text must not suggest the earned
 * claim is gone, and it must not invent a payment the law does not make.
 *
 * The model checks only the claiming age, not the 35-year Wartezeit (§36 SGB
 * VI), so it cannot tell when this person's pension actually starts: 63 is a
 * conditional earliest age, the Regelaltersgrenze the unconditional one. The
 * gap is stated for both.
 */
export function statutoryNotPayableExplanation(info: NotPayable, retirementAge: number): string[] {
  const stopAge = Math.floor(retirementAge)
  const gapToEarliest = info.earliestClaimAgeYears - stopAge
  const gapToRag = formatAgeMonths(Math.max(0, info.regelaltersgrenzeMonths - stopAge * 12))
  const rag = formatAgeMonths(info.regelaltersgrenzeMonths)
  return [
    `Du hast ${stopAge} als Rentenbeginn angegeben. Bis dahin rechnen wir mit Arbeit und Rentenbeiträgen, danach nicht mehr.`,
    `Die gesetzliche Altersrente kann frühestens mit ${info.earliestClaimAgeYears} beginnen, aber nur, wenn du bis dahin ` +
      `${WARTEZEIT_EARLY} Jahre Wartezeit erreichst (dann mit Abschlag). Sonst gibt es sie erst ab der Regelaltersgrenze mit ${rag}. ` +
      `Ob du die ${WARTEZEIT_EARLY} Jahre erreichst, können wir aus deinen Angaben nicht prüfen, also auch nicht, wann deine gesetzliche Rente tatsächlich beginnt.`,
    'Dein bisher erworbener Anspruch geht nicht verloren. Diese Rechnung kann einen späteren Beginn der gesetzlichen Rente aber nicht abbilden: ' +
      'Sie ist im Gesamtbetrag nicht enthalten (0 €). Bis sie beginnt, deckst du die Zeit aus Erspartem, anderen Renten oder Einkommen: ' +
      `${gapToEarliest === 1 ? '1 Jahr' : `${gapToEarliest} Jahre`} bis ${info.earliestClaimAgeYears}, falls du die ${WARTEZEIT_EARLY} Jahre Wartezeit erreichst, ` +
      `sonst ${gapToRag} bis zur Regelaltersgrenze.`,
    `Ab einem Rentenbeginn mit ${info.earliestClaimAgeYears} rechnen wir die gesetzliche Rente ein (mit Abschlag). ` +
      `Die ${WARTEZEIT_EARLY} Jahre Wartezeit prüft die Rechnung dabei nicht.`,
  ]
}
