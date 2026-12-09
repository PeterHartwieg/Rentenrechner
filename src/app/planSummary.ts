/**
 * Plan summary — the household headline, its source rows, their payout
 * durations, and one shared "heutige Euro" deflator.
 *
 * Phase 1 of the simplification project
 * (simplification state contract, removed in #510 and kept in git history, §4). Pure and
 * React-free.
 *
 * Two invariants this module exists to protect:
 *
 *  1. **Never re-sum independently taxed product headlines.** The total comes
 *     from `CombinedResult.monthlyNetIncome`; the rows come from
 *     `CombinedResult.byInstance` plus the separate scalar
 *     `statutoryPensionMonthlyNet`. Per-instance `netMonthlyPayout` ignores
 *     progressive §32a EStG aggregation and KV/PV BBG apportionment.
 *  2. **One money basis.** The total, every row and the Wunschrente target use
 *     the same `realDeflator`, so the numbers on screen stay comparable. Both
 *     sides of an alternative comparison must use the *baseline's* deflator.
 *     The statutory pension and the PKV retirement cost are already in today's
 *     euros (today's Rentenwert, today's premiums) and are never deflated;
 *     only contract payouts, which are nominal at retirement, are. Going the
 *     other way, the nominal view inflates the statutory part once.
 *
 * Payout duration is read from the real payout mode of each contract — never a
 * blanket "lebenslang" and never a hardcoded end age. `retirementEndAge` is a
 * shared drawdown assumption, not an annuity's death date.
 */

import type { GermanRules } from '../domain'
import type { InputStatus, PensionEntryMethod } from '../domain/inputStatus'
import type { Workspace } from '../domain/workspace'
import type { CombinedResult } from '../engine/portfolioCombine'
import type { ProductId } from '../engine/productRegistry'
import { getProductMeta } from '../engine/productManifest'
import {
  amountAtRetirementNominal,
  amountInTodaysEuros,
  householdMonthlyAtRetirementNominal,
  householdMonthlyInTodaysEuros,
  realDeflator,
  splitHouseholdMonthly,
  type AmountBasis,
  type HouseholdMonthlySplit,
} from '../engine/moneyBasis'
import { de2026Rules } from '../rules/de2026'
import { resolveInputStatus } from '../features/results/provenanceHelpers'
import {
  CONTRIBUTION_FIELD_BY_PRODUCT,
  isCountedInstance,
  listWorkspaceInstances,
  selectResultReadiness,
  type AnyWorkspaceInstance,
  type ResultReadiness,
} from './resultReadiness'
import type { CombineSimulationBundle } from './useCombineSimulation'
import { ROUTES, type Route } from './useRoute'

// ---------------------------------------------------------------------------
// Duration
// ---------------------------------------------------------------------------

export type DurationDescriptor =
  | { kind: 'lifelong' }
  | { kind: 'fixed-term'; endAge: number; years: number }
  /** Shared drawdown horizon — `sharedWith` lists the OTHER instance ids on it. */
  | { kind: 'drawdown-shared-horizon'; endAge: number; sharedWith: string[] }
  | { kind: 'avd-plan'; endAge: number }

/**
 * Derive the payout duration of one contract from its real payout mode.
 *
 * `sharedWith` is filled in by `selectPlanSummary`, which knows every other
 * drawdown instance; this helper returns an empty list.
 */
export function durationOfInstance(
  productId: ProductId,
  instance: AnyWorkspaceInstance,
  retirementAge: number,
  retirementEndAge: number,
  rules: GermanRules = de2026Rules,
): DurationDescriptor {
  const payoutMode = instance.payoutMode
  switch (productId) {
    case 'basisrente':
      // Capital payout is legally prohibited; the mode is a literal 'leibrente'.
      return { kind: 'lifelong' }
    case 'altersvorsorgedepot': {
      // Only `lifelong_annuity` actually runs for life. `certified_payout_plan`
      // ends at `payoutPlanEndAge`; so does `hybrid_80_annuity` as the engine
      // models it today (the 80 % lifelong sleeve is truncated at
      // `payoutPlanEndAge` — gh#63). The hybrid mode is no longer selectable
      // (`AVD_UI_SELECTABLE_PAYOUT_MODES`), but legacy workspaces may still
      // carry it, and reporting "Lebenslang" for a payout the engine stops at
      // 85 would be the one thing this module exists to prevent.
      if (payoutMode === 'lifelong_annuity') return { kind: 'lifelong' }
      const endAge = Math.max(
        instance.payoutPlanEndAge ?? 0,
        rules.altersvorsorgedepot.payoutPlanMinEndAge,
      )
      return { kind: 'avd-plan', endAge }
    }
    case 'etf':
      return { kind: 'drawdown-shared-horizon', endAge: retirementEndAge, sharedWith: [] }
    case 'riester':
    case 'bav':
    case 'versicherung': {
      if (payoutMode === 'zeitrente') {
        const years = Math.max(0, instance.zeitrenteYears ?? 0)
        return { kind: 'fixed-term', endAge: retirementAge + years, years }
      }
      if (payoutMode === 'kapitalverzehr') {
        return { kind: 'drawdown-shared-horizon', endAge: retirementEndAge, sharedWith: [] }
      }
      return { kind: 'lifelong' }
    }
    default: {
      const _exhaustive: never = productId
      return _exhaustive
    }
  }
}

// ---------------------------------------------------------------------------
// Money basis
// ---------------------------------------------------------------------------

// The deflator and the unit split live in `engine/moneyBasis.ts` so product
// real balances and household totals share one function. Re-exported here for
// the plan-level callers.
export { realDeflator } from '../engine/moneyBasis'

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

export interface PlanSourceRow {
  /** `'statutory'` for the pension baseline, otherwise the instance id. */
  key: string
  instanceId?: string
  productId?: ProductId
  label: string
  /** Net per month in euros of the retirement year. */
  netMonthlyNominal: number
  /** Net per month in today's euros. */
  netMonthlyReal: number
  /**
   * Unit of the engine figure behind this row: `'today'` for the statutory
   * pension (today's Rentenwert), `'retirement-year'` for contracts. Lets a
   * comparison re-base the row onto another deflator. Always set by
   * `selectPlanSummary`; optional only so hand-written literals stay valid
   * (missing = `'retirement-year'`).
   */
  amountBasis?: AmountBasis
  /** Worst input status across the row's inputs. */
  status: InputStatus
  duration: DurationDescriptor
  target?: Route
  /**
   * What the user pays into this contract each month — the instance's own
   * contribution field per `CONTRIBUTION_FIELD_BY_PRODUCT`. `null` when the
   * field is unset or does not apply (statutory row, beitragsfreie Verträge).
   *
   * The next three fields are always populated by `selectPlanSummary`; they are
   * declared optional only so hand-written row literals stay valid.
   */
  contributionMonthly?: number | null
  /** Input status of that contribution field; `null` when there is none. */
  contributionStatus?: InputStatus | null
  /** Product-specific name for the contribution ("Sparrate", "Eigenbeitrag", …). */
  contributionLabel?: string
  /** One plain-German line saying where this row's number comes from. */
  provenanceLabel?: string
  /**
   * Statutory row only (QA-08): the selected Rentenbeginn lies before the
   * earliest legal GRV claiming age (§236 SGB VI). The engine then counts no
   * statutory pension at all (`grvClaim.claimable === false`), because the
   * plan has one start age for every source and cannot start the GRV later.
   * The row is 0, not "lebenslang", and the UI must say so.
   */
  notPayableAtRetirement?: {
    earliestClaimAgeYears: number
    regelaltersgrenzeMonths: number
  }
}

export interface PlanSummary {
  /** Current monthly net saving cost after modeled funding effects; not a sum of gross contributions. */
  monthlyNetSavingCost?: number | null
  pkvRetirementMonthlyCost: number
  /** Household net per month in euros of the retirement year. */
  netMonthlyTotalNominal: number
  /** Household net per month in today's euros. */
  netMonthlyTotalReal: number
  /**
   * The household net split by unit (`CombinedResult.monthlyNetIncome` =
   * `todayMonthly + retirementYearMonthly`). Always set by `selectPlanSummary`.
   */
  householdSplit?: HouseholdMonthlySplit
  /** Multiply a contract's nominal payout by this to get "heutige Euro". */
  deflator: number
  yearsUntilRetirement: number
  rows: PlanSourceRow[]
  gap?: { targetMonthly: number; gapNominal: number; gapReal: number }
  readiness: ResultReadiness
}

const STATUS_RANK: Record<InputStatus, number> = {
  unknown: 0,
  assumed: 1,
  entered: 2,
  document: 3,
}

function worstStatus(statuses: InputStatus[]): InputStatus {
  return statuses.reduce<InputStatus>(
    (worst, s) => (STATUS_RANK[s] < STATUS_RANK[worst] ? s : worst),
    'document',
  )
}

function statusOfInstanceField(instance: AnyWorkspaceInstance, key: string): InputStatus {
  return resolveInputStatus(instance.inputStatus, instance.evidenceMap?.[key], key)
}

/**
 * Product-specific name for the monthly contribution the user steers.
 *
 * Deliberately not the engine field name: "Bruttobeitrag" (bAV, Entgeltumwandlung
 * before tax and SV) and "Eigenbeitrag" (Riester / AVD, the part the saver pays
 * next to the Zulage) mean different money than a plain "Beitrag".
 */
export const CONTRIBUTION_LABEL_BY_PRODUCT: Record<ProductId, string> = {
  etf: 'Sparrate',
  bav: 'Bruttobeitrag',
  versicherung: 'Beitrag',
  basisrente: 'Beitrag',
  riester: 'Eigenbeitrag',
  altersvorsorgedepot: 'Eigenbeitrag',
}

/**
 * Plain-German provenance line for a contract row.
 *
 * Separate from `formatInputStatusForExport` on purpose: exports use the
 * evidence vocabulary ("Bestätigt" / "Schätzwert"), the plan surface speaks to
 * the user in the second person.
 */
function provenanceLabelOfStatus(status: InputStatus): string {
  switch (status) {
    case 'unknown':
      return 'Unbekannt'
    case 'assumed':
      return 'Angenommen'
    case 'document':
      return 'lt. Beleg'
    default:
      return 'Von dir angegeben'
  }
}

/** Provenance line for the statutory row — driven by how the pension was entered. */
function statutoryProvenanceLabel(
  method: PensionEntryMethod | undefined,
  status: InputStatus,
): string {
  switch (method?.kind) {
    case 'career':
      return 'Grob aus Berufsstart geschätzt'
    case 'document':
      return 'lt. Renteninformation'
    case 'years':
      return 'Beitragsjahre angegeben'
    case 'points':
      return 'Entgeltpunkte angegeben'
    case 'projected-gross':
      return 'Prognose angegeben'
    case 'skipped':
      return 'Noch offen'
    default:
      return provenanceLabelOfStatus(status)
  }
}

function statutoryRowLabel(
  baselineType: Workspace['baseline']['assumptions']['statutoryPension']['pensionBaselineType'],
): string {
  switch (baselineType) {
    case 'versorgungswerk':
      return 'Versorgungswerk'
    case 'beamtenpension':
      return 'Beamtenpension'
    case 'none':
      return 'Keine Pflichtrente'
    default:
      return 'Gesetzliche Rente'
  }
}

/**
 * Build the plan summary for one return scenario.
 *
 * `scenarioId` selects the `CombinedResult`; when the id is unknown the summary
 * falls back to an empty result rather than to another scenario, so a stale id
 * can never silently show optimistic numbers.
 */
function monthlySavingCost(workspace: Workspace, bundle: CombineSimulationBundle): number | null {
  const funding = bundle.portfolioFunding
  if (!funding.headroom) return null
  const direct = [...workspace.baseline.assumptions.etf, ...workspace.baseline.assumptions.insurance]
    .filter(instance => instance.status === 'active')
    .reduce((sum, instance) => sum + (instance.monthlyContribution ?? 0), 0)
  const subsidised = [funding.basisrenteByInstanceId, funding.altersvorsorgedepotByInstanceId, funding.riesterByInstanceId]
    .reduce((sum, group) => sum + Object.values(group).reduce((subtotal, value) => subtotal + value.monthlyNetCost, 0), 0)
  const total = direct + funding.headroom.bav.monthlyNetCost + subsidised
  return Number.isFinite(total) ? total : null
}

/** QA-08: the GRV is not claimable at the selected Rentenbeginn (engine `grvClaim`). */
function statutoryNotPayable(
  baselineType: string,
  bundle: CombineSimulationBundle,
): Pick<PlanSourceRow, 'notPayableAtRetirement'> {
  const claim = baselineType === 'grv' ? bundle.statutoryPension?.grvClaim : undefined
  if (!claim || claim.claimable) return {}
  return {
    notPayableAtRetirement: {
      earliestClaimAgeYears: claim.earliestClaimAgeYears,
      regelaltersgrenzeMonths: claim.regelaltersgrenzeMonths,
    },
  }
}

export function selectPlanSummary(
  workspace: Workspace,
  bundle: CombineSimulationBundle,
  scenarioId: string,
  options: { simulationError?: unknown; rules?: GermanRules } = {},
): PlanSummary {
  const rules = options.rules ?? de2026Rules
  const wsa = workspace.baseline.assumptions
  const profile = workspace.baseline.profile
  const combined: CombinedResult | undefined = bundle.combinedByScenarioId[scenarioId]

  const readiness = selectResultReadiness(workspace, bundle, options.simulationError)

  const yearsUntilRetirement = Math.max(0, profile.retirementAge - profile.age)
  const deflator = realDeflator(wsa.inflationRate, yearsUntilRetirement)

  const householdSplit = combined
    ? splitHouseholdMonthly(combined)
    : { todayMonthly: 0, retirementYearMonthly: 0 }
  const netMonthlyTotalNominal = householdMonthlyAtRetirementNominal(householdSplit, deflator)
  const netMonthlyTotalReal = householdMonthlyInTodaysEuros(householdSplit, deflator)
  const scenarioStatus = (key: string): InputStatus =>
    resolveInputStatus(wsa.inputStatus, undefined, key)

  const rows: PlanSourceRow[] = []

  // Statutory pension — a separate scalar, never a `byInstance` row. The engine
  // values it at today's Rentenwert, so it is already in today's euros.
  const baselineType = wsa.statutoryPension.pensionBaselineType ?? 'grv'
  const statutoryToday = combined?.statutoryPensionMonthlyNet ?? 0
  const statutoryStatus: InputStatus =
    baselineType === 'none'
      ? 'entered'
      : wsa.statutoryPension.pensionEntryMethod?.kind === 'skipped'
        ? 'unknown'
        : worstStatus([
            scenarioStatus('statutoryPension.currentEntgeltpunkte'),
            scenarioStatus('statutoryPension.manualMonthlyGross'),
          ])
  rows.push({
    key: 'statutory',
    label: statutoryRowLabel(baselineType),
    netMonthlyNominal: amountAtRetirementNominal(statutoryToday, 'today', deflator),
    netMonthlyReal: amountInTodaysEuros(statutoryToday, 'today', deflator),
    amountBasis: 'today',
    status: statutoryStatus,
    duration: { kind: 'lifelong' },
    target: ROUTES.eingaben,
    contributionMonthly: null,
    contributionStatus: null,
    contributionLabel: '',
    provenanceLabel: statutoryProvenanceLabel(
      wsa.statutoryPension.pensionEntryMethod,
      statutoryStatus,
    ),
    ...statutoryNotPayable(baselineType, bundle),
  })

  // Contract rows — nets exclusively from the aggregate `byInstance` map.
  const counted = listWorkspaceInstances(wsa).filter(({ instance }) =>
    isCountedInstance(instance),
  )
  const durations = counted.map(({ productId, instance }) =>
    durationOfInstance(
      productId,
      instance,
      profile.retirementAge,
      wsa.retirementEndAge,
      rules,
    ),
  )
  const drawdownIds = counted
    .filter((_, i) => durations[i].kind === 'drawdown-shared-horizon')
    .map(({ instance }) => instance.instanceId)

  counted.forEach(({ productId, instance }, i) => {
    let duration = durations[i]
    if (duration.kind === 'drawdown-shared-horizon') {
      duration = {
        ...duration,
        sharedWith: drawdownIds.filter((id) => id !== instance.instanceId),
      }
    }
    const share = combined?.byInstance[instance.instanceId]
    const nominal = share?.monthlyNet ?? 0
    const label = instance.label?.trim().length
      ? instance.label
      : (getProductMeta(productId)?.label ?? productId)
    const contributionField = CONTRIBUTION_FIELD_BY_PRODUCT[productId]
    const statuses: InputStatus[] = [statusOfInstanceField(instance, 'currentValueEUR')]
    // A beitragsfreier Vertrag has no contribution to report or to grade.
    const contributesMonthly = instance.status !== 'paid_up'
    if (contributesMonthly) {
      statuses.push(statusOfInstanceField(instance, contributionField))
    }
    const rawContribution = (instance as unknown as Record<string, unknown>)[
      contributionField
    ]
    const contributionMonthly =
      contributesMonthly && typeof rawContribution === 'number' && Number.isFinite(rawContribution)
        ? rawContribution
        : null
    const rowStatus = worstStatus(statuses)
    rows.push({
      key: instance.instanceId,
      instanceId: instance.instanceId,
      productId,
      label,
      netMonthlyNominal: nominal,
      netMonthlyReal: amountInTodaysEuros(nominal, 'retirement-year', deflator),
      amountBasis: 'retirement-year',
      status: rowStatus,
      duration,
      target: ROUTES.vertragBearbeiten(instance.instanceId),
      contributionMonthly,
      contributionStatus: contributesMonthly
        ? statusOfInstanceField(instance, contributionField)
        : null,
      contributionLabel: CONTRIBUTION_LABEL_BY_PRODUCT[productId],
      provenanceLabel: provenanceLabelOfStatus(rowStatus),
    })
  })

  // Wunschrente gap — only against an explicit user target and only when the
  // total is actually shown. Never derived from a replacement ratio
  // (`RENTENLUCKE_DEFAULT_REPLACEMENT_RATIO` stays confined to the legacy
  // Rentenlücke dashboard).
  //
  // `desiredNetMonthlyPension` is a wish stated in today's money, so the two
  // gaps compare like with like: the real gap against the total in today's
  // euros, and the nominal gap against the target re-inflated to the
  // retirement year.
  const targetMonthly = profile.desiredNetMonthlyPension ?? 0
  const gap =
    targetMonthly > 0 && readiness.canShowHouseholdTotal
      ? {
          targetMonthly,
          gapNominal: targetMonthly / deflator - netMonthlyTotalNominal,
          gapReal: targetMonthly - netMonthlyTotalReal,
        }
      : undefined

  return {
    monthlyNetSavingCost: readiness.canShowHouseholdTotal ? monthlySavingCost(workspace, bundle) : null,
    pkvRetirementMonthlyCost: combined?.pkvRetirementMonthlyCost ?? 0,
    netMonthlyTotalNominal,
    netMonthlyTotalReal,
    householdSplit,
    deflator,
    yearsUntilRetirement,
    rows,
    gap,
    readiness,
  }
}

/**
 * Household net per month in today's euros for one `CombinedResult`.
 *
 * The one conversion every plan-level figure uses (Mein Plan total, the
 * recommender's Wunschrente floor, the target solver, the recommender card):
 * the statutory pension and PKV cost stay as they are, contract payouts are
 * deflated once.
 */
export function householdMonthlyReal(
  combined: Pick<CombinedResult, 'monthlyNetIncome' | 'statutoryPensionMonthlyNet' | 'pkvRetirementMonthlyCost'>,
  deflator: number,
): number {
  return householdMonthlyInTodaysEuros(splitHouseholdMonthly(combined), deflator)
}

/**
 * Re-base a summary onto another deflator (the baseline's, for a comparison).
 *
 * Figures already in today's euros keep their real value; nominal contract
 * payouts keep their nominal value. Summaries without `householdSplit` /
 * `amountBasis` (hand-written fixtures) are treated as all-nominal.
 */
export function rebasePlanSummary(summary: PlanSummary, deflator: number): PlanSummary {
  const split = summary.householdSplit ?? {
    todayMonthly: 0,
    retirementYearMonthly: summary.netMonthlyTotalNominal,
  }
  const netMonthlyTotalNominal = householdMonthlyAtRetirementNominal(split, deflator)
  const netMonthlyTotalReal = householdMonthlyInTodaysEuros(split, deflator)
  return {
    ...summary,
    deflator,
    netMonthlyTotalNominal,
    netMonthlyTotalReal,
    rows: summary.rows.map((row) => {
      const basis = row.amountBasis ?? 'retirement-year'
      const amount = basis === 'today' ? row.netMonthlyReal : row.netMonthlyNominal
      return {
        ...row,
        netMonthlyNominal: amountAtRetirementNominal(amount, basis, deflator),
        netMonthlyReal: amountInTodaysEuros(amount, basis, deflator),
      }
    }),
    gap: summary.gap
      ? {
          targetMonthly: summary.gap.targetMonthly,
          gapNominal: summary.gap.targetMonthly / deflator - netMonthlyTotalNominal,
          gapReal: summary.gap.targetMonthly - netMonthlyTotalReal,
        }
      : undefined,
  }
}

/** The plan's deflator: baseline inflation over the years until retirement. */
export function planDeflator(workspace: Workspace): number {
  const profile = workspace.baseline.profile
  return realDeflator(workspace.baseline.assumptions.inflationRate, profile.retirementAge - profile.age)
}
