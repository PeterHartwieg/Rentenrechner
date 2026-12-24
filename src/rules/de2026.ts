import type { GermanRules } from '../domain'
import { legalConstants } from './legalConstants'
import {
  PROJECTION_ASSUMPTION,
  REPLAY_LIMITATIONS,
  TAX_CALCULATION_MODEL,
} from './ruleMetadata'
import type { RuleSetMetadata } from './ruleMetadata'

// Cohort helpers (besteuerungsanteilGrv, versorgungsfreibetrag) and
// Pauschbetrag constants live in `legalConstants.ts` — they are cross-year
// by nature (parametrised tables / values that change only on law amendment),
// so pinning them to the year-named file would make the active-rule swap-point
// (`src/rules/active.ts`) drift silently when the year rolls forward.

export const de2026Rules: GermanRules = {
  year: 2026,
  employeeAllowance: 1_230,
  specialExpensesAllowance: 36,
  // §24b EStG 2026 Entlastungsbetrag für Alleinerziehende (Steuerklasse II).
  // Source: §24b Abs. 2 EStG: 4,260 EUR base (first child) + 240 EUR per additional child.
  // https://www.gesetze-im-internet.de/estg/__24b.html
  entlastungsbetragAlleinerziehende: 4_260,
  entlastungsbetragAlleinerziehendePro: 240,
  // Altersvorsorgedepot 2027 — Altersvorsorgereformgesetz vom 26.05.2026
  // (BGBl. 2026 I Nr. 156; verkündet 2026-05-29).
  altersvorsorgedepot: {
    productStartYear: 2027,
    specialExpenseOwnContributionCap: 1_800,
    contractContributionCapAnnual: 6_840,
    // § 86 EStG i.d.F. des Altersvorsorgereformgesetzes (BGBl. 2026 I Nr. 156,
    // verkündet 2026-05-29): ab Beitragsjahr 2027 gibt es Zulagen nur bei einem
    // Mindesteigenbeitrag von 120 €/Jahr. Weggefallen ist die alte Berechnung
    // (4 % des Vorjahreseinkommens minus Zulagen), nicht der Mindesteigenbeitrag.
    minimumOwnContributionAnnual: 120,
    // Separate reform-law indirect eligibility gate; not the allowance floor.
    indirectEligibilityMinimumAnnual: 120,
    basicAllowanceTier1MaxContribution: 360,
    basicAllowanceTier1Rate: 0.50,
    basicAllowanceTier2MaxContribution: 1_800,
    basicAllowanceTier2Rate: 0.25,
    basicAllowanceMax: 540,
    indirectSpouseBasicAllowanceMax: 175,
    careerStarterBonus: 200,
    careerStarterMaxAge: 24,
    childAllowanceRate: 1.0,
    childAllowanceMax: 300,
    standarddepotEffektivkostenCap: 0.01,
    glidepathHighRiskMax5YearsBefore: 0.50,
    glidepathHighRiskMax2YearsBefore: 0.30,
    payoutMinAge: 65,
    payoutMaxFirstAge: 70,
    partialCapitalMaxPct: 0.30,
    payoutPlanMinEndAge: 85,
    transferCostOldProviderWithin5YearsEUR: 150,
    transferCostNewProviderEUR: 150,
    // Descriptive limits shown on the AV-Depot law/provider pages; no engine
    // consumer yet. Altersvorsorgereformgesetz (BGBl. 2026 I Nr. 156).
    // § 10a EStG: self-employed savers are eligible while under this age.
    selfEmployedEligibilityAgeLimit: 67,
    // § 82 Abs. 5 EStG: only the first two contracts concluded after 2026 are subsidised.
    maxSubsidisedNewContracts: 2,
    // § 87 Abs. 1, § 89 Abs. 1 Satz 3 EStG: the Zulage is paid for at most two
    // contracts per contribution year; without a choice, the two with the
    // highest Altersvorsorgebeiträge.
    maxAllowanceRecipientContracts: 2,
    // § 10a Abs. 3 EStG i.d.F. Altersvorsorgereformgesetz (BGBl. 2026 I Nr. 156):
    // with an indirectly eligible spouse, the directly eligible spouse's 1 800 EUR
    // own-contribution ceiling rises by 120 EUR for the spouse's own payments.
    indirectSpouseDeductionIncreaseAnnual: 120,
    // § 1 Abs. 1 AltZertG: Garantieprodukt guarantee levels (share of contributions + allowances).
    guaranteeLevelPartial: 0.80,
    guaranteeLevelFull: 1.0,
    // § 1 Abs. 1b AltZertG: highest permitted risk class of eligible funds.
    maxRiskClass: 5,
    // § 1 Abs. 1c AltZertG: the Standarddepot holds two provider-defined funds.
    standarddepotFundCount: 2,
    // Standarddepot glidepath checkpoints, in years before payout start.
    glidepathFirstCheckpointYearsBefore: 5,
    glidepathSecondCheckpointYearsBefore: 2,
    // § 1 Abs. 1 AltZertG: transfer-cost window after contract start (years).
    transferCostWindowYears: 5,
    // § 1 Abs. 1 AltZertG: notice period for a provider switch (months, to quarter end).
    terminationNoticeMonths: 3,
  },
  incomeTax: {
    basicAllowance: 12_348,
    firstProgressionEnd: 17_799,
    secondProgressionEnd: 69_878,
    topTaxStart: 277_826,
    // §32a Abs. 1 Satz 2 EStG Grundtarif formula coefficients for 2026, named
    // by their role in the expanded polynomial (quadratic / linear / constant).
    // Re-issued with the zone boundaries every assessment period; pinned by
    // the BMF tariff goldens in src/test/externalGoldenFixtures.ts.
    tariff: {
      zoneBQuadratic: 914.51,
      zoneBLinear: 1_400,
      zoneCQuadratic: 173.1,
      zoneCLinear: 2_397,
      zoneCConstant: 1_034.87,
      proportionalRate: 0.42,
      proportionalDeduction: 11_135.63,
      topRate: 0.45,
      topRateDeduction: 19_470.38,
      progressionDenominator: 10_000,
    },
    // §3 Abs. 3 SolzG: Soli-Freigrenze 2026.
    // Einzelveranlagung 20,350 EUR; Zusammenveranlagung 40,700 EUR (= 2 × Einzelveranlagung).
    // Source: SolzG 1995 i.d.F. d. JStG 2024 (Anhebung 1.1.2026).
    //   https://www.gesetze-im-internet.de/solzg_1995/__3.html
    solidarityFreeTax: 20_350,
    solidarityFreeTaxMarried: 40_700,
  },
  socialSecurity: {
    pensionCapYear: 101_400,
    healthCareCapYear: 69_750,
    // §55 Abs. 2 SGB XI Pflege-BBG: in 2026 identical to the KV-BBG (§6 Abs. 7 SGB V,
    // SVBezGrV 2026 §2 Abs. 2, BGBl. 2025 I Nr. 278). Split out as its own field in
    // revision 4 because the two ceilings diverge from 2027 (see de2027.ts); no value change.
    careCapYear: 69_750,
    pensionEmployeeRate: 0.093,
    pensionEmployerRate: 0.093,
    unemploymentEmployeeRate: 0.013,
    unemploymentEmployerRate: 0.013,
    healthGeneralRate: 0.146,
    // §242a SGB V, BAnz AT 10.11.2025 B7; §106(3) SGB VI PKV subsidy.
    healthAverageAdditionalRate: 0.029,
    // ermäßigter Beitragssatz (§243 SGB V, without Krankengeld entitlement): used in §39b EStG Vorsorgepauschale
    healthReducedRate: 0.14,
    careEmployeeBaseRate: 0.018,
    careEmployeeChildlessRate: 0.024,
    careEmployerRate: 0.018,
    careRetirementChildlessRate: 0.042,
    // §226(2) SGB V KV-Freibetrag (= §57(1) SGB XI PV-Freigrenze): 1/20 of monthly Bezugsgröße West 2026 (3,955 EUR)
    kvFreibetragVersorgungMonthly: 197.75,
    // KV/PV Beitragsbemessungsgrenze monthly ceiling (§6 Abs. 7 SGB V / §55 Abs. 2 SGB XI).
    // = healthCareCapYear / 12 = 69,750 / 12 = 5,812.50 EUR/month.
    // Source: BMAS BBG-Bekanntmachung 2026 (Verordnung über maßgebende Rechengrößen der
    //   Sozialversicherung für 2026 (SVBezGrV 2026), BGBl. 2025 I Nr. 278, §2 Abs. 2) — 69,750 EUR/year.
    //   https://www.bundesgesundheitsministerium.de/beitraege
    healthAndCareCapMonth: 5_812.50,
    // §55 Abs. 2 SGB XI Pflege-BBG monthly = careCapYear / 12 (identical to KV in 2026).
    careCapMonth: 5_812.50,
    // Bezugsgröße West 2026 nach §18 Abs. 1 SGB IV
    bezugsgroesseMonthly: 3_955,
    // SGB VI Anlage 1: vorläufiges Durchschnittsentgelt 2026 — denominator for Entgeltpunkte.
    // Source: SVBezGrV 2026 §3 Abs. 2 (BGBl. 2025 I Nr. 278).
    durchschnittsentgelt: 51_944,
    // Aktueller Rentenwert. The value steps up mid-year per §69 SGB VI:
    //   2026-01-01 .. 2026-06-30: 40.79 EUR/EP
    //   2026-07-01 onwards:       42.52 EUR/EP
    // The calculator treats this as constant across the projection horizon, so we
    // use the announced post-July 2026 value for forward-looking projections.
    //
    // Validation note:
    //   The DRV Rentenschätzer page still shows 40.79 EUR/EP before 2026-07-01.
    //   Do not use that page as a direct equality oracle for this field until the
    //   post-July value is live, or split the rules into period-specific values.
    //
    // Source: BMAS Rentenwertbestimmungsverordnung 2026 / Rentenanpassung 2026.
    aktuellerRentenwert: 42.52,
  },
  bav: {
    taxFreePctOfPensionCap: 0.08,
    socialSecurityFreePctOfPensionCap: 0.04,
    statutoryEmployerSubsidyPct: 0.15,
  },
  basisrente: {
    // §10 Abs. 3 EStG 2026: Höchstbetrag for Schicht-1 Vorsorgeaufwendungen.
    // Anchored to 2 × (pensionCapYear West × Gesamtbeitragssatz GRV).
    // 2 × 101,400 × 18.6% / 2 is the employee equivalent but the statutory cap
    // is higher because it covers both employee AND employer shares together.
    // Statutory value for 2026: 30,826 EUR (Einzelveranlagung).
    // Source: §10 Abs. 3 Satz 1 EStG i.d.F. ab 2023.
    schicht1CapSingle: 30_826,
    // §10 Abs. 3 EStG: 100% deductible from 2023 onwards (Wachstumschancengesetz fast-tracked
    // the original 2025 milestone to 2023; no further progression needed).
    deductibleFraction: 1.0,
  },
  // Legacy Riester / Altersvorsorgevertrag old-law constants for 2026.
  // Source: §84–§86 EStG, §10a EStG (Altersvorsorgezulagenrecht).
  // No new Riester contracts from 2027 under the Altersvorsorgereformgesetz; existing contracts continue.
  // https://www.gesetze-im-internet.de/estg/__84.html
  // https://www.gesetze-im-internet.de/estg/__85.html
  // https://www.gesetze-im-internet.de/estg/__86.html
  // https://www.gesetze-im-internet.de/estg/__10a.html
  riester: {
    // §84 EStG: Grundzulage 175 EUR/year for directly eligible savers.
    // Source: §84 Satz 1 EStG i.d.F. 2021 (raised from 154 to 175 via Jahressteuergesetz 2018).
    grundzulage: 175,
    // §85 Abs. 1 EStG: Kinderzulage 185 EUR/year for children born before 2008.
    childAllowancePre2008: 185,
    // §85 Abs. 1 EStG: Kinderzulage 300 EUR/year for children born from 2008 onwards.
    childAllowancePost2007: 300,
    // §84 EStG: one-time Berufseinsteiger-Bonus 200 EUR for savers under 25 at contract start.
    careerStarterBonus: 200,
    // Maximum age (inclusive) for career-starter bonus: under 25 = age ≤ 24.
    careerStarterMaxAge: 24,
    // §86 Abs. 1 EStG: Mindesteigenbeitrag = max(Sockelbetrag, 4% × RV-Pflichtentgelt − Zulagen).
    minEigenbeitragPct: 0.04,
    // §86 Abs. 1 Satz 4 EStG: direct saver's Sockelbetrag 60 EUR/year.
    sockelbetrag: 60,
    // §79 Satz 2 Nr. 4: separate indirect-eligibility minimum, version through
    // 2026; preserved for legacy contracts by §52 Abs. 50a.
    indirectEligibilityMinimumAnnual: 60,
    // §10a Abs. 1 EStG: annual Sonderausgabenabzug cap = 2,100 EUR (own contribution + allowances).
    annualCapInclAllowances: 2_100,
    // Legacy §10a Abs. 3 Satz 3 EStG, shared direct/indirect deduction increase.
    indirectSpouseDeductionIncreaseAnnual: 60,
    // AltZertG: an Auszahlungsplan must run at least through age 85.
    payoutPlanMinEndAge: 85,
  },
  capitalGains: {
    taxRate: 0.25,
    // Aliases `legalConstants.soli.rate` — one 5.5 % definition across tax paths.
    solidarityRate: legalConstants.soli.rate,
    saverAllowance: 1_000,
    // BMF Basiszins nach §203 BewG für Vorabpauschale 2026: 3.20 % (BMF-Schreiben 2026-01-13)
    basiszins: 0.032,
  },
}

// ---------------------------------------------------------------------------
// Provenance metadata for this rule set (#376).
//
// Kept next to the values it describes so the annual update touches both in
// one commit. When de2027.ts is added, copy this block and update ruleSetId,
// ruleYear, revision, effectiveFrom and the sources. Any same-year amendment
// bumps `revision` and re-points the affected `source` in the same commit.
// Scope covers the tax areas routed through src/engine/tax.ts only. Shape
// and shared caveats: `ruleMetadata.ts`.
// ---------------------------------------------------------------------------

export const de2026RulesMetadata: RuleSetMetadata = {
  ruleSetId: 'de2026',
  ruleYear: 2026,
  // Revision 4 (2026-11-29, #488): the Pflege-BBG became its own field
  // (careCapYear / careCapMonth, same 69,750 EUR value) so the 2027 KV/PV
  // split can be expressed. No 2026 value changed; the content fingerprint did.
  revision: 4,
  calculationModel: TAX_CALCULATION_MODEL,
  scope:
    'Covers the tax areas routed through src/engine/tax.ts and their rule inputs ' +
    '(income-tax tariff, solidarity surcharge, capital gains). Not a snapshot of the ' +
    'whole engine: other rule areas carry inline citations in this file, and payroll / ' +
    'retirement / cohort logic lives in its own modules with their own citations.',
  areas: [
    {
      area: 'incomeTax',
      statute: '§32a EStG — Grundfreibetrag and zone boundaries for assessment period 2026',
      source:
        'Pinned via BMF tariff and BMF Einkommensteuer-Rechner captures recorded 2026-05-02 ' +
        '(src/test/externalGoldenFixtures.ts); citation as used in this repo: ' +
        'https://www.gesetze-im-internet.de/estg/__32a.html',
      effectiveFrom: '2026-01-01',
      pinnedBy: 'external-golden',
    },
    {
      area: 'incomeTax.tariff',
      statute: '§32a Abs. 1 Satz 2 EStG — per-zone Grundtarif formula coefficients',
      source:
        'Pinned via the same BMF captures (incomeTax2026GoldenCases / ' +
        'bmfEinkommensteuerRechner2026GoldenCases); coefficients are held in the year file ' +
        'because they are re-issued with the zone boundaries every assessment period',
      effectiveFrom: '2026-01-01',
      pinnedBy: 'external-golden',
    },
    {
      area: 'incomeTax.solidarityFreeTax',
      statute: '§3 Abs. 3 SolzG 1995 — Soli-Freigrenze 2026 (JStG 2024 uplift, 1.1.2026)',
      source:
        'Citation as used in this repo: https://www.gesetze-im-internet.de/solzg_1995/__3.html. ' +
        'Tightest golden pin: payroll2026GoldenCases "stk1-gkv-100k" — soli 345 EUR on ' +
        '23 248 EUR income tax bounds the Freigrenze to (18 213, 20 350] via the 11.9 % ' +
        'Milderungszone (23 248 − 20 350) × 0.119 ≈ 345. The BMF ' +
        'Einkommensteuer-Rechner captures (captured 2026-05-02) only bound it loosely ' +
        '(no case lands inside the Milderungszone)',
      effectiveFrom: '2026-01-01',
      pinnedBy: 'external-golden',
    },
    {
      area: 'soli',
      statute: '§4 SolzG 1995 — 5.5 % rate and 11.9 % Milderungszone slope',
      source:
        'Cross-year constants in legalConstants.ts; cited in TAX_SOCIAL_SECURITY_2026_RESEARCH.md ' +
        '("Soli rate", "Soli Milderungszone rate"). Pinned as literal tripwires in the tax engine tests',
      pinnedBy: 'statutory-pin',
    },
    {
      area: 'capitalGains.basiszins',
      statute: '§203 Abs. 2 BewG — Basiszins für die Vorabpauschale 2026',
      source:
        'Pinned via capitalGains2026GoldenValues (field "basiszins") and ' +
        'etfVorabpauschaleGoldenCases in src/test/externalGoldenFixtures.ts; ' +
        'BMF-Schreiben vom 2026-01-13 (Basiszins 3.20 %). The other capitalGains ' +
        'fields are NOT golden-covered — see their own entries',
      effectiveFrom: '2026-01-01',
      pinnedBy: 'external-golden',
    },
    {
      area: 'capitalGains.taxRate',
      statute: '§32d Abs. 1 EStG — Abgeltungsteuer 25 %',
      source:
        'Citation as used in this repo: https://www.gesetze-im-internet.de/estg/__32d.html; ' +
        'literal tripwire in src/engine/tax.test.ts, no external capture',
      pinnedBy: 'statutory-pin',
    },
    {
      area: 'capitalGains.solidarityRate',
      statute: '§4 SolzG 1995 — Solidaritätszuschlag on capital-gains tax',
      source:
        'Aliased to legalConstants.soli.rate (one 5.5 % definition across tax paths); ' +
        'see the "soli" area. Pinned as a literal tripwire in src/engine/tax.test.ts',
      pinnedBy: 'statutory-pin',
    },
    {
      area: 'capitalGains.saverAllowance',
      statute: '§20 Abs. 9 EStG — Sparerpauschbetrag 1 000 EUR (single; 2 × for joint assessment)',
      source:
        'Citation as used in this repo: https://www.gesetze-im-internet.de/estg/__20.html; ' +
        'literal tripwire in src/engine/tax.test.ts, no external capture',
      pinnedBy: 'statutory-pin',
    },
  ],
  projectionAssumption: PROJECTION_ASSUMPTION,
  replayLimitations: REPLAY_LIMITATIONS,
}
