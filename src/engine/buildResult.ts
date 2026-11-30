import type {
  BaseProductResult,
  FeeModel,
  GermanRules,
  PersonalProfile,
  ProductId,
  ReturnScenario,
} from '../domain'
import { projectAccumulation, type AccumulationPolicy } from './accumulation'
import { computeRIY } from './fees'
import { realDeflator } from './moneyBasis'

export const zeroFeeModel: FeeModel = {
  wrapperAssetFee: 0,
  fundAssetFee: 0,
  contributionFee: 0,
  fixedMonthlyFee: 0,
  acquisitionCostPct: 0,
  acquisitionCostSpreadYears: 1,
  pensionPayoutFeePct: 0,
}

type ProjectionResult = ReturnType<typeof projectAccumulation>

export interface ProductPayoutContext {
  projection: ProjectionResult
  yearsToRetirement: number
  monthsToRetirement: number
  payoutYears: number
  payoutReturn: number
}

/**
 * Structural assumption slice `buildProductResult` actually reads (issue #380):
 * inflation for the real-value columns and the payout horizon. Declared
 * structurally so every simulator can keep forwarding its full
 * `ScenarioAssumptions`, while narrow per-product contexts (ETF first) only
 * have to carry these two fields.
 */
export interface PayoutHorizonAssumptions {
  inflationRate: number
  retirementEndAge: number
}

export interface ProductPayoutFields {
  afterTaxLumpSum: number | null
  grossMonthlyPayout: number
  netMonthlyPayout: number
  /** Monthly KV + PV from calculateRetirementKvPv. Omit for ETF (defaults to 0). */
  kvPvMonthly?: number
  leibrenteBreakEvenAge?: number
  /** undefined = lifelong (Leibrente). See BaseProductResult.payoutEndAge. */
  payoutEndAge?: number
  lumpSumDeductions?: { incomeTax: number; kvPv: number }
}

/**
 * Accumulation policy at the buildResult layer. Mirrors `AccumulationPolicy` but
 * `vorabpauschale` omits `rules` — buildResult injects them from `params.rules`
 * so callers don't repeat the year-locked rule object.
 */
export interface BuildProductPolicy {
  yearlyReturn?: (yearIndex: number) => number
  /**
   * Set by `withMarketReturnPolicy` when `yearlyReturn` follows a stochastic
   * Monte-Carlo market path. RIY is never read from MC results, so
   * `buildProductResult` skips the zero-fee reference rerun for these paths.
   */
  stochasticReturnPath?: boolean
  /**
   * `saverAllowanceOverride(yearIndex)` (0-based contract year) lets combine-mode
   * share the §20 Abs. 9 EStG Sparerpauschbetrag across multiple ETF instances
   * per year (allocation owned by `portfolioAllowance.ts`). Default behaviour
   * (undefined) consumes the full `rules.capitalGains.saverAllowance` per year —
   * preserves byte-identical compare-mode oracle goldens.
   */
  vorabpauschale?: {
    partialExemption: number
    saverAllowanceOverride?: (yearIndex: number) => number
  }
  initialCapital?: number
  /** Remove the same fraction of basis as capital on each withdrawal. */
  proportionalCostBasisWithdrawals?: boolean
  initialCostBasis?: number
  initialVorabpauschale?: number
  contributionGrowth?: { annualRate: number }
  yearlyContributions?: AccumulationPolicy['yearlyContributions']
  /** Issue 15 — TransferEvent inbound capital injections. See `AccumulationPolicy`. */
  capitalInjections?: { year: number; amount: number }[]
  /** Issue 15 — TransferEvent outbound capital withdrawals. See `AccumulationPolicy`. */
  capitalWithdrawals?: { year: number; amount: number }[]
  /** Issue 15 — Cost-basis bumps for surrender_reinvest into ETF target. */
  costBasisInjections?: { year: number; amount: number }[]
}

export interface BuildProductGuarantee {
  label: string
  floorCapital: (projection: ProjectionResult) => number
}

export interface BuildProductResultParams<
  TProductId extends ProductId,
  TPayoutFields extends ProductPayoutFields,
> {
  productId: TProductId
  label: string
  scenario: ReturnScenario
  profile: PersonalProfile
  rules: GermanRules
  /** Structural slice — see `PayoutHorizonAssumptions`. */
  assumptions: PayoutHorizonAssumptions
  monthlyUserCost: number
  monthlyProductContribution: number
  monthlyEmployerContribution: number
  fees: FeeModel
  taxAndSvSavings?: number
  policy?: BuildProductPolicy
  guarantee?: BuildProductGuarantee
  buildPayout: (context: ProductPayoutContext) => TPayoutFields
}

export function capitalMultipleAnnualized(finalValue: number, totalUserCost: number, years: number): number {
  if (finalValue <= 0 || totalUserCost <= 0 || years <= 0) {
    return 0
  }
  return Math.pow(finalValue / totalUserCost, 1 / years) - 1
}

function applyCapitalGuarantee(
  projection: ProjectionResult,
  guaranteeFloor: number,
  inflationRate: number,
): ProjectionResult {
  if (guaranteeFloor <= projection.capital) return projection

  const rows = projection.rows.slice()
  const lastRow = rows[rows.length - 1]
  if (lastRow) {
    rows[rows.length - 1] = {
      ...lastRow,
      balance: guaranteeFloor,
      realBalance: guaranteeFloor * realDeflator(inflationRate, lastRow.year),
    }
  }

  return {
    ...projection,
    capital: guaranteeFloor,
    realCapital: guaranteeFloor * realDeflator(inflationRate, projection.rows.length),
    rows,
  }
}

function hasCustomGrossReturnPath(
  policy: AccumulationPolicy | undefined,
  scenarioAnnualReturn: number,
  months: number,
): boolean {
  if (!policy?.yearlyReturn) return false

  const years = Math.ceil(months / 12)
  for (let yearIndex = 0; yearIndex < years; yearIndex += 1) {
    if (Math.abs(policy.yearlyReturn(yearIndex) - scenarioAnnualReturn) > 1e-12) {
      return true
    }
  }

  return false
}

export function buildProductResult<
  TPayoutFields extends ProductPayoutFields,
>(
  params: BuildProductResultParams<'etf', TPayoutFields>,
): BaseProductResult & { productId: 'etf' } & TPayoutFields
export function buildProductResult<
  TPayoutFields extends ProductPayoutFields,
>(
  params: BuildProductResultParams<'bav', TPayoutFields>,
): BaseProductResult & { productId: 'bav' } & TPayoutFields
export function buildProductResult<
  TPayoutFields extends ProductPayoutFields,
>(
  params: BuildProductResultParams<'versicherung', TPayoutFields>,
): BaseProductResult & { productId: 'versicherung' } & TPayoutFields
export function buildProductResult<
  TPayoutFields extends ProductPayoutFields,
>(
  params: BuildProductResultParams<'basisrente', TPayoutFields>,
): BaseProductResult & { productId: 'basisrente' } & TPayoutFields
export function buildProductResult<
  TPayoutFields extends ProductPayoutFields,
>(
  params: BuildProductResultParams<'altersvorsorgedepot', TPayoutFields>,
): BaseProductResult & { productId: 'altersvorsorgedepot' } & TPayoutFields
export function buildProductResult<
  TPayoutFields extends ProductPayoutFields,
>(
  params: BuildProductResultParams<'riester', TPayoutFields>,
): BaseProductResult & { productId: 'riester' } & TPayoutFields
export function buildProductResult<
  TProductId extends ProductId,
  TPayoutFields extends ProductPayoutFields,
>(
  params: BuildProductResultParams<TProductId, TPayoutFields>,
): BaseProductResult & { productId: TProductId } & TPayoutFields {
  const yearsToRetirement = params.profile.retirementAge - params.profile.age
  const monthsToRetirement = yearsToRetirement * 12
  const payoutYears = params.assumptions.retirementEndAge - params.profile.retirementAge
  const accumulationPolicy: AccumulationPolicy | undefined = params.policy
    ? {
        yearlyReturn: params.policy.yearlyReturn,
        vorabpauschale: params.policy.vorabpauschale
          ? {
              rules: params.rules,
              partialExemption: params.policy.vorabpauschale.partialExemption,
              saverAllowanceOverride: params.policy.vorabpauschale.saverAllowanceOverride,
            }
          : undefined,
        initialCapital: params.policy.initialCapital,
        initialCostBasis: params.policy.initialCostBasis,
        proportionalCostBasisWithdrawals: params.policy.proportionalCostBasisWithdrawals,
        initialVorabpauschale: params.policy.initialVorabpauschale,
        contributionGrowth: params.policy.contributionGrowth,
        yearlyContributions: params.policy.yearlyContributions,
        capitalInjections: params.policy.capitalInjections,
        capitalWithdrawals: params.policy.capitalWithdrawals,
        costBasisInjections: params.policy.costBasisInjections,
      }
    : undefined
  const projection = projectAccumulation({
    productId: params.productId,
    currentAge: params.profile.age,
    months: monthsToRetirement,
    monthlyUserCost: params.monthlyUserCost,
    monthlyProductContribution: params.monthlyProductContribution,
    monthlyEmployerContribution: params.monthlyEmployerContribution,
    annualReturn: params.scenario.annualReturn,
    inflationRate: params.assumptions.inflationRate,
    scenario: params.scenario,
    fees: params.fees,
    policy: accumulationPolicy,
  })
  // A tax-bearing accumulation also needs a like-for-like benchmark: comparing
  // its capital with a tax-free annuity would report Vorabpauschale as fees.
  const zeroFeeProjection = !params.policy?.stochasticReturnPath
    && (accumulationPolicy?.vorabpauschale || hasCustomGrossReturnPath(
      accumulationPolicy,
      params.scenario.annualReturn,
      monthsToRetirement,
    ))
    ? projectAccumulation({
        productId: params.productId,
        currentAge: params.profile.age,
        months: monthsToRetirement,
        monthlyUserCost: params.monthlyUserCost,
        monthlyProductContribution: params.monthlyProductContribution,
        monthlyEmployerContribution: params.monthlyEmployerContribution,
        annualReturn: params.scenario.annualReturn,
        inflationRate: params.assumptions.inflationRate,
        scenario: params.scenario,
        fees: zeroFeeModel,
        // Keep the complete policy, including Vorabpauschale. Taxes therefore
        // remain in both projections and RIY isolates fees from return-path drag.
        policy: accumulationPolicy,
      })
    : undefined
  const rawCapitalAtRetirement = projection.capital
  const guaranteeFloor =
    params.guarantee
      ? Math.max(0, params.guarantee.floorCapital(projection))
      : undefined
  const effectiveProjection =
    guaranteeFloor !== undefined
      ? applyCapitalGuarantee(projection, guaranteeFloor, params.assumptions.inflationRate)
      : projection
  const guaranteeApplied =
    guaranteeFloor !== undefined && effectiveProjection.capital > rawCapitalAtRetirement
  const totalAssetFee = params.fees.wrapperAssetFee + params.fees.fundAssetFee
  const payoutReturn = params.scenario.annualReturn - totalAssetFee
  const payout = params.buildPayout({
    projection: effectiveProjection,
    yearsToRetirement,
    monthsToRetirement,
    payoutYears,
    payoutReturn,
  })

  // The ETF RIY inversion models one opening balance and level monthly payments.
  // A changing contribution or dated transfer has a different cashflow shape;
  // returning 0 keeps fee-bearing results behind availableRiy's unavailable gate.
  const unsupportedRiyCashflows = params.productId === 'etf' && !!(
    accumulationPolicy?.contributionGrowth?.annualRate
    || accumulationPolicy?.yearlyContributions
    || accumulationPolicy?.capitalInjections?.length
    || accumulationPolicy?.capitalWithdrawals?.length
  )

  return {
    productId: params.productId,
    label: params.label,
    scenarioId: params.scenario.id,
    scenarioLabel: params.scenario.label,
    annualReturn: params.scenario.annualReturn,
    monthlyUserCost: params.monthlyUserCost,
    monthlyProductContribution: params.monthlyProductContribution,
    monthlyEmployerContribution: params.monthlyEmployerContribution,
    totalUserCost: effectiveProjection.totalUserCost,
    totalProductContributions: effectiveProjection.totalProductContributions,
    totalContributionsBeforeFees: effectiveProjection.totalContributionsBeforeFees,
    totalEmployerContributions: effectiveProjection.totalEmployerContributions,
    totalFees: effectiveProjection.totalFees,
    capitalAtRetirement: effectiveProjection.capital,
    rawCapitalAtRetirement: params.guarantee ? rawCapitalAtRetirement : undefined,
    guaranteeFloorAtRetirement: guaranteeFloor,
    guaranteeLabel: params.guarantee?.label,
    guaranteeApplied,
    realCapitalAtRetirement: effectiveProjection.realCapital,
    taxAndSvSavings: params.taxAndSvSavings ?? 0,
    valueMultipleOnUserCost:
      effectiveProjection.totalUserCost > 0 && payout.afterTaxLumpSum !== null
        ? payout.afterTaxLumpSum / effectiveProjection.totalUserCost
        : null,
    capitalMultipleAnnualized:
      payout.afterTaxLumpSum !== null
        ? capitalMultipleAnnualized(payout.afterTaxLumpSum, effectiveProjection.totalUserCost, yearsToRetirement)
        : 0,
    accumulationRiy: unsupportedRiyCashflows ? 0 : computeRIY(
      params.monthlyProductContribution,
      monthsToRetirement,
      params.scenario.annualReturn,
      effectiveProjection.capital,
      zeroFeeProjection?.capital,
      params.productId === 'etf' ? accumulationPolicy?.initialCapital : undefined,
    ),
    rows: effectiveProjection.rows,
    ...payout,
  }
}
