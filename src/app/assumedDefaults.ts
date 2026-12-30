/**
 * What a contract starts with when nobody typed anything yet: a likely amount
 * per product type, and a likely tax history once there is a balance.
 *
 * These are input values, not calculation rules. They are stored with the
 * status `assumed`, every surface labels them as an assumption, and the first
 * edit replaces them. Statutory amounts come from the active rules.
 * Pure and React-free.
 */

import type { RiesterAssumptions } from '../domain'
import type { Workspace } from '../domain/workspace'
import { affordableContributionCopy, assumedContributionCopy, taxFreeLimitCopy } from '../content/assumedContributionCopy'
import { computeFullRiesterAllowances } from '../engine/riester'
import { activeRules } from '../rules'
import {
  contributionFieldId,
  draftFieldState,
  draftFieldValue,
  fieldSpecs,
  patchDraftField,
  type ContractDraft,
} from '../features/inventory/contractDraft'
import type { MultiInstanceProductId } from './portfolioState'

/** Average German ETF savings plan 2025/26: 165 to 181 € a month (extraETF, biallo). */
const TYPICAL_ETF_SAVINGS_EUR = 175
/** Entgeltumwandlung is usually agreed as a share of the salary. */
const TYPICAL_BAV_SHARE_OF_GROSS = 0.03
/** A usual instalment of a private pension insurance. */
const TYPICAL_INSURANCE_EUR = 100
/** Most Basisrente contracts run between 100 and 300 € a month. */
const TYPICAL_BASISRENTE_EUR = 200

/** Nobody is assumed to put more than this share of the gross salary into one contract. */
const AFFORDABLE_SHARE_OF_GROSS = 0.05
const MIN_CONTRIBUTION_EUR = 25
const STEP_EUR = 5

/** A balance built by a savings plan over about ten years at 5 % is 77 % paid in. */
export const ASSUMED_PAID_IN_SHARE = 0.8

/** Deferred salary up to here is free of tax and social contributions; whole steps below the limit. */
function bavFreeMonthly(): number {
  const limit = activeRules.socialSecurity.pensionCapYear * activeRules.bav.socialSecurityFreePctOfPensionCap / 12
  return Math.floor(limit / STEP_EUR) * STEP_EUR
}

function typicalContribution(productId: MultiInstanceProductId, workspace: Workspace, draft: ContractDraft): number {
  const { profile } = workspace.baseline
  const grossMonthly = profile.grossSalaryYear / 12
  switch (productId) {
    case 'etf': return TYPICAL_ETF_SAVINGS_EUR
    case 'versicherung': return TYPICAL_INSURANCE_EUR
    case 'basisrente': return TYPICAL_BASISRENTE_EUR
    case 'bav': return Math.min(grossMonthly * TYPICAL_BAV_SHARE_OF_GROSS || TYPICAL_INSURANCE_EUR, bavFreeMonthly())
    // Up to here every euro still raises the basic allowance.
    case 'altersvorsorgedepot': return activeRules.altersvorsorgedepot.basicAllowanceTier2MaxContribution / 12
    case 'riester': {
      // The own payment that draws the full allowance (§86 EStG).
      const { minEigenbeitragPct, annualCapInclAllowances, sockelbetrag } = activeRules.riester
      const allowances = computeFullRiesterAllowances(draft.base as unknown as RiesterAssumptions, profile, activeRules, false).total
      const required = Math.min(profile.grossSalaryYear * minEigenbeitragPct, annualCapInclAllowances) - allowances
      return Math.max(required, sockelbetrag) / 12
    }
  }
}

/** Monthly contribution a contract starts with, in whole steps of 5 €. */
export function assumedContribution(productId: MultiInstanceProductId, workspace: Workspace, draft: ContractDraft): number {
  const typical = typicalContribution(productId, workspace, draft)
  // Rounded up, so the amount for a full allowance is not missed by a few cents.
  const inSteps = (amount: number) => Math.ceil(amount / STEP_EUR) * STEP_EUR
  const grossYear = workspace.baseline.profile.grossSalaryYear
  // The Riester amount is a share of the salary already; less would cost allowances.
  if (productId === 'riester' || !(grossYear > 0)) return inSteps(typical)
  return inSteps(Math.min(typical, Math.max(MIN_CONTRIBUTION_EUR, grossYear / 12 * AFFORDABLE_SHARE_OF_GROSS)))
}

/** Says where an assumed contribution comes from. */
export function assumedContributionReason(productId: MultiInstanceProductId, workspace: Workspace, draft: ContractDraft): string {
  const cappedByIncome = productId !== 'riester'
    && assumedContribution(productId, workspace, draft) < typicalContribution(productId, workspace, draft)
  if (cappedByIncome) return affordableContributionCopy
  if (productId === 'bav' && workspace.baseline.profile.grossSalaryYear / 12 * TYPICAL_BAV_SHARE_OF_GROSS > bavFreeMonthly()) return taxFreeLimitCopy
  return assumedContributionCopy[productId]
}

const TAX_HISTORY_SHARE: Readonly<Record<string, number>> = {
  historicalCostBasisEUR: ASSUMED_PAID_IN_SHARE,
  // None assumed: an earlier Vorabpauschale would only lower the later tax.
  historicalVorabpauschaleEUR: 0,
}

/** Whether this field is part of the tax history a balance needs. */
export function isTaxHistoryField(fieldId: string): boolean {
  return fieldId in TAX_HISTORY_SHARE
}

/**
 * Fill in the tax history nobody has given, so a balance never leaves the
 * result open. The estimate follows the balance; an answer is never replaced.
 */
export function withAssumedTaxHistory(draft: ContractDraft): ContractDraft {
  const balance = draftFieldValue(draft, 'currentValueEUR')
  if (typeof balance !== 'number' || !Number.isFinite(balance)) return draft
  return fieldSpecs(draft.productId).reduce((next, { id }) => {
    if (!isTaxHistoryField(id)) return next
    const state = draftFieldState(next, id)
    if (state === 'entered' || state === 'document') return next
    return patchDraftField(next, id, Math.round(balance * TAX_HISTORY_SHARE[id]), 'assumed')
  }, draft)
}

/** Everything the result still waits for in one contract, answered with an estimate. */
export function withEstimates(draft: ContractDraft, workspace: Workspace): ContractDraft {
  const contributionId = contributionFieldId(draft.productId)
  const next = draftFieldState(draft, contributionId) === 'unknown'
    ? patchDraftField(draft, contributionId, assumedContribution(draft.productId, workspace, draft), 'assumed')
    : draft
  return withAssumedTaxHistory(next)
}
