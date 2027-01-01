/**
 * Contract draft state — the per-contract editor's model.
 *
 * Pure, React-free. Package 2B-mechanical of the simplification project
 * (`docs/redesign/simplification/notes/state-contract.md` §2, §11, §12;
 * `ui-journey-map.md` §2 "Wizard und InstanceCard" / "/eingaben/produkte").
 *
 * Sibling of `onboardingDraft.ts`, which owns the profile and statutory-pension
 * steps. The `Field<T>` vocabulary is shared verbatim — imported from there, not
 * re-invented — so "weiß ich nicht" behaves identically on both surfaces:
 *
 *   - `entered`  — the user typed it. Numeric **0 is a valid entered value**.
 *   - `document` — read off a policy statement / Standmitteilung.
 *   - `assumed`  — a model default the user has never reviewed. Also the legacy
 *                  fallback for instances saved before this metadata existed.
 *   - `unknown`  — the user explicitly declined. The *engine* field keeps the
 *                  existing value (or the registry default) and is never
 *                  overwritten with 0.
 *
 * A fourth, draft-only state exists: `'empty'`. A brand-new contract starts with
 * its two core fields (current value and monthly contribution) unanswered — not
 * `assumed`, because nothing was assumed, and not `unknown`, because the user
 * has not declined. `validateDraft` rejects an empty core field until the user
 * either types a number or ticks "Weiß ich nicht". Empty is tracked in
 * `ContractDraft.pending` rather than inside `Field<T>`, so every `Field` helper
 * from `onboardingDraft.ts` keeps working unchanged.
 *
 * Every editable field is declared once in `CONTRACT_FIELD_SPECS`. The spec
 * drives the adapters (`draftFromInstance` / `draftToInstancePatch`), the
 * validation bounds, and `fieldSpecs()` — the list the UI renders from. Adding a
 * per-contract field is one table entry, not four parallel edits.
 *
 * **Only fields that exist on the domain instance types appear here.** Nothing
 * reaches into compare-mode singleton state (lead decision "Controls that are
 * not wired today").
 */

import { getCurrentYear } from '../../rules/currentYear'
import { CHILD_ALLOWANCE_CLAIM_HINT } from '../../content/terms'
import type { EvidenceState } from '../../domain/instances'
import type { InputStatus, InputStatusMap } from '../../domain/inputStatus'
import type { Workspace } from '../../domain/workspace'
import { resolveInputStatus, inputStatusToEvidenceState } from '../results/provenanceHelpers'
import { CONTRIBUTION_FIELD_BY_PRODUCT } from '../../app/resultReadiness'
import { defaultInstanceLabel, newInstanceId } from '../../app/workspaceIdentity'
import {
  INVENTORY_PRODUCT_REGISTRY,
  type MultiInstanceProductId,
} from './inventoryProductRegistry'
import {
  assumed,
  fieldFromStatus,
  isUnknown,
  setUnknown,
  setValue,
  unknownField,
  type Field,
  type FieldStatus,
} from './onboardingDraft'
import { DFW_OPTIONS, PAYOUT_OPTIONS_FULL, PAYOUT_OPTIONS_NO_KAPITAL } from './fieldHelpers'
import { legalConstants } from '../../rules/legalConstants'
import { activeRules } from '../../rules'
import { formatNumber } from '../../utils/format'
import { AVD_UI_SELECTABLE_PAYOUT_MODES } from '../../engine/products/altersvorsorgedepot.validation'
import type { AltersvorsorgedepotPayoutMode } from '../../domain'
import {
  ACQUISITION_COST_SPREAD_YEARS_BOUNDS,
  AGE_AT_CONTRACT_START_BOUNDS,
  CONTRACT_START_YEAR_BOUNDS,
  CONTRACTUAL_MATCH_PERCENT_BOUNDS,
  CONTRIBUTION_GROWTH_BOUNDS,
  ELIGIBLE_CHILDREN_BOUNDS,
  EXPECTED_RETURN_BOUNDS,
  PAYOUT_PLAN_END_AGE_BOUNDS,
  RENTENFAKTOR_BOUNDS,
  SURRENDER_HAIRCUT_BOUNDS,
  ZEITRENTE_YEARS_BOUNDS,
  type NumericBound,
} from '../../domain/validation/bounds'
import { INSTANCE_VALIDATOR_BY_PRODUCT } from '../../utils/scenarioSchema'

// ---------------------------------------------------------------------------
// Field specs
// ---------------------------------------------------------------------------

/** Every value a contract field can hold. Instances store no arrays or objects at leaf level. */
export type ContractFieldValue = number | string | boolean

/** How the UI should render a field. */
export type ContractFieldKind = 'number' | 'boolean' | 'text' | 'select'

/**
 * Unit of a numeric field, in the *engine's* representation.
 *
 * `ratio` fields are decimals (0.012 = 1.2 % p.a.). Percent formatting is a
 * display concern — see the UI rounding boundary in `CLAUDE.md`; nothing here
 * multiplies by 100.
 */
export type ContractFieldUnit =
  | 'EUR'
  | 'EUR/Monat'
  | 'ratio'
  | 'year'
  | 'age'
  | 'years'
  | 'count'
  | 'none'

/**
 * Where a field belongs in the progressively-disclosed editor.
 *
 * `minimum` = the short first screen; `details` = the local disclosure;
 * `fees` = the full fee matrix (its own disclosure).
 */
export type ContractFieldSection = 'minimum' | 'details' | 'fees'

/**
 * What "Weiß ich nicht" means for this field.
 *
 *  - `explicit-unknown` — the normal case. Status becomes `'unknown'`, the
 *    engine value is left alone, the evidence key is deleted, and readiness can
 *    block the household total.
 *  - `assumed-default`  — the field has a defensible model default and no
 *    plausible "no answer" rendering (bAV Durchführungsweg, lead decision
 *    "bAV subsidy on the minimum screen"). Ticking unknown writes the registry
 *    default with status `'assumed'`, so the user sees a real, labelled
 *    assumption instead of a hole.
 *  - `none` — the field cannot be unknown (name, status, payout mode).
 */
export type ContractUnknownMode = 'explicit-unknown' | 'assumed-default' | 'none'

export interface ContractFieldSpec {
  /** Draft key. Identical to the `inputStatus` / `evidenceMap` key. */
  readonly id: string
  /** Dot path on the domain instance (`fees.wrapperAssetFee`, `eligibility.directlyEligible`). */
  readonly path: string
  /** Stable, language-neutral key for copy catalogs. */
  readonly labelKey: string
  /** German label. */
  readonly label: string
  readonly hint?: string
  readonly kind: ContractFieldKind
  readonly unit: ContractFieldUnit
  readonly section: ContractFieldSection
  readonly min?: number
  readonly max?: number
  /**
   * `true` when the persisted validator uses `intInRange`. `step: 1` is only a
   * browser hint — the editor form renders `noValidate` and writes `Number(raw)`
   * on every keystroke, so integrality has to be enforced in `validateDraft`.
   */
  readonly integer?: boolean
  readonly step?: number
  readonly options?: readonly { readonly value: string; readonly label: string }[]
  /** `true` when the UI must offer a "Weiß ich nicht" control. */
  readonly supportsUnknown: boolean
  /** Clearing this optional field removes its stored override. */
  readonly clearOnUnknown?: boolean
  readonly unknownWhenAbsent?: boolean
  readonly unknownMode: ContractUnknownMode
  /**
   * A core field: the contract is not answerable without it. An `empty` core
   * field fails validation; the user must type a value (0 included) or decline.
   */
  readonly core?: boolean
  readonly defaultValue?: ContractFieldValue
  /** Additional instance paths that mirror this value (Riester `existingCapital`). */
  readonly mirrorPaths?: readonly string[]
  /** Conditional visibility, evaluated against the live draft. */
  readonly visibleWhen?: (draft: ContractDraft) => boolean
}

const STATUS_OPTIONS = [
  { value: 'active', label: 'Läuft, ich zahle ein' },
  { value: 'paid_up', label: 'Beitragsfrei' },
  { value: 'surrendered', label: 'Gekündigt / übertragen' },
  { value: 'offered', label: 'Angebot, noch nicht abgeschlossen' },
] as const

const AVD_SUBTYPE_OPTIONS = [
  { value: 'standarddepot', label: 'Standarddepot' },
  { value: 'depot_no_guarantee', label: 'Depot ohne Garantie' },
  { value: 'guarantee_80', label: '80 % Beitragsgarantie' },
  { value: 'guarantee_100', label: '100 % Beitragsgarantie' },
] as const

const AVD_PAYOUT_LABELS: Record<AltersvorsorgedepotPayoutMode, string> = {
  lifelong_annuity: 'Lebenslange Rente',
  certified_payout_plan: 'Auszahlplan (zertifiziert)',
  hybrid_80_annuity: '80 % Rente + 20 % variabel',
}

/**
 * Only the modes the engine models end-to-end. `hybrid_80_annuity` is gated
 * (gh#63: the 80 % lifelong sleeve is truncated at `payoutEndAge` by every
 * chart consumer until `BaseProductResult` carries
 * `lifelongMonthlyPayoutAfterEnd`). The list is *derived* from
 * `AVD_UI_SELECTABLE_PAYOUT_MODES` rather than retyped, so lifting the gate is
 * one edit in the validation module.
 */
const AVD_PAYOUT_OPTIONS = AVD_UI_SELECTABLE_PAYOUT_MODES.map((value) => ({
  value: value as string,
  label: AVD_PAYOUT_LABELS[value],
}))

const BASISRENTE_PAYOUT_OPTIONS = [
  { value: 'leibrente', label: 'Lebenslange Rente (gesetzlich vorgeschrieben)' },
] as const

/** Reads a select field's current value for `visibleWhen` predicates. */
function selected(draft: ContractDraft, id: string): string | null {
  const value = draftFieldValue(draft, id)
  return typeof value === 'string' ? value : null
}

function numberOf(draft: ContractDraft, id: string): number | null {
  const value = draftFieldValue(draft, id)
  return typeof value === 'number' ? value : null
}

// --- reusable spec fragments ----------------------------------------------

const labelSpec: ContractFieldSpec = {
  id: 'label',
  path: 'label',
  labelKey: 'contract.label',
  label: 'Eigener Name',
  kind: 'text',
  unit: 'none',
  section: 'details',
  supportsUnknown: false,
  unknownMode: 'none',
}

const anbieterSpec: ContractFieldSpec = {
  id: 'anbieter',
  path: 'anbieter',
  labelKey: 'contract.anbieter',
  label: 'Anbieter',
  kind: 'text',
  unit: 'none',
  section: 'details',
  supportsUnknown: false,
  unknownMode: 'none',
}

const statusSpec: ContractFieldSpec = {
  id: 'status',
  path: 'status',
  labelKey: 'contract.status',
  label: 'Status',
  kind: 'select',
  unit: 'none',
  section: 'details',
  options: STATUS_OPTIONS,
  supportsUnknown: false,
  unknownMode: 'none',
}

function historicalTaxSpec(
  id: string, label: string, hint: string,
): ContractFieldSpec {
  return {
    id, path: id, labelKey: `contract.${id}`, label, hint,
    kind: 'number', unit: 'EUR', section: 'details', min: 0,
    step: 100, supportsUnknown: true, unknownMode: 'explicit-unknown',
    unknownWhenAbsent: true,
    visibleWhen: (draft) => Number(draftFieldValue(draft, 'currentValueEUR')) > 0,
  }
}
// Capital from a contract with a balance has no net value without its tax
// history. The form keeps these behind "Für die Steuer" and says so next to the
// balance, so typing a value does not unfold more questions (#553).
const insuranceBasisSpec = historicalTaxSpec('historicalCostBasisEUR',
  'Bisher eingezahlte Beiträge',
  'Alle Beiträge zusammen, nicht der heutige Wert.')
const etfBasisSpec = historicalTaxSpec('historicalCostBasisEUR',
  'Einstandswert deiner Anteile',
  'Was du dafür bezahlt hast. Steht meist im Depot.')
const etfVorabSpec = historicalTaxSpec('historicalVorabpauschaleEUR',
  'Bisherige Vorabpauschalen',
  'Summe vor Teilfreistellung, nicht die gezahlte Steuer. 0, wenn keine angesetzt wurden.')

function currentValueSpec(mirrorPaths?: readonly string[]): ContractFieldSpec {
  return {
    id: 'currentValueEUR',
    path: 'currentValueEUR',
    labelKey: 'contract.currentValue',
    label: 'Aktueller Vertragswert',
    kind: 'number',
    unit: 'EUR',
    section: 'minimum',
    min: 0,
    max: 10_000_000,
    step: 100,
    supportsUnknown: true,
    unknownMode: 'explicit-unknown',
    core: true,
    mirrorPaths,
  }
}

function contractStartYearSpec(section: ContractFieldSection): ContractFieldSpec {
  return {
    id: 'contractStartYear',
    path: 'contractStartYear',
    labelKey: 'contract.startYear',
    label: 'Vertragsbeginn (Jahr)',
    kind: 'number',
    unit: 'year',
    section,
    min: 1950,
    max: CONTRACT_START_YEAR_BOUNDS.max,
    integer: true,
    step: 1,
    supportsUnknown: true,
    unknownMode: 'explicit-unknown',
  }
}

function contributionSpec(
  id: string,
  label: string,
  labelKey: string,
): ContractFieldSpec {
  return {
    id,
    path: id,
    labelKey,
    label,
    kind: 'number',
    unit: 'EUR/Monat',
    section: 'minimum',
    min: 0,
    max: 100_000,
    step: 10,
    supportsUnknown: true,
    unknownMode: 'explicit-unknown',
    core: true,
  }
}

/**
 * The seven `FeeModel` fields, exactly as the engine stores them. The single
 * "Jahreskosten" slider of the mockup is deliberately **not** a replacement for
 * these (journey map: "kein Ersatz durch einen universellen Jahreskostensatz").
 */
const FEE_SPECS: readonly ContractFieldSpec[] = [
  {
    id: 'fees.wrapperAssetFee',
    path: 'fees.wrapperAssetFee',
    labelKey: 'contract.fees.wrapper',
    label: 'Vertragskosten pro Jahr',
    kind: 'number',
    unit: 'ratio',
    section: 'fees',
    min: 0,
    max: 0.1,
    step: 0.001,
    supportsUnknown: false,
    unknownMode: 'none',
  },
  {
    id: 'fees.fundAssetFee',
    path: 'fees.fundAssetFee',
    labelKey: 'contract.fees.fund',
    label: 'Fondskosten pro Jahr (TER)',
    kind: 'number',
    unit: 'ratio',
    section: 'fees',
    min: 0,
    max: 0.1,
    step: 0.001,
    supportsUnknown: false,
    unknownMode: 'none',
  },
  {
    id: 'fees.contributionFee',
    path: 'fees.contributionFee',
    labelKey: 'contract.fees.contribution',
    label: 'Kosten je Beitrag',
    kind: 'number',
    unit: 'ratio',
    section: 'fees',
    min: 0,
    max: 0.5,
    step: 0.001,
    supportsUnknown: false,
    unknownMode: 'none',
  },
  {
    id: 'fees.fixedMonthlyFee',
    path: 'fees.fixedMonthlyFee',
    labelKey: 'contract.fees.fixedMonthly',
    label: 'Feste Kosten',
    kind: 'number',
    unit: 'EUR/Monat',
    section: 'fees',
    min: 0,
    max: 1000,
    step: 1,
    supportsUnknown: false,
    unknownMode: 'none',
  },
  {
    id: 'fees.acquisitionCostPct',
    path: 'fees.acquisitionCostPct',
    labelKey: 'contract.fees.acquisition',
    label: 'Abschlusskosten',
    kind: 'number',
    unit: 'ratio',
    section: 'fees',
    min: 0,
    max: 0.2,
    step: 0.001,
    supportsUnknown: false,
    unknownMode: 'none',
  },
  {
    id: 'fees.acquisitionCostSpreadYears',
    path: 'fees.acquisitionCostSpreadYears',
    labelKey: 'contract.fees.acquisitionSpread',
    label: 'Abschlusskosten verteilt auf',
    kind: 'number',
    unit: 'years',
    section: 'fees',
    min: ACQUISITION_COST_SPREAD_YEARS_BOUNDS.min,
    max: 10,
    integer: true,
    step: 1,
    supportsUnknown: false,
    unknownMode: 'none',
  },
  {
    id: 'fees.pensionPayoutFeePct',
    path: 'fees.pensionPayoutFeePct',
    labelKey: 'contract.fees.payout',
    label: 'Kosten der Auszahlung',
    kind: 'number',
    unit: 'ratio',
    section: 'fees',
    min: 0,
    max: 0.2,
    step: 0.001,
    supportsUnknown: false,
    unknownMode: 'none',
  },
]

function rentenfaktorSpec(visibleWhen?: (draft: ContractDraft) => boolean): ContractFieldSpec {
  return {
    id: 'rentenfaktor',
    path: 'rentenfaktor',
    labelKey: 'contract.rentenfaktor',
    label: 'Garantierter Rentenfaktor',
    kind: 'number',
    unit: 'none',
    section: 'details',
    min: RENTENFAKTOR_BOUNDS.min,
    max: RENTENFAKTOR_BOUNDS.max,
    step: 0.1,
    supportsUnknown: true,
    unknownMode: 'explicit-unknown',
    visibleWhen,
  }
}

function zeitrenteYearsSpec(visibleWhen: (draft: ContractDraft) => boolean): ContractFieldSpec {
  return {
    id: 'zeitrenteYears',
    path: 'zeitrenteYears',
    labelKey: 'contract.zeitrenteYears',
    label: 'Rente läuft',
    kind: 'number',
    unit: 'years',
    section: 'details',
    min: ZEITRENTE_YEARS_BOUNDS.min,
    max: ZEITRENTE_YEARS_BOUNDS.max,
    integer: true,
    step: 1,
    supportsUnknown: false,
    unknownMode: 'none',
    visibleWhen,
  }
}

const expectedReturnSpec: ContractFieldSpec = {
  id: 'expectedReturn',
  path: 'expectedReturn',
  labelKey: 'contract.expectedReturn',
  label: 'Eigene Marktrendite vor Kosten',
  hint: 'Leer lassen für die Rendite aus dem Szenario. Kosten ziehen wir selbst ab.',
  kind: 'number',
  unit: 'ratio',
  section: 'details',
  min: EXPECTED_RETURN_BOUNDS.min,
  max: EXPECTED_RETURN_BOUNDS.max,
  step: 0.001,
  supportsUnknown: false,
  unknownMode: 'explicit-unknown',
  clearOnUnknown: true,
}

const contributionGrowthSpec: ContractFieldSpec = {
  id: 'annualContributionGrowthRate',
  path: 'annualContributionGrowthRate',
  labelKey: 'contract.contributionGrowth',
  label: 'Beitrag steigt pro Jahr',
  kind: 'number',
  unit: 'ratio',
  section: 'details',
  min: CONTRIBUTION_GROWTH_BOUNDS.min,
  max: CONTRIBUTION_GROWTH_BOUNDS.max,
  step: 0.005,
  supportsUnknown: false,
  unknownMode: 'none',
}

function eligibilitySpecs(withChildren: boolean): readonly ContractFieldSpec[] {
  const specs: ContractFieldSpec[] = [
    {
      id: 'eligibility.directlyEligible',
      path: 'eligibility.directlyEligible',
      labelKey: 'contract.eligibility.direct',
      label: 'Ich bin selbst förderberechtigt',
      kind: 'boolean',
      unit: 'none',
      section: 'minimum',
      supportsUnknown: false,
      unknownMode: 'none',
    },
    {
      id: 'eligibility.indirectSpouseEligible',
      path: 'eligibility.indirectSpouseEligible',
      labelKey: 'contract.eligibility.indirect',
      label: 'Förderung nur über meinen Ehepartner',
      kind: 'boolean',
      unit: 'none',
      section: 'details',
      supportsUnknown: false,
      unknownMode: 'none',
    },
    {
      id: 'eligibility.ageAtContractStart',
      path: 'eligibility.ageAtContractStart',
      labelKey: 'contract.eligibility.ageAtStart',
      label: 'Alter im ersten Beitragsjahr',
      kind: 'number',
      unit: 'age',
      section: 'details',
      min: Math.max(14, AGE_AT_CONTRACT_START_BOUNDS.min),
      max: Math.min(80, AGE_AT_CONTRACT_START_BOUNDS.max),
      integer: true,
      step: 1,
      supportsUnknown: false,
      unknownMode: 'none',
    },
    {
      id: 'eligibility.careerStarterBonusUsed',
      path: 'eligibility.careerStarterBonusUsed',
      labelKey: 'contract.eligibility.careerStarter',
      label: 'Berufseinsteigerbonus schon erhalten',
      kind: 'boolean',
      unit: 'none',
      section: 'details',
      supportsUnknown: false,
      unknownMode: 'none',
    },
  ]
  specs.push({
    id: 'eligibility.claimsChildAllowance',
    path: 'eligibility.claimsChildAllowance',
    labelKey: 'contract.eligibility.claimsChildAllowance',
    label: 'Kinderzulage in diesem Vertrag',
    hint: CHILD_ALLOWANCE_CLAIM_HINT,
    kind: 'boolean',
    unit: 'none',
    section: 'details',
    supportsUnknown: false,
    unknownMode: 'none',
    defaultValue: true,
    visibleWhen: (draft) => draft.hasChildren,
  })
  if (withChildren) {
    specs.splice(1, 0, {
      id: 'eligibility.eligibleChildren',
      path: 'eligibility.eligibleChildren',
      labelKey: 'contract.eligibility.children',
      label: 'Kinder mit Kindergeldanspruch',
      kind: 'number',
      unit: 'count',
      section: 'details',
      min: ELIGIBLE_CHILDREN_BOUNDS.min,
      max: Math.min(12, ELIGIBLE_CHILDREN_BOUNDS.max),
      integer: true,
      step: 1,
      supportsUnknown: false,
      unknownMode: 'none',
    })
  }
  return specs
}

/**
 * The persisted-validator bound each editor field inherits, keyed by spec id.
 *
 * The specs above read their `min` / `max` / `integer` from these constants;
 * this table exists so `contractDraft.bounds.test.ts` can walk every entry and
 * assert the spec never widens the bound it derives from. A field absent here
 * is bounded only by the editor (the validator accepts anything finite for it).
 */
export const SHARED_FIELD_BOUNDS: Readonly<Record<string, NumericBound>> = {
  expectedReturn: EXPECTED_RETURN_BOUNDS,
  contractStartYear: CONTRACT_START_YEAR_BOUNDS,
  rentenfaktor: RENTENFAKTOR_BOUNDS,
  zeitrenteYears: ZEITRENTE_YEARS_BOUNDS,
  annualContributionGrowthRate: CONTRIBUTION_GROWTH_BOUNDS,
  contractualMatchPercent: CONTRACTUAL_MATCH_PERCENT_BOUNDS,
  surrenderHaircutPct: SURRENDER_HAIRCUT_BOUNDS,
  payoutPlanEndAge: PAYOUT_PLAN_END_AGE_BOUNDS,
  'eligibility.ageAtContractStart': AGE_AT_CONTRACT_START_BOUNDS,
  'eligibility.eligibleChildren': ELIGIBLE_CHILDREN_BOUNDS,
  'fees.acquisitionCostSpreadYears': ACQUISITION_COST_SPREAD_YEARS_BOUNDS,
}

// --- per-product tables ----------------------------------------------------

const BAV_SPECS: readonly ContractFieldSpec[] = [
  labelSpec,
  anbieterSpec,
  statusSpec,
  contributionSpec(
    'monthlyGrossConversion',
    'Monatliche Entgeltumwandlung (brutto)',
    'contract.bav.grossConversion',
  ),
  currentValueSpec(),
  contractStartYearSpec('details'),
  {
    id: 'durchfuehrungsweg',
    path: 'durchfuehrungsweg',
    labelKey: 'contract.bav.durchfuehrungsweg',
    label: 'Art der betrieblichen Vorsorge',
    kind: 'select',
    unit: 'none',
    section: 'details',
    options: DFW_OPTIONS,
    // "Weiß ich nicht" stores the model default as `assumed` (lead decision).
    supportsUnknown: true,
    unknownMode: 'assumed-default',
  },
  {
    id: 'statutoryMinimumSubsidyEnabled',
    path: 'statutoryMinimumSubsidyEnabled',
    labelKey: 'contract.bav.statutorySubsidy',
    label: 'Arbeitgeber zahlt 15 % gesetzlichen Zuschuss',
    kind: 'boolean',
    unit: 'none',
    section: 'minimum',
    supportsUnknown: false,
    unknownMode: 'none',
  },
  {
    id: 'contractualFixedMonthly',
    path: 'contractualFixedMonthly',
    labelKey: 'contract.bav.employerFixed',
    label: 'Fester Arbeitgeberbeitrag',
    hint: 'Zusätzlich zum Zuschuss. 0, wenn es keinen gibt.',
    kind: 'number',
    unit: 'EUR/Monat',
    section: 'details',
    min: 0,
    max: 10_000,
    step: 10,
    supportsUnknown: true,
    unknownMode: 'explicit-unknown',
  },
  {
    id: 'contractualMatchPercent',
    path: 'contractualMatchPercent',
    labelKey: 'contract.bav.employerMatch',
    label: 'Arbeitgeberzuschuss auf deinen Beitrag',
    kind: 'number',
    unit: 'ratio',
    section: 'details',
    min: CONTRACTUAL_MATCH_PERCENT_BOUNDS.min,
    max: CONTRACTUAL_MATCH_PERCENT_BOUNDS.max,
    step: 0.01,
    supportsUnknown: true,
    unknownMode: 'explicit-unknown',
  },
  {
    id: 'pre2005EligibleTaxFree',
    path: 'pre2005EligibleTaxFree',
    labelKey: 'contract.bav.pre2005',
    label: 'Altvertrag erfüllt die Steuerfreiheits-Bedingungen (§52 Abs. 28 EStG a.F.)',
    kind: 'boolean',
    unit: 'none',
    section: 'details',
    supportsUnknown: false,
    unknownMode: 'none',
    visibleWhen: (d) => selected(d, 'durchfuehrungsweg') === 'direktversicherung_40b_alt',
  },
  {
    id: 'payoutMode',
    path: 'payoutMode',
    labelKey: 'contract.payoutMode',
    label: 'Auszahlungsform',
    kind: 'select',
    unit: 'none',
    section: 'details',
    options: PAYOUT_OPTIONS_FULL,
    supportsUnknown: false,
    unknownMode: 'none',
  },
  rentenfaktorSpec((d) => selected(d, 'payoutMode') === 'leibrente'),
  zeitrenteYearsSpec((d) => selected(d, 'payoutMode') === 'zeitrente'),
  contributionGrowthSpec,
  expectedReturnSpec,
  ...FEE_SPECS,
]

const VERSICHERUNG_SPECS: readonly ContractFieldSpec[] = [
  labelSpec,
  anbieterSpec,
  statusSpec,
  contributionSpec('monthlyContribution', 'Monatlicher Beitrag', 'contract.pav.contribution'),
  currentValueSpec(),
  contractStartYearSpec('minimum'),
  {
    id: 'oldContractTaxFreeEligible',
    path: 'oldContractTaxFreeEligible',
    labelKey: 'contract.pav.oldContract',
    label: 'Altvertrag (vor 2005) erfüllt die Steuerfreiheits-Bedingungen',
    kind: 'boolean',
    unit: 'none',
    section: 'minimum',
    supportsUnknown: false,
    unknownMode: 'none',
    // §52 Abs. 28 EStG a.F.: the old-contract regime covers contracts concluded
    // *before* the boundary year, mirroring `deriveInsuranceTaxMode`.
    visibleWhen: (d) =>
      (numberOf(d, 'contractStartYear') ?? 9999) <
      legalConstants.insurance.pre2005YearBoundary,
  },
  insuranceBasisSpec,
  {
    id: 'payoutMode',
    path: 'payoutMode',
    labelKey: 'contract.payoutMode',
    label: 'Auszahlungsform',
    kind: 'select',
    unit: 'none',
    section: 'details',
    options: PAYOUT_OPTIONS_FULL,
    supportsUnknown: false,
    unknownMode: 'none',
  },
  rentenfaktorSpec((d) => selected(d, 'payoutMode') === 'leibrente'),
  zeitrenteYearsSpec((d) => selected(d, 'payoutMode') === 'zeitrente'),
  {
    id: 'surrenderHaircutPct',
    path: 'surrenderHaircutPct',
    labelKey: 'contract.pav.surrenderHaircut',
    label: 'Stornoabzug bei Kündigung',
    kind: 'number',
    unit: 'ratio',
    section: 'details',
    min: SURRENDER_HAIRCUT_BOUNDS.min,
    max: SURRENDER_HAIRCUT_BOUNDS.max,
    step: 0.01,
    supportsUnknown: false,
    unknownMode: 'none',
  },
  contributionGrowthSpec,
  expectedReturnSpec,
  ...FEE_SPECS,
]

const BASISRENTE_SPECS: readonly ContractFieldSpec[] = [
  labelSpec,
  anbieterSpec,
  statusSpec,
  contributionSpec(
    'monthlyGrossContribution',
    'Monatlicher Beitrag',
    'contract.basisrente.contribution',
  ),
  currentValueSpec(),
  contractStartYearSpec('details'),
  {
    id: 'payoutMode',
    path: 'payoutMode',
    labelKey: 'contract.payoutMode',
    label: 'Auszahlungsform',
    kind: 'select',
    unit: 'none',
    section: 'details',
    options: BASISRENTE_PAYOUT_OPTIONS,
    supportsUnknown: false,
    unknownMode: 'none',
  },
  rentenfaktorSpec(),
  expectedReturnSpec,
  ...FEE_SPECS,
]

const RIESTER_SPECS: readonly ContractFieldSpec[] = [
  labelSpec,
  anbieterSpec,
  statusSpec,
  contributionSpec(
    'monthlyOwnContribution',
    'Monatlicher Eigenbeitrag',
    'contract.riester.ownContribution',
  ),
  // Riester keeps a second copy of the balance in `existingCapital` (the engine
  // reads that one). Mirror it so the two can never disagree.
  currentValueSpec(['existingCapital']),
  contractStartYearSpec('details'),
  ...eligibilitySpecs(false),
  {
    id: 'payoutMode',
    path: 'payoutMode',
    labelKey: 'contract.payoutMode',
    label: 'Auszahlungsform',
    kind: 'select',
    unit: 'none',
    section: 'details',
    options: PAYOUT_OPTIONS_NO_KAPITAL,
    supportsUnknown: false,
    unknownMode: 'none',
  },
  rentenfaktorSpec((d) => selected(d, 'payoutMode') === 'leibrente'),
  zeitrenteYearsSpec((d) => selected(d, 'payoutMode') === 'zeitrente'),
  expectedReturnSpec,
  ...FEE_SPECS,
]

const AVD_SPECS: readonly ContractFieldSpec[] = [
  labelSpec,
  anbieterSpec,
  statusSpec,
  contributionSpec(
    'monthlyOwnContribution',
    'Monatlicher Eigenbeitrag',
    'contract.avd.ownContribution',
  ),
  currentValueSpec(),
  contractStartYearSpec('details'),
  ...eligibilitySpecs(true),
  {
    id: 'subtype',
    path: 'subtype',
    labelKey: 'contract.avd.subtype',
    label: 'Depotvariante',
    kind: 'select',
    unit: 'none',
    section: 'details',
    options: AVD_SUBTYPE_OPTIONS,
    supportsUnknown: false,
    unknownMode: 'none',
  },
  {
    id: 'payoutMode',
    path: 'payoutMode',
    labelKey: 'contract.payoutMode',
    label: 'Auszahlungsform',
    kind: 'select',
    unit: 'none',
    section: 'details',
    options: AVD_PAYOUT_OPTIONS,
    supportsUnknown: false,
    unknownMode: 'none',
  },
  {
    id: 'payoutPlanEndAge',
    path: 'payoutPlanEndAge',
    labelKey: 'contract.avd.payoutPlanEndAge',
    label: 'Auszahlplan bis Alter',
    kind: 'number',
    unit: 'age',
    section: 'details',
    min: Math.max(85, PAYOUT_PLAN_END_AGE_BOUNDS.min),
    max: Math.min(100, PAYOUT_PLAN_END_AGE_BOUNDS.max),
    integer: true,
    step: 1,
    supportsUnknown: false,
    unknownMode: 'none',
    visibleWhen: (d) => selected(d, 'payoutMode') === 'certified_payout_plan',
  },
  rentenfaktorSpec((d) => selected(d, 'payoutMode') !== 'certified_payout_plan'),
  expectedReturnSpec,
  ...FEE_SPECS,
]

const ETF_SPECS: readonly ContractFieldSpec[] = [
  labelSpec,
  anbieterSpec,
  statusSpec,
  contributionSpec('monthlyContribution', 'Monatliche Sparrate', 'contract.etf.contribution'),
  currentValueSpec(),
  etfBasisSpec,
  etfVorabSpec,
  contractStartYearSpec('details'),
  {
    id: 'annualAssetFee',
    path: 'annualAssetFee',
    labelKey: 'contract.etf.ter',
    label: 'Fondskosten pro Jahr (TER)',
    kind: 'number',
    unit: 'ratio',
    section: 'details',
    min: 0,
    max: 0.05,
    step: 0.0005,
    supportsUnknown: false,
    unknownMode: 'none',
  },
  contributionGrowthSpec,
  expectedReturnSpec,
]

/** Every editable field of every multi-instance product, in editor order. */
export const CONTRACT_FIELD_SPECS: Record<
  MultiInstanceProductId,
  readonly ContractFieldSpec[]
> = {
  bav: BAV_SPECS,
  versicherung: VERSICHERUNG_SPECS,
  basisrente: BASISRENTE_SPECS,
  riester: RIESTER_SPECS,
  altersvorsorgedepot: AVD_SPECS,
  etf: ETF_SPECS,
}

/**
 * The `inputStatus` key `selectResultReadiness` inspects for "has the user
 * confirmed this contract's costs?". It is a *derived* key, not a field: the
 * fee matrix has seven inputs and readiness asks one question. Stamped
 * `'entered'` by `draftToInstancePatch` as soon as any fee input carries a real
 * user status, so a fully-specified contract can reach readiness `available`.
 *
 * Mirrors `FEE_FIELD_BY_PRODUCT` in `src/app/resultReadiness.ts`.
 */
export const FEE_STATUS_KEY_BY_PRODUCT: Record<MultiInstanceProductId, string> = {
  etf: 'fees',
  versicherung: 'effektivkostenPct',
  bav: 'effektivkostenPct',
  basisrente: 'fees',
  altersvorsorgedepot: 'fees',
  riester: 'fees',
}

/** Fee inputs that stamp the derived fee status when the user edits them. */
const FEE_INPUT_IDS_BY_PRODUCT: Record<MultiInstanceProductId, readonly string[]> = {
  etf: ['annualAssetFee'],
  versicherung: FEE_SPECS.map((s) => s.id),
  bav: FEE_SPECS.map((s) => s.id),
  basisrente: FEE_SPECS.map((s) => s.id),
  altersvorsorgedepot: FEE_SPECS.map((s) => s.id),
  riester: FEE_SPECS.map((s) => s.id),
}

/** All specs for a product, including conditionally-hidden ones. */
export function fieldSpecs(productId: MultiInstanceProductId): readonly ContractFieldSpec[] {
  return CONTRACT_FIELD_SPECS[productId]
}

/**
 * First-screen questions that make no sense for a contract the user is only
 * starting now: its value is 0 and it begins this year.
 */
const EXISTING_ONLY_FIELD_IDS: readonly string[] = ['currentValueEUR', 'contractStartYear']

function isSpecVisible(spec: ContractFieldSpec, draft: ContractDraft): boolean {
  if (draft.ownership === 'new' && spec.section === 'minimum' && EXISTING_ONLY_FIELD_IDS.includes(spec.id)) return false
  return !spec.visibleWhen || spec.visibleWhen(draft)
}

/** Specs that currently apply. The UI renders exactly these. */
export function visibleFieldSpecs(draft: ContractDraft): readonly ContractFieldSpec[] {
  return fieldSpecs(draft.productId).filter((spec) => isSpecVisible(spec, draft))
}

function specById(
  productId: MultiInstanceProductId,
  id: string,
): ContractFieldSpec | undefined {
  return CONTRACT_FIELD_SPECS[productId].find((s) => s.id === id)
}

// ---------------------------------------------------------------------------
// Draft
// ---------------------------------------------------------------------------

/** Any instance shape, as a bag of paths. Narrowed by the product registry. */
type InstanceLike = Record<string, unknown>

/**
 * What the adapters accept. Domain instance interfaces have no index signature,
 * so the public boundary takes a plain object and narrows internally.
 */
export type ContractInstanceLike = object

export interface ContractDraft {
  /** Profile context for child allowance visibility; never persisted on the instance. */
  readonly hasChildren: boolean
  readonly productId: MultiInstanceProductId
  /** Set when editing an existing contract; absent for a new one. */
  readonly instanceId?: string
  /**
   * The instance this draft edits, or the registry default for a new contract.
   * Values the draft does not cover (and every `unknown` field) come from here,
   * which is what makes "unknown never writes 0" true by construction.
   */
  readonly base: InstanceLike
  readonly fields: Readonly<Record<string, Field<ContractFieldValue>>>
  /**
   * Field ids the user has neither answered nor explicitly declined: core
   * fields of a new contract, and any field whose "Weiß ich nicht" was unticked
   * without an earlier answer to go back to.
   */
  readonly pending: readonly string[]
  readonly evidenceMap: Readonly<Record<string, EvidenceState>>
  /** Status keys carried through untouched (keys outside the spec table). */
  readonly inputStatus: Readonly<InputStatusMap>
  /**
   * Answer to "Hast du das schon?" for a contract being added; absent while
   * editing. Draft-only: the instance stores the resulting value (0 for a
   * contract that starts now), never this flag.
   */
  readonly ownership?: ContractOwnership
  /** Answers put aside by switching to `'new'`, restored by switching back. */
  readonly existingAnswers?: Pick<ContractDraft, 'fields' | 'pending'>
}

export type ContractOwnership = 'existing' | 'new'

/** Draft-only status. `'empty'` exists on a new contract's unanswered core fields. */
export type ContractFieldState = InputStatus | 'empty'

function getAtPath(source: InstanceLike, path: string): unknown {
  let current: unknown = source
  for (const key of path.split('.')) {
    if (current === null || current === undefined || typeof current !== 'object') return undefined
    current = (current as Record<string, unknown>)[key]
  }
  return current
}

function setAtPath(target: InstanceLike, path: string, value: unknown): void {
  const keys = path.split('.')
  let current: Record<string, unknown> = target
  for (let i = 0; i < keys.length - 1; i++) {
    const key = keys[i]
    const next = current[key]
    // Clone nested objects on write so the base instance is never mutated.
    const cloned: Record<string, unknown> =
      next !== null && typeof next === 'object' ? { ...(next as Record<string, unknown>) } : {}
    current[key] = cloned
    current = cloned
  }
  current[keys[keys.length - 1]] = value
}

function isFieldValue(value: unknown): value is ContractFieldValue {
  return typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean'
}

function fallbackFor(spec: ContractFieldSpec): ContractFieldValue {
  if (spec.defaultValue !== undefined) return spec.defaultValue
  switch (spec.kind) {
    case 'number':
      return spec.min ?? 0
    case 'boolean':
      return false
    case 'select':
      return spec.options?.[0]?.value ?? ''
    default:
      return ''
  }
}

/**
 * Build a draft from an existing instance.
 *
 * Legacy-conservative: every status goes through `resolveInputStatus`, so an
 * instance saved before this metadata existed reads back entirely `'assumed'` —
 * never `'unknown'`, never `'entered'`. Opening the editor confirms nothing.
 */
export function draftFromInstance(
  productId: MultiInstanceProductId,
  source: ContractInstanceLike,
  hasChildren = false,
): ContractDraft {
  const instance = source as InstanceLike
  const evidenceMap = (instance.evidenceMap ?? {}) as Record<string, EvidenceState>
  const inputStatus = (instance.inputStatus ?? {}) as InputStatusMap
  const defaults = INVENTORY_PRODUCT_REGISTRY[productId]
    .createDefault(getCurrentYear().rulesYear, 1, () => '') as unknown as InstanceLike
  const fields: Record<string, Field<ContractFieldValue>> = {}

  for (const spec of CONTRACT_FIELD_SPECS[productId]) {
    const raw = getAtPath(instance, spec.path)
    const value = isFieldValue(raw) ? raw : fallbackFor(spec)
    const status = resolveInputStatus(inputStatus, evidenceMap[spec.id], spec.id)
    // An unknown core field keeps the registry default in the instance. That
    // number was never an answer, so it must not come back as one.
    const neverAnswered = isAbsentUnknown(spec, raw)
      || (spec.core && status === 'unknown' && (raw === undefined || raw === getAtPath(defaults, spec.path)))
    if (neverAnswered) fields[spec.id] = unknownField()
    // #534: outside the core fields the registry default was on screen, so it
    // may come back, but only as the assumption it was.
    else if (status === 'unknown' && raw === getAtPath(defaults, spec.path)) fields[spec.id] = setUnknown(assumed(value))
    else fields[spec.id] = fieldFromStatus(value, status)
  }

  return {
    productId,
    hasChildren,
    instanceId: typeof instance.instanceId === 'string' ? instance.instanceId : undefined,
    base: instance,
    fields,
    pending: [],
    evidenceMap: { ...evidenceMap },
    inputStatus: { ...inputStatus },
  }
}

/** A missing value that means "nobody said", so there is nothing to remember. */
function isAbsentUnknown(spec: ContractFieldSpec, raw: unknown): boolean {
  return raw === undefined && Boolean(spec.clearOnUnknown || spec.unknownWhenAbsent)
}

/** The untouched state of one field of a new contract. */
function seedField(base: InstanceLike, spec: ContractFieldSpec): Field<ContractFieldValue> {
  const raw = getAtPath(base, spec.path)
  return isAbsentUnknown(spec, raw) ? unknownField() : assumed(isFieldValue(raw) ? raw : fallbackFor(spec))
}

export interface NewDraftContext {
  readonly hasChildren?: boolean
  /** Used for `contractStartYear` and the Riester / AVD career-starter age. */
  readonly currentYear?: number
  /** The saver's current age, seeded into `eligibility.ageAtContractStart`. */
  readonly age?: number
}

/**
 * Build a draft for a brand-new contract.
 *
 * Every value starts from the inventory registry's default instance with status
 * `'assumed'` — an honest "this is a model value you have not reviewed". The two
 * core fields (current value and monthly contribution) start `empty` instead:
 * a new contract has no defensible default balance or contribution, so the user
 * must type a number (0 included) or tick "Weiß ich nicht". `validateDraft`
 * enforces that.
 */
export function newDraft(
  productId: MultiInstanceProductId,
  context: NewDraftContext = {},
): ContractDraft {
  // Rules year: an unprovided contract start shares the engine baseline, like workspace adds.
  const currentYear = context.currentYear ?? getCurrentYear().rulesYear
  const entry = INVENTORY_PRODUCT_REGISTRY[productId]
  const base = entry.createDefault(currentYear, 1, () => '') as unknown as InstanceLike
  // The registry default carries a generated name ("ETF #1"). A brand-new
  // contract has no name until the user types one — otherwise the generated
  // string looks like the user's own input and survives into the workspace as
  // "ETF #1", which then gets numbered a second time on add.
  setAtPath(base, 'label', '')

  if (context.age !== undefined && getAtPath(base, 'eligibility') !== undefined) {
    setAtPath(base, 'eligibility.ageAtContractStart', context.age)
  }

  const fields: Record<string, Field<ContractFieldValue>> = {}
  const pending: string[] = []
  for (const spec of CONTRACT_FIELD_SPECS[productId]) {
    fields[spec.id] = seedField(base, spec)
    if (spec.core) pending.push(spec.id)
  }

  return {
    productId,
    hasChildren: context.hasChildren ?? false,
    base: { ...base, instanceId: undefined, label: '', anbieter: undefined },
    fields,
    pending,
    evidenceMap: {},
    inputStatus: {},
    ownership: 'existing',
  }
}

/**
 * Seeds the saver's age from the workspace baseline profile. A product nobody
 * can own yet (the Altersvorsorgedepot before its first sales year) starts as
 * "neu"; that zero balance is `assumed` until the user picks an answer.
 */
export function newDraftFromWorkspace(
  productId: MultiInstanceProductId,
  workspace: Workspace,
  currentYear?: number,
): ContractDraft {
  const draft = newDraft(productId, {
    currentYear,
    age: workspace.baseline.profile.age,
    hasChildren: workspace.baseline.profile.childBirthYears.length > 0,
  })
  const notSoldYet = productId === 'altersvorsorgedepot'
    && (currentYear ?? getCurrentYear().rulesYear) < activeRules.altersvorsorgedepot.productStartYear
  return notSoldYet ? setDraftOwnership(draft, 'new', 'assumed') : draft
}

// --- reads -----------------------------------------------------------------

/** The field's value, or `null` for an explicit unknown or an unanswered core field. */
export function draftFieldValue(
  draft: ContractDraft,
  id: string,
): ContractFieldValue | null {
  if (draft.pending.includes(id)) return null
  const field = draft.fields[id]
  if (!field) return null
  return field.status === 'unknown' ? null : field.value
}

/** The field's state, including the draft-only `'empty'`. */
export function draftFieldState(draft: ContractDraft, id: string): ContractFieldState {
  if (draft.pending.includes(id)) return 'empty'
  return draft.fields[id]?.status ?? 'assumed'
}

/** `true` when the user explicitly declined this field. */
export function isDraftFieldUnknown(draft: ContractDraft, id: string): boolean {
  const field = draft.fields[id]
  return field !== undefined && isUnknown(field) && !draft.pending.includes(id)
}

/** The fields a shallow instance patch answers, with their new values. */
export function editedFields(
  productId: MultiInstanceProductId,
  before: ContractInstanceLike,
  patch: ContractInstanceLike,
): readonly { id: string; value: ContractFieldValue }[] {
  const after = { ...before, ...patch } as InstanceLike
  return CONTRACT_FIELD_SPECS[productId].flatMap(({ id, path }) => {
    const value = getAtPath(after, path)
    // A nested group (`fees`, `eligibility`) arrives complete: only what differs was edited.
    const edited = path in patch || value !== getAtPath(before as InstanceLike, path)
    return edited && isFieldValue(value) ? [{ id, value }] : []
  })
}

// --- writes ----------------------------------------------------------------

/**
 * Set one field. Neighbours are never touched, and typing a value — `0`
 * included — always clears both `unknown` and `empty`.
 */
export function patchDraftField(
  draft: ContractDraft,
  id: string,
  value: ContractFieldValue,
  status: FieldStatus = 'entered',
): ContractDraft {
  const current = draft.fields[id]
  if (!current) return draft
  return {
    ...draft,
    fields: { ...draft.fields, [id]: setValue(current, value, status) },
    pending: draft.pending.filter((key) => key !== id),
  }
}

/**
 * Mark one field "Weiß ich nicht".
 *
 * For a field whose `unknownMode` is `'assumed-default'` (bAV Durchführungsweg)
 * this writes the registry default with status `'assumed'` instead — the user
 * gets a labelled assumption, not a hole. Every other field becomes an explicit
 * `'unknown'` that keeps its previous value in `previousValue`.
 */
export function setDraftFieldUnknown(draft: ContractDraft, id: string): ContractDraft {
  const spec = specById(draft.productId, id)
  const current = draft.fields[id]
  if (!spec || !current || spec.unknownMode === 'none') return draft

  if (spec.unknownMode === 'assumed-default') {
    const fallback = getAtPath(draft.base, spec.path)
    const value = isFieldValue(fallback) ? fallback : fallbackFor(spec)
    return {
      ...draft,
      fields: { ...draft.fields, [id]: assumed(value) },
      pending: draft.pending.filter((key) => key !== id),
    }
  }

  return {
    ...draft,
    // A pending field holds the registry default, which is not worth remembering.
    fields: { ...draft.fields, [id]: draft.pending.includes(id) ? unknownField() : setUnknown(current) },
    pending: draft.pending.filter((key) => key !== id),
  }
}

/**
 * Untick "Weiß ich nicht".
 *
 * An answer the user gave comes back as given, a model default comes back as
 * `'assumed'`. Without either, the field is unanswered again and blocks saving
 * until the user types a number (0 included) or declines once more.
 */
export function restoreDraftField(draft: ContractDraft, id: string): ContractDraft {
  const current = draft.fields[id]
  if (!current || current.status !== 'unknown' || draft.pending.includes(id)) return draft
  if (current.previousValue === undefined) return { ...draft, pending: [...draft.pending, id] }
  const status: FieldStatus = current.previousAssumed ? 'assumed' : 'entered'
  return { ...draft, fields: { ...draft.fields, [id]: setValue(current, current.previousValue, status) } }
}

/** Everything that only a contract with a past can answer. */
const OWNERSHIP_FIELD_IDS: readonly string[] = [
  ...EXISTING_ONLY_FIELD_IDS,
  'historicalCostBasisEUR',
  'historicalVorabpauschaleEUR',
  'oldContractTaxFreeEligible',
]

/**
 * Whether the contract exists already or starts now.
 *
 * `'new'` sets the balance to 0 and drops the other questions about the past,
 * so a half-typed start year or tax history cannot survive unseen. The dropped
 * answers come back when the user switches to `'existing'` again.
 */
export function setDraftOwnership(
  draft: ContractDraft,
  ownership: ContractOwnership,
  status: FieldStatus = 'entered',
): ContractDraft {
  if (draft.ownership === undefined || draft.ownership === ownership) return draft
  if (ownership === 'existing') {
    const kept = draft.existingAnswers
    return {
      ...draft,
      ownership,
      existingAnswers: undefined,
      fields: { ...draft.fields, ...kept?.fields },
      pending: [...draft.pending, ...(kept?.pending ?? [])],
    }
  }
  const kept: Record<string, Field<ContractFieldValue>> = {}
  const fields = { ...draft.fields }
  for (const spec of fieldSpecs(draft.productId)) {
    if (!OWNERSHIP_FIELD_IDS.includes(spec.id)) continue
    kept[spec.id] = draft.fields[spec.id]
    fields[spec.id] = seedField(draft.base, spec)
  }
  fields.currentValueEUR = fieldFromStatus<ContractFieldValue>(0, status)
  return {
    ...draft,
    ownership,
    existingAnswers: {
      fields: kept,
      pending: draft.pending.filter((id) => OWNERSHIP_FIELD_IDS.includes(id)),
    },
    fields,
    pending: draft.pending.filter((id) => !OWNERSHIP_FIELD_IDS.includes(id)),
  }
}

// ---------------------------------------------------------------------------
// Validation — rejects, never clips
// ---------------------------------------------------------------------------

export type ContractDraftErrors = Record<string, string>

/**
 * Validate a draft. Out-of-range values are **rejected**, never silently
 * clamped: an existing contract whose Eigenbeitrag already exceeds a threshold
 * must not be quietly cut down by opening the editor (journey map, AVD row).
 */
export function validateDraft(draft: ContractDraft): ContractDraftErrors {
  const errors: ContractDraftErrors = {}

  // Every spec is checked, not just the visible ones: `draftToInstancePatch`
  // writes the whole spec table, so a value hidden behind a `visibleWhen`
  // predicate (a Zeitrente runtime left over from before the user switched to
  // Leibrente) still persists and still has to survive the load path. A
  // violation on a hidden field is reported form-level, prefixed with the
  // field's label, because there is no input on screen to attach it to.
  for (const spec of fieldSpecs(draft.productId)) {
    const visible = isSpecVisible(spec, draft)

    if (draft.pending.includes(spec.id)) {
      if (visible) errors[spec.id] = 'Bitte einen Betrag eintragen oder „Weiß ich nicht“ ankreuzen.'
      continue
    }
    const field = draft.fields[spec.id]
    if (!field || field.status === 'unknown') continue

    const message = fieldError(spec, field.value)
    if (!message) continue
    if (visible) errors[spec.id] = message
    else errors[FORM_ERROR_KEY] = `${spec.label}: ${message}`
  }

  // Last gate: the instance this draft would produce must pass the *persisted*
  // validator — the same function `validateWorkspaceAssumptions` runs on load.
  // The per-field checks above should already cover every case; this catches
  // anything the spec table cannot express (cross-field invariants, a field the
  // editor does not expose that the base instance carries in a bad state) before
  // it is written to localStorage.
  if (Object.keys(errors).length === 0 && !draftPassesInstanceValidator(draft)) {
    errors[FORM_ERROR_KEY] =
      'Diese Angaben ergeben keinen gültigen Vertrag und können nicht gespeichert werden.'
  }

  return errors
}

/** A bound as the user reads it: percent for ratios, no grouping dot in a year. */
function formatBound(spec: ContractFieldSpec, bound: number): string {
  switch (spec.unit) {
    case 'ratio':
      return `${formatNumber(bound * 100, 2)} %`
    case 'EUR':
    case 'EUR/Monat':
      return `${formatNumber(bound, 2)} €`
    case 'year':
      return String(bound)
    default:
      return formatNumber(bound, 2)
  }
}

/** One field's violation, or `undefined` when the value is acceptable. */
function fieldError(spec: ContractFieldSpec, value: ContractFieldValue): string | undefined {
  if (spec.kind === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) return 'Bitte eine Zahl eintragen.'
    if (spec.min !== undefined && value < spec.min) {
      return `Bitte mindestens ${formatBound(spec, spec.min)} eintragen.`
    }
    if (spec.max !== undefined && value > spec.max) {
      return `Bitte höchstens ${formatBound(spec, spec.max)} eintragen.`
    }
    // The persisted validator uses `intInRange` for this field. Without this
    // check a fractional value passes the editor, persists, and is rejected on
    // the next load — which drops the contract.
    if (spec.integer && !Number.isInteger(value)) return 'Bitte eine ganze Zahl eintragen.'
    return undefined
  }

  if (spec.kind === 'select') {
    const allowed = spec.options?.some((option) => option.value === value)
    if (!allowed) return 'Bitte eine der angebotenen Optionen wählen.'
  }

  return undefined
}

/**
 * Error key for a whole-draft failure that belongs to no single field. Rendered
 * as a form-level message; `isDraftValid` treats it like any other error.
 */
export const FORM_ERROR_KEY = '_form'

/**
 * The instance this draft would persist, complete enough for the per-product
 * instance validator: base ∪ patch, plus the identity fields
 * `draftToNewInstance` would stamp.
 */
export function draftToCandidateInstance(draft: ContractDraft): Record<string, unknown> {
  const { patch, inputStatus, evidenceMap } = draftToInstancePatch(draft)
  const base = draft.base as Record<string, unknown>
  const instanceId =
    typeof base.instanceId === 'string' && base.instanceId !== ''
      ? base.instanceId
      : `${draft.productId}-draft001`
  const labelValue = draftFieldValue(draft, 'label')
  const label = typeof labelValue === 'string' ? labelValue : ''
  return { ...base, ...patch, instanceId, label, evidenceMap, inputStatus }
}

/** `true` when the draft's projected instance passes the persisted validator. */
export function draftPassesInstanceValidator(draft: ContractDraft): boolean {
  return INSTANCE_VALIDATOR_BY_PRODUCT[draft.productId](draftToCandidateInstance(draft))
}

/** `true` when no field carries an error. */
export function isDraftValid(errors: ContractDraftErrors): boolean {
  return Object.keys(errors).length === 0
}

/** `true` when any field differs from the draft it was seeded with. */
export function contractDraftDirty(draft: ContractDraft, initial: ContractDraft): boolean {
  if (draft.pending.length !== initial.pending.length) return true
  for (const spec of CONTRACT_FIELD_SPECS[draft.productId]) {
    const a = draft.fields[spec.id]
    const b = initial.fields[spec.id]
    if (a?.status !== b?.status) return true
    if (draftFieldValue(draft, spec.id) !== draftFieldValue(initial, spec.id)) return true
  }
  return false
}

// ---------------------------------------------------------------------------
// Commit
// ---------------------------------------------------------------------------

export interface ContractDraftPatch {
  /** Instance fields to write. Nested objects (`fees`, `eligibility`) are complete. */
  patch: Record<string, unknown>
  inputStatus: InputStatusMap
  evidenceMap: Record<string, EvidenceState>
}

/**
 * Turn a draft into an instance patch plus its metadata.
 *
 * Binding semantics:
 *
 *  - **Unknown never writes a value.** The engine field keeps whatever the base
 *    instance holds (the existing value, or the registry default for a new
 *    contract) and the status map records `'unknown'`. The evidence key is
 *    *deleted*, because `EvidenceState` has no unknown variant and a stale
 *    `model_estimate` would misreport the answer. Optional `clearOnUnknown`
 *    fields instead emit undefined to remove their override when applied and
 *    drop their status key, because an empty override is not an unknown answer.
 *  - **A typed 0 is a real answer.** It writes 0 with status `'entered'`.
 *  - **Neighbours are untouched.** Only the fields in the spec table are
 *    written; every other status key on the instance survives.
 *  - **Fees.** The derived readiness key (`FEE_STATUS_KEY_BY_PRODUCT`) is
 *    stamped `'entered'` as soon as one fee input carries a user status.
 *    Untouched fee metadata stays `'assumed'`.
 */
export function draftToInstancePatch(draft: ContractDraft): ContractDraftPatch {
  const patch: Record<string, unknown> = {}
  const inputStatus: InputStatusMap = { ...draft.inputStatus }
  const evidenceMap: Record<string, EvidenceState> = { ...draft.evidenceMap }

  // Seed nested containers from the base so a partial write cannot drop siblings.
  for (const spec of CONTRACT_FIELD_SPECS[draft.productId]) {
    const root = spec.path.split('.')[0]
    if (root !== spec.path && patch[root] === undefined) {
      const existing = getAtPath(draft.base, root)
      patch[root] =
        existing !== null && typeof existing === 'object'
          ? { ...(existing as Record<string, unknown>) }
          : {}
    }
  }

  for (const spec of CONTRACT_FIELD_SPECS[draft.productId]) {
    const field = draft.fields[spec.id]
    if (!field) continue

    if (draft.pending.includes(spec.id)) {
      // Unanswered on a draft that was committed anyway (caller skipped
      // validation, or the field is hidden): keep the base value and label it
      // for what it is. A tax history that is not there stays unknown.
      inputStatus[spec.id] = isAbsentUnknown(spec, getAtPath(draft.base, spec.path)) ? 'unknown' : 'assumed'
      continue
    }

    if (field.status === 'unknown') {
      delete evidenceMap[spec.id]
      if (spec.clearOnUnknown) {
        // An empty optional override is not an unknown answer: drop the key.
        delete inputStatus[spec.id]
        setAtPath(patch, spec.path, undefined)
        continue
      }
      inputStatus[spec.id] = 'unknown'
      continue
    }

    setAtPath(patch, spec.path, field.value)
    for (const mirror of spec.mirrorPaths ?? []) setAtPath(patch, mirror, field.value)
    inputStatus[spec.id] = field.status
    const evidence = inputStatusToEvidenceState(field.status)
    if (evidence) evidenceMap[spec.id] = evidence
    else delete evidenceMap[spec.id]
  }

  // Derived fee readiness key.
  const feeKey = FEE_STATUS_KEY_BY_PRODUCT[draft.productId]
  const feeTouched = FEE_INPUT_IDS_BY_PRODUCT[draft.productId].some((id) => {
    const status = draft.fields[id]?.status
    return status === 'entered' || status === 'document'
  })
  if (feeTouched) {
    inputStatus[feeKey] = 'entered'
    const evidence = inputStatusToEvidenceState('entered')
    if (evidence) evidenceMap[feeKey] = evidence
  }

  return { patch, inputStatus, evidenceMap }
}

/**
 * Build a complete, id-bearing instance from a draft for a new contract.
 *
 * The base is the registry default, so every engine field the editor does not
 * expose still arrives fully populated.
 */
export function draftToNewInstance(
  draft: ContractDraft,
  makeId: (productId: string) => string = newInstanceId,
): Record<string, unknown> {
  const { patch, inputStatus, evidenceMap } = draftToInstancePatch(draft)
  const instanceId = makeId(draft.productId)
  const labelValue = draftFieldValue(draft, 'label')
  const anbieterValue = draftFieldValue(draft, 'anbieter')
  const anbieter = typeof anbieterValue === 'string' && anbieterValue !== '' ? anbieterValue : undefined
  const label =
    typeof labelValue === 'string' && labelValue.trim() !== ''
      ? labelValue
      : defaultInstanceLabel(draft.productId, 1, anbieter)

  const instance: Record<string, unknown> = {
    ...draft.base,
    ...patch,
    instanceId,
    label,
    anbieter,
    evidenceMap,
    inputStatus,
  }
  for (const spec of CONTRACT_FIELD_SPECS[draft.productId]) {
    if (spec.clearOnUnknown && instance[spec.path] === undefined) delete instance[spec.path]
  }
  return instance
}

/**
 * The contribution field id for a product — the same map the readiness selector
 * uses, re-exported so the editor and the readiness reasons cannot drift.
 */
export function contributionFieldId(productId: MultiInstanceProductId): string {
  return CONTRIBUTION_FIELD_BY_PRODUCT[productId]
}
