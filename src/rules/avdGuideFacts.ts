// ---------------------------------------------------------------------------
// avdGuideFacts.ts — statutory values that the AV-Depot guide pages quote but
// no engine calculation uses. They live here because statutory literals belong
// in src/rules; they are kept out of `activeRules` and `legalRuleData` on
// purpose, so quoting a figure in an article does not change the rule-set
// fingerprint of saved calculations. Move a value into the year rules if the
// engine ever starts to use it.
// ---------------------------------------------------------------------------

/** Frühstartrentengesetz (FrühStRG) of 08.12.2026, BGBl. 2026 I Nr. 371. */
export const fruehstartRente = {
  /** § 2 Abs. 1: EUR per month of entitlement. */
  monthlyAmount: 10,
  /** § 30 Abs. 1 Satz 4: EUR for January 2026 if the 6th year was completed on 31.12.2025. */
  january2026Amount: 20,
  /** § 1 Abs. 2 Nr. 1: completed years at which entitlement starts and ends. */
  startAge: 6,
  endAge: 18,
  /** § 9 Abs. 2 und 3: a late contract must be concluded before this birthday. */
  lateContractAgeLimit: 35,
  /** § 3 Abs. 3: further payments into the contract, EUR per calendar year. */
  additionalPaymentCapAnnual: 6_840,
} as const

/** Payout rules under AltZertG / EStG as amended by BGBl. 2026 I Nr. 156. */
export const avdPayoutFacts = {
  /** § 1 Abs. 1 Satz 1 Nr. 4 Buchst. a bb AltZertG: share turned into a level annuity. */
  partialAnnuityShare: 0.8,
  /** § 1 Abs. 1 Satz 1 Nr. 4 Buchst. b bb AltZertG: longest gap between recalculations. */
  planRecalculationMaxYears: 3,
  /** Same provision: minimum share of the remaining capital that is spread over the plan. */
  planDistributionMinShare: 0.8,
  /** § 1 Abs. 1 Satz 1 Nr. 4 AltZertG: monthly payments that may be paid together. */
  bundledMonthsMax: 12,
  /** § 1 Abs. 1 Satz 1 Nr. 2 Buchst. b AltZertG: allowed minimum payout periods. */
  annuityGuaranteeYears: [10, 20],
  /** § 93 Abs. 3 EStG: Kleinbetragsrente as share of the monthly Bezugsgröße (§ 18 SGB IV). */
  smallPensionReferenceShare: 0.015,
} as const
