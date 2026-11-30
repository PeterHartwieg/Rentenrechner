import type { GrvClaimInfo } from '../../domain'
import { formatNumber, formatPercent } from '../../utils/format'
import { legalConstants } from '../../rules/legalConstants'

const { wartezeitLangjaehrigYears: WARTEZEIT_EARLY, wartezeitBesondersLangjaehrigYears: WARTEZEIT_UNREDUCED } =
  legalConstants.grvAltersrente

/** "66 Jahre und 10 Monate" / "67 Jahre". */
export function formatAgeMonths(months: number): string {
  const years = Math.floor(months / 12)
  const rest = months % 12
  if (rest === 0) return `${years} Jahre`
  return `${years} Jahre und ${rest} ${rest === 1 ? 'Monat' : 'Monate'}`
}

export interface GrvClaimHint {
  /** True when the user should notice this (no GRV, or an Abschlag). */
  warning: boolean
  text: string
}

/**
 * Plain-language hint for the §77 SGB VI Zugangsfaktor at the selected
 * Rentenbeginn. Mentions the 45-year route (§38 / §236b SGB VI) only when the
 * selected age would qualify for it, so it is never applied silently.
 */
export function grvClaimHint(claim: GrvClaimInfo, retirementAge: number): GrvClaimHint {
  retirementAge = Math.round(retirementAge)
  const rag = formatAgeMonths(claim.regelaltersgrenzeMonths)
  if (!claim.claimable) {
    return {
      warning: true,
      text:
        `Rentenbeginn mit ${retirementAge}: Eine gesetzliche Altersrente gibt es frühestens mit ` +
        `${claim.earliestClaimAgeYears} (mit ${WARTEZEIT_EARLY} Jahren Wartezeit). Die gesetzliche Rente ist ` +
        'deshalb nicht eingerechnet.',
    }
  }
  const factor = formatNumber(claim.zugangsfaktor, 3)
  if (claim.monthsEarly > 0) {
    const abschlag = formatPercent(1 - claim.zugangsfaktor, 1)
    const route45 =
      retirementAge * 12 >= claim.besondersLangjaehrigAgeMonths
        ? ` Mit ${WARTEZEIT_UNREDUCED} Jahren Wartezeit (anrechenbare Versicherungszeiten) wäre die Rente ab ` +
          `${formatAgeMonths(claim.besondersLangjaehrigAgeMonths)} abschlagsfrei (§38 SGB VI). ` +
          'Das ist hier nicht eingerechnet.'
        : ''
    return {
      warning: true,
      text:
        `Rentenbeginn ${claim.monthsEarly} Monate vor der Regelaltersgrenze (${rag}): ` +
        `${abschlag} Abschlag, Zugangsfaktor ${factor} (§77 SGB VI). Eine vorzeitige Altersrente ` +
        `setzt ${WARTEZEIT_EARLY} Jahre Wartezeit (anrechenbare Versicherungszeiten) voraus (§36 SGB VI); mit weniger ` +
        `Jahren gibt es die Rente erst ab der Regelaltersgrenze.${route45}`,
    }
  }
  if (claim.monthsLate > 0) {
    const zuschlag = formatPercent(claim.zugangsfaktor - 1, 1)
    return {
      warning: false,
      text:
        `Rentenbeginn ${claim.monthsLate} Monate nach der Regelaltersgrenze (${rag}): ` +
        `${zuschlag} Zuschlag, Zugangsfaktor ${factor} (§77 SGB VI).`,
    }
  }
  return {
    warning: false,
    text: `Rentenbeginn zur Regelaltersgrenze (${rag}): kein Abschlag, Zugangsfaktor ${factor}.`,
  }
}
