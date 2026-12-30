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
import type { PortfolioFunding, Workspace } from '../domain/workspace'
import { affordableContributionCopy, assumedContributionCopy, taxFreeLimitCopy } from '../content/assumedContributionCopy'
import { computeFullRiesterAllowances } from '../engine/riester'
import { activeRules } from '../rules'
import {
  contributionFieldId,
  draftFieldState,
  draftFieldValue,
  draftFromInstance,
  draftToInstancePatch,
  editedFields,
  fieldSpecs,
  patchDraftField,
  type ContractDraft,
  type ContractFieldValue,
} from '../features/inventory/contractDraft'
import type { FieldStatus } from '../features/inventory/onboardingDraft'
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

/** Whether the calculation pays this contract the full allowance its reason names. */
function drawsFullAllowance(productId: 'altersvorsorgedepot' | 'riester', instanceId: string, funding: PortfolioFunding): boolean {
  if (productId === 'altersvorsorgedepot') {
    const basic = funding.altersvorsorgedepotByInstanceId[instanceId]?.basicAllowanceAnnual ?? 0
    return basic >= activeRules.altersvorsorgedepot.basicAllowanceMax - 0.005
  }
  const riester = funding.riesterByInstanceId[instanceId]
  const context = funding.riesterFundingContext
  const owner = context?.activeRiester.find((contract) => contract.instanceId === instanceId)?.ownedBy ?? 'self'
  // A saver who moves to the new law draws other allowances from then on.
  return context?.switchYears[owner] === undefined
    && riester?.prorationFactor === 1 && riester.totalAllowanceAnnual > 0
}

/**
 * Says where an assumed contribution comes from, as long as that is true. The
 * amount is stored once, while income, children and other contracts go on
 * changing: when it no longer is what we would assume today, or the calculation
 * does not grant what the reason names, there is no reason to give.
 */
export function assumedContributionReason(
  productId: MultiInstanceProductId, workspace: Workspace, draft: ContractDraft, funding: PortfolioFunding,
): string | undefined {
  const stored = draftFieldValue(draft, contributionFieldId(productId))
  if (typeof stored !== 'number' || stored !== assumedContribution(productId, workspace, draft)) return undefined
  const grossMonthly = workspace.baseline.profile.grossSalaryYear / 12
  // Whole steps and the smallest contribution can be far from the share on a tiny income.
  const isShareOfGross = (share: number) => Math.abs(stored - grossMonthly * share) <= STEP_EUR
  const instanceId = draft.instanceId ?? ''

  if (productId === 'riester') return drawsFullAllowance(productId, instanceId, funding) ? assumedContributionCopy.riester : undefined
  if (stored < typicalContribution(productId, workspace, draft)) {
    return isShareOfGross(AFFORDABLE_SHARE_OF_GROSS) ? affordableContributionCopy : undefined
  }
  if (productId === 'altersvorsorgedepot') {
    return drawsFullAllowance(productId, instanceId, funding) ? assumedContributionCopy.altersvorsorgedepot : undefined
  }
  if (productId !== 'bav') return assumedContributionCopy[productId]
  if (grossMonthly * TYPICAL_BAV_SHARE_OF_GROSS <= bavFreeMonthly()) {
    return isShareOfGross(TYPICAL_BAV_SHARE_OF_GROSS) ? assumedContributionCopy.bav : undefined
  }
  const bav = funding.bavByInstanceId[instanceId]
  // Contracts under § 40b EStG a.F. are taxed on the way in.
  const free = bav !== undefined && bav.taxableOverflowAnnual < 0.005 && bav.svLiableOverflowAnnual < 0.005
    && draftFieldValue(draft, 'durchfuehrungsweg') !== 'direktversicherung_40b_alt'
  return free ? taxFreeLimitCopy : undefined
}

/**
 * The statutory employer subsidy the calculation adds to this bAV, as a share
 * of the saver's contribution. The employer passes on no more than it saves in
 * social contributions, so it can be below the statutory rate or zero.
 * `null` when nothing is paid in.
 */
export function effectiveEmployerSubsidyShare(instanceId: string, funding: PortfolioFunding): number | null {
  const bav = funding.bavByInstanceId[instanceId]
  return bav && bav.monthlyGrossConversion > 0 ? bav.monthlyStatutoryEmployerSubsidy / bav.monthlyGrossConversion : null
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

/** Set one field the way every editor does: a balance brings its estimated tax history along. */
export function answerDraftField(
  draft: ContractDraft, fieldId: string, value: ContractFieldValue, status: FieldStatus = 'entered',
): ContractDraft {
  const next = patchDraftField(draft, fieldId, value, status)
  return fieldId === 'currentValueEUR' ? withAssumedTaxHistory(next) : next
}

/**
 * Apply a shallow patch from "Alle Felder" to a stored contract. What was
 * edited becomes an answer, and an estimated tax history follows the balance,
 * exactly as on the result card. Fields without a spec are written as they come.
 */
export function applyInstanceEdit<T extends object>(
  productId: MultiInstanceProductId, instance: T, patch: Partial<T>, hasChildren: boolean,
): T {
  const merged = { ...instance, ...patch }
  const draft = editedFields(productId, instance, patch)
    .reduce((next, { id, value }) => answerDraftField(next, id, value), draftFromInstance(productId, merged, hasChildren))
  const { patch: fields, inputStatus, evidenceMap } = draftToInstancePatch(draft)
  const taxHistory = Object.fromEntries(Object.entries(fields).filter(([id]) => isTaxHistoryField(id)))
  return { ...merged, ...taxHistory, inputStatus, evidenceMap }
}

/** Everything the result still waits for in one contract, answered with an estimate. */
export function withEstimates(draft: ContractDraft, workspace: Workspace): ContractDraft {
  const contributionId = contributionFieldId(draft.productId)
  const next = draftFieldState(draft, contributionId) === 'unknown'
    ? patchDraftField(draft, contributionId, assumedContribution(draft.productId, workspace, draft), 'assumed')
    : draft
  return withAssumedTaxHistory(next)
}
