/**
 * Retirement taxable-income pipeline (#46).
 *
 * Converts gross retirement income components into a full tax breakdown,
 * applying cohort-based allowances and routing rules before calling the
 * underlying §32a/§32d tax helpers.
 *
 * Design decisions documented here:
 *
 * HALBEINKÜNFTE ROUTING
 *   §20 Abs. 1 Nr. 6 EStG: only half the gain from a qualifying private-insurance
 *   contract enters the personal-income-tax base. Implemented by halving
 *   `privateInsuranceTaxableAnnual` before summing into the personal base.
 *   The full gain is NOT reported in `abgeltungsteuerOnPrivateInsurance` for this mode.
 *
 * ABGELTUNGSTEUER ROUTING
 *   §20 Abs. 2 EStG: the full gain is taxed at a flat 25 % + Soli.
 *   It is removed from the personal-income-tax base entirely and
 *   reported in `abgeltungsteuerOnPrivateInsurance`.
 *
 * ERTRAGSANTEIL ROUTING (#59)
 *   §22 Nr. 1 Satz 3 Buchst. a Doppelbuchst. bb EStG: for lifelong private Leibrenten, only the
 *   age-based Ertragsanteil fraction enters the personal-income-tax base.
 *   The caller (netInsurancePayout) pre-multiplies by the fraction and passes
 *   the result as privateInsuranceTaxableAnnual; this branch passes it through
 *   unchanged (no further halving or flat-tax treatment).
 *
 * PRE-2005 ROUTING
 *   §52 Abs. 28 EStG a.F.: qualifying old-law contracts are entirely tax-free for
 *   capital payouts. Even pre-2005 contracts pay Ertragsanteil on Leibrente — that
 *   payout path uses 'ertragsanteil' mode, not 'pre2005'.
 *
 * VERSORGUNGSFREIBETRAG — LUMP-SUM SUPPRESSION
 *   §19 Abs. 2 EStG refers to "laufende Versorgungsbezüge" (ongoing pension payments).
 *   A one-time capital payout (e.g. used as Fünftelregelung context) does not qualify
 *   as a "laufender" Versorgungsbezug. Set `bavIsLumpSum = true` on the components to
 *   suppress the Versorgungsfreibetrag. Callers must handle Fünftelregelung themselves
 *   (they pass lumpSum / 5 as bavPensionAnnual for each of the five years and call the
 *   pipeline twice — for "other" alone and for "other + lumpSum/5").
 *
 * FILING STATUS
 *   - 'single' (Einzelveranlagung): standard §32a Abs. 1 EStG Grundtarif on the zvE.
 *   - 'married' (Zusammenveranlagung, §32a Abs. 5 EStG Splittingtarif):
 *       1. zvE is treated as the JOINT taxable income of both spouses (caller-aggregated).
 *       2. Einkommensteuer = 2 × Grundtarif(zvE / 2).
 *       3. §10c Sonderausgaben-Pauschbetrag uses the doubled married value (72 EUR).
 *       4. Soli uses the doubled Freigrenze (rules.incomeTax.solidarityFreeTaxMarried).
 *     Werbungskosten-Pauschbeträge (§9a Nr. 1b/Nr. 3) are statutorily granted per
 *     spouse who actually receives that source. Because the components describe the
 *     joint household as one stream, the pipeline applies each Pauschbetrag at most
 *     once. This is exact for one-earner couples (where only one spouse receives
 *     Versorgungsbezüge / GRV) and underestimates by up to 102 EUR per shared source
 *     for both-earner couples. Callers that need full per-spouse breakdown should
 *     pre-deduct the second Pauschbetrag from the relevant gross component.
 *
 * WERBUNGSKOSTEN CAPS
 *   Each Pauschbetrag is capped at the corresponding gross income component,
 *   preventing a deduction larger than the income from that source.
 *   - Versorgung cap: bavPensionAnnual (gross)
 *   - Renten cap: statutoryPensionTaxable (after Rentenfreibetrag)
 *   Sonderausgaben-Pauschbetrag is not capped because it applies to the
 *   whole zvE, not a specific income source.
 *
 * KV/PV VORSORGEAUFWENDUNGEN (§10 Abs. 1 Nr. 3 a/b EStG)
 *   Basic KV and PV contributions the retiree bears are deducted in full from
 *   the zvE as Sonderausgaben (always deductible, beyond the §10 Abs. 4
 *   Höchstbetrag). The pipeline does not derive them — callers compute the
 *   KV/PV first (`calculateRetirementKvPv`, PKV premium net of the §106 SGB VI
 *   Zuschuss) and pass the annual total as `deductibleKvPvAnnual`. The §10c
 *   Pauschbetrag covers other Sonderausgaben and is granted in addition.
 *
 * NOT MODELED
 *   - Kirchensteuer (no implementation; note in LEGAL_REVIEW.md)
 *   - Außerordentliche Einkünfte beyond Fünftelregelung
 *   - The 4 % Krankengeld reduction of §10 Abs. 1 Nr. 3 a Satz 4 EStG (retirees have
 *     no Krankengeld entitlement) and Wahlleistungen inside PKV premiums (the full
 *     PKV premium is treated as Basisabsicherung, matching the salary Vorsorgepauschale)
 *   - Sparerpauschbetrag for private insurance (callers pass the gain net of allowances
 *     if applicable; typically not used for insurance lump-sum but documented here)
 */

import type {
  GermanRules,
  RetirementIncomeComponents,
  RetirementKvPvBreakdown,
  RetirementKvPvContext,
  RetirementTaxBreakdown,
} from '../domain'
import {
  besteuerungsanteilGrv,
  legalConstants,
  sonderausgabenPauschbetrag,
  versorgungsfreibetrag,
  werbungskostenPauschalRenten,
  werbungskostenPauschalVersorgungsbezuege,
} from '../rules/legalConstants'
import { calculateIncomeTax2026, calculateSolidarityTax } from './tax'

export function calculateRetirementTax(
  components: RetirementIncomeComponents,
  rules: GermanRules,
  filingStatus: 'single' | 'married' = 'single',
): RetirementTaxBreakdown {
  const {
    statutoryPensionAnnual,
    bavPensionAnnual,
    bavIsLumpSum,
    privateInsuranceTaxableAnnual,
    privateInsuranceTaxMode,
    privateInsuranceContributions,
    otherTaxableAnnual,
    deductibleKvPvAnnual = 0,
    retirementYear,
  } = components

  // -------------------------------------------------------------------------
  // 1. Statutory pension → apply Besteuerungsanteil (§22 Nr. 1 Satz 3a aa EStG)
  // -------------------------------------------------------------------------
  const besteuerungsanteil = besteuerungsanteilGrv(retirementYear)
  const statutoryPensionTaxable = statutoryPensionAnnual * besteuerungsanteil

  // -------------------------------------------------------------------------
  // 2. bAV pension → apply Versorgungsfreibetrag + Zuschlag (§19 Abs. 2 EStG)
  //    Suppressed for lump-sum context (one-time payout is not "laufend").
  // -------------------------------------------------------------------------
  let bavPensionTaxable: number
  if (bavIsLumpSum || bavPensionAnnual <= 0) {
    bavPensionTaxable = Math.max(0, bavPensionAnnual)
  } else {
    const vfb = versorgungsfreibetrag(retirementYear)
    const rawFreibetrag = bavPensionAnnual * vfb.prozent
    const cappedFreibetrag = Math.min(rawFreibetrag, vfb.hoechstbetrag)
    // Zuschlag is unconditional (not limited by the Hoechstbetrag cap — it is additive).
    const totalAllowance = cappedFreibetrag + vfb.zuschlag
    bavPensionTaxable = Math.max(0, bavPensionAnnual - totalAllowance)
  }

  // -------------------------------------------------------------------------
  // 3. Private insurance → routing by tax mode
  //
  //    Single-instance path: route the singleton (privateInsuranceTaxableAnnual,
  //    privateInsuranceTaxMode) through the per-mode rules.
  //
  //    Multi-instance path (combine-mode, Group G issue 08): when
  //    `privateInsuranceContributions` is set, iterate the list and apply each
  //    entry's mode independently. Each mode's contribution to the personal
  //    base / Abgeltungsteuer line accumulates separately. The singleton
  //    fields are ignored in this path.
  // -------------------------------------------------------------------------
  let privateInsuranceTaxable = 0
  let abgeltungsteuerOnPrivateInsurance = 0

  const applyInsuranceContribution = (amount: number, mode: typeof privateInsuranceTaxMode): void => {
    const safeAmount = Math.max(0, amount)
    if (mode === 'pre2005') {
      // Entirely tax-free for capital payouts; nothing enters either base.
      // Note: even pre-2005 contracts pay Ertragsanteil on Leibrente — that path uses 'ertragsanteil' instead.
      return
    }
    if (mode === 'abgeltungsteuer') {
      // Full gain taxed at flat 25 % + Soli; removed from personal-income-tax base.
      const flatTax = safeAmount * rules.capitalGains.taxRate
      abgeltungsteuerOnPrivateInsurance += flatTax + flatTax * rules.capitalGains.solidarityRate
      return
    }
    if (mode === 'ertragsanteil') {
      // §22 Nr. 1 Satz 3 Buchst. a Doppelbuchst. bb EStG: Ertragsanteil enters the personal-income-tax base directly.
      // The amount must already be (grossMonthlyPayout × 12 × ertragsanteil);
      // no further reduction — the age-based fraction is the statutory taxable share.
      privateInsuranceTaxable += safeAmount
      return
    }
    // halbeinkuenfte: only half the gain enters the personal-income-tax base (§20 Abs. 1 Nr. 6).
    privateInsuranceTaxable += safeAmount * legalConstants.insurance.halbeinkuenfteFactor
  }

  if (privateInsuranceContributions && privateInsuranceContributions.length > 0) {
    for (const entry of privateInsuranceContributions) {
      applyInsuranceContribution(entry.amount, entry.mode)
    }
  } else {
    applyInsuranceContribution(privateInsuranceTaxableAnnual, privateInsuranceTaxMode)
  }

  // -------------------------------------------------------------------------
  // 4. Werbungskosten-Pauschbeträge (§9a EStG)
  //    Each cap applies against its respective source gross/taxable amount.
  // -------------------------------------------------------------------------

  // §9a Nr. 1b: applies if there are any Versorgungsbezüge (bAV pension > 0).
  // Cap: cannot exceed the gross bAV pension (no deduction beyond source income).
  const werbungskostenVersorgung =
    bavPensionAnnual > 0
      ? Math.min(werbungskostenPauschalVersorgungsbezuege, bavPensionAnnual)
      : 0

  // §9a Nr. 3: applies if there is any statutory pension / "sonstige Einkünfte aus Renten".
  // Cap: cannot exceed the taxable statutory pension amount.
  const werbungskostenRenten =
    statutoryPensionAnnual > 0
      ? Math.min(werbungskostenPauschalRenten, statutoryPensionTaxable)
      : 0

  // §10c: Sonderausgaben-Pauschbetrag — single filer: 36 EUR.
  const sonderausgaben = sonderausgabenPauschbetrag[filingStatus]

  // §10 Abs. 1 Nr. 3 a/b EStG: basic KV/PV contributions, deductible in full.
  const vorsorgeaufwendungenKvPv = Math.max(0, deductibleKvPvAnnual)

  // -------------------------------------------------------------------------
  // 5. Zu versteuerndes Einkommen (zvE)
  // -------------------------------------------------------------------------
  const grossPersonalBase =
    statutoryPensionTaxable +
    bavPensionTaxable +
    privateInsuranceTaxable +
    otherTaxableAnnual

  const totalDeductions =
    werbungskostenVersorgung + werbungskostenRenten + sonderausgaben + vorsorgeaufwendungenKvPv

  const zuVersteuerndesEinkommen = Math.max(0, grossPersonalBase - totalDeductions)

  // -------------------------------------------------------------------------
  // 6. Income tax and Soli on zvE
  //    'married' applies the §32a Abs. 5 EStG Splittingtarif: 2 × Grundtarif(zvE / 2).
  //    Soli uses the doubled Freigrenze for joint assessment.
  // -------------------------------------------------------------------------
  const einkommensteuer =
    filingStatus === 'married'
      ? 2 * calculateIncomeTax2026(zuVersteuerndesEinkommen / 2, rules)
      : calculateIncomeTax2026(zuVersteuerndesEinkommen, rules)
  const solidaritaetszuschlag = calculateSolidarityTax(einkommensteuer, rules, filingStatus)

  // -------------------------------------------------------------------------
  // 7. Totals
  // -------------------------------------------------------------------------
  const totalTaxAnnual = einkommensteuer + solidaritaetszuschlag + abgeltungsteuerOnPrivateInsurance

  const totalPrivateInsuranceGross = privateInsuranceContributions && privateInsuranceContributions.length > 0
    ? privateInsuranceContributions.reduce((sum, entry) => sum + Math.max(0, entry.amount), 0)
    : Math.max(0, privateInsuranceTaxableAnnual)

  const netRetirementIncomeAnnual =
    statutoryPensionAnnual +
    bavPensionAnnual +
    otherTaxableAnnual +
    totalPrivateInsuranceGross -
    totalTaxAnnual

  return {
    statutoryPensionTaxable,
    bavPensionTaxable,
    privateInsuranceTaxable,
    otherTaxable: otherTaxableAnnual,
    werbungskostenVersorgung,
    werbungskostenRenten,
    sonderausgaben,
    vorsorgeaufwendungenKvPv,
    zuVersteuerndesEinkommen,
    einkommensteuer,
    solidaritaetszuschlag,
    abgeltungsteuerOnPrivateInsurance,
    totalTaxAnnual,
    netRetirementIncomeAnnual,
  }
}

/**
 * BBG-aware KV/PV contribution calculation across multiple retirement income sources. (#47)
 *
 * Design decisions:
 *
 * KV FREIGRENZE + FREIBETRAG (§226 Abs. 2 SGB V, KVdR only):
 *   Satz 1: Versorgungsbezüge owe KV only when their AGGREGATE exceeds 1/20 of the monthly
 *   Bezugsgröße (Freigrenze). Satz 2: the Freibetrag of the same amount is deducted only from
 *   Betriebsrenten (§229 Abs. 1 Satz 1 Nr. 5 SGB V — the bAV channel), capped at that income.
 *   Versorgungswerk / Beamtenpension (`otherMonthlyVersorgungsbezuege`, Nr. 1 / Nr. 3) count
 *   toward the Freigrenze but get no Freibetrag.
 *
 * PV FREIGRENZE (§57 Abs. 1 SGB XI):
 *   The Freigrenze is all-or-nothing on the AGGREGATE of Versorgungsbezüge per month.
 *   Below the Freigrenze: zero PV on ALL Versorgungsbezüge. Above: the full aggregate
 *   amount is subject to PV (no deduction — Freigrenze, not Freibetrag). Per-source PV is
 *   then split proportionally to each source's share of the aggregate.
 *
 * STATUTORY PENSION KV (§249a SGB V / §106 SGB VI):
 *   For KVdR members: the pensioner pays the employee half of healthRate (the Rentenversicherung
 *   carries the other half, §249a SGB V). Effective rate = healthRate / 2.
 *   For freiwillig Versicherte: §240 SGB V charges the full healthRate on the pension, and the
 *   DRV pays a Zuschuss of half of (allgemeiner + kassenindividueller Zusatzbeitragssatz) ×
 *   Zahlbetrag (§106 Abs. 1/2 SGB VI). The net burden on the pension is therefore the same half
 *   rate; the subsidy is reported separately as `statutoryPensionKvSubsidyMonthly`. Above the
 *   BBG the capped §240 contribution is apportioned proportionally across sources, but the
 *   subsidy stays based on the unscaled Zahlbetrag der Rente (§106 Abs. 2 SGB VI) and is
 *   subtracted once (the §106 Abs. 3 SGB VI half-premium ceiling applies only to private
 *   insurance). The subsidy nets on the GRV line only, which may turn negative when the scaled
 *   GRV share falls below it; the other KV lines never depend on the subsidy. Other income
 *   stays at the full §240 rate.
 *
 * STATUTORY PENSION PV:
 *   The Versorgungsträger (DRV) does not pay an employer share of PV. The pensioner pays
 *   the full careRate on statutory pension in both KVdR and freiwillig scenarios.
 *
 * BBG APPORTIONMENT (§224 Abs. 1 SGB V by analogy):
 *   When the uncapped aggregate assessment base exceeds the monthly BBG (5,812.50 EUR in 2026),
 *   per-source amounts are scaled down proportionally so the capped totals sum to
 *   BBG × applicable rate. Proportional scaling is administratively analogous to the
 *   multi-employer apportionment in §22 Abs. 1 SGB IV and §6 Abs. 7 SGB V.
 *   (Documented choice — see LEGAL_REVIEW.md §"Retirement KV/PV (#47)".)
 *
 * FREIWILLIG VERSICHERTE — PRIVATE INSURANCE:
 *   Private insurance Renten are NOT Versorgungsbezüge under §229 SGB V but are subject to
 *   KV/PV for freiwillig Versicherte under §240 SGB V (full income basis up to BBG).
 *   Pass these via `freiwilligOtherMonthlyIncome`; ignored for KVdR members.
 *
 * MINDESTBEITRAG:
 *   The minimum contribution (Mindestbeitrag) for freiwillig Versicherte (§240 Abs. 4 SGB V)
 *   is not modeled. This function may produce zero contributions for very low incomes, which
 *   would be corrected upward in reality. Documented simplification in LEGAL_REVIEW.md.
 */
export function calculateRetirementKvPv(ctx: RetirementKvPvContext): RetirementKvPvBreakdown {
  const {
    bavMonthlyVersorgungsbezuege,
    otherMonthlyVersorgungsbezuege,
    monthlyStatutoryPension,
    freiwilligOtherMonthlyIncome,
    isFreiwilligVersichert,
    kvFreibetragVersorgungMonthly,
    pvFreigrenzeVersorgungMonthly,
    monthlyKvPvBbg,
    monthlyPvBbg = monthlyKvPvBbg,
    healthRate,
    careRate,
  } = ctx

  // -------------------------------------------------------------------------
  // 1. KV on Versorgungsbezüge (§226 Abs. 2 SGB V)
  //    One Freibetrag applied to the aggregate of all Versorgungsbezüge, then
  //    the KV-relevant excess is split proportionally back to each source.
  //    Retiree pays the FULL healthRate on Versorgungsbezüge (§249a SGB V — no
  //    employer/Versorgungsträger half for KV on Versorgungsbezüge).
  //
  //    IMPORTANT: §226 Abs. 2 SGB V Freibetrag applies ONLY to KVdR-Pflichtversicherte
  //    (§5 Abs. 1 Nr. 11 SGB V). For freiwillig Versicherte under §240 SGB V, the full
  //    amount of all income is the assessment base — no Freibetrag.
  //
  //    Similarly, the PV Freigrenze (§57 Abs. 1 SGB XI) applies only in the context of
  //    compulsory KVdR membership. For freiwillig Versicherte, the full care-contribution
  //    base is all income up to the BBG (§57 Abs. 4 SGB XI → §240 SGB V by reference).
  //    We maintain the Freigrenze for consistency but the freiwillig KV/PV path below
  //    routes through freiwilligBase rather than the Versorgungsbezüge fields.
  // -------------------------------------------------------------------------
  const totalVersorgungsbezuege = Math.max(0, bavMonthlyVersorgungsbezuege) +
    Math.max(0, otherMonthlyVersorgungsbezuege)
  // KVdR only (§226 Abs. 2 SGB V): aggregate Freigrenze (Satz 1), then the
  // Freibetrag on the Betriebsrente alone (Satz 2), capped at that income.
  const bavVersorgung = Math.max(0, bavMonthlyVersorgungsbezuege)
  const otherVersorgung = Math.max(0, otherMonthlyVersorgungsbezuege)
  const aboveKvFreigrenze = totalVersorgungsbezuege > kvFreibetragVersorgungMonthly
  const bavKvVersorgungBase = isFreiwilligVersichert
    ? bavVersorgung
    : aboveKvFreigrenze ? Math.max(0, bavVersorgung - kvFreibetragVersorgungMonthly) : 0
  const otherKvVersorgungBase = isFreiwilligVersichert || aboveKvFreigrenze ? otherVersorgung : 0

  // Per-source proportional share of the Versorgungsbezüge (PV split below)
  const versorgungShareBav = totalVersorgungsbezuege > 0
    ? bavVersorgung / totalVersorgungsbezuege
    : 0
  const versorgungShareOther = totalVersorgungsbezuege > 0
    ? otherVersorgung / totalVersorgungsbezuege
    : 0

  // -------------------------------------------------------------------------
  // 2. PV on Versorgungsbezüge (§57 Abs. 1 SGB XI, all-or-nothing Freigrenze)
  //    PV-relevant Versorgungsbezüge aggregate (no deduction — Freigrenze):
  //    below Freigrenze → 0 for all; above → full aggregate at careRate.
  // -------------------------------------------------------------------------
  const pvRelevantVersorgung = isFreiwilligVersichert
    ? totalVersorgungsbezuege
    : totalVersorgungsbezuege > pvFreigrenzeVersorgungMonthly
      ? totalVersorgungsbezuege
      : 0

  const bavPvVersorgungBase = pvRelevantVersorgung * versorgungShareBav
  const otherPvVersorgungBase = pvRelevantVersorgung * versorgungShareOther

  // -------------------------------------------------------------------------
  // 3. KV on statutory pension: net half rate in both statuses.
  //    KVdR: §249a SGB V employee share. Freiwillig: full §240 SGB V rate less
  //    the §106 Abs. 2 SGB VI Zuschuss (half), computed in step 7.
  //    PV on statutory pension: full careRate in both cases — no PV subsidy
  //    (§59 Abs. 1 and 4 SGB XI).
  // -------------------------------------------------------------------------
  const freiwilligSubsidyShare = isFreiwilligVersichert
    ? legalConstants.retirementGkv.freiwilligPensionKvSubsidyShare
    : 0
  const statutoryPensionKvHalfRate = isFreiwilligVersichert
    ? healthRate * (1 - freiwilligSubsidyShare)
    : healthRate / 2
  const statutoryPensionKvBase = Math.max(0, monthlyStatutoryPension)
  const statutoryPensionPvBase = Math.max(0, monthlyStatutoryPension)

  // -------------------------------------------------------------------------
  // 4. KV/PV on other income for freiwillig Versicherte only (§240 SGB V)
  // -------------------------------------------------------------------------
  const freiwilligBase = isFreiwilligVersichert ? Math.max(0, freiwilligOtherMonthlyIncome) : 0

  // -------------------------------------------------------------------------
  // 5. Uncapped totals (used as scaling reference and diagnostic output)
  //    For KV: Versorgungsbezüge base × fullRate + statutory × halfOrFullRate + freiwillig × fullRate
  //    For PV: all bases × careRate
  // -------------------------------------------------------------------------
  const uncappedKvMonthly =
    bavKvVersorgungBase * healthRate +
    otherKvVersorgungBase * healthRate +
    statutoryPensionKvBase * statutoryPensionKvHalfRate +
    freiwilligBase * healthRate

  const uncappedPvMonthly =
    bavPvVersorgungBase * careRate +
    otherPvVersorgungBase * careRate +
    statutoryPensionPvBase * careRate +
    freiwilligBase * careRate

  // -------------------------------------------------------------------------
  // 6. BBG cap via proportional scaling
  //
  //    The KV assessment base is capped at monthlyKvPvBbg; the PV base at monthlyPvBbg
  //    (§55 Abs. 2 SGB XI; defaults to the KV ceiling, which it equalled through 2026).
  //    We compute an "uncapped assessment base" for each tax separately (accounting for the
  //    different effective rates per source) and then scale down if it exceeds BBG.
  //
  //    For KV:
  //      uncapped KV assessment base = bavKvVersorgungBase + otherKvVersorgungBase
  //                                   + statutoryPensionKvBase (weighted by halfOrFull)
  //                                   + freiwilligBase
  //    Simplification: since sources have different per-unit KV rates (full vs. half on
  //    GRV), we work with the total *contribution amounts* and scale those proportionally.
  //
  //    Scale factor = min(1, BBG_contributions / uncapped_contributions)
  //    where BBG_contributions = BBG × weighted_avg_rate (already implicit in uncappedKV).
  //    Actually simpler: scale each contribution amount proportionally so their SUM =
  //    min(uncappedKV, BBG_max_contribution_at_applicable_rate).
  //
  //    But since sources have different rates, the cleanest approach is:
  //    if uncappedKvMonthly ≤ BBG × healthRate → no cap needed
  //    else scale each per-source KV contribution proportionally:
  //      scaled_source = source_contribution × (cappedTotal / uncappedTotal)
  //
  //    The "cap" for KV is: total_KV_contributions ≤ effectiveCapKv
  //    where effectiveCapKv is not simply BBG × healthRate because the GRV portion uses
  //    halfRate. We cap the underlying assessment bases instead:
  //      aggregate assessment base = bavKvVersorgungBase + otherKvVersorgungBase
  //                                  + statutoryPensionKvBase + freiwilligBase
  //    Cap: aggregate_base ≤ monthlyKvPvBbg
  //    If over: scale = monthlyKvPvBbg / aggregate_base
  //    Apply scale to each base, then multiply by the source's own rate.
  //
  //    Same logic for PV, using the PV aggregate bases and monthlyPvBbg.
  // -------------------------------------------------------------------------

  // KV aggregate assessment base (before applying rates)
  const kvAggregateBase =
    bavKvVersorgungBase +
    otherKvVersorgungBase +
    statutoryPensionKvBase +
    freiwilligBase

  const kvScale = kvAggregateBase > monthlyKvPvBbg
    ? monthlyKvPvBbg / kvAggregateBase
    : 1

  // PV aggregate assessment base (Versorgungsbezüge after Freigrenze; statutory pension; freiwillig other)
  const pvAggregateBase =
    bavPvVersorgungBase +
    otherPvVersorgungBase +
    statutoryPensionPvBase +
    freiwilligBase

  const pvScale = pvAggregateBase > monthlyPvBbg
    ? monthlyPvBbg / pvAggregateBase
    : 1

  // -------------------------------------------------------------------------
  // 7. Apply scaled bases × rates to get final per-source monthly deductions
  // -------------------------------------------------------------------------
  // Freiwillig: the §240 contribution apportioned to the GRV is charged at the
  // full rate (the BBG caps the contribution, §240 SGB V), then the §106 Abs. 2
  // SGB VI Zuschuss is subtracted once. The Zuschuss is half the rate applied
  // to the full Zahlbetrag der Rente: other income pushing the household above
  // the BBG must not shrink it, and the half-premium ceiling of §106 Abs. 3
  // SGB VI applies only to privately insured pensioners. The Zuschuss is
  // netted on the GRV line only: the other KV lines stay the plain §240
  // contribution, so callers that read a single source line (per-channel
  // payout helpers stacking other income into `monthlyStatutoryPension` for
  // BBG headroom) never see a subsidy that belongs to the GRV. When the BBG
  // scale leaves less GRV-apportioned KV than the Zuschuss, the GRV line turns
  // negative — the DRV pays out more than the GRV share of the capped
  // contribution — and the household total stays exact.
  const statutoryPensionKvGrossMonthly = isFreiwilligVersichert
    ? statutoryPensionKvBase * kvScale * healthRate
    : statutoryPensionKvBase * kvScale * statutoryPensionKvHalfRate
  const statutoryPensionKvSubsidyMonthly = statutoryPensionKvBase * healthRate * freiwilligSubsidyShare
  const freiwilligOtherKvMonthly = freiwilligBase * kvScale * healthRate
  const otherVersorgungsbezuegeKvMonthly = otherKvVersorgungBase * kvScale * healthRate
  const bavKvMonthly = bavKvVersorgungBase * kvScale * healthRate
  const statutoryPensionKvMonthly = statutoryPensionKvGrossMonthly - statutoryPensionKvSubsidyMonthly

  const bavPvMonthly = bavPvVersorgungBase * pvScale * careRate
  const otherVersorgungsbezuegePvMonthly = otherPvVersorgungBase * pvScale * careRate
  const statutoryPensionPvMonthly = statutoryPensionPvBase * pvScale * careRate
  const freiwilligOtherPvMonthly = freiwilligBase * pvScale * careRate

  const totalKvMonthly =
    bavKvMonthly +
    otherVersorgungsbezuegeKvMonthly +
    statutoryPensionKvMonthly +
    freiwilligOtherKvMonthly

  const totalPvMonthly =
    bavPvMonthly +
    otherVersorgungsbezuegePvMonthly +
    statutoryPensionPvMonthly +
    freiwilligOtherPvMonthly

  return {
    bavKvMonthly,
    bavPvMonthly,
    otherVersorgungsbezuegeKvMonthly,
    otherVersorgungsbezuegePvMonthly,
    statutoryPensionKvMonthly,
    statutoryPensionKvSubsidyMonthly,
    statutoryPensionPvMonthly,
    freiwilligOtherKvMonthly,
    freiwilligOtherPvMonthly,
    totalKvMonthly,
    totalPvMonthly,
    uncappedKvMonthly,
    uncappedPvMonthly,
  }
}
