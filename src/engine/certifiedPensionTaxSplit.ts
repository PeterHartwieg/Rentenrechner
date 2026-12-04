/**
 * §22 Nr. 5 EStG tax split for certified pension payouts with mixed
 * subsidised and unsubsidised contributions (issue #498).
 *
 * A certified contract (Altersvorsorgedepot, Riester) accepts own payments
 * beyond the §10a ceiling: AV-Depot up to the 6 840 EUR AltZertG ceiling with
 * 1 800 EUR own payments subsidised; old-law Riester with 2 100 EUR including
 * Zulagen subsidised. Payouts are split by the contributions they rest on
 * (BMF FAQ "Reform der privaten Altersvorsorge", Stand 25.11.2026, "Welcher
 * Teil der Auszahlung wird besteuert?"):
 *
 *   - Payout resting on subsidised contributions and Zulagen: taxable in full
 *     (§22 Nr. 5 Satz 1 EStG).
 *   - Payout resting on unsubsidised contributions (§22 Nr. 5 Satz 2 EStG):
 *       a) lifelong annuity → Ertragsanteil (§22 Nr. 1 Satz 3 a bb);
 *       b/c) other payouts (Auszahlungsplan, Zeitrente, Teilkapital) →
 *          Unterschiedsbetrag between each payment and the contributions it
 *          rests on; only half of it when the payment falls after age 62
 *          (60 for contracts concluded before 2012) and twelve years after
 *          contract conclusion (§20 Abs. 1 Nr. 6 Satz 2 EStG).
 *
 * The ledger keeps the unsubsidised part of the capital value-weighted across
 * years, so contributions paid early carry more growth than late ones.
 * Certified transfers between ledger-keeping contracts carry the source's
 * known unsubsidised capital and contributions to the target (combine mode).
 *
 * Documented estimates:
 *   - Capital with unknown history (existing Riester capital, an AV-Depot's
 *     Riester transfer capital, certified inflows from a contract without a
 *     ledger) is treated as subsidised (Satz 1): the common case for old
 *     Riester contracts, and the conservative one for tax. The amount is
 *     reported as `assumedSubsidisedTransferCapital`.
 *   - Already-taxed money reinvested via `surrender_reinvest` (cost-basis
 *     injections) counts as unsubsidised contribution.
 *   - A certified inflow's Satz 2 balance forms a new tranche dated to the
 *     transfer for the twelve-year test (BMF Rn. 161–162). The gain on its
 *     principal that would be taxable at transfer is §3 Nr. 55c-exempt and
 *     joins the target's Satz 1 part.
 *   - Monthly payout figures describe the first payout year. For payout plans
 *     each installment recovers the contribution basis in proportion to its
 *     share of the remaining unsubsidised value, and the half rule is tested
 *     in that year.
 */

import type { YearlyProjection } from '../domain'
import {
  ertragsanteilByAge,
  halbeinkuenfteMinAgeForContractStartYear,
  legalConstants,
} from '../rules/legalConstants'
import { monthlyRate } from './payoutMath'

/** Subsidised / unsubsidised contract inflow of one contribution year (EUR). */
export interface CertifiedContributionSplit {
  subsidisedAnnual: number
  unsubsidisedAnnual: number
}

/**
 * Split one year's contract inflow. Zulagen are always subsidised. Own
 * payments are subsidised as far as they enter the §10a base
 * (`deductionBase − allowance`); a saver outside the begünstigter
 * Personenkreis (base 0) has only unsubsidised own payments.
 */
export function certifiedContributionSplit(input: {
  ownAnnual: number
  allowanceAnnual: number
  totalAnnual: number
  /** §10a deduction base including the Zulagen. */
  deductionBaseAnnual: number
}): CertifiedContributionSplit {
  const total = Math.max(0, input.totalAnnual)
  const allowance = Math.max(0, input.allowanceAnnual)
  const subsidisedOwn = input.deductionBaseAnnual > 0
    ? Math.min(Math.max(0, input.deductionBaseAnnual - allowance), Math.max(0, input.ownAnnual))
    : 0
  const subsidisedAnnual = Math.min(total, allowance + subsidisedOwn)
  return { subsidisedAnnual, unsubsidisedAnnual: Math.max(0, total - subsidisedAnnual) }
}

/** AV-Depot: §10a base = min(own, 1 800) + Zulagen (per saver, apportioned). */
export function avdContributionSplit(funding: {
  annualOwnContribution: number
  totalAllowanceAnnual: number
  totalContractContributionAnnual: number
  specialExpenseBaseAnnual: number
}): CertifiedContributionSplit {
  return certifiedContributionSplit({
    ownAnnual: funding.annualOwnContribution,
    allowanceAnnual: funding.totalAllowanceAnnual,
    totalAnnual: funding.totalContractContributionAnnual,
    deductionBaseAnnual: funding.specialExpenseBaseAnnual,
  })
}

/** Riester: §10a base = min(own + Zulagen, 2 100), or the new-law base once switched. */
export function riesterContributionSplit(funding: {
  annualOwnContribution: number
  totalAllowanceAnnual: number
  specialExpenseDeductibleAnnual: number
}): CertifiedContributionSplit {
  return certifiedContributionSplit({
    ownAnnual: funding.annualOwnContribution,
    allowanceAnnual: funding.totalAllowanceAnnual,
    totalAnnual: funding.annualOwnContribution + funding.totalAllowanceAnnual,
    deductionBaseAnnual: funding.specialExpenseDeductibleAnnual,
  })
}

/** Share (0–1) of a year's contract inflow that is unsubsidised. */
export function unsubsidisedShareOf(split: CertifiedContributionSplit): number {
  const total = split.subsidisedAnnual + split.unsubsidisedAnnual
  return total > 0 ? split.unsubsidisedAnnual / total : 0
}

/** Known tax components of a certified transfer (combine mode). */
export interface CertifiedTransferComponents {
  /** Contract year (1-based) of the transfer. */
  year: number
  /** Gross capital moved. */
  amount: number
  /** Part of `amount` resting on unsubsidised contributions. */
  unsubsidisedCapital: number
  /** Unsubsidised contributions moved with it. */
  unsubsidisedContributions: number
  /**
   * Calendar year from which the transferred Satz 2 balance counts for the
   * twelve-year test at the receiving contract: it forms a new tranche
   * (BMF Rn. 161–162). Absent on outbound records.
   */
  startYear?: number
}

/**
 * Part of the unsubsidised capital with its own twelve-year date. The
 * contract's own payments form the tranche without `startYear` (contract
 * conclusion); each known certified inflow forms one dated tranche.
 */
export interface CertifiedUnsubsidisedTranche {
  startYear?: number
  capital: number
  contributions: number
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
  /** Known split of certified inflows (subset of `capitalInjections`). */
  certifiedInjectionComponents?: readonly CertifiedTransferComponents[]
}

export interface CertifiedContributionLedger {
  /** Capital at payout start (last row balance). */
  capital: number
  /** Part of `capital` resting on unsubsidised contributions (EUR). */
  unsubsidisedCapital: number
  /** Unsubsidised contributions still in the contract (EUR, after withdrawals). */
  unsubsidisedContributions: number
  /** Unsubsidised capital and contributions by twelve-year date. */
  tranches: CertifiedUnsubsidisedTranche[]
  /** Capital with an unknown split, treated as subsidised (EUR, nominal). */
  assumedSubsidisedTransferCapital: number
  /** Known split of capital withdrawn at year start (outbound transfers). */
  withdrawals: CertifiedTransferComponents[]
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
 * the year's contributions for half a year on average. All tranches grow at
 * the same rate; withdrawals take the same fraction of each.
 */
export function buildCertifiedContributionLedger(
  input: CertifiedContributionLedgerInput,
): CertifiedContributionLedger {
  const injections = sumByYear(input.capitalInjections)
  const withdrawals = sumByYear(input.capitalWithdrawals)
  const costBasis = sumByYear(input.costBasisInjections)
  const knownByYear = new Map<number, CertifiedTransferComponents[]>()
  for (const c of input.certifiedInjectionComponents ?? []) {
    knownByYear.set(c.year, [...(knownByYear.get(c.year) ?? []), c])
  }
  let balance = Math.max(0, input.initialCapital ?? 0)
  let assumedSubsidised = balance
  const own: CertifiedUnsubsidisedTranche = { capital: 0, contributions: 0 }
  const tranches: CertifiedUnsubsidisedTranche[] = [own]
  const withdrawn: CertifiedTransferComponents[] = []
  const totalCapital = () => tranches.reduce((sum, t) => sum + t.capital, 0)
  const totalContributions = () => tranches.reduce((sum, t) => sum + t.contributions, 0)
  const scaleAll = (capitalFactor: number, contributionFactor: number) => {
    for (const t of tranches) {
      t.capital *= capitalFactor
      t.contributions *= contributionFactor
    }
  }

  input.rows.forEach((row, yearIndex) => {
    const year = yearIndex + 1
    const injected = Math.max(0, injections.get(year) ?? 0)
    const unsubInjected = Math.min(injected, Math.max(0, costBasis.get(year) ?? 0))
    const knownInflows = knownByYear.get(year) ?? []
    const knownTotal = knownInflows.reduce((sum, c) => sum + c.amount, 0)
    const knownAmount = Math.min(injected - unsubInjected, knownTotal)
    const knownScale = knownTotal > 0 ? knownAmount / knownTotal : 0
    assumedSubsidised += injected - unsubInjected - knownAmount
    let start = balance + injected
    // Reinvested taxed money is an own payment into this contract.
    own.capital += unsubInjected
    own.contributions += unsubInjected
    for (const c of knownInflows) {
      tranches.push({
        startYear: c.startYear,
        capital: c.unsubsidisedCapital * knownScale,
        contributions: c.unsubsidisedContributions * knownScale,
      })
    }

    const requested = withdrawals.get(year) ?? 0
    if (requested > 0) {
      const before = row.capitalBeforeTransferWithdrawals ?? start
      const keep = before > 0 ? Math.max(0, before - requested) / before : 0
      withdrawn.push({
        year,
        amount: before * (1 - keep),
        unsubsidisedCapital: Math.min(totalCapital(), before) * (1 - keep),
        unsubsidisedContributions: totalContributions() * (1 - keep),
      })
      scaleAll(keep, keep)
      start = before * keep
    }

    const contribution = Math.max(0, row.yearlyProductContribution)
    const share = Math.min(1, Math.max(0, input.unsubsidisedContributionShare(yearIndex)))
    const unsubContribution = contribution * share
    const growth = row.balance - start - contribution
    const atRisk = start + contribution / 2
    const rate = atRisk > 0 ? growth / atRisk : 0
    scaleAll(1 + rate, 1)
    own.capital += unsubContribution * (1 + rate / 2)
    own.contributions += unsubContribution
    balance = Math.max(0, row.balance)
    for (const t of tranches) t.capital = Math.max(0, t.capital)
    const unsubTotal = totalCapital()
    if (unsubTotal > balance) scaleAll(unsubTotal > 0 ? balance / unsubTotal : 0, 1)
  })

  return {
    capital: balance,
    unsubsidisedCapital: totalCapital(),
    unsubsidisedContributions: totalContributions(),
    tranches: tranches.filter((t) => t === own || t.capital > 0 || t.contributions > 0),
    assumedSubsidisedTransferCapital: assumedSubsidised,
    withdrawals: withdrawn,
  }
}

/** Does a §22 Nr. 5 Satz 2 Unterschiedsbetrag paid in `payoutYear` qualify for the half rule? */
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
  /** Annual amount entering the progressive tax base in the first payout year. */
  taxableAnnual: number
  /** Fully taxable part resting on subsidised contributions (Satz 1). */
  subsidisedAnnual: number
  /** Taxable part resting on unsubsidised contributions (Satz 2). */
  unsubsidisedTaxableAnnual: number
  rule: CertifiedUnsubsidisedRule
}

/**
 * Taxable amount of the first payout year of a monthly certified payout under
 * the §22 Nr. 5 split. With `unsubsidisedShare = 0` the whole payout is
 * taxable (Satz 1), identical to the pre-#498 behaviour.
 *
 * Payout plans (annuity-immediate: growth, then payment each month) recover
 * the remaining basis in proportion to each installment's share of the
 * remaining unsubsidised value; the Unterschiedsbetrag of the first payout
 * year's installments is halved when that year meets the age and
 * twelve-year test.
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
  /** Capital converted into the monthly stream (payout plans). */
  monthlyCapital: number
  /** Annual return during the payout plan, net of asset fees. */
  payoutReturn: number
  /** Payout-plan length in years (ignored for lifelong annuities). */
  payoutYears: number
}): CertifiedMonthlyIncomeClassification {
  const grossMonthly = Math.max(0, input.grossMonthlyPayout)
  const share = Math.min(1, Math.max(0, input.unsubsidisedShare))
  const subsidisedAnnual = grossMonthly * 12 * (1 - share)
  const unsubAnnual = grossMonthly * 12 * share

  if (input.lifelongAnnuity) {
    const unsubsidisedTaxableAnnual = unsubAnnual * ertragsanteilByAge(input.retirementAge)
    return {
      taxableAnnual: subsidisedAnnual + unsubsidisedTaxableAnnual,
      subsidisedAnnual,
      unsubsidisedTaxableAnnual,
      rule: 'ertragsanteil',
    }
  }

  const installment = grossMonthly * share
  // eslint-disable-next-line no-restricted-syntax -- integer instalment count, not money rounding
  const installments = Math.min(12, Math.max(1, Math.round(input.payoutYears * 12)))
  const rate = monthlyRate(Math.max(-0.99, input.payoutReturn))
  let value = Math.max(0, input.monthlyCapital) * share
  let basis = Math.max(0, input.unsubsidisedContributions)
  let unterschiedsbetrag = 0
  for (let m = 0; m < installments && installment > 0; m++) {
    value *= 1 + rate
    const recovered = value > 0 ? Math.min(basis, basis * Math.min(1, installment / value)) : basis
    basis -= recovered
    value = Math.max(0, value - installment)
    unterschiedsbetrag += Math.max(0, installment - recovered)
  }
  // A plan shorter than a year still reports an annual-equivalent figure.
  unterschiedsbetrag *= 12 / installments
  const factor = certifiedUnterschiedsbetragIsHalved({
    ageAtPayout: input.retirementAge,
    payoutYear: input.payoutYear,
    contractStartYear: input.contractStartYear,
  })
    ? legalConstants.insurance.halbeinkuenfteFactor
    : 1
  const unsubsidisedTaxableAnnual = unterschiedsbetrag * factor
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
 * with its Unterschiedsbetrag (§22 Nr. 5 Satz 2), halved when the payout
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

/**
 * Shared payout-side split for AV-Depot and Riester simulators: classify the
 * monthly stream and the partial capital from one ledger.
 */
export function certifiedPayoutTaxSplit(input: {
  ledger: CertifiedContributionLedger
  partialPct: number
  grossMonthlyPayout: number
  lifelongAnnuity: boolean
  retirementAge: number
  payoutYear: number
  contractStartYear: number
  payoutReturn: number
  payoutYears: number
}) {
  const { ledger, partialPct } = input
  const unsubsidisedShare = ledger.capital > 0 ? ledger.unsubsidisedCapital / ledger.capital : 0
  // Each tranche has its own twelve-year date; classify it as a fully
  // unsubsidised slice of the payout and add the subsidised part once.
  const trancheShare = (t: CertifiedUnsubsidisedTranche) => (ledger.capital > 0 ? t.capital / ledger.capital : 0)
  const grossAnnual = Math.max(0, input.grossMonthlyPayout) * 12
  let unsubsidisedMonthlyTaxable = 0
  let rule: CertifiedUnsubsidisedRule = input.lifelongAnnuity ? 'ertragsanteil' : 'unterschiedsbetrag'
  let lumpSumUnsubTaxable = 0
  for (const t of ledger.tranches) {
    const share = trancheShare(t)
    const startYear = t.startYear ?? input.contractStartYear
    const slice = classifyCertifiedMonthlyIncome({
      grossMonthlyPayout: input.grossMonthlyPayout * share,
      unsubsidisedShare: 1,
      unsubsidisedContributions: t.contributions * (1 - partialPct),
      lifelongAnnuity: input.lifelongAnnuity,
      retirementAge: input.retirementAge,
      payoutYear: input.payoutYear,
      contractStartYear: startYear,
      monthlyCapital: ledger.capital * (1 - partialPct) * share,
      payoutReturn: input.payoutReturn,
      payoutYears: input.payoutYears,
    })
    unsubsidisedMonthlyTaxable += slice.unsubsidisedTaxableAnnual
    rule = slice.rule
    if (partialPct > 0) {
      lumpSumUnsubTaxable += certifiedLumpSumTaxableAmount({
        amount: ledger.capital * partialPct * share,
        unsubsidisedShare: 1,
        unsubsidisedContributions: t.contributions * partialPct,
        ageAtPayout: input.retirementAge,
        payoutYear: input.payoutYear,
        contractStartYear: startYear,
      })
    }
  }
  const monthly = {
    taxableAnnual: grossAnnual * (1 - unsubsidisedShare) + unsubsidisedMonthlyTaxable,
    rule,
  }
  const lumpSumTaxableAmount = partialPct > 0
    ? ledger.capital * partialPct * (1 - unsubsidisedShare) + lumpSumUnsubTaxable
    : 0
  return {
    monthlyTaxableAnnual: monthly.taxableAnnual,
    split: {
      unsubsidisedCapitalShare: unsubsidisedShare,
      unsubsidisedContributions: ledger.unsubsidisedContributions,
      monthlyTaxableShare: input.grossMonthlyPayout > 0
        ? monthly.taxableAnnual / (input.grossMonthlyPayout * 12)
        : 1,
      monthlyTaxableAnnual: monthly.taxableAnnual,
      unsubsidisedRule: monthly.rule,
      lumpSumTaxableAmount,
      assumedSubsidisedTransferCapital: ledger.assumedSubsidisedTransferCapital,
      transfersOut: ledger.withdrawals,
    },
  }
}
