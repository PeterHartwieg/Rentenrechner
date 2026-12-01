import type { ReturnScenario, ReturnScenarioId } from './profile'
import type { ProductId } from './products/common'
import type { InsurancePaidUpScenario, InsuranceAssumptions } from './products/insurance'
import type { BavFundingResult, BavAssumptions } from './products/bav'
import type { BasisrenteFundingResult, BasisrenteAssumptions } from './products/basisrente'
import type { AltersvorsorgedepotFundingResult, AltersvorsorgedepotAssumptions } from './products/altersvorsorgedepot'
import type { RiesterFundingResult, RiesterAssumptions } from './products/riester'
import type { StatutoryPensionResult, StatutoryPensionAssumptions } from './products/grv'
import type { EtfAssumptions } from './products/etf'
import type { MonteCarloAssumptions } from './monteCarlo'
import type { InputStatusMap } from './inputStatus'
import type { EvidenceState } from './instances'

export interface YearlyProjection {
  year: number
  age: number
  productId: ProductId
  scenarioId: ReturnScenarioId
  balance: number
  realBalance: number
  yearlyUserCost: number
  yearlyProductContribution: number
  yearlyEmployerContribution: number
  yearlyFees: number
  cumulativeFees: number
  cumulativeProductContributions: number
  /** Tax basis at this row, after opening principal, injections and disposals.
   * Absent when equal to cumulativeProductContributions (also legacy fixtures).
   * Does not include the separate cumulative Vorabpauschale credit. */
  cumulativeTaxBasis?: number
  // Gross Vorabpauschale accumulated so far (0 for bAV/insurance); reduces exit taxable gain
  cumulativeVorabpauschale: number
  /** Capital at the start of this contract year after same-year transfer
   *  injections and before transfer withdrawals. Present only on years that
   *  carry a `capitalWithdrawals` entry (also a zero-amount probe); combine-mode
   *  transfer settlement reads it to cap each event at the available balance. */
  capitalBeforeTransferWithdrawals?: number
}

// Year-by-year ETF payout schedule tracking cost basis depletion (#37)
export interface EtfPayoutRow {
  year: number              // 1-based retirement year
  age: number               // age at start of this retirement year
  capitalAtStart: number    // capital before withdrawal
  grossAnnualPayout: number
  taxableGain: number       // gain portion of withdrawal subject to tax
  saverAllowanceUsed: number // Sparerpauschbetrag consumed this year
  taxDue: number
  netAnnualPayout: number
  netMonthlyPayout: number
  capitalAtEnd: number      // capital after withdrawal and annual growth
  remainingCostBasis: number
}

// Shared fields present on every product result.
export interface BaseProductResult {
  label: string
  scenarioId: ReturnScenarioId
  scenarioLabel: string
  /**
   * Optional instance id for combine-mode portfolio runs (Group G issue 03).
   *
   * Set by `simulatePortfolio` after the per-product simulator returns; the
   * legacy `simulateRetirementComparison` path leaves it `undefined`. UI code
   * that needs to disambiguate two ProductResult entries of the same productId
   * (multi-instance portfolios) keys off this field.
   */
  instanceId?: string
  annualReturn: number
  monthlyUserCost: number
  monthlyProductContribution: number
  monthlyEmployerContribution: number
  totalUserCost: number
  totalProductContributions: number
  /** Full accumulation cost basis: regular contributions + injected transfer principal.
   *  Equal to `totalProductContributions` when no transfer has injected capital. */
  totalContributionsBeforeFees: number
  totalEmployerContributions: number
  totalFees: number
  capitalAtRetirement: number
  /**
   * Unfloored market capital before a contractual guarantee is applied. Present
   * only when a product has a modeled capital guarantee.
   */
  rawCapitalAtRetirement?: number
  /** Contractual minimum capital at retirement, before payout taxes. */
  guaranteeFloorAtRetirement?: number
  /** Human-readable guarantee label shown in risk views. */
  guaranteeLabel?: string
  /** True when the guarantee raised the simulated retirement capital. */
  guaranteeApplied?: boolean
  realCapitalAtRetirement: number
  afterTaxLumpSum: number | null
  /** Income-tax + KV/PV components that make up `capitalAtRetirement − afterTaxLumpSum`.
   *  Set for products with a non-trivial marginal-rate computation (bAV, private insurance).
   *  Optional because ETF/AVD/Riester use simple capital-gains tax which is fully captured by
   *  the `afterTaxLumpSum` figure alone. */
  lumpSumDeductions?: { incomeTax: number; kvPv: number }
  grossMonthlyPayout: number
  netMonthlyPayout: number
  /** Monthly KV + PV deduction from `calculateRetirementKvPv`. 0 for ETF (kapitalverzehr).
   *  Populated by product simulators; undefined on legacy paths (treat as 0). */
  kvPvMonthly?: number
  taxAndSvSavings: number
  valueMultipleOnUserCost: number | null
  capitalMultipleAnnualized: number
  // #57: Effektivkosten / Reduction in Yield for the accumulation phase — decimal (0.012 = 1.2 pp p.a.)
  accumulationRiy: number
  // #64: nominal break-even age for Leibrente mode
  leibrenteBreakEvenAge?: number
  /**
   * Age at which monthly payouts stop. `undefined` means lifelong (Leibrente / hybrid annuity).
   * For Kapitalverzehr / ETF: `retirementEndAge`. For Zeitrente: `retirementAge + zeitrenteYears`.
   * For AVD `certified_payout_plan`: the certified end age (≥ 85). Drives the break-even chart.
   */
  payoutEndAge?: number
  /**
   * Lowest confidence tier across all input fields consumed by the simulator for this
   * product instance. Set by `simulatePortfolio` after the simulator returns; `undefined`
   * on the legacy compare-mode path (no instance metadata available there).
   */
  inputConfidence?: EvidenceState
  /**
   * Combine mode only: how each transfer event touching this instance settled
   * in this scenario. `settledEUR < requestedEUR` discloses a shortfall — the
   * source held less than requested, and both sides moved only what was there.
   */
  transferSettlements?: TransferSettlementSummary[]
  rows: YearlyProjection[]
}

/** Per-scenario settlement outcome of one combine-mode transfer event. */
export interface TransferSettlementSummary {
  type: 'certified' | 'surrender_reinvest'
  /** Calendar year of the event. */
  year: number
  sourceInstanceId: string
  targetInstanceId: string
  /** Gross the event asked the source to give up. */
  requestedEUR: number
  /** Gross actually debited from the source (at most `requestedEUR`). */
  settledEUR: number
}

export interface EtfProductResult extends BaseProductResult {
  /** Opening credit; excluded from forecast-year allowance demand. */
  initialVorabpauschale?: number
  productId: 'etf'
  afterTaxLumpSum: number       // ETF always has an after-tax value (never locked)
  etfPayoutRows: EtfPayoutRow[] // required; only ETF produces a payout schedule
}

export interface BavProductResult extends BaseProductResult {
  productId: 'bav'
  afterTaxLumpSum: number       // bAV always has an after-tax lump-sum value
  /**
   * GRV loss actually subtracted from `netMonthlyPayout` (nominal euros of the
   * retirement year; 0 without `includeGrvReduction`). Smaller than the
   * estimate when the payout is floored at 0.
   */
  grvReductionMonthly?: number
}

export interface InsuranceProductResult extends BaseProductResult {
  productId: 'versicherung'
  afterTaxLumpSum: number       // private insurance always has an after-tax value
  paidUpScenario?: InsurancePaidUpScenario // only set when paidUpAge is configured
}

export interface BasisrenteProductResult extends BaseProductResult {
  productId: 'basisrente'
  afterTaxLumpSum: null          // capital payout legally prohibited (§10 Abs. 1 Nr. 2 EStG)
}

/**
 * §22 Nr. 5 EStG payout split of a certified contract with subsidised and
 * unsubsidised contributions (issue #498). See `certifiedPensionTaxSplit.ts`.
 * Monthly figures describe the first payout year.
 */
export interface CertifiedPayoutTaxSplit {
  /** Share (0–1) of payout-start capital resting on unsubsidised contributions. */
  unsubsidisedCapitalShare: number
  /** Unsubsidised contributions in the contract at payout start (EUR, whole contract). */
  unsubsidisedContributions: number
  /** Ratio of the monthly payout's annual gross that enters the progressive tax base. */
  monthlyTaxableShare: number
  /** Annual taxable amount of the monthly payout (EUR/year). */
  monthlyTaxableAnnual: number
  /** Satz 2 rule applied to the unsubsidised part of the monthly payout. */
  unsubsidisedRule: 'ertragsanteil' | 'unterschiedsbetrag'
  /** Taxable amount of the partial-capital payout (EUR); 0 without Teilkapital. */
  lumpSumTaxableAmount: number
  /** Capital whose split is unknown, treated as subsidised (EUR, nominal). */
  assumedSubsidisedTransferCapital: number
  /** Known split of capital moved out by certified transfers (combine mode). */
  transfersOut: CertifiedTransferComponentsResult[]
}

/** Split of one year's outbound certified transfer (contract year, 1-based). */
export interface CertifiedTransferComponentsResult {
  year: number
  amount: number
  unsubsidisedCapital: number
  unsubsidisedContributions: number
}

export interface AltersvorsorgedepotProductResult extends BaseProductResult {
  productId: 'altersvorsorgedepot'
  // afterTaxLumpSum: number | null — null when partialCapitalPct === 0
  /** §22 Nr. 5 Satz 1 / Satz 2 split used for payout tax. */
  certifiedPayoutTaxSplit?: CertifiedPayoutTaxSplit
}

export interface RiesterProductResult extends BaseProductResult {
  productId: 'riester'
  // afterTaxLumpSum: number | null — null when partialCapitalPct === 0
  /** §22 Nr. 5 Satz 1 / Satz 2 split used for payout tax. */
  certifiedPayoutTaxSplit?: CertifiedPayoutTaxSplit
}

export type ProductResult =
  | EtfProductResult
  | BavProductResult
  | InsuranceProductResult
  | BasisrenteProductResult
  | AltersvorsorgedepotProductResult
  | RiesterProductResult

export interface ScenarioAssumptions {
  inflationRate: number
  retirementEndAge: number
  returnScenarios: ReturnScenario[]
  monteCarlo: MonteCarloAssumptions
  etf: EtfAssumptions
  bav: BavAssumptions
  insurance: InsuranceAssumptions
  statutoryPension: StatutoryPensionAssumptions
  basisrente: BasisrenteAssumptions
  altersvorsorgedepot: AltersvorsorgedepotAssumptions
  riester: RiesterAssumptions
  /**
   * Subset of products to render in charts, comparison tables, and CSV/print exports.
   * Empty array = no comparison; `simulateRetirementComparison` filters by this list
   * and the UI surfaces an empty-state. Legacy persisted states without the field
   * fall back to the default (all six products) via mergeDeep; an explicit empty
   * array set by the user is preserved on round-trip.
   */
  visibleProducts: ProductId[]
  /**
   * Legacy compare-mode sub-mode field. The only public model is now
   * Netto-Belastung equality (all products sized from `equalInputAmountEUR`).
   * Kept in the type for safe round-trip of old saved/share-URL state; the
   * value `'equal_cash'` from old saves is preserved on load by
   * `applyPostMergeMigrations` but has no UI surface.
   * @deprecated Use `equalInputAmountEUR` as the single public anchor.
   */
  compareSubMode?: 'equal_cash' | 'equal_input'
  /**
   * Monthly net out-of-pocket comparison anchor (EUR/month). All six products
   * are sized so the user's bank-account burden equals this target where
   * statutory caps allow. Default 200 EUR/month.
   *
   * When `contributionInput.kind === 'avd-own'` this field is **derived output**,
   * not input: `syncMonthlyContributions` recomputes it from the pinned AVD
   * Eigenbeitrag on every call. Read it for display; do not treat it as the
   * source of truth in that mode.
   */
  equalInputAmountEUR?: number
  /**
   * Which quantity the user is actually steering in compare mode.
   *
   * - `{ kind: 'net' }` (default, and the behaviour of every state saved before
   *   this field existed) — the user sets the monthly net burden directly and
   *   every product's contribution is back-solved from it.
   * - `{ kind: 'avd-own', monthlyOwn }` — the user set the AVD Eigenbeitrag,
   *   because the statutory AVD thresholds (Mindestbeitrag, Zulagenstufen,
   *   Vertragsrahmen) apply to the Eigenbeitrag and not to the net cost. The
   *   comparison anchor is then *derived* from it so all other products still
   *   invest AVD's true net cost.
   *
   * Deliberately a discriminated union rather than a `ProductId`: `'bav'` as an
   * origin would decouple ETF and private insurance from the anchor (both
   * consume `bavFunding.monthlyNetCost` directly), and `'etf'` / `'versicherung'`
   * / statutory pension have no editable contribution at all.
   */
  contributionInput?: ContributionInput
  /**
   * Scenario-level input status for profile and statutory-pension fields (the
   * v1 singleton twin of `WorkspaceAssumptionsV2.inputStatus`). Reserved keys
   * live in `src/domain/inputStatus.ts`. Optional and additive; absent
   * resolves to `'assumed'`.
   */
  inputStatus?: InputStatusMap
}

/**
 * Which contribution quantity the compare-mode user is steering.
 * See `ScenarioAssumptions.contributionInput`.
 */
export type ContributionInput =
  | { kind: 'net' }
  | { kind: 'avd-own'; monthlyOwn: number }

export interface SimulationResult {
  bavFunding: BavFundingResult
  products: ProductResult[]
  statutoryPension: StatutoryPensionResult
  basisrenteFunding: BasisrenteFundingResult
  altersvorsorgedepotFunding: AltersvorsorgedepotFundingResult
  riesterFunding: RiesterFundingResult
}
