/**
 * Altersvorsorgedepot 2027 engine (#66–#71).
 *
 * The Altersvorsorgedepot is a certified, locked, tax-subsidized old-age product
 * introduced by the Altersvorsorgereformgesetz vom 26.05.2026
 * (BGBl. 2026 I Nr. 156). It replaces the old Riester scheme for new contracts from 2027.
 *
 * Key characteristics:
 * - State allowances during accumulation (tiered basic + child + career-starter).
 * - §10a EStG Günstigerprüfung: additional tax refund when marginal tax exceeds allowances.
 * - Certified and locked — no free withdrawal; certified payout rules apply.
 * - Payout taxed under §22 Nr. 5 EStG (no Besteuerungsanteil, no
 *   Versorgungsfreibetrag): fully taxable as far as it rests on subsidised
 *   contributions and Zulagen; the part resting on unsubsidised own payments
 *   above the §10a ceiling follows §22 Nr. 5 Satz 2 (Ertragsanteil or
 *   Unterschiedsbetrag, see certifiedPensionTaxSplit.ts, #498).
 * - No ETF Vorabpauschale / partial exemption during accumulation (deferred-tax regime).
 * - Standarddepot subtype has a 1.0 pp Effektivkosten cap and mandatory glidepath de-risking.
 *
 * KV/PV simplification (documented):
 *   AVD payouts are not Versorgungsbezüge under §229 SGB V. Official health-insurance
 *   guidance for the new product does not yet exist. This engine uses the freiwillig
 *   §240 SGB V path (full healthRate, no §226 Abs. 2 KV-Freibetrag) — the same
 *   documented choice as Basisrente. See ALTERSVORSORGEDEPOT_2027_RESEARCH.md.
 *
 * Sources:
 *   Altersvorsorgereformgesetz (BGBl. 2026 I Nr. 156); ALTERSVORSORGEDEPOT_2027_RESEARCH.md.
 */

import type {
  AltersvorsorgedepotAssumptions,
  AltersvorsorgedepotFundingResult,
  GermanRules,
  PensionBaselineType,
  PersonalProfile,
  SalaryResult,
} from '../domain'
import {
  afterTaxCertifiedPensionLumpSum,
  netCertifiedPensionPayout,
} from './certifiedPensionPayout'
import {
  calculateAllowanceExcessBenefit,
  calculateSalaryPhaseTaxDelta,
  isSection10aEligible,
} from './salaryPhaseFunding'
import type { RetirementHealthStatus } from './retirementPayout'
import { childBirthYearsUnder25InYear } from './childEligibility'

// ---------------------------------------------------------------------------
// Allowance formulas
// ---------------------------------------------------------------------------

/**
 * Basic allowance (Grundzulage) for a directly eligible saver.
 *
 * Tier 1: 50% of own contributions up to 360 EUR/year → max 180 EUR.
 * Tier 2: 25% of own contributions from 360 EUR to 1 800 EUR/year → max 360 EUR.
 * Maximum: 540 EUR/year at 1 800 EUR own contribution.
 * Below 120 EUR/year: zero. § 86 EStG i.d.F. des Altersvorsorgereformgesetzes
 * (BGBl. 2026 I Nr. 156): from Beitragsjahr 2027, Zulagen require that
 * Mindesteigenbeitrag. The old 4 % calculation is gone; this floor is not.
 *
 * §10a EStG i.d.F. Altersvorsorgereformgesetz (BGBl. 2026 I Nr. 156).
 */
export function computeBasicAllowance(ownContributionAnnual: number, rules: GermanRules): number {
  const avd = rules.altersvorsorgedepot
  if (ownContributionAnnual < avd.minimumOwnContributionAnnual) return 0
  const tier1 = avd.basicAllowanceTier1Rate * Math.min(ownContributionAnnual, avd.basicAllowanceTier1MaxContribution)
  const tier2 =
    avd.basicAllowanceTier2Rate *
    Math.max(0, Math.min(ownContributionAnnual, avd.basicAllowanceTier2MaxContribution) - avd.basicAllowanceTier1MaxContribution)
  return Math.min(tier1 + tier2, avd.basicAllowanceMax)
}

/**
 * Child allowance (Kinderzulage) per year.
 *
 * 100% of own contribution per eligible child, capped at 300 EUR/child/year.
 * Requires own contribution ≥ 120 EUR/year. § 86 EStG i.d.F. des
 * Altersvorsorgereformgesetzes (BGBl. 2026 I Nr. 156). See research file
 * for Kindergeld attribution.
 */
export function computeChildAllowance(
  ownContributionAnnual: number,
  eligibleChildren: number,
  rules: GermanRules,
): number {
  if (ownContributionAnnual < rules.altersvorsorgedepot.minimumOwnContributionAnnual) return 0
  const perChild = Math.min(ownContributionAnnual, rules.altersvorsorgedepot.childAllowanceMax)
  return perChild * eligibleChildren
}

/**
 * All annual allowances for one saver.
 *
 * Returns: basic, child, career-starter bonus (one-time → capped to first year only
 * when `isFirstContributionYear = true`), indirect spouse allowance.
 *
 * AVD-Reformgesetz, analog § 85 Abs. 2 EStG one-parent rule:
 * `eligibility.claimsChildAllowance === false` suppresses the child allowance
 * on this contract (another person holds the claim).
 */
export function computeAvdAllowances(
  ownContributionAnnual: number,
  eligibility: AltersvorsorgedepotAssumptions['eligibility'],
  rules: GermanRules,
  isFirstContributionYear = false,
  /**
   * Calculation basis of an indirectly eligible spouse's Zulagen: the
   * directly eligible spouse's funded own contributions (§ 85 Abs. 1, § 86
   * EStG n.F.). When unknown (`undefined`, e.g. the compare-mode singleton),
   * the Grundzulage falls back to the saver's own contribution and no
   * Kinderzulage is granted to the indirect spouse.
   */
  indirectAllowanceBaseAnnual?: number,
): {
  basicAllowanceAnnual: number
  childAllowanceAnnual: number
  careerStarterBonusAnnual: number
  indirectSpouseAllowanceAnnual: number
  totalAllowanceAnnual: number
} {
  const avd = rules.altersvorsorgedepot

  const basic = eligibility.directlyEligible
    ? computeBasicAllowance(ownContributionAnnual, rules)
    : 0

  // A mittelbar spouse may hold the Kinderzulage too (§ 85 Abs. 1 EStG n.F.):
  // their own payment must meet the minimum, the amount follows the directly
  // eligible spouse's funded contributions.
  const indirectChildClaim =
    !eligibility.directlyEligible &&
    eligibility.indirectSpouseEligible &&
    indirectAllowanceBaseAnnual !== undefined &&
    ownContributionAnnual >= avd.minimumOwnContributionAnnual
  const child =
    eligibility.claimsChildAllowance !== false
      ? eligibility.directlyEligible
        ? computeChildAllowance(ownContributionAnnual, eligibility.eligibleChildren, rules)
        : indirectChildClaim
          ? computeChildAllowance(indirectAllowanceBaseAnnual ?? 0, eligibility.eligibleChildren, rules)
          : 0
      : 0

  // Career-starter bonus: one-time, only in first contribution year, age ≤ careerStarterMaxAge.
  const careerStarter =
    eligibility.directlyEligible &&
    isFirstContributionYear &&
    !eligibility.careerStarterBonusUsed &&
    eligibility.ageAtContractStart <= avd.careerStarterMaxAge &&
    ownContributionAnnual >= avd.minimumOwnContributionAnnual
      ? avd.careerStarterBonus
      : 0

  // Indirect spouse gets a separate capped basic allowance. The spouse's own
  // minimum payment gates it; the amount follows the directly eligible
  // spouse's funded contributions.
  const indirectSpouse =
    eligibility.indirectSpouseEligible &&
    ownContributionAnnual >= avd.minimumOwnContributionAnnual
      ? Math.min(computeBasicAllowance(indirectAllowanceBaseAnnual ?? ownContributionAnnual, rules), avd.indirectSpouseBasicAllowanceMax)
      : 0

  const total = basic + child + careerStarter + indirectSpouse
  return {
    basicAllowanceAnnual: basic,
    childAllowanceAnnual: child,
    careerStarterBonusAnnual: careerStarter,
    indirectSpouseAllowanceAnnual: indirectSpouse,
    totalAllowanceAnnual: total,
  }
}

/**
 * Maximum monthly own contribution the AltZertG contract ceiling admits
 * (`contractContributionCapAnnual`, 6 840 EUR/year).
 *
 * The ceiling limits the saver's own payments into one contract only. Zulagen,
 * earnings and tax-free transfers do not count towards it (Art. 6,
 * § 1 Abs. 1 Satz 1 Nr. 5 AltZertG i.d.F. BGBl. 2026 I Nr. 156), so a saver may
 * pay 6 840 EUR and still receive the full Zulage on top. The limit therefore
 * does not depend on eligibility.
 *
 * Used by the input-sync layer to clamp AVD's value when another product's
 * monthly net cost would push AVD over the contract ceiling, and by UI warnings.
 */
export function maxAvdMonthlyOwnContribution(rules: GermanRules): number {
  return rules.altersvorsorgedepot.contractContributionCapAnnual / 12
}

/**
 * First calendar year in which an AV-Depot can receive contributions or
 * Zulagen. Contracts can only be concluded from the product start
 * (1 January 2027, Art. 14 Altersvorsorgereformgesetz, BGBl. 2026 I Nr. 156),
 * so a projection anchored in an earlier rule year has no AVD cash flow
 * before then.
 */
export function avdFirstContributionYear(rules: GermanRules): number {
  return Math.max(rules.year, rules.altersvorsorgedepot.productStartYear)
}

/** Projection year index (0 = `rules.year`) of the first AVD cash flow. */
export function avdFirstContributionYearIndex(rules: GermanRules): number {
  return avdFirstContributionYear(rules) - rules.year
}

/** Funding result for a year without any AVD cash flow. */
export function zeroAvdFunding(): AltersvorsorgedepotFundingResult {
  return {
    monthlyOwnContribution: 0,
    annualOwnContribution: 0,
    basicAllowanceAnnual: 0,
    childAllowanceAnnual: 0,
    careerStarterBonusAnnual: 0,
    indirectSpouseAllowanceAnnual: 0,
    totalAllowanceAnnual: 0,
    totalContractContributionAnnual: 0,
    cappedAtContractMax: false,
    specialExpenseBaseAnnual: 0,
    guenstigerpruefungBenefitAnnual: 0,
    monthlyNetCost: 0,
  }
}

export interface AvdFundingOptions {
  /**
   * Calendar contribution year. Defaults to the first possible AVD year
   * (`avdFirstContributionYear`). Years before the product start return
   * `zeroAvdFunding()`.
   */
  contributionYear?: number
  isFirstContributionYear?: boolean
  profile?: PersonalProfile
  filingStatus?: 'single' | 'married'
  /**
   * Own contributions that earn the Zulage, when only some of the saver's
   * contracts are Zulage recipients (§ 87 Abs. 1 EStG). Defaults to the
   * accepted own contribution. The § 10a base still uses all contributions.
   */
  allowanceOwnContributionAnnual?: number
  /** See `computeAvdAllowances`. */
  indirectAllowanceBaseAnnual?: number
}

/**
 * Resolve the eligibility used by AVD funding for a contribution year.
 * Profile child birth years are authoritative when a profile is available;
 * the stored eligibility count remains the fallback for profile-less callers.
 */
export function resolveAvdEligibility(
  eligibility: AltersvorsorgedepotAssumptions['eligibility'],
  profile: PersonalProfile | undefined,
  contributionYear: number,
): AltersvorsorgedepotAssumptions['eligibility'] {
  if (!profile) return eligibility
  return {
    ...eligibility,
    eligibleChildren: childBirthYearsUnder25InYear(
      profile.childBirthYears,
      contributionYear,
    ).length,
  }
}

// ---------------------------------------------------------------------------
// Full AVD funding calculation (§10a Günstigerprüfung)
// ---------------------------------------------------------------------------

/**
 * Computes the full AVD subsidy picture: allowances, §10a deductible base,
 * Günstigerprüfung extra tax refund, and net monthly cost.
 *
 * The net monthly cost is what actually leaves the user's pocket each month:
 *   ownContribution − guenstigerpruefungBenefit / 12
 *
 * The allowances flow directly into the contract (not reducing net cost here);
 * the Günstigerprüfung is the only cash flow that reduces the user's tax bill.
 *
 * @param rules        - Year-specific rules (must include altersvorsorgedepot block)
 * @param salaryResult - Salary calculation result (provides salary-phase zvE for Günstigerprüfung)
 * @param avd          - Altersvorsorgedepot assumption block
 */
export function calculateAvdFunding(
  rules: GermanRules,
  salaryResult: SalaryResult,
  avd: Pick<AltersvorsorgedepotAssumptions, 'monthlyOwnContribution' | 'eligibility'>,
  options: AvdFundingOptions = {},
): AltersvorsorgedepotFundingResult {
  const avdRules = rules.altersvorsorgedepot
  const requestedOwnContributionAnnual = avd.monthlyOwnContribution * 12
  const contributionYear = options.contributionYear ?? avdFirstContributionYear(rules)
  // No AV-Depot exists before the product start: no contribution, no Zulage.
  if (contributionYear < avdRules.productStartYear) return zeroAvdFunding()
  const effectiveEligibility = resolveAvdEligibility(
    avd.eligibility,
    options.profile,
    contributionYear,
  )
  const isFirstContributionYear =
    options.isFirstContributionYear ?? !avd.eligibility.careerStarterBonusUsed

  // Providers reject own payments above the AltZertG contract ceiling. All
  // funding amounts and net cost describe accepted cash, not the requested excess.
  const maximumOwnContributionAnnual = maxAvdMonthlyOwnContribution(rules) * 12
  const annualOwnContribution = Math.min(requestedOwnContributionAnnual, maximumOwnContributionAnnual)
  const monthlyOwnContribution = annualOwnContribution / 12

  // -------------------------------------------------------------------------
  // 1. Allowances (using first-year logic: career bonus only in year 1).
  //    For steady-state projection, we assume the bonus was used in year 1
  //    and careerStarterBonusUsed = true for subsequent years. The UI should
  //    let the user toggle this.
  // -------------------------------------------------------------------------
  const {
    basicAllowanceAnnual,
    childAllowanceAnnual,
    careerStarterBonusAnnual,
    indirectSpouseAllowanceAnnual,
    totalAllowanceAnnual,
  } = computeAvdAllowances(
    Math.min(options.allowanceOwnContributionAnnual ?? annualOwnContribution, annualOwnContribution),
    effectiveEligibility,
    rules,
    isFirstContributionYear,
    options.indirectAllowanceBaseAnnual,
  )

  // -------------------------------------------------------------------------
  // 2. Contract inflow = accepted own contribution + allowances. The AltZertG
  //    ceiling (6 840 EUR/year) already bounded the own contribution above;
  //    Zulagen come on top and are not part of that limit (Art. 6, § 1 Abs. 1
  //    Satz 1 Nr. 5 AltZertG i.d.F. BGBl. 2026 I Nr. 156), so the inflow may
  //    exceed 6 840 EUR (e.g. 6 840 own + 540 Grundzulage = 7 380 EUR).
  // -------------------------------------------------------------------------
  const totalContractContributionAnnual = annualOwnContribution + totalAllowanceAnnual
  const cappedAtContractMax = requestedOwnContributionAnnual > maximumOwnContributionAnnual

  // -------------------------------------------------------------------------
  // 3. §10a EStG special-expense deductible base.
  //    = min(ownContribution, 1 800) + allowanceEntitlement
  //    Contributions above 1 800 EUR increase neither allowance nor §10a.
  //    Step 0: the deduction requires the begünstigter Personenkreis
  //    (§10a / §79 EStG) — a saver who is neither directly nor mittelbar
  //    eligible gets no Sonderausgabenabzug at all. Indirect eligibility
  //    requires the minimum own contribution (§79 Satz 2 Nr. 4).
  // -------------------------------------------------------------------------
  const specialExpenseBaseAnnual = isSection10aEligible(
    effectiveEligibility,
    annualOwnContribution,
    avdRules.indirectEligibilityMinimumAnnual,
  )
    ? Math.min(annualOwnContribution, avdRules.specialExpenseOwnContributionCap) + totalAllowanceAnnual
    : 0

  // -------------------------------------------------------------------------
  // 4. Günstigerprüfung: compare the income-tax saving from §10a deduction
  //    against the allowance value. Only the excess above the allowance is
  //    an additional tax refund (the allowance itself already funds the contract).
  //
  //    Mittelbar limitation: the §10a deduction belongs to the directly
  //    eligible spouse on the joint return. We use only the user's solo
  //    zvE here, so for a mittelbar saver with zero/low salary the §10a
  //    saving will read as 0 and `guenstigerpruefungBenefitAnnual` will
  //    under-report the real household benefit. Full joint
  //    Günstigerprüfung is a separate workstream (see riester.ts).
  // -------------------------------------------------------------------------
  const { taxSavingAnnual: totalTaxSavingAnnual } = calculateSalaryPhaseTaxDelta(
    rules,
    salaryResult.taxableIncomeForDeductions ?? salaryResult.taxableIncome,
    specialExpenseBaseAnnual,
    options.filingStatus ?? salaryResult.deductionFilingStatus ?? 'single',
  )
  // Extra refund above the allowance = Günstigerprüfung benefit.
  const guenstigerpruefungBenefitAnnual = calculateAllowanceExcessBenefit(
    totalTaxSavingAnnual,
    totalAllowanceAnnual,
  )

  // -------------------------------------------------------------------------
  // 5. Net monthly cost: the actual net cash the user pays after the
  //    Günstigerprüfung refund. Allowances go to the contract, not the user.
  // -------------------------------------------------------------------------
  const monthlyNetCost = Math.max(0, monthlyOwnContribution - guenstigerpruefungBenefitAnnual / 12)

  return {
    monthlyOwnContribution,
    annualOwnContribution,
    basicAllowanceAnnual,
    childAllowanceAnnual,
    careerStarterBonusAnnual,
    indirectSpouseAllowanceAnnual,
    totalAllowanceAnnual,
    totalContractContributionAnnual,
    cappedAtContractMax,
    specialExpenseBaseAnnual,
    guenstigerpruefungBenefitAnnual,
    monthlyNetCost,
  }
}

/**
 * Inverse of calculateAvdFunding: given a target monthly net cost (out-of-pocket
 * after the Günstigerprüfung refund), return the monthlyOwnContribution that
 * produces that net. Used by the input-sync layer to keep AVD's true netto
 * aligned with the harmonization anchor across products.
 *
 * Clamped at maxAvdMonthlyOwnContribution: above that, the AltZertG contract
 * cap binds and any extra Eigenbeitrag would be refused by the provider.
 */
export function solveAvdOwnFromNet(
  targetMonthlyNet: number,
  rules: GermanRules,
  salaryResult: SalaryResult,
  avd: AltersvorsorgedepotAssumptions,
): number {
  if (targetMonthlyNet <= 0) return 0

  const avdMax = maxAvdMonthlyOwnContribution(rules)

  const forward = (monthlyOwn: number) =>
    calculateAvdFunding(rules, salaryResult, { ...avd, monthlyOwnContribution: monthlyOwn }).monthlyNetCost

  // Net never exceeds gross (Günstigerprüfung ≥ 0), so own ≥ net at minimum.
  let lo = 0
  let hi = Math.min(avdMax, Math.max(100, targetMonthlyNet * 4))
  for (let i = 0; i < 10 && hi < avdMax && forward(hi) < targetMonthlyNet; i++) {
    hi = Math.min(avdMax, hi * 2)
  }
  if (forward(hi) < targetMonthlyNet) return avdMax

  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2
    const net = forward(mid)
    if (Math.abs(net - targetMonthlyNet) < 0.01) return mid
    if (net < targetMonthlyNet) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}

// ---------------------------------------------------------------------------
// Standarddepot glidepath
// ---------------------------------------------------------------------------

/**
 * Returns the effective blended annual return for a given accumulation year,
 * applying Standarddepot glidepath constraints.
 *
 * Five years before payout: high-risk allocation clamped to 50%.
 * Two years before payout (and at payout start): high-risk allocation clamped to 30%.
 *
 * @param yearIndex        - 0-based year within accumulation (0 = first year)
 * @param yearsToRetirement - Total years to retirement (= accumulation horizon)
 * @param riskReturn       - Expected annual return of the high-risk sleeve
 * @param lowRiskReturn    - Expected annual return of the low-risk sleeve
 * @param defaultRiskAlloc - User-configured high-risk allocation before glidepath clamps
 * @param rules            - Rules with altersvorsorgedepot glidepath constants
 */
export function computeAvdGlidepathReturn(
  yearIndex: number,
  yearsToRetirement: number,
  riskReturn: number,
  lowRiskReturn: number,
  defaultRiskAlloc: number,
  rules: GermanRules,
): number {
  const avd = rules.altersvorsorgedepot
  const yearsToGo = yearsToRetirement - yearIndex
  let riskAlloc = defaultRiskAlloc
  if (yearsToGo <= 2) {
    riskAlloc = Math.min(riskAlloc, avd.glidepathHighRiskMax2YearsBefore)
  } else if (yearsToGo <= 5) {
    riskAlloc = Math.min(riskAlloc, avd.glidepathHighRiskMax5YearsBefore)
  }
  return riskAlloc * riskReturn + (1 - riskAlloc) * lowRiskReturn
}

// ---------------------------------------------------------------------------
// Payout helpers
// ---------------------------------------------------------------------------

/**
 * Net monthly payout from an Altersvorsorgedepot after §22 Nr. 5 EStG income tax
 * and KV/PV (freiwillig §240 SGB V path).
 *
 * §22 Nr. 5 EStG: benefits from certified Altersvorsorgeverträge are fully taxable
 * at the personal marginal rate. No Besteuerungsanteil (that applies only to §22 Nr. 1
 * Satz 3 a aa — GRV / Basisrente). No Versorgungsfreibetrag (§19 Abs. 2 EStG applies
 * only to §19 Versorgungsbezüge, not to §22 Nr. 5 income).
 * The payout enters the income-tax pipeline as fully taxable sonstige Einkünfte.
 *
 * KV/PV: not a Versorgungsbezug per §229 SGB V → freiwillig §240 SGB V path,
 * full rate, no §226 Abs. 2 KV-Freibetrag. Zero when PKV (publicHealthInsurance = false).
 *
 * @param grossMonthlyPayout      - Gross monthly AVD payout (before tax and KV/PV)
 * @param profile                 - Personal profile (health insurance, children, etc.)
 * @param rules                   - Year-specific rules
 * @param otherMonthlyIncome      - Other monthly retirement income for marginal-tax context
 * @param retirementYear          - Calendar year payout starts (for cohort tables elsewhere)
 */
export function netAvdPayout(
  grossMonthlyPayout: number,
  profile: PersonalProfile,
  rules: GermanRules,
  otherMonthlyIncome = 0,
  retirementYear = rules.year,
  /** Gross GRV monthly pension. Stacked into the marginal-tax base via
   *  statutoryPensionAnnual and into the §240 KV/PV freiwillig assessment base. */
  grvBaselineMonthly = 0,
  /** Retirement health-insurance status. AVD payout is sonstige Einkünfte
   *  (§22 Nr. 5 EStG) — not a Versorgungsbezug under §229 SGB V — so KVdR
   *  Pflichtversicherte owe 0 KV/PV; only freiwillig versicherte pay
   *  the full §240 SGB V rate. PKV: also no statutory KV/PV. */
  retirementHealthStatus: RetirementHealthStatus = 'freiwillig_gkv',
): number {
  return netCertifiedPensionPayout(
    grossMonthlyPayout,
    profile,
    rules,
    otherMonthlyIncome,
    retirementYear,
    grvBaselineMonthly,
    retirementHealthStatus,
  )
}

/**
 * After-tax value of the partial capital lump sum (up to 30% of capital at payout start).
 * Taxed under §22 Nr. 5 EStG as a one-time extraordinary sonstige Einkünfte payment;
 * `taxableAmount` carries the Satz 2 split for unsubsidised contributions.
 * No Fünftelregelung (§34 EStG) applies to §22 Nr. 5 EStG payouts.
 *
 * KV/PV: §229 Abs. 1 Satz 3 SGB V 1/120 spreading applies if the lump sum is
 * a Versorgungsbezug — but AVD is not classified as such (see KV/PV note above).
 * This engine treats the partial capital as ordinary income in the payout year.
 */
export function afterTaxAvdLumpSum(
  partialCapital: number,
  profile: PersonalProfile,
  rules: GermanRules,
  otherAnnualIncome: number,
  retirementYear = rules.year,
  /** Gross GRV monthly pension stacked into the marginal-tax base. */
  grvBaselineMonthly = 0,
  /** Retiree health status for the §10 Abs. 1 Nr. 3 EStG KV/PV deduction. */
  retirementHealthStatus?: RetirementHealthStatus,
  pensionBaselineType: PensionBaselineType = 'grv',
  /** Taxable part under the §22 Nr. 5 split (default: the full lump sum). */
  taxableAmount = partialCapital,
): number {
  return afterTaxCertifiedPensionLumpSum(
    partialCapital,
    rules,
    otherAnnualIncome,
    retirementYear,
    grvBaselineMonthly,
    retirementHealthStatus
      ? { profile, healthStatus: retirementHealthStatus, pensionBaselineType }
      : undefined,
    taxableAmount,
  )
}

/**
 * Validate payout start age against the certified AVD rules.
 * Returns a warning string when the retirement age falls outside the 65–70 window,
 * or null when it is valid.
 */
export function validateAvdPayoutAge(retirementAge: number, rules: GermanRules): string | null {
  const avd = rules.altersvorsorgedepot
  if (retirementAge < avd.payoutMinAge) {
    return `Auszahlungsbeginn Alter ${retirementAge} liegt unter dem Mindestbeginn (${avd.payoutMinAge}). Nur bei vorgezogener gesetzlicher Rente möglich.`
  }
  if (retirementAge > avd.payoutMaxFirstAge) {
    return `Auszahlungsbeginn Alter ${retirementAge} überschreitet das maximale Erstbezugsalter (${avd.payoutMaxFirstAge}).`
  }
  return null
}
