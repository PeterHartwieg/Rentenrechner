/**
 * §22 Nr. 5 EStG tax split for certified pension payouts with mixed
 * subsidised and unsubsidised contributions (issue #498).
 *
 * A certified contract (Altersvorsorgedepot) accepts own payments up to the
 * 6 840 EUR AltZertG ceiling, but only own payments up to the §10a ceiling
 * (1 800 EUR) plus the Zulagen are subsidised. Payouts are split by the
 * contributions they rest on (BMF FAQ "Reform der privaten Altersvorsorge",
 * Stand 25.11.2026, "Welcher Teil der Auszahlung wird besteuert?"):
 *
 *   - Payout resting on subsidised contributions and Zulagen: taxable in full
 *     (§22 Nr. 5 Satz 1 EStG).
 *   - Payout resting on unsubsidised contributions (§22 Nr. 5 Satz 2 EStG):
 *       a) lifelong annuity → Ertragsanteil (§22 Nr. 1 Satz 3 a bb);
 *       c) other payouts (Auszahlungsplan, Teilkapital) → Unterschiedsbetrag
 *          between the payout and the contributions it rests on; only half of
 *          it once the payout falls after age 62 (60 for contracts concluded
 *          before 2012) and twelve years after contract conclusion
 *          (§20 Abs. 1 Nr. 6 Satz 2 EStG, applied via Satz 2 c).
 *
 * The ledger keeps the unsubsidised part of the capital value-weighted across
 * years, so contributions paid early carry more growth than late ones.
 *
 * Documented estimates:
 *   - Certified transfer capital (Riester → AV-Depot, combine-mode certified
 *     transfer events) arrives without its historical subsidised /
 *     unsubsidised split. It is treated as subsidised (Satz 1) — the common
 *     case for old Riester contracts, and the conservative one for tax. The
 *     amount is reported as `assumedSubsidisedTransferCapital`.
 *   - Already-taxed money reinvested via `surrender_reinvest` (cost-basis
 *     injections) counts as unsubsidised contribution.
 *   - The Unterschiedsbetrag of an Auszahlungsplan is spread evenly over the
 *     plan: the unsubsidised contributions are matched against the plan's
 *     total unsubsidised payouts (payout-phase growth included).
 */

import type { AltersvorsorgedepotFundingResult, YearlyProjection } from '../domain'
import {
  ertragsanteilByAge,
  halbeinkuenfteMinAgeForContractStartYear,
  legalConstants,
} from '../rules/legalConstants'

/** Subsidised / unsubsidised contract inflow of one contribution year (EUR). */
export interface CertifiedContributionSplit {
  subsidisedAnnual: number
  unsubsidisedAnnual: number
}

/**
 * Split one year's AV-Depot contract inflow into subsidised and unsubsidised
 * parts. Zulagen are always subsidised. Own payments are subsidised as far as
 * they enter the §10a base (`specialExpenseBaseAnnual − totalAllowanceAnnual`,
 * i.e. at most 1 800 EUR per saver; zero for a saver outside the begünstigter
 * Personenkreis). Everything above is unsubsidised.
 */
export function avdContributionSplit(
  funding: Pick<
    AltersvorsorgedepotFundingResult,
    'annualOwnContribution' | 'totalAllowanceAnnual' | 'totalContractContributionAnnual' | 'specialExpenseBaseAnnual'
  >,
): CertifiedContributionSplit {
  const total = Math.max(0, funding.totalContractContributionAnnual)
  const allowance = Math.max(0, funding.totalAllowanceAnnual)
  const subsidisedOwn = funding.specialExpenseBaseAnnual > 0
    ? Math.min(Math.max(0, funding.specialExpenseBaseAnnual - allowance), Math.max(0, funding.annualOwnContribution))
    : 0
  const subsidisedAnnual = Math.min(total, allowance + subsidisedOwn)
  return { subsidisedAnnual, unsubsidisedAnnual: Math.max(0, total - subsidisedAnnual) }
}

export interface CertifiedContributionLedgerInput {
  /** Accumulation rows (one per contract year, 1-based `year`). */
  rows: readonly YearlyProjection[]
  /** Share (0–1) of the year's product contribution that is unsubsidised. */
  unsubsidisedContributionShare: (yearIndex: number) => number
  initialCapital?: number
  capitalInjections?: readonly { year: number; amount: number }[]
  capitalWithdrawals?: readonly { year: number; amount: number }[]
  /** Already-taxed principal injected with the capital (surrender_reinvest). */
  costBasisInjections?: readonly { year: number; amount: number }[]
}

export interface CertifiedContributionLedger {
  /** Capital at payout start (last row balance). */
  capital: number
  /** Part of `capital` resting on unsubsidised contributions (EUR). */
  unsubsidisedCapital: number
  /** Unsubsidised contributions still in the contract (EUR, after withdrawals). */
  unsubsidisedContributions: number
  /** Transferred capital with an unknown split, treated as subsidised (EUR, nominal). */
  assumedSubsidisedTransferCapital: number
}

function sumByYear(entries: readonly { year: number; amount: number }[] | undefined): Map<number, number> {
  const map = new Map<number, number>()
  for (const e of entries ?? []) map.set(e.year, (map.get(e.year) ?? 0) + e.amount)
  return map
}

/**
 * Value-weighted ledger of the unsubsidised capital share. Each year's
 * observed growth (returns net of all fees, guarantee top-up included) is
 * attributed in proportion to the capital at risk: opening balance in full,
 * the year's contributions for half a year on average.
 */
export function buildCertifiedContributionLedger(
  input: CertifiedContributionLedgerInput,
): CertifiedContributionLedger {
  const injections = sumByYear(input.capitalInjections)
  const withdrawals = sumByYear(input.capitalWithdrawals)
  const costBasis = sumByYear(input.costBasisInjections)
  let balance = Math.max(0, input.initialCapital ?? 0)
  let assumedSubsidised = balance
  let unsubCapital = 0
  let unsubContributions = 0

  input.rows.forEach((row, yearIndex) => {
    const year = yearIndex + 1
    const injected = Math.max(0, injections.get(year) ?? 0)
    const unsubInjected = Math.min(injected, Math.max(0, costBasis.get(year) ?? 0))
    assumedSubsidised += injected - unsubInjected
    let start = balance + injected
    unsubCapital += unsubInjected
    unsubContributions += unsubInjected

    const withdrawn = withdrawals.get(year) ?? 0
    if (withdrawn > 0) {
      const before = row.capitalBeforeTransferWithdrawals ?? start
      const keep = before > 0 ? Math.max(0, before - withdrawn) / before : 0
      unsubCapital *= keep
      unsubContributions *= keep
      start = before * keep
    }

    const contribution = Math.max(0, row.yearlyProductContribution)
    const share = Math.min(1, Math.max(0, input.unsubsidisedContributionShare(yearIndex)))
    const unsubContribution = contribution * share
    const growth = row.balance - start - contribution
    const atRisk = start + contribution / 2
    const rate = atRisk > 0 ? growth / atRisk : 0
    unsubCapital = unsubCapital * (1 + rate) + unsubContribution * (1 + rate / 2)
    unsubContributions += unsubContribution
    balance = Math.max(0, row.balance)
    unsubCapital = Math.min(balance, Math.max(0, unsubCapital))
  })

  return {
    capital: balance,
    unsubsidisedCapital: unsubCapital,
    unsubsidisedContributions: unsubContributions,
    assumedSubsidisedTransferCapital: assumedSubsidised,
  }
}

/** Does a §22 Nr. 5 Satz 2 c Unterschiedsbetrag paid in `payoutYear` qualify for the half rule? */
export function certifiedUnterschiedsbetragIsHalved(input: {
  ageAtPayout: number
  payoutYear: number
  contractStartYear: number
}): boolean {
  const { halbeinkuenfteMinRuntimeYears } = legalConstants.insurance
  return (
    input.ageAtPayout >= halbeinkuenfteMinAgeForContractStartYear(input.contractStartYear) &&
    input.payoutYear - input.contractStartYear >= halbeinkuenfteMinRuntimeYears
  )
}

export type CertifiedUnsubsidisedRule = 'ertragsanteil' | 'unterschiedsbetrag'

export interface CertifiedMonthlyIncomeClassification {
  /** Annual amount entering the progressive tax base (§22 Nr. 5 EStG). */
  taxableAnnual: number
  /** Fully taxable part resting on subsidised contributions (Satz 1). */
  subsidisedAnnual: number
  /** Taxable part resting on unsubsidised contributions (Satz 2). */
  unsubsidisedTaxableAnnual: number
  rule: CertifiedUnsubsidisedRule
}

/**
 * Annual taxable amount of a monthly certified payout under the §22 Nr. 5
 * split. With `unsubsidisedShare = 0` the whole payout is taxable (Satz 1),
 * identical to the pre-#498 behaviour.
 */
export function classifyCertifiedMonthlyIncome(input: {
  grossMonthlyPayout: number
  /** Share (0–1) of payout-start capital resting on unsubsidised contributions. */
  unsubsidisedShare: number
  /** Unsubsidised contributions attributable to the monthly stream (EUR). */
  unsubsidisedContributions: number
  lifelongAnnuity: boolean
  retirementAge: number
  payoutYear: number
  contractStartYear: number
  /** Payout-plan length in years (ignored for lifelong annuities). */
  payoutYears: number
}): CertifiedMonthlyIncomeClassification {
  const grossAnnual = Math.max(0, input.grossMonthlyPayout) * 12
  const share = Math.min(1, Math.max(0, input.unsubsidisedShare))
  const subsidisedAnnual = grossAnnual * (1 - share)
  const unsubAnnual = grossAnnual * share

  if (input.lifelongAnnuity) {
    const unsubsidisedTaxableAnnual = unsubAnnual * ertragsanteilByAge(input.retirementAge)
    return {
      taxableAnnual: subsidisedAnnual + unsubsidisedTaxableAnnual,
      subsidisedAnnual,
      unsubsidisedTaxableAnnual,
      rule: 'ertragsanteil',
    }
  }

  const years = Math.max(1, Math.round(input.payoutYears))
  const totalUnsubPayouts = unsubAnnual * years
  const unterschiedsbetragAnnual = Math.max(0, totalUnsubPayouts - Math.max(0, input.unsubsidisedContributions)) / years
  // The half rule is checked per payout year; the average factor spreads it
  // over the evenly distributed Unterschiedsbetrag.
  let factorSum = 0
  for (let y = 0; y < years; y++) {
    factorSum += certifiedUnterschiedsbetragIsHalved({
      ageAtPayout: input.retirementAge + y,
      payoutYear: input.payoutYear + y,
      contractStartYear: input.contractStartYear,
    })
      ? legalConstants.insurance.halbeinkuenfteFactor
      : 1
  }
  const unsubsidisedTaxableAnnual = unterschiedsbetragAnnual * (factorSum / years)
  return {
    taxableAnnual: subsidisedAnnual + unsubsidisedTaxableAnnual,
    subsidisedAnnual,
    unsubsidisedTaxableAnnual,
    rule: 'unterschiedsbetrag',
  }
}

/**
 * Taxable amount of a certified partial-capital payout (Teilkapital, up to
 * 30 %). The subsidised part is taxable in full; the unsubsidised part only
 * with its Unterschiedsbetrag (§22 Nr. 5 Satz 2 c), halved when the payout
 * qualifies.
 */
export function certifiedLumpSumTaxableAmount(input: {
  amount: number
  unsubsidisedShare: number
  /** Unsubsidised contributions attributable to this lump sum (EUR). */
  unsubsidisedContributions: number
  ageAtPayout: number
  payoutYear: number
  contractStartYear: number
}): number {
  const amount = Math.max(0, input.amount)
  const share = Math.min(1, Math.max(0, input.unsubsidisedShare))
  const unsub = amount * share
  const unterschiedsbetrag = Math.max(0, unsub - Math.max(0, input.unsubsidisedContributions))
  const factor = certifiedUnterschiedsbetragIsHalved(input)
    ? legalConstants.insurance.halbeinkuenfteFactor
    : 1
  return amount - unsub + unterschiedsbetrag * factor
}
