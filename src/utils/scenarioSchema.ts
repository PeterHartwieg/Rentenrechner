import { EXPECTED_RETURN_BOUNDS } from '../domain/validation/bounds'
import type {
  MonteCarloAssumptions,
  PersonalProfile,
  ReturnScenario,
  ReturnScenarioId,
  ScenarioAssumptions,
  StatutoryPensionAssumptions,
} from '../domain'
import type { Workspace, WhatIfScenario, WorkspaceAssumptionsV2, Scenario } from '../domain/workspace'
import type { InstanceCommon } from '../domain/instances'
import type { InputStatusMap } from '../domain/inputStatus'
import { inRange, isFiniteNumber, isInt } from '../domain/validation/primitives'
import {
  sanitizeInputStatusMap,
  sanitizePensionEntryMethod,
} from '../domain/inputStatus'
import { PRODUCT_IDS, PRODUCT_REGISTRY } from '../engine/productRegistry'
import type { ProductId } from '../engine/productRegistry'
import { validateBav } from '../engine/products/bav.validation'
import { validateEtf } from '../engine/products/etf.validation'
import { validateInsurance } from '../engine/products/insurance.validation'
import { validateBasisrente } from '../engine/products/basisrente.validation'
import { validateAltersvorsorgedepot } from '../engine/products/altersvorsorgedepot.validation'
import { validateRiester } from '../engine/products/riester.validation'

// Range/shape validation for state loaded from URL share or localStorage (#49).
// Inputs are post-mergeDeep so all keys exist; this layer rejects NaN, ±Infinity,
// out-of-domain enums, broken invariants, and malformed nested arrays.

const VALID_SCENARIO_IDS: readonly ReturnScenarioId[] = ['konservativ', 'basis', 'optimistisch', 'custom']

export function validateProfile(input: unknown): PersonalProfile | null {
  if (!input || typeof input !== 'object') return null
  const p = input as PersonalProfile
  if (!isFiniteNumber(p.age) || p.age < 0) return null
  if (!isFiniteNumber(p.retirementAge)) return null
  if (p.retirementAge < p.age || p.retirementAge > 120) return null
  if (!isFiniteNumber(p.grossSalaryYear) || p.grossSalaryYear < 0) return null
  if (!isInt(p.taxClass) || p.taxClass < 1 || p.taxClass > 6) return null
  if (!Array.isArray(p.childBirthYears) || p.childBirthYears.length > 20) return null
  for (const y of p.childBirthYears) {
    if (!isInt(y) || y < 1900 || y > 2200) return null
  }
  if (typeof p.churchTax !== 'boolean') return null
  if (typeof p.publicHealthInsurance !== 'boolean') return null
  if (!inRange(p.healthAdditionalContributionPct, 0, 10)) return null
  if (!inRange(p.pkvMonthlyPremium, 0, 10_000)) return null
  if (!inRange(p.pPVMonthlyPremium, 0, 10_000)) return null
  if (p.desiredNetMonthlyPension !== undefined) {
    if (!inRange(p.desiredNetMonthlyPension, 0, 100_000)) return null
  }
  // #494: ages are whole years. The age inputs display whole years and the
  // §77 SGB VI Zugangsfaktor counts whole months, so a stored decimal age is
  // normalized here instead of silently shifting the birth cohort. Floor (not
  // round) so every invariant that held before still holds: retirementAge
  // stays ≥ age and below retirementEndAge, so a valid saved profile or
  // workspace never falls back to defaults because of the normalization.
  if (Number.isInteger(p.age) && Number.isInteger(p.retirementAge)) return p
  return { ...p, age: Math.floor(p.age), retirementAge: Math.floor(p.retirementAge) }
}

export function validateReturnScenarios(input: unknown): ReturnScenario[] | null {
  if (!Array.isArray(input)) return null
  if (input.length < 1 || input.length > 10) return null
  const seen = new Set<string>()
  for (const item of input) {
    if (!item || typeof item !== 'object') return null
    const s = item as ReturnScenario
    if (!VALID_SCENARIO_IDS.includes(s.id)) return null
    if (seen.has(s.id)) return null
    seen.add(s.id)
    if (typeof s.label !== 'string' || s.label.length === 0) return null
    if (!inRange(s.annualReturn, -0.5, 0.5)) return null
  }
  return input as ReturnScenario[]
}

const VALID_PENSION_BASELINE_TYPES = ['grv', 'versorgungswerk', 'beamtenpension', 'none'] as const
const VALID_RETIREMENT_HEALTH_STATUSES = ['kvdr', 'freiwillig_gkv', 'pkv'] as const

function validateMonteCarlo(input: MonteCarloAssumptions): boolean {
  return (
    typeof input.enabled === 'boolean' &&
    isInt(input.runs) &&
    input.runs >= 100 &&
    input.runs <= 5_000 &&
    inRange(input.annualVolatility, 0, 0.6) &&
    isInt(input.seed) &&
    input.seed >= 1 &&
    input.seed <= 2_147_483_647
  )
}

/**
 * Range of a `statutoryPension.rentenwertGrowthRate` as typed (GRVInputs) and
 * as stored before #495, when the rate was nominal.
 */
export const RENTENWERT_GROWTH_INPUT_MIN = -0.05
export const RENTENWERT_GROWTH_INPUT_MAX = 0.1
const INFLATION_SCHEMA_MIN = -0.1
const INFLATION_SCHEMA_MAX = 0.2
/**
 * Accepted stored range (real growth above inflation). Wider than the input
 * range so a legacy nominal rate keeps its exact real equivalent
 * `(1 + g) / (1 + i) − 1` after the load migration (#495) — clamping it would
 * silently change the saved projection.
 */
export const RENTENWERT_GROWTH_RATE_MIN = (1 + RENTENWERT_GROWTH_INPUT_MIN) / (1 + INFLATION_SCHEMA_MAX) - 1
export const RENTENWERT_GROWTH_RATE_MAX = (1 + RENTENWERT_GROWTH_INPUT_MAX) / (1 + INFLATION_SCHEMA_MIN) - 1

/** Upper bound for a manually entered monthly gross statutory pension (EUR). */
export const MAX_MANUAL_MONTHLY_GROSS = 100_000

function validateStatutoryPension(sp: StatutoryPensionAssumptions): boolean {
  if (sp.pensionBaselineType !== undefined && !VALID_PENSION_BASELINE_TYPES.includes(sp.pensionBaselineType)) return false
  // manualMonthlyGross / basis / claim age are sanitised, not rejected
  // (sanitizeStatutoryPension): one bad pension figure must not discard the plan.
  if (
    sp.manualMonthlyGrossBasis !== undefined &&
    sp.manualMonthlyGrossBasis !== 'regelaltersrente' &&
    sp.manualMonthlyGrossBasis !== 'rentenbeginn'
  ) return false
  if (!inRange(sp.currentEntgeltpunkte, 0, 200)) return false
  if (typeof sp.includeGrvReduction !== 'boolean') return false
  // The input field allows −10 … 20 %; the stored floor is lower so a legacy
  // nominal −10 % keeps its exact equivalent above average wages (#496).
  if (!inRange(sp.annualSalaryGrowthRate ?? 0, -0.15, 0.2)) return false
  if (sp.salaryGrowthBasis !== undefined && sp.salaryGrowthBasis !== 'aboveAverageWage') return false
  if (!inRange(sp.rentenwertGrowthRate ?? 0, RENTENWERT_GROWTH_RATE_MIN, RENTENWERT_GROWTH_RATE_MAX)) return false
  if (sp.rentenwertGrowthBasis !== undefined && sp.rentenwertGrowthBasis !== 'real') return false
  if (!inRange(sp.versorgungswerkMonthlyContribution ?? 0, 0, 10_000)) return false
  if (!inRange(sp.versorgungswerkEmployerMonthly ?? 0, 0, 10_000)) return false
  if (sp.retirementHealthStatus !== undefined && !VALID_RETIREMENT_HEALTH_STATUSES.includes(sp.retirementHealthStatus)) return false
  return true
}

/**
 * Sanitise-not-reject for the additive input-status metadata on a statutory
 * pension block. A malformed `pensionEntryMethod` degrades to `undefined`
 * instead of discarding the user's whole scenario (transfer-event precedent).
 */
/**
 * #494: recover from a manual GRV amount the loader cannot trust — out of
 * range, or a Rentenbeginn-specific statement without a valid stored claiming
 * age (missing, null — mergeDeep drops nulls — or malformed). Every writer
 * records the age with that basis (GRVInputs, resolveLegacyManualStatement),
 * and without it the engine would treat the statement as covering any
 * selected age. The whole manual override is discarded instead of
 * rejecting the saved plan: amount, basis and claim age go, a
 * document / projected-gross entry method goes, and the input status marks
 * the Entgeltpunkte fallback as an estimate, so no surface labels it
 * "lt. Renteninformation" — unless the user explicitly answered the
 * Entgeltpunkte as unknown, which stays so (it blocks the household total).
 * An invalid claim age on a Regelaltersrente amount is irrelevant to the
 * result and is simply dropped.
 */
function sanitizeManualPension(
  sp: StatutoryPensionAssumptions,
  inputStatus: InputStatusMap | undefined,
): { statutoryPension: StatutoryPensionAssumptions; inputStatus: InputStatusMap | undefined } {
  const claimAgeInvalid =
    sp.manualMonthlyGrossClaimAge !== undefined && !inRange(sp.manualMonthlyGrossClaimAge, 0, 120)
  const discard =
    sp.manualMonthlyGross !== null &&
    (!inRange(sp.manualMonthlyGross, 0, MAX_MANUAL_MONTHLY_GROSS) ||
      (sp.manualMonthlyGrossBasis === 'rentenbeginn' &&
        (sp.manualMonthlyGrossClaimAge === undefined || claimAgeInvalid)))
  if (!discard && !claimAgeInvalid) return { statutoryPension: sp, inputStatus }
  const { manualMonthlyGrossBasis, manualMonthlyGrossClaimAge: _c, ...rest } = sp
  void _c
  if (!discard) {
    return {
      statutoryPension: {
        ...rest,
        ...(manualMonthlyGrossBasis !== undefined ? { manualMonthlyGrossBasis } : {}),
      },
      inputStatus,
    }
  }
  const next: StatutoryPensionAssumptions = { ...rest, manualMonthlyGross: null }
  const kind = sp.pensionEntryMethod?.kind
  if (kind === 'document' || kind === 'projected-gross') delete next.pensionEntryMethod
  const status: InputStatusMap = { ...(inputStatus ?? {}) }
  delete status['statutoryPension.manualMonthlyGross']
  if (status['statutoryPension.currentEntgeltpunkte'] !== 'unknown') {
    status['statutoryPension.currentEntgeltpunkte'] = 'assumed'
  }
  return { statutoryPension: next, inputStatus: status }
}

function sanitizeStatutoryPension(
  sp: StatutoryPensionAssumptions,
): StatutoryPensionAssumptions {
  const entryMethod = sanitizePensionEntryMethod(sp.pensionEntryMethod)
  if (entryMethod === undefined && sp.pensionEntryMethod === undefined) return sp
  const next = { ...sp }
  if (entryMethod === undefined) delete next.pensionEntryMethod
  else next.pensionEntryMethod = entryMethod
  return next
}

export function validateAssumptions(input: unknown): ScenarioAssumptions | null {
  if (!input || typeof input !== 'object') return null
  const a = input as ScenarioAssumptions
  if (!inRange(a.inflationRate, -0.1, 0.2)) return null
  if (!isFiniteNumber(a.retirementEndAge) || a.retirementEndAge > 120) return null
  if (validateReturnScenarios(a.returnScenarios) === null) return null
  if (!a.monteCarlo || typeof a.monteCarlo !== 'object' || !validateMonteCarlo(a.monteCarlo)) return null
  for (const product of PRODUCT_REGISTRY) {
    const productAssumptions = a[product.assumptionsKey]
    if (!productAssumptions || typeof productAssumptions !== 'object') return null
    if (!product.validate(productAssumptions)) return null
  }
  if (!a.statutoryPension || typeof a.statutoryPension !== 'object' || !validateStatutoryPension(a.statutoryPension)) return null
  if (!Array.isArray(a.visibleProducts)) return null
  if (a.visibleProducts.length > PRODUCT_IDS.length) return null
  for (const pid of a.visibleProducts) {
    if (!PRODUCT_IDS.includes(pid)) return null
  }
  if (!validateContributionInput(a.contributionInput)) return null
  // Additive metadata: sanitise, never reject (state contract §2.4).
  const manual = sanitizeManualPension(
    a.statutoryPension,
    sanitizeInputStatusMap(a.inputStatus, { restrictToReservedKeys: true }),
  )
  const inputStatus = manual.inputStatus
  const statutoryPension = sanitizeStatutoryPension(manual.statutoryPension)
  const sanitized: ScenarioAssumptions = { ...a, statutoryPension }
  if (inputStatus === undefined) delete sanitized.inputStatus
  else sanitized.inputStatus = inputStatus
  return sanitized
}

/**
 * Validate the optional compare-mode contribution-input mode.
 *
 * Absent is valid and means plain net mode. A pinned Eigenbeitrag is bounded
 * generously here (the exact statutory ceiling depends on eligibility and is
 * re-clamped by `syncMonthlyContributions` on every call); this layer only
 * rejects shapes that would produce NaN downstream.
 */
function validateContributionInput(input: unknown): boolean {
  if (input === undefined) return true
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false
  const c = input as Record<string, unknown>
  if (c.kind === 'net') return true
  if (c.kind === 'avd-own') return inRange(c.monthlyOwn, 0, 100_000)
  return false
}

/**
 * #494: before the manual-amount basis existed, a manual GRV amount at an
 * already reached Rentenbeginn was taken as the Rentenbescheid (no
 * Zugangsfaktor). Persist that reading once, with the claiming age it
 * covers, so a later age edit or sensitivity perturbation converts the
 * statement instead of silently reclassifying it as a Regelaltersrente.
 */
export function resolveLegacyManualStatement<A extends { statutoryPension: StatutoryPensionAssumptions }>(
  profile: PersonalProfile,
  assumptions: A,
): A {
  const sp = assumptions.statutoryPension
  if (
    sp.manualMonthlyGross === null ||
    sp.manualMonthlyGrossBasis !== undefined ||
    (sp.pensionBaselineType ?? 'grv') !== 'grv' ||
    profile.retirementAge > profile.age
  ) return assumptions
  return {
    ...assumptions,
    statutoryPension: {
      ...sp,
      manualMonthlyGrossBasis: 'rentenbeginn',
      manualMonthlyGrossClaimAge: profile.retirementAge,
    },
  }
}

export function validateState(
  profileInput: unknown,
  assumptionsInput: unknown,
): { profile: PersonalProfile; assumptions: ScenarioAssumptions } | null {
  const profile = validateProfile(profileInput)
  if (!profile) return null
  const assumptions = validateAssumptions(assumptionsInput)
  if (!assumptions) return null
  // Cross-object invariant: retirementEndAge > retirementAge.
  if (assumptions.retirementEndAge <= profile.retirementAge) return null
  return { profile, assumptions: resolveLegacyManualStatement(profile, assumptions) }
}

// ---------------------------------------------------------------------------
// V2 workspace validators
// ---------------------------------------------------------------------------

const VALID_INSTANCE_STATUSES = ['active', 'paid_up', 'surrendered', 'offered'] as const
const VALID_EVIDENCE_STATES = ['user_confirmed', 'model_estimate', 'statement'] as const
const VALID_TRANSFER_TYPES = ['certified', 'surrender_reinvest'] as const

/** Exhaustive certified-transfer pairings modelled by contractDecisions. */
const LEGAL_CERTIFIED_PAIRINGS = new Set([
  'riester→riester',
  'riester→altersvorsorgedepot',
  'altersvorsorgedepot→altersvorsorgedepot',
  'basisrente→basisrente',
  'bav→bav',
])

/**
 * Illegal surrender_reinvest source product classes — you cannot "reinvest"
 * an ETF into a certified product without going through that product's
 * contribution path. Issue 15.
 */
const ILLEGAL_SURRENDER_REINVEST_SOURCES = new Set(['etf'])
/** Certified product targets are forbidden as surrender_reinvest destinations. */
const CERTIFIED_TARGET_PRODUCTS = new Set(['bav', 'altersvorsorgedepot', 'riester', 'basisrente'])

/**
 * Extract the product id encoded in an instance id (format: `${productId}-${random8}`).
 * Returns `null` when the id has no known product prefix.
 */
export function productIdFromInstanceId(instanceId: string): ProductId | null {
  for (const productId of PRODUCT_IDS) {
    if (instanceId === productId || instanceId.startsWith(`${productId}-`)) return productId
  }
  return null
}

function validateTransferEventShape(event: unknown): boolean {
  if (!event || typeof event !== 'object') return false
  const e = event as Record<string, unknown>
  if (!VALID_TRANSFER_TYPES.includes(e.type as typeof VALID_TRANSFER_TYPES[number])) return false
  if (!isInt(e.year as unknown) || (e.year as number) < 1900 || (e.year as number) > 2200) return false
  if (typeof e.sourceInstanceId !== 'string' || !e.sourceInstanceId) return false
  if (typeof e.targetInstanceId !== 'string' || !e.targetInstanceId) return false
  if (!isFiniteNumber(e.amountEUR as unknown) || (e.amountEUR as number) < 0) return false

  if (e.type === 'surrender_reinvest') {
    if (!inRange(e.surrenderHaircutPct as unknown, 0, 1)) return false
  }

  return true
}

function isUsableTransferEvent(
  event: NonNullable<InstanceCommon['transferEvents']>[number],
  allInstanceIds: Set<string>,
  bavById: Map<string, WorkspaceAssumptionsV2['bav'][number]>,
): boolean {
  if (!allInstanceIds.has(event.sourceInstanceId)) return false
  if (!allInstanceIds.has(event.targetInstanceId)) return false
  if (event.sourceInstanceId === event.targetInstanceId) return false

  const sourcePid = productIdFromInstanceId(event.sourceInstanceId)
  const targetPid = productIdFromInstanceId(event.targetInstanceId)
  if (!sourcePid || !targetPid) return false

  if (event.type === 'certified') {
    if (!LEGAL_CERTIFIED_PAIRINGS.has(`${sourcePid}→${targetPid}`)) return false
    const sourceBav = bavById.get(event.sourceInstanceId)
    const targetBav = bavById.get(event.targetInstanceId)
    if (
      sourceBav &&
      targetBav &&
      sourceBav.durchfuehrungsweg !== targetBav.durchfuehrungsweg
    ) return false
  }

  if (event.type === 'surrender_reinvest') {
    if (ILLEGAL_SURRENDER_REINVEST_SOURCES.has(sourcePid)) return false
    if (CERTIFIED_TARGET_PRODUCTS.has(targetPid)) return false
  }

  return true
}

/**
 * Validate the InstanceCommon fields shared by all instance types.
 */
function validateInstanceCommon(inst: unknown): inst is InstanceCommon {
  if (!inst || typeof inst !== 'object') return false
  const i = inst as Record<string, unknown>
  if (typeof i.instanceId !== 'string' || !i.instanceId) return false
  if (typeof i.label !== 'string') return false
  if (!VALID_INSTANCE_STATUSES.includes(i.status as typeof VALID_INSTANCE_STATUSES[number])) return false
  if (!isInt(i.contractStartYear as unknown) || (i.contractStartYear as number) < 1900 || (i.contractStartYear as number) > 2200) return false
  if (!i.evidenceMap || typeof i.evidenceMap !== 'object' || Array.isArray(i.evidenceMap)) return false
  // Validate each evidenceMap entry.
  for (const v of Object.values(i.evidenceMap as Record<string, unknown>)) {
    if (!VALID_EVIDENCE_STATES.includes(v as typeof VALID_EVIDENCE_STATES[number])) return false
  }
  // Optional inputStatus — never rejected here; `sanitizeInstances` below
  // drops unusable entries so a bad status byte cannot discard the workspace.
  if (
    i.inputStatus !== undefined &&
    (typeof i.inputStatus !== 'object' || i.inputStatus === null || Array.isArray(i.inputStatus))
  ) return false
  if (i.expectedReturn !== undefined && !inRange(i.expectedReturn, EXPECTED_RETURN_BOUNDS.min, EXPECTED_RETURN_BOUNDS.max)) return false
  for (const key of ['historicalCostBasisEUR', 'historicalVorabpauschaleEUR'] as const) {
    const value = i[key]
    if (value !== undefined && (!isFiniteNumber(value) || value < 0)) return false
  }
  // Optional currentValueEUR
  if (i.currentValueEUR !== undefined && (!isFiniteNumber(i.currentValueEUR as unknown) || (i.currentValueEUR as number) < 0)) return false
  // Optional ownedBy
  if (i.ownedBy !== undefined && i.ownedBy !== 'self' && i.ownedBy !== 'partner') return false
  // Optional anbieter
  if (i.anbieter !== undefined && typeof i.anbieter !== 'string') return false
  // Optional transferEvents
  if (i.transferEvents !== undefined) {
    if (!Array.isArray(i.transferEvents)) return false
    for (const ev of i.transferEvents as unknown[]) {
      if (!validateTransferEventShape(ev)) return false
    }
  }
  return true
}

/**
 * Validate a bAV instance (InstanceCommon + BavAssumptions).
 */
export function validateBavInstance(inst: unknown): boolean {
  if (!validateInstanceCommon(inst)) return false
  // Double-cast via unknown: validateInstanceCommon confirms the shape is InstanceCommon;
  // the validator then checks the additional product-specific fields.
  return validateBav(inst as unknown as Parameters<typeof validateBav>[0])
}

/**
 * Validate an ETF instance (InstanceCommon + EtfAssumptions).
 */
export function validateEtfInstance(inst: unknown): boolean {
  if (!validateInstanceCommon(inst)) return false
  return validateEtf(inst as unknown as Parameters<typeof validateEtf>[0])
}

/**
 * Validate a private insurance instance (InstanceCommon + InsuranceAssumptions).
 */
export function validateInsuranceInstance(inst: unknown): boolean {
  if (!validateInstanceCommon(inst)) return false
  return validateInsurance(inst as unknown as Parameters<typeof validateInsurance>[0])
}

/**
 * Validate a Basisrente instance (InstanceCommon + BasisrenteAssumptions).
 */
export function validateBasisrenteInstance(inst: unknown): boolean {
  if (!validateInstanceCommon(inst)) return false
  return validateBasisrente(inst as unknown as Parameters<typeof validateBasisrente>[0])
}

/**
 * Validate an Altersvorsorgedepot instance (InstanceCommon + AltersvorsorgedepotAssumptions).
 */
export function validateAltersvorsorgedepotInstance(inst: unknown): boolean {
  if (!validateInstanceCommon(inst)) return false
  return validateAltersvorsorgedepot(inst as unknown as Parameters<typeof validateAltersvorsorgedepot>[0])
}

/**
 * Validate a Riester instance (InstanceCommon + RiesterAssumptions).
 */
export function validateRiesterInstance(inst: unknown): boolean {
  if (!validateInstanceCommon(inst)) return false
  return validateRiester(inst as unknown as Parameters<typeof validateRiester>[0])
}

/**
 * Per-product instance validators, keyed by `ProductId`.
 *
 * The persisted-schema gate, exposed as a table so writers (the contract
 * editor, `usePortfolioState`'s instance mutators) can run the *same* check
 * before they persist. Editor bounds that drift wider than these validators
 * used to produce a workspace that failed on the next load; both sides now
 * share this entry point.
 */
export const INSTANCE_VALIDATOR_BY_PRODUCT: Record<ProductId, (inst: unknown) => boolean> = {
  bav: validateBavInstance,
  etf: validateEtfInstance,
  versicherung: validateInsuranceInstance,
  basisrente: validateBasisrenteInstance,
  altersvorsorgedepot: validateAltersvorsorgedepotInstance,
  riester: validateRiesterInstance,
}

/**
 * Instances dropped by the last `validateWorkspaceAssumptions` call, so the
 * warning is emitted once per load rather than once per instance.
 */
function warnDroppedInstances(instanceIds: readonly string[]): void {
  if (instanceIds.length === 0) return
  console.warn(
    `[storage] ${instanceIds.length} ungültige(r) Vertrag/Verträge beim Laden verworfen: ` +
      `${instanceIds.join(', ')}. Die übrigen Angaben bleiben erhalten.`,
  )
}

/**
 * Validate a WorkspaceAssumptionsV2 object.
 * Returns the typed object or null on failure.
 */
export function validateWorkspaceAssumptions(input: unknown): WorkspaceAssumptionsV2 | null {
  if (!input || typeof input !== 'object') return null
  const a = input as WorkspaceAssumptionsV2

  if (!inRange(a.inflationRate, -0.1, 0.2)) return null
  if (!isFiniteNumber(a.retirementEndAge) || a.retirementEndAge > 120) return null
  if (validateReturnScenarios(a.returnScenarios) === null) return null
  if (!a.monteCarlo || typeof a.monteCarlo !== 'object' || !validateMonteCarlo(a.monteCarlo)) return null
  if (!a.statutoryPension || typeof a.statutoryPension !== 'object' || !validateStatutoryPension(a.statutoryPension)) return null

  if (!Array.isArray(a.visibleProducts)) return null
  if (a.visibleProducts.length > PRODUCT_IDS.length) return null
  for (const pid of a.visibleProducts) {
    if (!PRODUCT_IDS.includes(pid)) return null
  }
  if (!validateContributionInput(a.contributionInput)) return null

  // Collect all instance ids across every product array for transfer-event target validation.
  // Duplicate instanceId values across product arrays are rejected — they indicate a corrupt
  // workspace and would cause silent simulation errors (wrong capital injections, etc.).
  const allInstanceIds = new Set<string>()
  const productArrays: unknown[] = [
    ...(Array.isArray(a.bav) ? a.bav : []),
    ...(Array.isArray(a.etf) ? a.etf : []),
    ...(Array.isArray(a.insurance) ? a.insurance : []),
    ...(Array.isArray(a.basisrente) ? a.basisrente : []),
    ...(Array.isArray(a.altersvorsorgedepot) ? a.altersvorsorgedepot : []),
    ...(Array.isArray(a.riester) ? a.riester : []),
  ]
  for (const inst of productArrays) {
    if (inst && typeof inst === 'object') {
      const id = (inst as Record<string, unknown>).instanceId
      if (typeof id === 'string') {
        if (allInstanceIds.has(id)) return null
        allInstanceIds.add(id)
      }
    }
  }

  const hasExpectedProductPrefix = (inst: unknown, expected: ProductId): boolean => {
    if (!inst || typeof inst !== 'object') return false
    const instanceId = (inst as Record<string, unknown>).instanceId
    return typeof instanceId === 'string' && productIdFromInstanceId(instanceId) === expected
  }

  // Validate each product's instance array. The product prefix is part of the
  // persisted identity contract and must agree with the array containing it.
  // A single malformed instance is *dropped*, not fatal. Rejecting the whole
  // workspace here means `loadInitialWorkspace` falls back to defaults and the
  // next mutation overwrites the user's contracts, profile and saved
  // alternatives — a silent, irrecoverable loss. Same sanitise-not-reject
  // posture as the transfer-event filter below.
  const dropped: string[] = []
  const keepValid = <T,>(instances: T[], expected: ProductId): T[] =>
    instances.filter((inst) => {
      if (
        hasExpectedProductPrefix(inst, expected) &&
        INSTANCE_VALIDATOR_BY_PRODUCT[expected](inst)
      ) return true
      const id = (inst as Record<string, unknown> | null)?.instanceId
      dropped.push(typeof id === 'string' && id ? id : `${expected} (ohne Kennung)`)
      return false
    })

  if (!Array.isArray(a.bav)) return null
  if (!Array.isArray(a.etf)) return null
  if (!Array.isArray(a.insurance)) return null
  if (!Array.isArray(a.basisrente)) return null
  if (!Array.isArray(a.altersvorsorgedepot)) return null
  if (!Array.isArray(a.riester)) return null

  const bav = keepValid(a.bav, 'bav')
  const etf = keepValid(a.etf, 'etf')
  const insurance = keepValid(a.insurance, 'versicherung')
  const basisrente = keepValid(a.basisrente, 'basisrente')
  const altersvorsorgedepot = keepValid(a.altersvorsorgedepot, 'altersvorsorgedepot')
  const riester = keepValid(a.riester, 'riester')
  warnDroppedInstances(dropped)

  // Transfer legality is event-scoped. A stale event can arise after a user
  // edits or removes a contract; discard that event rather than rejecting the
  // entire persisted workspace and falling back to an empty default.
  const bavById = new Map(bav.map((inst) => [inst.instanceId, inst]))
  // A transfer event pointing at a dropped instance is itself unusable.
  for (const id of dropped) allInstanceIds.delete(id)
  const sanitizeInstances = <T extends InstanceCommon>(instances: T[]): T[] => {
    return instances.map((instance) => {
      // Additive input-status metadata: drop unusable entries, keep the instance.
      const inputStatus = sanitizeInputStatusMap(instance.inputStatus)
      const statusChanged =
        instance.inputStatus !== undefined &&
        (inputStatus === undefined ||
          Object.keys(inputStatus).length !== Object.keys(instance.inputStatus).length)
      let next = instance
      if (statusChanged) {
        next = { ...instance }
        if (inputStatus === undefined) delete next.inputStatus
        else next.inputStatus = inputStatus
      }
      if (!next.transferEvents) return next
      const transferEvents = next.transferEvents.filter((event) =>
        isUsableTransferEvent(event, allInstanceIds, bavById),
      )
      return transferEvents.length === next.transferEvents.length
        ? next
        : { ...next, transferEvents }
    })
  }

  const manualPension = sanitizeManualPension(
    a.statutoryPension,
    sanitizeInputStatusMap(a.inputStatus, { restrictToReservedKeys: true }),
  )
  const workspaceInputStatus = manualPension.inputStatus
  const sanitizedWorkspaceAssumptions: WorkspaceAssumptionsV2 = {
    ...a,
    statutoryPension: sanitizeStatutoryPension(manualPension.statutoryPension),
    bav: sanitizeInstances(bav),
    etf: sanitizeInstances(etf),
    insurance: sanitizeInstances(insurance),
    basisrente: sanitizeInstances(basisrente),
    altersvorsorgedepot: sanitizeInstances(altersvorsorgedepot),
    riester: sanitizeInstances(riester),
  }
  if (workspaceInputStatus === undefined) delete sanitizedWorkspaceAssumptions.inputStatus
  else sanitizedWorkspaceAssumptions.inputStatus = workspaceInputStatus
  return sanitizedWorkspaceAssumptions
}

/**
 * Validate a Scenario object.
 */
export function validateScenario(input: unknown): Scenario | null {
  if (!input || typeof input !== 'object') return null
  const s = input as Scenario
  if (typeof s.id !== 'string' || !s.id) return null
  if (typeof s.label !== 'string') return null
  if (typeof s.createdAt !== 'string') return null
  if (!['baseline', 'manual', 'recommender'].includes(s.origin)) return null
  const profile = validateProfile(s.profile)
  if (!profile) return null
  const partner = s.partner === undefined ? undefined : validateProfile(s.partner)
  if (partner === null) return null
  if (s.riesterJointAssessment !== undefined && typeof s.riesterJointAssessment !== 'boolean') return null
  const assumptions = validateWorkspaceAssumptions(s.assumptions)
  if (assumptions === null) return null
  // Validate retirementEndAge > retirementAge cross-invariant
  if (assumptions.retirementEndAge <= profile.retirementAge) return null
  return {
    ...s,
    profile,
    ...(partner !== undefined ? { partner } : {}),
    assumptions: resolveLegacyManualStatement(profile, assumptions),
  }
}

/**
 * Validate a WhatIfScenario object — Scenario plus the what-if-specific
 * `derivedFromBaselineId` / `derivedFromBaselineSnapshot` / `frozenAt` fields.
 *
 * The snapshot is a frozen baseline copy; it must itself be a valid Scenario
 * so downstream code (transfer-event backfill, re-base flows) can safely
 * dereference it.
 */
export function validateWhatIfScenario(input: unknown): WhatIfScenario | null {
  if (!input || typeof input !== 'object') return null
  const w = input as WhatIfScenario
  const scenario = validateScenario(w)
  if (scenario === null) return null
  if (typeof w.derivedFromBaselineId !== 'string' || !w.derivedFromBaselineId) return null
  const derivedFromBaselineSnapshot = validateScenario(w.derivedFromBaselineSnapshot)
  if (derivedFromBaselineSnapshot === null) return null
  if (w.frozenAt !== undefined && (typeof w.frozenAt !== 'number' || !Number.isFinite(w.frozenAt))) return null
  return { ...w, ...scenario, derivedFromBaselineSnapshot }
}

/**
 * Validate a v2 Workspace object.
 *
 * Validates the baseline scenario, every entry in `whatIfs`, and each
 * what-if's `derivedFromBaselineSnapshot`. The deep validation is required
 * because downstream code (transfer-event backfill, re-base flows) walks
 * those nested scenarios and would crash on a malformed shape otherwise —
 * see the `parseWorkspaceJson` pipeline order in `storage.ts`, where
 * `validateWorkspace` runs **before** `backfillWorkspaceTransferEvents`.
 *
 * Returns the typed object or null on failure.
 */
export function validateWorkspace(input: unknown): Workspace | null {
  if (!input || typeof input !== 'object') return null
  const w = input as Workspace
  if (w.schemaVersion !== 2) return null
  if (w.mode !== 'compare' && w.mode !== 'combine') return null
  if (!Array.isArray(w.whatIfs)) return null
  if (!Array.isArray(w.pinnedComparisonIds)) return null
  const baseline = validateScenario(w.baseline)
  if (baseline === null) return null
  // Deep-validate every what-if and its baseline snapshot so the backfill
  // and re-base paths can dereference them without defensive null checks.
  const whatIfs: WhatIfScenario[] = []
  for (const wi of w.whatIfs) {
    const validated = validateWhatIfScenario(wi)
    if (validated === null) return null
    whatIfs.push(validated)
  }
  return { ...w, baseline, whatIfs }
}
