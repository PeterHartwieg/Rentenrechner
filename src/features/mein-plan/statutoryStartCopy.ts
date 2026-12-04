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
  // Review Sol-r4-1: the 35 years belong to the langjährig route, not to
  // every statutory pension.
  return `Arbeit endet mit ${Math.floor(retirementAge)}. Eine gesetzliche Altersrente gibt es frühestens mit ` +
    `${info.earliestClaimAgeYears}: die Altersrente für langjährig Versicherte, mit ${WARTEZEIT_EARLY} Jahren Wartezeit.`
}

/** One line for "Angaben & Annahmen prüfen" (QA-08). */
export function statutoryNotPayableAssumption(info: NotPayable, retirementAge: number): string {
  return `Gesetzliche Rente: mit ${WARTEZEIT_EARLY} Jahren Wartezeit frühestens ab ${info.earliestClaimAgeYears} ` +
    'oder ab dem späteren Alter, in dem du sie erreichst. Die Regelaltersrente gibt es ab der Regelaltersgrenze, ' +
    'nur wenn die allgemeine Wartezeit erfüllt ist. Ob und wann das bei dir zutrifft, können wir aus deinen Angaben nicht bestimmen. ' +
    `Bei Rentenbeginn mit ${Math.floor(retirementAge)} ist sie nicht eingerechnet.`
}

/**
 * QA-08: separate the requested stop age from the earliest statutory payment
 * and say what the result does with the gap. The model has one start age for
 * every source; before the earliest claiming age it counts no GRV at all
 * (`grvClaim.claimable === false`), so the text must not suggest the earned
 * claim is gone, and it must not invent a payment the law does not make.
 *
 * The model checks only the claiming age, not the Wartezeit, so it cannot
 * tell when this person's pension actually starts. The 35 years (§36 SGB VI)
 * may be reached at 63 or at any later age (then the pension can start from
 * that age); without them the Regelaltersrente needs the allgemeine Wartezeit
 * (§35, §50 SGB VI).
 * Only the gap to 63 is stated as a number, and as the shortest possible one;
 * the actual gap stays open.
 */
export function statutoryNotPayableExplanation(info: NotPayable, retirementAge: number): string[] {
  const stopAge = Math.floor(retirementAge)
  const gapToEarliest = info.earliestClaimAgeYears - stopAge
  const rag = formatAgeMonths(info.regelaltersgrenzeMonths)
  return [
    `Du hast ${stopAge} als Rentenbeginn angegeben. Bis dahin rechnen wir mit Arbeit und Rentenbeiträgen, danach nicht mehr.`,
    `Die gesetzliche Altersrente kann frühestens mit ${info.earliestClaimAgeYears} beginnen, wenn du bis dahin ` +
      `${WARTEZEIT_EARLY} Jahre Wartezeit erreichst (dann mit Abschlag). Erreichst du die ${WARTEZEIT_EARLY} Jahre erst später, ` +
      'zum Beispiel durch weitere Beiträge, kann sie ab dann beginnen. Ohne sie gibt es die Regelaltersrente ab ' +
      `${rag}, wenn du die allgemeine Wartezeit erfüllst. ` +
      'Ob und wann du diese Zeiten erreichst, können wir aus deinen Angaben nicht prüfen, also auch nicht, wann deine gesetzliche Rente tatsächlich beginnt.',
    'Dein bisher erworbener Anspruch geht nicht verloren. Diese Rechnung kann einen späteren Beginn der gesetzlichen Rente aber nicht abbilden: ' +
      'Sie ist im Gesamtbetrag nicht enthalten (0 €). Bis sie beginnt, deckst du die Zeit aus Erspartem, anderen Renten oder Einkommen: ' +
      `mindestens ${gapToEarliest === 1 ? '1 Jahr' : `${gapToEarliest} Jahre`} bis ${info.earliestClaimAgeYears}, wenn du bis dahin die ` +
      `${WARTEZEIT_EARLY} Jahre Wartezeit erreichst. Wie lang die Lücke bei dir tatsächlich ist, bleibt offen.`,
    `Ab einem Rentenbeginn mit ${info.earliestClaimAgeYears} rechnen wir die gesetzliche Rente ein (mit Abschlag). ` +
      'Die Wartezeit prüft die Rechnung dabei nicht.',
  ]
}
