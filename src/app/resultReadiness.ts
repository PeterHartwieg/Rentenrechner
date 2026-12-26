/**
 * Result readiness — one pure selector deciding whether a household result may
 * be shown, and what the user must fix first.
 *
 * Phase 1 of the simplification project
 * (`docs/redesign/simplification/notes/state-contract.md` §3). Pure and
 * React-free: `MeinPlanPage`, the alternatives before/after panel, the
 * comparison surface and both export builders consume this selector instead of
 * re-deriving the policy locally.
 *
 * Policy (binding):
 *  1. `error` when the simulation threw or the headline is non-finite. Never
 *     render a plausible zero for an invalid calculation.
 *  2. `incomplete` when any blocking reason exists.
 *  3. `estimated` when nothing blocks but at least one assumption reason exists.
 *  4. `available` otherwise.
 *  5. `pensionBaselineType === 'none'` is an explicit, complete answer — never
 *     a reason.
 *  6. `canShowHouseholdTotal === false` for `incomplete` and `error`; the total
 *     is suppressed, not approximated, in the UI and in exports.
 */

import type { InputStatus } from '../domain/inputStatus'
import type { InstanceCommon, TransferEvent } from '../domain/instances'
import type { Workspace, WorkspaceAssumptionsV2 } from '../domain/workspace'
import type { ProductId } from '../engine/productRegistry'
import { capitalTaxReadinessForInstance } from '../engine/capitalTaxReadiness'
import { riesterHouseholdInputIssues } from '../engine/riesterHousehold'
import { activeRules } from '../rules'
import { PRODUCT_REGISTRY } from '../engine/productRegistry'
import { resolveInputStatus } from '../features/results/provenanceHelpers'
import { formatCurrency } from '../utils/format'
import type { CombineSimulationBundle } from './useCombineSimulation'
import { ROUTES, type Route } from './useRoute'

export type ReadinessStatus = 'available' | 'estimated' | 'incomplete' | 'error'

export type ReadinessCode =
  | 'riester-household-incomplete'
  | 'statutory-pension-unknown'
  | 'statutory-pension-statement-age'
  | 'pension-entry-skipped'
  | 'instance-capital-unknown'
  | 'instance-tax-basis-unknown'
  | 'future-insurance-surrender-unsupported'
  | 'transfer-shortfall'
  | 'instance-contribution-unknown'
  | 'pkv-premium-unknown'
  | 'pkv-retirement-premium-assumed'
  | 'salary-unknown'
  | 'age-unknown'
  | 'retirement-age-unknown'
  | 'simulation-error'
  | 'assumed-fees'
  | 'assumed-payout-mode'
  | 'shared-drawdown-horizon'

export interface ReadinessReason {
  code: ReadinessCode
  severity: 'blocking' | 'assumption'
  /** One German line, ready to render. */
  label: string
  /** Where the user fixes it. */
  target: { route: Route; anchor?: string }
  instanceId?: string
}

export interface ResultReadiness {
  status: ReadinessStatus
  reasons: ReadinessReason[]
  blocking: ReadinessReason[]
  assumptions: ReadinessReason[]
  /** `false` for `incomplete` and `error` — suppress the total, never approximate it. */
  canShowHouseholdTotal: boolean
}

// ---------------------------------------------------------------------------
// Workspace instance walk (shared with planSummary)
// ---------------------------------------------------------------------------

/**
 * A workspace instance seen through the fields the non-product-specific
 * selectors need. Every field is optional because each product carries its own
 * subset; the selectors read them defensively by name.
 */
export type AnyWorkspaceInstance = InstanceCommon &
  Partial<{
    monthlyContribution: number
    monthlyGrossConversion: number
    monthlyGrossContribution: number
    monthlyOwnContribution: number
    oldContractTaxFreeEligible: boolean
    payoutMode: string
    zeitrenteYears: number
    payoutPlanEndAge: number
  }>

export interface WorkspaceInstanceEntry {
  productId: ProductId
  instance: AnyWorkspaceInstance
}

/**
 * Every instance in the workspace, registry-ordered and tagged with its product
 * id. Registry-driven so a newly registered product is picked up automatically.
 */
export function listWorkspaceInstances(
  wsa: WorkspaceAssumptionsV2,
): WorkspaceInstanceEntry[] {
  const out: WorkspaceInstanceEntry[] = []
  for (const entry of PRODUCT_REGISTRY) {
    const raw = (wsa as unknown as Record<string, unknown>)[entry.assumptionsKey]
    if (!Array.isArray(raw)) continue
    for (const instance of raw as AnyWorkspaceInstance[]) {
      out.push({ productId: entry.metadata.id as ProductId, instance })
    }
  }
  return out
}

/** Instances that contribute to the household result (active or beitragsfrei). */
export function isCountedInstance(instance: AnyWorkspaceInstance): boolean {
  return instance.status === 'active' || instance.status === 'paid_up'
}

/** Surrender-and-reinvest transfers out of one contract, wherever they are stored. */
export function surrenderTransfersFrom(wsa: WorkspaceAssumptionsV2, instanceId: string): TransferEvent[] {
  return listWorkspaceInstances(wsa).flatMap(({ instance: owner }) =>
    (owner.transferEvents ?? []).filter((event) => event.type === 'surrender_reinvest' && event.sourceInstanceId === instanceId))
}

/**
 * Whether the household's monthly total needs this contract's tax history. A
 * lifelong insurance annuity is taxed on its Ertragsanteil and does not; only
 * paying out or surrendering its capital does. The contract form uses the same
 * rule, so it never announces a gap the total does not have.
 */
export function householdTotalNeedsCapitalBasis(
  productId: ProductId,
  instance: AnyWorkspaceInstance,
  hasSurrenderTransfer: boolean,
): boolean {
  if (!isCountedInstance(instance) && !hasSurrenderTransfer) return false
  return productId === 'etf' ||
    (productId === 'versicherung' && (hasSurrenderTransfer || instance.payoutMode !== 'leibrente'))
}

/** The field name each product uses for its own monthly contribution. */
export const CONTRIBUTION_FIELD_BY_PRODUCT: Record<ProductId, string> = {
  etf: 'monthlyContribution',
  versicherung: 'monthlyContribution',
  bav: 'monthlyGrossConversion',
  basisrente: 'monthlyGrossContribution',
  altersvorsorgedepot: 'monthlyOwnContribution',
  riester: 'monthlyOwnContribution',
}

/** The field name each product uses for its headline cost input. */
const FEE_FIELD_BY_PRODUCT: Record<ProductId, string> = {
  etf: 'fees',
  versicherung: 'effektivkostenPct',
  bav: 'effektivkostenPct',
  basisrente: 'fees',
  altersvorsorgedepot: 'fees',
  riester: 'fees',
}

function statusOf(instance: AnyWorkspaceInstance, key: string): InputStatus {
  return resolveInputStatus(instance.inputStatus, instance.evidenceMap?.[key], key)
}

/**
 * Whether this instance type carries a payout-mode input at all. ETF does not
 * (its payout is hardcoded Kapitalverzehr), so an absent field must not count
 * as an assumption — a reason has to name something the user could actually
 * enter.
 */
function hasPayoutModeField(instance: AnyWorkspaceInstance): boolean {
  return Object.prototype.hasOwnProperty.call(instance, 'payoutMode')
}

export function instanceLabel(instance: AnyWorkspaceInstance, productId: ProductId): string {
  const label = instance.label?.trim()
  return label && label.length > 0 ? label : productId
}

/**
 * `true` when the statutory pension is still open: "Später ergänzen", a
 * "Weiß ich nicht" deferral, or unknown points / amount. The stored engine
 * figures are then model fallbacks and must not be shown as an estimate
 * (#506 review). Same rule as the `pension-entry-skipped` /
 * `statutory-pension-unknown` blockers below.
 */
export function isStatutoryPensionOpen(
  wsa: Pick<WorkspaceAssumptionsV2, 'statutoryPension' | 'inputStatus'>,
): boolean {
  if ((wsa.statutoryPension.pensionBaselineType ?? 'grv') === 'none') return false
  if (wsa.statutoryPension.pensionEntryMethod?.kind === 'skipped') return true
  const status = (key: string) => resolveInputStatus(wsa.inputStatus, undefined, key)
  return status('statutoryPension.currentEntgeltpunkte') === 'unknown' ||
    status('statutoryPension.manualMonthlyGross') === 'unknown'
}

// ---------------------------------------------------------------------------
// selectResultReadiness
// ---------------------------------------------------------------------------

export function selectResultReadiness(
  workspace: Workspace,
  simulation: CombineSimulationBundle | null,
  simulationError?: unknown,
): ResultReadiness {
  const reasons: ReadinessReason[] = []
  const wsa = workspace.baseline.assumptions
  const profile = workspace.baseline.profile
  for (const label of riesterHouseholdInputIssues(workspace.baseline)) {
    reasons.push({ code: 'riester-household-incomplete', severity: 'blocking', label,
      target: { route: ROUTES.eingabenProdukte } })
  }
  const scenarioStatus = (key: string): InputStatus =>
    resolveInputStatus(wsa.inputStatus, undefined, key)

  // 1. Hard error — a throw, a missing bundle, or a non-finite headline.
  const headlineFinite = simulation
    ? Object.values(simulation.combinedByScenarioId).every((c) =>
        Number.isFinite(c.monthlyNetIncome),
      )
    : false
  if (simulationError !== undefined && simulationError !== null) {
    reasons.push({
      code: 'simulation-error',
      severity: 'blocking',
      label: 'Die Berechnung konnte nicht abgeschlossen werden. Bitte prüfe deine Angaben.',
      target: { route: ROUTES.eingaben },
    })
  } else if (simulation === null || !headlineFinite) {
    reasons.push({
      code: 'simulation-error',
      severity: 'blocking',
      label: 'Es liegt noch kein gültiges Ergebnis vor. Bitte prüfe deine Angaben.',
      target: { route: ROUTES.eingaben },
    })
  }

  // 2. Profile-level blockers.
  // QA-02: a declined age is a blocker. Saving years, the retirement year, the
  // cohort tax tables and the career estimate all depend on it; the engine
  // field only holds a model fallback that must not count as a result.
  if (scenarioStatus('profile.age') === 'unknown') {
    reasons.push({
      code: 'age-unknown',
      severity: 'blocking',
      label: 'Dein Alter ist noch offen.',
      target: { route: ROUTES.eingaben, anchor: 'profile-age' },
    })
  }
  if (scenarioStatus('profile.retirementAge') === 'unknown') {
    reasons.push({
      code: 'retirement-age-unknown',
      severity: 'blocking',
      label: 'Dein geplantes Renteneintrittsalter fehlt.',
      target: { route: ROUTES.eingaben, anchor: 'profile-retirementAge' },
    })
  }
  // An explicitly declined salary is a blocker, not an assumption: it drives
  // future Entgeltpunkte (§70 SGB VI), the payroll/bAV funding pass and the
  // §10 / 4 % Schicht-1 and Riester caps. Both the onboarding wizard (#504)
  // and the edit surface offer "Weiß ich nicht", and the household total must
  // not be presented as complete afterwards.
  if (scenarioStatus('profile.grossSalaryYear') === 'unknown') {
    reasons.push({
      code: 'salary-unknown',
      severity: 'blocking',
      label: 'Dein Einkommen ist noch offen.',
      target: { route: ROUTES.eingaben, anchor: 'profile-grossSalaryYear' },
    })
  }
  if (profile.publicHealthInsurance === false) {
    const pkvUnknown =
      scenarioStatus('profile.pkvMonthlyPremium') === 'unknown' ||
      scenarioStatus('profile.pPVMonthlyPremium') === 'unknown'
    if (scenarioStatus('profile.pkvMonthlyPremium') === 'assumed' ||
        scenarioStatus('profile.pPVMonthlyPremium') === 'assumed') {
      reasons.push({
        code: 'pkv-retirement-premium-assumed',
        severity: 'assumption',
        label: 'PKV und Pflegeversicherung im Ruhestand: mindestens ein Beitrag ist angenommen. Heutige Beiträge werden in heutigen Euro fortgeschrieben, ohne Steigerung über die Inflation.',
        target: { route: ROUTES.eingaben, anchor: 'profile-pkvMonthlyPremium' },
      })
    }
    if (pkvUnknown) {
      reasons.push({
        code: 'pkv-premium-unknown',
        severity: 'blocking',
        label: 'Dein Beitrag zur privaten Krankenversicherung fehlt.',
        target: { route: ROUTES.eingaben, anchor: 'profile-pkvMonthlyPremium' },
      })
    }
  }

  // 3. Statutory pension. 'none' is an explicit, complete answer and never a
  //    reason — neither blocking nor an assumption.
  const pensionBaselineType = wsa.statutoryPension.pensionBaselineType ?? 'grv'
  if (pensionBaselineType !== 'none') {
    if (wsa.statutoryPension.pensionEntryMethod?.kind === 'skipped') {
      reasons.push({
        code: 'pension-entry-skipped',
        severity: 'blocking',
        label: 'Deine gesetzliche Rente ist noch offen.',
        target: { route: ROUTES.eingaben, anchor: 'statutory-pension' },
      })
    } else {
      const epUnknown = scenarioStatus('statutoryPension.currentEntgeltpunkte') === 'unknown'
      const grossUnknown = scenarioStatus('statutoryPension.manualMonthlyGross') === 'unknown'
      if (epUnknown || grossUnknown) {
        reasons.push({
          code: 'statutory-pension-unknown',
          severity: 'blocking',
          label: 'Deine gesetzliche Rente ist noch offen.',
          target: { route: ROUTES.eingaben, anchor: 'statutory-pension' },
        })
      }
    }
  }

  // #494: a Rentenauskunft / Rentenbescheid entered for another claiming age
  // whose included Zugangsfaktor is ambiguous (possible 45-year route) cannot
  // be converted. The engine counts no GRV then — never show that as a total.
  if (simulation?.statutoryPension.grvClaim?.manualStatementNeedsUpdate) {
    reasons.push({
      code: 'statutory-pension-statement-age',
      severity: 'blocking',
      label: 'Dein Rentenbetrag gilt für einen anderen Rentenbeginn. Bitte trage den Betrag für den gewählten Rentenbeginn ein.',
      target: { route: ROUTES.eingabenProdukte },
    })
  }

  // 4. Per-contract blockers + assumptions.
  let anyAssumedFees = false
  let anyAssumedPayoutMode = false
  const drawdownInstanceIds: string[] = []

  for (const { productId, instance } of listWorkspaceInstances(wsa)) {
    const surrenderTransfers = surrenderTransfersFrom(wsa, instance.instanceId)
    const hasSurrenderTransfer = surrenderTransfers.length > 0
    if (!isCountedInstance(instance) && !hasSurrenderTransfer) continue
    const label = instanceLabel(instance, productId)
    // The editor, not the read-only detail page: a blocking reason is a
    // request to fill something in, so the link must land where the user can.
    const target = { route: ROUTES.vertragBearbeiten(instance.instanceId) }

    if (statusOf(instance, 'currentValueEUR') === 'unknown') {
      reasons.push({
        code: 'instance-capital-unknown',
        severity: 'blocking',
        label: `Aktueller Wert von „${label}" ist unbekannt.`,
        target,
        instanceId: instance.instanceId,
      })
    }
    if (productId === 'versicherung' && surrenderTransfers.some((event) => event.year > activeRules.year)) {
      reasons.push({ code: 'future-insurance-surrender-unsupported', severity: 'blocking',
        label: `Die zukünftige Teilkündigung / Übertragung von „${label}“ kann noch nicht verlässlich berechnet werden.`,
        target, instanceId: instance.instanceId })
    }
    const capitalReadiness = capitalTaxReadinessForInstance(productId, instance, profile, activeRules)
    if (householdTotalNeedsCapitalBasis(productId, instance, hasSurrenderTransfer) && capitalReadiness.missingFields.some((key) => key !== 'currentValueEUR')) {
      reasons.push({
        code: 'instance-tax-basis-unknown', severity: 'blocking',
        label: productId === 'etf'
          ? `Für „${label}“ fehlen Einstandswert und Vorabpauschalen.`
          : `Für „${label}“ fehlen die bisher eingezahlten Beiträge.`,
        target, instanceId: instance.instanceId,
      })
    }
    const contributionField = CONTRIBUTION_FIELD_BY_PRODUCT[productId]
    if (instance.status !== 'paid_up' && statusOf(instance, contributionField) === 'unknown') {
      reasons.push({
        code: 'instance-contribution-unknown',
        severity: 'blocking',
        label: `Monatlicher Beitrag von „${label}" ist unbekannt.`,
        target,
        instanceId: instance.instanceId,
      })
    }

    if (statusOf(instance, FEE_FIELD_BY_PRODUCT[productId]) === 'assumed') {
      anyAssumedFees = true
    }
    if (hasPayoutModeField(instance) && statusOf(instance, 'payoutMode') === 'assumed') {
      anyAssumedPayoutMode = true
    }
    if (productId === 'etf' || instance.payoutMode === 'kapitalverzehr') {
      drawdownInstanceIds.push(instance.instanceId)
    }
  }

  // Transfer settlement (audit C1): a transfer moves at most what its source
  // holds in each scenario. Disclose every event that settled below the
  // requested amount; the result itself is computed with the settled amount.
  const shortfallByEvent = new Map<string, { sourceId: string; year: number; requested: number; minSettled: number }>()
  for (const results of Object.values(simulation?.perInstance ?? {})) {
    for (const result of results) {
      for (const s of result.transferSettlements ?? []) {
        if (s.requestedEUR - s.settledEUR < 0.005) continue
        const key = `${s.type}|${s.year}|${s.sourceInstanceId}|${s.targetInstanceId}|${s.requestedEUR}`
        const prior = shortfallByEvent.get(key)
        shortfallByEvent.set(key, {
          sourceId: s.sourceInstanceId,
          year: s.year,
          requested: s.requestedEUR,
          minSettled: Math.min(prior?.minSettled ?? Infinity, s.settledEUR),
        })
      }
    }
  }
  for (const shortfall of shortfallByEvent.values()) {
    const source = listWorkspaceInstances(wsa).find(({ instance }) => instance.instanceId === shortfall.sourceId)
    const label = source ? instanceLabel(source.instance, source.productId) : shortfall.sourceId
    reasons.push({
      code: 'transfer-shortfall',
      severity: 'assumption',
      label: `Übertragung aus „${label}“ (${shortfall.year}): Statt ${formatCurrency(shortfall.requested)} sind in mindestens einem Renditeszenario nur ${formatCurrency(shortfall.minSettled)} vorhanden. Gerechnet wird mit dem vorhandenen Betrag.`,
      target: { route: ROUTES.vertragBearbeiten(shortfall.sourceId) },
      instanceId: shortfall.sourceId,
    })
  }

  if (anyAssumedFees) {
    reasons.push({
      code: 'assumed-fees',
      severity: 'assumption',
      label: 'Für mindestens einen Vertrag rechnen wir mit Modellkosten.',
      target: { route: ROUTES.eingabenProdukte },
    })
  }
  if (anyAssumedPayoutMode) {
    reasons.push({
      code: 'assumed-payout-mode',
      severity: 'assumption',
      label: 'Die Auszahlungsart ist für mindestens einen Vertrag angenommen.',
      target: { route: ROUTES.eingabenProdukte },
    })
  }
  if (drawdownInstanceIds.length > 0) {
    reasons.push({
      code: 'shared-drawdown-horizon',
      severity: 'assumption',
      label: `Entnahmen laufen bis zum gemeinsam angenommenen Alter ${wsa.retirementEndAge}.`,
      target: { route: ROUTES.eingaben, anchor: 'renteneintritt' },
    })
  }

  const blocking = reasons.filter((r) => r.severity === 'blocking')
  const assumptions = reasons.filter((r) => r.severity === 'assumption')
  const hasError = blocking.some((r) => r.code === 'simulation-error')

  const status: ReadinessStatus = hasError
    ? 'error'
    : blocking.length > 0
      ? 'incomplete'
      : assumptions.length > 0
        ? 'estimated'
        : 'available'

  return {
    status,
    reasons,
    blocking,
    assumptions,
    canShowHouseholdTotal: status === 'available' || status === 'estimated',
  }
}

/**
 * German one-liners for a suppressed household total, ready for the export
 * Hinweis section (lead decision §10.3: PDF renders '—' with the Hinweis line,
 * CSV an empty cell with the same line — never a zero and never a placeholder
 * number).
 */
export function householdTotalBlockedLabels(readiness: ResultReadiness): string[] {
  return readiness.canShowHouseholdTotal ? [] : readiness.blocking.map((r) => r.label)
}
