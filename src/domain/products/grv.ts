import type { PensionEntryMethod } from '../inputStatus'

// ---------------------------------------------------------------------------
// Statutory pension (Versorgungswerk + Beamtenpension)
// ---------------------------------------------------------------------------

/**
 * Which mandatory pension system the user belongs to.
 *
 * - 'grv': Deutsche Rentenversicherung (default for most employees)
 * - 'versorgungswerk': berufsständisches Versorgungswerk (lawyers, doctors, engineers, etc.)
 *   — replaces GRV; contributions count toward §10 Abs. 3 EStG Schicht-1 cap like GRV.
 *   — payouts taxed via §22 Nr. 1 Satz 3 a aa EStG Besteuerungsanteil (same as GRV).
 *   — KV/PV via §229 Abs. 1 Nr. 3 SGB V (Versorgungsbezug; full health rate, §226 Abs. 2 Freibetrag).
 * - 'beamtenpension': Beamtenversorgungsgesetz pension (civil servants)
 *   — no GRV; manual-only input for pension amount.
 *   — taxed via §19 EStG as Versorgungsbezug (Versorgungsfreibetrag §19 Abs. 2 applies).
 *   — KV/PV via §229 Abs. 1 Nr. 1 SGB V (full rate, Freibetrag); typically zero for PKV holders.
 * - 'none': no mandatory pension system (e.g. permanently exempt self-employed).
 */
export type PensionBaselineType = 'grv' | 'versorgungswerk' | 'beamtenpension' | 'none'

/**
 * Inputs for estimating or overriding the statutory/occupational pension baseline.
 *
 * Two estimation modes (GRV and Versorgungswerk):
 * - Manual override: user enters the projected gross monthly pension from their
 *   official Renteninformation / Versorgungsauskunft letter.
 * - EP-based estimate: user enters accumulated Entgeltpunkte; remaining years earn
 *   EP at current salary / Durchschnittsentgelt. (GRV / VW EP-equivalent only.)
 *
 * Beamtenpension always uses manual-only mode (salary-percentage rules are plan-specific).
 */
export interface StatutoryPensionAssumptions {
  /** Which mandatory pension system applies. Default 'grv'. */
  pensionBaselineType?: PensionBaselineType
  /** Projected gross monthly pension from official letter.
   *  null → use EP-based estimation (currentEntgeltpunkte below).
   *  Always used for 'beamtenpension'. */
  manualMonthlyGross: number | null
  /** Accumulated Entgeltpunkte from the last Renteninformation (used when manualMonthlyGross is null). */
  currentEntgeltpunkte: number
  /** When true, subtracts the estimated monthly GRV reduction from bAV salary conversion from the gross pension.
   *  Only relevant for pensionBaselineType 'grv'. */
  includeGrvReduction: boolean
  /**
   * Assumed annual growth of gross salary ABOVE average wage growth (decimal,
   * e.g. 0.01 = 1 % p.a. faster than the Durchschnittsentgelt). 0 = the salary
   * keeps pace with average wages, so every future year earns today's
   * Entgeltpunkte (#496, `src/engine/entgeltpunkte.ts`). Used in EP-based mode
   * and for the bAV GRV-reduction estimate. Default 0.
   */
  annualSalaryGrowthRate?: number
  /**
   * Marks `annualSalaryGrowthRate` as growth above average wages. Absent on plans
   * saved before #496, whose rate was nominal salary growth; the load path
   * converts those once and sets it.
   */
  salaryGrowthBasis?: 'aboveAverageWage'
  /**
   * Assumed annual *real* growth of the pension value (Rentenwert / Pensionswert) above
   * inflation until retirement (as decimal, e.g. 0.01 = 1 % p.a.). The statutory pension
   * is therefore stated in today's euros (#495). Applied in both modes. Default 0.
   */
  rentenwertGrowthRate?: number
  /**
   * Marks `rentenwertGrowthRate` as real growth above inflation. Absent on plans saved
   * before #495, whose rate was nominal; the load path converts those once and sets it.
   */
  rentenwertGrowthBasis?: 'real'
  /**
   * Monthly employee contribution to a Versorgungswerk.
   * Used when pensionBaselineType = 'versorgungswerk' for the §10 Abs. 3 Schicht-1 cap calculation.
   * (Employee share only; employer share entered separately if applicable.)
   */
  versorgungswerkMonthlyContribution?: number
  /**
   * Monthly employer contribution to a Versorgungswerk (for employed Versorgungswerk members).
   * Together with versorgungswerkMonthlyContribution, counts toward §10 Abs. 3 Schicht-1 cap.
   * Typically equal to the employee share (50/50 split like GRV). Default 0 (self-employed).
   */
  versorgungswerkEmployerMonthly?: number
  /**
   * Health-insurance status in retirement — drives KV/PV for retirement-phase products.
   *
   * - 'kvdr': Pflichtversichert in der KVdR (§5 Abs. 1 Nr. 11 SGB V). Assessment base
   *   limited to GRV (§237) + Versorgungsbezüge (§229) + Arbeitseinkommen. AVD, Riester,
   *   Basisrente payouts are sonstige Einkünfte → 0 GKV/PV.
   * - 'freiwillig_gkv': freiwillig versichert (§240 SGB V) — broad-base contributions on
   *   all income up to BBG; AVD, Riester, Basisrente payouts subject to full rate.
   * - 'pkv': private health insurance — no statutory KV/PV in any case.
   *
   * Default 'kvdr'. Shared toggle across all products that depend on retirement KV/PV
   * status. (bAV uses its own `kvdrMember` flag because the relevant distinction there
   * is half-rate vs full-rate Freibetrag, not whether the income is in the base at all.)
   */
  retirementHealthStatus?: 'kvdr' | 'freiwillig_gkv' | 'pkv'
  /**
   * How the user supplied the statutory-pension figure (document, career
   * estimate, direct years, direct points, projected gross, or skipped).
   *
   * Purely explanatory metadata — the engine reads `manualMonthlyGross` /
   * `currentEntgeltpunkte` as before. Travels with the engine input it
   * explains, so it survives both the v1 and the v2 payload and the singleton
   * projection. Optional and additive; absent means "not recorded".
   */
  pensionEntryMethod?: PensionEntryMethod
  /**
   * What `manualMonthlyGross` (GRV) stands for. 'regelaltersrente' (default):
   * the Regelaltersrente from the Renteninformation — the engine applies the
   * §77 SGB VI Zugangsfaktor for the selected Rentenbeginn. 'rentenbeginn':
   * an amount already adjusted for that Rentenbeginn (Rentenauskunft or
   * Rentenbescheid) — no second adjustment. The earliest claiming age applies
   * to both. Absent: Regelaltersrente. Legacy saves whose Rentenbeginn was
   * already reached are migrated on load to 'rentenbeginn' with that claiming
   * age (`scenarioSchema.resolveLegacyManualStatement`), so the inference
   * never flips when the age is edited or perturbed later.
   */
  manualMonthlyGrossBasis?: ManualMonthlyGrossBasis
  /**
   * Basis 'rentenbeginn' only: the claiming age (whole years) the statement
   * covers. When the selected Rentenbeginn differs, the engine converts the
   * amount via the §77 factors of both ages (the factor scales the whole EP
   * stock) when the statement's factor is unambiguous; otherwise the estimate
   * is unavailable. Absent → the statement covers the selected Rentenbeginn.
   */
  manualMonthlyGrossClaimAge?: number
}

export type ManualMonthlyGrossBasis = 'regelaltersrente' | 'rentenbeginn'

/**
 * GRV claiming-age facts for the selected Rentenbeginn (§§ 35, 36, 77, 235,
 * 236, 236b SGB VI). Computed by `engine/grvZugangsfaktor.ts`.
 */
export interface GrvClaimInfo {
  /** Birth year assumed from `rulesYear − age`. */
  birthYear: number
  /** Regelaltersgrenze in months of age. */
  regelaltersgrenzeMonths: number
  /** Earliest age (years) at which an Altersrente can be claimed (langjährig Versicherte). */
  earliestClaimAgeYears: number
  /** Unreduced age for besonders langjährig Versicherte (45 Jahre), in months — informational only. */
  besondersLangjaehrigAgeMonths: number
  /** False when the selected Rentenbeginn is before the earliest legal claiming age. */
  claimable: boolean
  /** Months before the Regelaltersgrenze (Abschlag months); 0 when not early. */
  monthsEarly: number
  /** Months after the Regelaltersgrenze (Zuschlag months); 0 when not late. */
  monthsLate: number
  /**
   * §77 Abs. 2 Zugangsfaktor. 0 when not claimable — the calculator then
   * includes no GRV pension at all for the selected Rentenbeginn.
   */
  zugangsfaktor: number
  /**
   * True when the manual amount already contains the Zugangsfaktor for the
   * selected Rentenbeginn, so it was not applied again.
   */
  zugangsfaktorInManualAmount?: boolean
  /**
   * True when a Rentenbeginn-specific statement covers another claiming age
   * whose included factor is ambiguous (possible 45-year route): no GRV is
   * included until the user enters an amount for the selected Rentenbeginn.
   */
  manualStatementNeedsUpdate?: boolean
}

export interface StatutoryPensionResult {
  /** Gross monthly GRV pension (before income tax and KV/PV). */
  grossMonthlyPension: number
  /** Net monthly pension after income tax and KV/PV. */
  netMonthlyPension: number
  /** Private KV/PV premiums less §106 subsidy (zero for GKV). */
  pkvRetirementMonthlyCost: number
  /** Income tax + Soli per month. */
  taxMonthly: number
  /** KV + PV per month (§249a SGB V half-rate on GRV). */
  kvPvMonthly: number
  /** Total projected Entgeltpunkte at retirement (earned + remaining years at current salary). */
  projectedEntgeltpunkte: number
  /** Monthly GRV reduction applied due to bAV salary conversion (0 when includeGrvReduction = false).
   *  Already scaled by the Zugangsfaktor. */
  grvReductionApplied: number
  /** GRV claiming facts + §77 Zugangsfaktor; present only for pensionBaselineType 'grv'. */
  grvClaim?: GrvClaimInfo
}
