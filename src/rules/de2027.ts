import type { GermanRules } from '../domain'
import { legalConstants } from './legalConstants'
import {
  PROJECTION_ASSUMPTION,
  REPLAY_LIMITATIONS,
  TAX_CALCULATION_MODEL,
} from './ruleMetadata'
import type { RuleSetMetadata } from './ruleMetadata'

// Rule set for assessment / contribution year 2027 (#488), cut-off 2026-11-29.
//
// NOT ACTIVE YET: `src/rules/active.ts` keeps `de2026Rules` as `activeRules`
// until 2027-01-01 (see the dated TODO at the swap point). This file exists so
// the rollover guard (`ruleYearFreshness.test.ts`) sees a 2027 rule set and the
// values can be reviewed before the swap. The calendar never selects it.
//
// Changed vs. de2026 (official sources, checked 2026-11-29):
//   - Sozialversicherungsrechengrößen-Verordnung 2027 (SVBezGrV 2027):
//     Verordnung der Bundesregierung, BR-Drs. 576/26 (Kabinett 07.10.2026);
//     Zustimmung des Bundesrates 20.11.2026 (1070. Sitzung). Verkündung im
//     BGBl. not yet listed on recht.bund.de on 2026-11-29.
//     TODO(2027-01-15): add the BGBl. citation once promulgated.
//       https://www.bundesrat.de/SharedDocs/drucksachen/2026/0501-0600/576-26.pdf?__blob=publicationFile&v=1
//       https://www.bmas.de/DE/Service/Gesetze-und-Gesetzesvorhaben/sozialversicherungs-rechengroessenverordnung-2027.html
//       https://www.bundesrat.de/DE/plenum/bundesrat-kompakt/26/1070/1070-pk.html
//   - Ø Zusatzbeitragssatz 2027 (BMG, 30.10.2026).
//       https://www.bundesgesundheitsministerium.de/presse/pressemitteilungen/zusatzbeitragssatz-gkv-2027-festgelegt
//   - RV-Beitragssatz 2027 stays 18.6 % (Rentenversicherungsbericht 2026, Kabinett 18.11.2026).
//       https://www.bundesregierung.de/breg-de/aktuelles/rentenversicherungsbericht-2026-2461526
//
// Carried forward as current law (draft or unpublished at the cut-off), each
// with its own TODO below: income-tax tariff, Arbeitnehmer-Pauschbetrag,
// Soli-Freigrenze, Basiszins, Rentenwert, Pflege rates, ALV rate.

// Cohort helpers (besteuerungsanteilGrv, versorgungsfreibetrag) and
// Pauschbetrag constants live in `legalConstants.ts` — they are cross-year
// by nature (parametrised tables / values that change only on law amendment),
// so pinning them to the year-named file would make the active-rule swap-point
// (`src/rules/active.ts`) drift silently when the year rolls forward. The 2027
// Besteuerungsanteil (84.5 %) and Versorgungsfreibetrag (12.4 % / 930 / 279 EUR)
// are already in those tables.

export const de2027Rules: GermanRules = {
  year: 2027,
  // §9a Satz 1 Nr. 1 a EStG Arbeitnehmer-Pauschbetrag: 1,230 EUR is current law for 2027.
  // The ESt-Reformgesetz 2027 draft (BT-Drs. 21/8235: 1,430 EUR) is not enacted — not applied.
  // TODO(re-check 2027-01-15, and after enactment of the ESt-Reformgesetz 2027).
  //   https://www.gesetze-im-internet.de/estg/__9a.html
  employeeAllowance: 1_230,
  specialExpensesAllowance: 36,
  // §24b EStG Entlastungsbetrag für Alleinerziehende (Steuerklasse II), unchanged for 2027.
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
    // §32a EStG: the 2026 tariff (Steuerfortentwicklungsgesetz) has no 2027 step and
    // remains current law for VZ 2027. The ESt-Reformgesetz 2027 is a draft only
    // (BT-Drs. 21/8235: Grundfreibetrag 12,564 EUR, 42 % from 70,601 EUR, …) — NOT applied.
    // TODO(re-check 2027-01-15, and after enactment): replace boundaries + coefficients
    // and capture new BMF goldens if it passes.
    //   https://www.gesetze-im-internet.de/estg/__32a.html
    basicAllowance: 12_348,
    firstProgressionEnd: 17_799,
    secondProgressionEnd: 69_878,
    topTaxStart: 277_826,
    // §32a Abs. 1 Satz 2 EStG Grundtarif formula coefficients (2026 values, carried),
    // named by their role in the expanded polynomial (quadratic / linear / constant).
    // Pinned by the 2026 BMF tariff goldens in src/test/externalGoldenFixtures.ts.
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
    // §3 Abs. 3 SolzG: Soli-Freigrenze — the JStG 2024 amount (from 1.1.2026) has no
    // scheduled 2027 step. Einzelveranlagung 20,350 EUR; Zusammenveranlagung 40,700 EUR.
    // TODO(re-check with the ESt-Reformgesetz 2027, which may move it too).
    //   https://www.gesetze-im-internet.de/solzg_1995/__3.html
    solidarityFreeTax: 20_350,
    solidarityFreeTaxMarried: 40_700,
  },
  socialSecurity: {
    // §159 SGB VI BBG allgemeine RV/ALV 2027: 106,200 EUR/year (8,850 EUR/month), nationwide.
    // Source: SVBezGrV 2027 §5 Abs. 1 Nr. 1 (BR-Drs. 576/26; Bundesrat 20.11.2026).
    // (KnRV-BBG 2027: 130,800 EUR, §5 Abs. 1 Nr. 2 — feeds the Basisrente cap below.)
    pensionCapYear: 106_200,
    // GKV-BBG 2027: 76,500 EUR/year (6,375 EUR/month), set separately under §223 Abs. 4
    // Satz 2 SGB V = §6 Abs. 7 base 72,900 EUR + 3,600 EUR (GKV-Beitragssatzstabilisierungsgesetz).
    // Source: SVBezGrV 2027 §3 + Begründung zu §3 (BR-Drs. 576/26; Bundesrat 20.11.2026).
    healthCareCapYear: 76_500,
    // Pflege-BBG 2027: 72,900 EUR/year. §55 Abs. 2 SGB XI still refers to §6 Abs. 7 SGB V,
    // fixed for 2027 at 72,900 EUR by SVBezGrV 2027 §2 Abs. 2 (BR-Drs. 576/26). The
    // §223 Abs. 4 uplift applies to the KV-BBG only; lifting the Pflege-BBG to the KV level
    // is planned in the Pflegeneuordnungsgesetz (PNOG) draft, not enacted at the
    // 2026-11-29 cut-off (TK, SV-Rechengrößen 2027: "Im Pflegeneuordnungsgesetz (PNOG)
    // ist geplant, die BBG in der Pflegeversicherung bis zur gleichen Höhe anzuheben").
    // TODO(re-check 2027-01-15, and after PNOG enactment): raise to 76,500 EUR if enacted.
    //   https://www.gesetze-im-internet.de/sgb_11/__55.html
    //   https://www.tk.de/firmenkunden/versicherung/jahreswechsel/jw-beitraege-und-rechengroessen/sv-rechengroessen-2027-2227000
    careCapYear: 72_900,
    // §158 SGB VI RV-Beitragssatz 2027 unchanged at 18.6 % (9.3 % + 9.3 %).
    // Source: Rentenversicherungsbericht 2026 (Kabinett 18.11.2026).
    pensionEmployeeRate: 0.093,
    pensionEmployerRate: 0.093,
    // §341 Abs. 2 SGB III ALV-Beitragssatz 2.6 % (1.3 % + 1.3 %): no change enacted for
    // 2027, but the audits found only secondary confirmation. TODO(re-check 2027-01-15).
    unemploymentEmployeeRate: 0.013,
    unemploymentEmployerRate: 0.013,
    healthGeneralRate: 0.146,
    // §242a SGB V Ø Zusatzbeitragssatz 2027: 2.9 % (BMG-Bekanntmachung, Pressemitteilung
    // 30.10.2026); also drives the §106(3) SGB VI PKV subsidy.
    healthAverageAdditionalRate: 0.029,
    // ermäßigter Beitragssatz (§243 SGB V, without Krankengeld entitlement): used in §39b EStG Vorsorgepauschale
    healthReducedRate: 0.14,
    // §55 SGB XI Pflege rates: 2026 law carried (3.6 % total, childless supplement 0.6
    // points). The PNOG draft (childless supplement 0.9 points) is not enacted — not
    // applied. TODO(re-check 2027-01-15, and after PNOG enactment).
    careEmployeeBaseRate: 0.018,
    careEmployeeChildlessRate: 0.024,
    careEmployerRate: 0.018,
    careRetirementChildlessRate: 0.042,
    // §226(2) SGB V KV-Freibetrag (= §57(1) SGB XI PV-Freigrenze): 1/20 of the monthly
    // Bezugsgröße 2027 (4,130 EUR) = 206.50 EUR.
    kvFreibetragVersorgungMonthly: 206.50,
    // KV-BBG monthly = healthCareCapYear / 12 = 76,500 / 12 = 6,375 EUR
    // (SVBezGrV 2027 §3 Satz 2, BR-Drs. 576/26).
    healthAndCareCapMonth: 6_375,
    // Pflege-BBG monthly = careCapYear / 12 = 72,900 / 12 = 6,075 EUR
    // (SVBezGrV 2027 §2 Abs. 2 Satz 2, BR-Drs. 576/26; see careCapYear above).
    careCapMonth: 6_075,
    // §18 Abs. 1 SGB IV Bezugsgröße 2027: 49,560 EUR/year = 4,130 EUR/month (nationwide).
    // Source: SVBezGrV 2027 §1 (BR-Drs. 576/26; Bundesrat 20.11.2026).
    bezugsgroesseMonthly: 4_130,
    // SGB VI Anlage 1: vorläufiges Durchschnittsentgelt 2027 — denominator for Entgeltpunkte.
    // Source: SVBezGrV 2027 §4 Abs. 2 (BR-Drs. 576/26; Bundesrat 20.11.2026).
    durchschnittsentgelt: 53_452,
    // Aktueller Rentenwert: 42.52 EUR/EP since 2026-07-01 (Rentenwertbestimmungsverordnung
    // 2026), in force until the next adjustment on 2027-07-01. The 2027 ordinance is not
    // out; the ~4.1 % in the Rentenversicherungsbericht 2026 is a model estimate — NOT
    // applied. TODO(re-check 2027-04-30, after the Rentenwertbestimmungsverordnung 2027).
    aktuellerRentenwert: 42.52,
  },
  // §3 Nr. 63 EStG / §1 Abs. 1 Satz 1 Nr. 9 SvEV: 8 % / 4 % of the BBG RV 2027
  // (106,200 EUR) = 8,496 / 4,248 EUR per year — derived from pensionCapYear.
  bav: {
    taxFreePctOfPensionCap: 0.08,
    socialSecurityFreePctOfPensionCap: 0.04,
    statutoryEmployerSubsidyPct: 0.15,
  },
  basisrente: {
    // §10 Abs. 3 Satz 1 EStG: Höchstbetrag = Höchstbeitrag zur knappschaftlichen RV,
    // i.e. BBG KnRV × KnRV-Beitragssatz (24.7 % at an 18.6 % general rate), rounded up
    // to full euros. 2027: 130,800 × 0.247 = 32,307.60 → 32,308 EUR (single);
    // 64,616 EUR for Zusammenveranlagung (§10 Abs. 3 Satz 2 EStG, 2 × single).
    // Inputs: KnRV-BBG 130,800 EUR (SVBezGrV 2027 §5 Abs. 1 Nr. 2, BR-Drs. 576/26) and the
    // unchanged 18.6 % rate (Rentenversicherungsbericht 2026). Re-derive if the rate moves.
    schicht1CapSingle: 32_308,
    // §10 Abs. 3 Satz 6 EStG: 100 % deductible from VZ 2023 — brought forward from 2025
    // by the Jahressteuergesetz 2022 (BT-Drs. 20/4729), not the Wachstumschancengesetz.
    deductibleFraction: 1.0,
  },
  // Legacy Riester / Altersvorsorgevertrag old-law constants (2026 values; unchanged for
  // existing contracts in 2027 — no new Riester contracts from 2027 under the
  // Altersvorsorgereformgesetz). Source: §84–§86 EStG, §10a EStG.
  // https://www.gesetze-im-internet.de/estg/__84.html
  // https://www.gesetze-im-internet.de/estg/__85.html
  // https://www.gesetze-im-internet.de/estg/__86.html
  // https://www.gesetze-im-internet.de/estg/__10a.html
  riester: {
    // §84 EStG: Grundzulage 175 EUR/year for directly eligible savers.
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
    // §18 Abs. 4 InvStG Basiszins for the Vorabpauschale: the 2027 value is published
    // by BMF letter in January 2027 and was unpublished at the 2026-11-29 cut-off.
    // Carries 3.20 % (BMF-Schreiben 2026-01-13).
    // TODO(2027-01-15): replace with the 2027 BMF value and bump `revision`.
    basiszins: 0.032,
  },
}

// ---------------------------------------------------------------------------
// Provenance metadata for this rule set (#376 contract, #488 values).
//
// Kept next to the values it describes so any amendment touches both in one
// commit (bump `revision`, re-point the affected `source`). Scope covers the
// tax areas routed through src/engine/tax.ts only. Shape and shared caveats:
// `ruleMetadata.ts`.
//
// 2027 external goldens: no official 2027 calculator capture exists at the
// 2026-11-29 cut-off. The tax areas below carry unchanged 2026 law, so they
// stay pinned by the existing 2026 BMF captures. TODO(2027-01-15): record 2027
// captures in src/test/externalGoldenFixtures.ts once the official 2027
// calculators (BMF Lohnsteuer-/ESt-Rechner) are live, and re-point these sources.
// ---------------------------------------------------------------------------

export const de2027RulesMetadata: RuleSetMetadata = {
  ruleSetId: 'de2027',
  ruleYear: 2027,
  revision: 1,
  calculationModel: TAX_CALCULATION_MODEL,
  scope:
    'Covers the tax areas routed through src/engine/tax.ts and their rule inputs ' +
    '(income-tax tariff, solidarity surcharge, capital gains). Not a snapshot of the ' +
    'whole engine: other rule areas carry inline citations in this file, and payroll / ' +
    'retirement / cohort logic lives in its own modules with their own citations.',
  areas: [
    {
      area: 'incomeTax',
      statute:
        '§32a EStG — 2026 Grundfreibetrag and zone boundaries, still current law for VZ 2027 ' +
        '(ESt-Reformgesetz 2027 is a draft, BT-Drs. 21/8235, not applied)',
      source:
        'Unchanged 2026 values, pinned via the 2026 BMF tariff and BMF Einkommensteuer-Rechner ' +
        'captures recorded 2026-05-02 (src/test/externalGoldenFixtures.ts); no official 2027 ' +
        'calculator capture was available at the 2026-11-29 cut-off. ' +
        'https://www.gesetze-im-internet.de/estg/__32a.html',
      effectiveFrom: '2026-01-01',
      pinnedBy: 'external-golden',
    },
    {
      area: 'incomeTax.tariff',
      statute: '§32a Abs. 1 Satz 2 EStG — per-zone Grundtarif formula coefficients (2026 values)',
      source:
        'Unchanged 2026 coefficients, pinned via incomeTax2026GoldenCases / ' +
        'bmfEinkommensteuerRechner2026GoldenCases; re-check after the ESt-Reformgesetz 2027',
      effectiveFrom: '2026-01-01',
      pinnedBy: 'external-golden',
    },
    {
      area: 'incomeTax.solidarityFreeTax',
      statute: '§3 Abs. 3 SolzG 1995 — Soli-Freigrenze (JStG 2024 uplift 1.1.2026; no 2027 step)',
      source:
        'Unchanged 2026 value; citation https://www.gesetze-im-internet.de/solzg_1995/__3.html. ' +
        'Pinned by the 2026 capture payroll2026GoldenCases "stk1-gkv-100k"',
      effectiveFrom: '2026-01-01',
      pinnedBy: 'external-golden',
    },
    {
      area: 'soli',
      statute: '§4 SolzG 1995 — 5.5 % rate and 11.9 % Milderungszone slope',
      source:
        'Cross-year constants in legalConstants.ts; pinned as literal tripwires in the tax engine tests',
      pinnedBy: 'statutory-pin',
    },
    {
      area: 'capitalGains.basiszins',
      statute: '§18 Abs. 4 InvStG — Basiszins für die Vorabpauschale',
      source:
        'Carried 2026 value (BMF-Schreiben vom 2026-01-13, 3.20 %, ' +
        'https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Investmentsteuer/2026-01-13-basiszins-berechnung-vorabpauschale.pdf): the 2027 Basiszins is ' +
        'published in January 2027 and was not available at the 2026-11-29 cut-off. ' +
        'TODO(2027-01-15): replace, capture, and bump revision',
      effectiveFrom: '2026-01-01',
      pinnedBy: 'statutory-pin',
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
