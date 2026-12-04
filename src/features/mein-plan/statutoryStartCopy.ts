import type { PlanSourceRow } from '../../app/planSummary'
import { legalConstants } from '../../rules/legalConstants'
import { formatAgeMonths } from '../inputs/grvClaimHint'

type NotPayable = NonNullable<PlanSourceRow['notPayableAtRetirement']>

const WARTEZEIT_EARLY = legalConstants.grvAltersrente.wartezeitLangjaehrigYears

/** Short row text instead of "Lebenslang" (QA-08). */
export function statutoryNotPayableRowText(info: NotPayable): string {
  return `Frühestens ab ${info.earliestClaimAgeYears} · hier nicht eingerechnet`
}

/**
 * QA-08: separate the requested stop age from the earliest statutory payment
 * and say what the result does with the gap. The model has one start age for
 * every source; before the earliest claiming age it counts no GRV at all
 * (`grvClaim.claimable === false`), so the text must not suggest the earned
 * claim is gone, and it must not invent a payment the law does not make.
 */
export function statutoryNotPayableExplanation(info: NotPayable, retirementAge: number): string[] {
  const gapYears = info.earliestClaimAgeYears - Math.floor(retirementAge)
  return [
    `Du hast ${Math.floor(retirementAge)} als Rentenbeginn angegeben. Bis dahin rechnen wir mit Arbeit und Rentenbeiträgen, danach nicht mehr.`,
    `Die gesetzliche Altersrente kann frühestens mit ${info.earliestClaimAgeYears} beginnen, und nur mit ${WARTEZEIT_EARLY} Jahren Wartezeit (mit Abschlag). ` +
      `Ohne Abschlag gibt es sie ab der Regelaltersgrenze mit ${formatAgeMonths(info.regelaltersgrenzeMonths)}.`,
    `Dein bisher erworbener Anspruch geht nicht verloren. Diese Rechnung kann einen späteren Beginn der gesetzlichen Rente aber nicht abbilden: ` +
      `Sie ist im Gesamtbetrag nicht enthalten (0 €). Die ${gapYears === 1 ? 'Zeit von 1 Jahr' : `${gapYears} Jahre`} bis ${info.earliestClaimAgeYears} ` +
      'deckst du aus Erspartem, anderen Renten oder Einkommen. Mit einem Rentenbeginn ab ' +
      `${info.earliestClaimAgeYears} rechnen wir die gesetzliche Rente ein.`,
  ]
}
