/**
 * Cross-year statutory constants. Values that depend on the legal framework
 * itself, not on the annual rate-setting cycle (BBG, GKV Zusatzbeitrag,
 * Rentenwert, durchschnittsentgelt, Basiszins).
 *
 * Update only when the underlying law changes (e.g. an amendment to §229
 * SGB V or §34 EStG). For yearly rate updates see `de2026.ts` (or the
 * corresponding year-specific file).
 */

// ---------------------------------------------------------------------------
// Cohort lookup helpers for retirement-phase income tax (#46).
//
// These live here — not in the year-pinned `de2026.ts` — because they are
// conceptually cross-year: `besteuerungsanteilGrv` and `versorgungsfreibetrag`
// are parametrised cohort tables that span 2005–2058+; the three Pauschbetrag
// constants change only on actual law amendment (not annual rate-setting).
// Keeping them here means `src/rules/index.ts` does not need a year-pinned
// re-export shim that would silently drift when the active rule year flips.
// ---------------------------------------------------------------------------

/**
 * Fraction of statutory pension (GRV-Rente) that is taxable, per cohort.
 *
 * Statutory basis: §22 Nr. 1 Satz 3 Buchstabe a Doppelbuchstabe aa EStG,
 *   as amended by the Wachstumschancengesetz (BGBl. 2024 I Nr. 108, in
 *   force 28 March 2024) which slowed the pace of increase from 1 pp/year
 *   to 0.5 pp/year starting from the 2023 cohort.
 *
 * Source: §22 EStG, Anlage; Wachstumschancengesetz Art. 19 Nr. 8 (amending
 *   §52 Abs. 34 EStG transition table).
 *   https://www.gesetze-im-internet.de/estg/__22.html
 *   https://www.bundesrat.de/SharedDocs/drucksachen/2024/0001-0100/
 *     036-24.pdf (Wachstumschancengesetz — Anlage)
 *
 * Schedule (post-Wachstumschancengesetz):
 *   2023: 82.5 %  (anchor — last value before slowed progression locked in)
 *   2024: 83.0 %
 *   2025: 83.5 %
 *   2026: 84.0 %
 *   ...+0.5 pp/year...
 *   2058: 100.0 %  (maximum, stays at 100 % thereafter)
 *
 * For years before 2023 the table returns values from the pre-Wachstumschancengesetz
 * progression (1 pp/year from 50 % in 2005), clamped at 82.5 % for 2023.
 */
export function besteuerungsanteilGrv(retirementYear: number): number {
  if (retirementYear <= 2005) return 0.50
  if (retirementYear >= 2058) return 1.00

  if (retirementYear <= 2022) {
    // Pre-Wachstumschancengesetz schedule:
    // 2005 = 50 %, 2006 = 52 %, ..., 2020 = 80 %, 2021 = 81 %, 2022 = 82 %
    // (+2 pp/year 2005→2020, then +1 pp/year 2020→2022)
    if (retirementYear <= 2020) {
      return 0.50 + (retirementYear - 2005) * 0.02
    }
    return 0.80 + (retirementYear - 2020) * 0.01
  }

  // Post-Wachstumschancengesetz (2023–2058): +0.5 pp/year
  return 0.825 + (retirementYear - 2023) * 0.005
}

/**
 * Versorgungsfreibetrag for bAV-Renten and other Versorgungsbezüge (§19 Abs. 2 EStG).
 *
 * The Freibetrag locks at the retirement year and does not change in subsequent
 * years (§19 Abs. 2 Satz 7 EStG: "maßgeblicher Versorgungsbeginn").
 *
 * Two parts are returned:
 *   prozent     — percentage of gross Versorgungsbezüge, capped at hoechstbetrag
 *   hoechstbetrag — annual cap (EUR)
 *   zuschlag    — Zuschlag zum Versorgungsfreibetrag (EUR, added unconditionally)
 *
 * Statutory basis: §19 Abs. 2 EStG (Versorgungsfreibetrag + Zuschlag),
 *   as amended by Wachstumschancengesetz (slowed progression to 0 by 2058).
 *
 * Source: §19 Abs. 2 EStG transition table (Anlage); Wachstumschancengesetz.
 *   https://www.gesetze-im-internet.de/estg/__19.html
 *
 * Anchor values (verified against EStG §19 Abs. 2 Satz 3, Anlage 1):
 *   2023: 14.0 % / 1,050 EUR / 315 EUR
 *   2024: 13.6 % / 1,020 EUR / 306 EUR
 *   2025: 13.2 % /   990 EUR / 297 EUR  ← slowed by Wachstumschancengesetz
 *   2026: 12.8 % /   960 EUR / 288 EUR
 *   ...−0.4 pp/year, −30 EUR/year, −9 EUR/year...
 *   2058:  0.0 % /     0 EUR /   0 EUR
 *
 * Pre-2023 the schedule has two stages per §19 Abs. 2 EStG Anlage:
 *   2005–2020: original Alterseinkünftegesetz pace
 *              (−1.6 pp / −120 EUR / −36 EUR per year from the 2005 anchor 40 %/3000/900).
 *   2021–2022: transitional slowed pace
 *              (−0.8 pp / −60 EUR / −18 EUR per year from the 2020 anchor 16 %/1200/360).
 *   2021: 15.2 % / 1,140 EUR / 342 EUR
 *   2022: 14.4 % / 1,080 EUR / 324 EUR
 * The 2023 anchor (14.0 %/1050/315) is then served by the post-Wachstumschancengesetz branch.
 *
 * For years >= 2058: all zeros.
 * For years < 2005 (no Alterseinkünftegesetz): returns 2005 values (40 %/3000/900).
 */
export interface VersorgungsfreibetragRow {
  prozent: number       // e.g. 0.128 for 12.8 %
  hoechstbetrag: number // annual cap EUR
  zuschlag: number      // Zuschlag EUR
}

export function versorgungsfreibetrag(retirementYear: number): VersorgungsfreibetragRow {
  if (retirementYear < 2005) {
    // Extrapolate backward: use the 2005 value (Alterseinkünftegesetz start)
    return { prozent: 0.40, hoechstbetrag: 3_000, zuschlag: 900 }
  }
  if (retirementYear >= 2058) {
    return { prozent: 0, hoechstbetrag: 0, zuschlag: 0 }
  }

  if (retirementYear <= 2020) {
    // 2005–2020: original Alterseinkünftegesetz schedule (§19 Abs. 2 EStG Anlage):
    // 2005: 40.0 % / 3,000 / 900
    // 2006: 38.4 % / 2,880 / 864
    // ...−1.6 pp/year, −120 EUR/year, −36 EUR/year...
    // 2020: 16.0 % / 1,200 / 360 (anchor for the 2021–2022 transitional branch).
    const yearsFrom2005 = retirementYear - 2005
    return {
      prozent: 0.40 - yearsFrom2005 * 0.016,
      hoechstbetrag: 3_000 - yearsFrom2005 * 120,
      zuschlag: 900 - yearsFrom2005 * 36,
    }
  }

  if (retirementYear <= 2022) {
    // 2021–2022: transitional slowed schedule per §19 Abs. 2 EStG Anlage
    // (pre-Wachstumschancengesetz step): −0.8 pp / −60 EUR / −18 EUR per year
    // from the 2020 anchor.
    // 2021: 15.2 % / 1,140 / 342
    // 2022: 14.4 % / 1,080 / 324
    // The 2023 anchor (14.0/1050/315) is served by the post-2023 branch below.
    const yearsFrom2020 = retirementYear - 2020
    return {
      prozent: 0.16 - yearsFrom2020 * 0.008,
      hoechstbetrag: 1_200 - yearsFrom2020 * 60,
      zuschlag: 360 - yearsFrom2020 * 18,
    }
  }

  // Post-Wachstumschancengesetz (2023–2057): −0.4 pp/year, −30 EUR/year, −9 EUR/year
  const yearsFrom2023 = retirementYear - 2023
  return {
    prozent: Math.max(0, 0.140 - yearsFrom2023 * 0.004),
    hoechstbetrag: Math.max(0, 1_050 - yearsFrom2023 * 30),
    zuschlag: Math.max(0, 315 - yearsFrom2023 * 9),
  }
}

// ---------------------------------------------------------------------------
// Pauschbeträge for retirement-phase income-tax computation (#46)
// ---------------------------------------------------------------------------

/**
 * §9a Satz 1 Nr. 1b EStG: Werbungskosten-Pauschbetrag for Versorgungsbezüge (bAV-Renten etc.).
 * 102 EUR/year. Has been 102 EUR since 2005 (no change).
 * Source: https://www.gesetze-im-internet.de/estg/__9a.html
 */
export const werbungskostenPauschalVersorgungsbezuege = 102

/**
 * §9a Satz 1 Nr. 3 EStG: Werbungskosten-Pauschbetrag for sonstige Einkünfte (Renten).
 * 102 EUR/year since 2023 (raised from 102 → kept at 102 by Inflationsausgleichsgesetz).
 * Source: https://www.gesetze-im-internet.de/estg/__9a.html
 */
export const werbungskostenPauschalRenten = 102

/**
 * §10c EStG: Sonderausgaben-Pauschbetrag.
 * Single: 36 EUR/year. Married (joint assessment): 72 EUR/year.
 * Source: https://www.gesetze-im-internet.de/estg/__10c.html
 */
export const sonderausgabenPauschbetrag = { single: 36, married: 72 }

export const legalConstants = {
  retirementPkv: {
    /** §106(3) SGB VI: half the rate and at most half the actual KV premium. */
    subsidyShare: 0.5,
  },
  retirementGkv: {
    /**
     * §106 Abs. 1/2 SGB VI: freiwillig GKV-versicherte Rentenbezieher receive a
     * Zuschuss of half the amount that results from applying the allgemeiner
     * Beitragssatz plus the kassenindividueller Zusatzbeitragssatz to the
     * Zahlbetrag der Rente. No subsidy on PV (§59 Abs. 1 and 4 SGB XI).
     * Source: https://www.gesetze-im-internet.de/sgb_6/__106.html
     */
    freiwilligPensionKvSubsidyShare: 0.5,
  },
  insurance: {
    /** Boundary year for old-contract tax-free treatment per §52 Abs. 28 EStG a.F. */
    pre2005YearBoundary: 2005,
    /** Minimum contract runtime (years) for Halbeinkünfteverfahren / pre-2005 tax-free (§20 Abs. 1 Nr. 6 EStG; §52 Abs. 28 EStG a.F.). */
    halbeinkuenfteMinRuntimeYears: 12,
    /** Base minimum payout age for Halbeinkünfteverfahren (§20 Abs. 1 Nr. 6 EStG). */
    halbeinkuenfteMinAgePre2012Contracts: 60,
    /** Contract-start year from which §52 Abs. 28 Satz 7 EStG raises the minimum payout age to 62. */
    halbeinkuenfteRaisedMinAgeContractStartYear: 2012,
    /** Raised minimum payout age for contracts concluded after 31 Dec 2011 (§52 Abs. 28 Satz 7 EStG). */
    halbeinkuenfteMinAgePost2011Contracts: 62,
    /** Halbeinkünfte factor — only half the gain enters the personal-tax base (§20 Abs. 1 Nr. 6 EStG). */
    halbeinkuenfteFactor: 0.5,
  },
  bav: {
    /** §229 Abs. 1 Satz 3 SGB V: Versorgungsbezüge lump sums spread over 120 months for KV/PV. */
    versorgungsbezugSpreadingMonths: 120,
    /** §34 Abs. 1 EStG Fünftelregelung divisor: tax = 5 × (T(other + lumpSum/5) − T(other)). */
    fuenftelregelungDivisor: 5,
    /**
     * §1a Abs. 1 Satz 1 BetrAVG: minimum entitlement = 1/160 of the ANNUAL
     * Bezugsgröße West (§18 Abs. 1 SGB IV; value from the rules). Citation
     * moved from src/engine/bavWarnings.ts (#376 review).
     */
    minimumEntitlementDivisor: 160,
  },
  basisrente: {
    /** §10 Abs. 1 Nr. 2 b Doppelbuchst. aa EStG / AltZertG §2: earliest old-age payout age for a certified Basisrentenvertrag. */
    minPayoutAge: 62,
  },
  payrollTax: {
    /** §39b Abs. 2 Satz 2 EStG: upper scaling factor for the Steuerklasse V/VI tariff formula 2 × (f(1.25x) − f(0.75x)). */
    taxClassVVIUpperFactor: 1.25,
    /** §39b Abs. 2 Satz 2 EStG: lower scaling factor for the Steuerklasse V/VI tariff formula 2 × (f(1.25x) − f(0.75x)). */
    taxClassVVILowerFactor: 0.75,
    /**
     * §39b EStG (PAP): the AV Teilbetrag counts toward the Vorsorgepauschale
     * only while KV + PV + AV Teilbeträge stay within this annual cap. As
     * described in TAX_SOCIAL_SECURITY_2026_RESEARCH.md §2; literal moved
     * from src/engine/salary.ts (#376 review).
     */
    vorsorgepauschaleKvPvAvCap: 1_900,
  },
  soli: {
    /**
     * §4 SolzG 1995: Solidaritätszuschlag rate on the assessed income tax
     * (5.5 % — stable since 1998; cited in TAX_SOCIAL_SECURITY_2026_RESEARCH.md
     * "Soli rate"). The §3 Abs. 3 SolzG Freigrenze itself is year-specific and
     * lives in the active year file (`incomeTax.solidarityFreeTax`).
     */
    rate: 0.055,
    /**
     * §4 SolzG 1995: Milderungszone slope — inside the zone the soli is capped
     * at 11.9 % of the income tax exceeding the Freigrenze (cited in
     * TAX_SOCIAL_SECURITY_2026_RESEARCH.md "Soli Milderungszone rate").
     */
    milderungszoneRate: 0.119,
  },
  care: {
    /**
     * §55 Abs. 3a SGB XI (as cited in this repo): 0.25 contribution-rate
     * percentage points of Beitragsabschlag per further child under 25,
     * beyond the first qualifying child. Value moved from
     * src/engine/salary.ts (#376 review). Do NOT change without a
     * law-amendment citation.
     */
    beitragsabschlagPerFurtherChild: 0.0025,
    /**
     * §55 Abs. 3a SGB XI (as cited in this repo): the Beitragsabschlag caps
     * at 1.0 percentage points — i.e. 4 further children beyond the first.
     * Value moved from src/engine/salary.ts (#376 review). Do NOT change
     * without a law-amendment citation.
     */
    beitragsabschlagMaxFurtherChildren: 4,
  },
  grvAltersrente: {
    /**
     * §77 Abs. 2 Satz 1 Nr. 2 a SGB VI: the Zugangsfaktor is 0.003 lower than
     * 1.0 for each calendar month an Altersrente is claimed early.
     * Source: https://www.gesetze-im-internet.de/sgb_6/__77.html
     */
    zugangsfaktorAbschlagPerMonth: 0.003,
    /**
     * §77 Abs. 2 Satz 1 Nr. 2 b SGB VI: the Zugangsfaktor is 0.005 higher than
     * 1.0 for each calendar month the Altersrente is not claimed after the
     * Regelaltersgrenze.
     */
    zugangsfaktorZuschlagPerMonth: 0.005,
    /**
     * §36 / §236 SGB VI: Altersrente für langjährig Versicherte (35 Jahre
     * Wartezeit) — earliest regular claiming age, with Abschlag, for every
     * cohort the calculator can still model (born 1949 or later).
     * Sources: https://www.gesetze-im-internet.de/sgb_6/__36.html,
     * https://www.gesetze-im-internet.de/sgb_6/__236.html
     */
    earliestClaimAgeYears: 63,
    /**
     * §36 Satz 1 Nr. 2 / §236 SGB VI: Wartezeit (anrechenbare Versicherungszeiten)
     * for the early Altersrente für langjährig Versicherte.
     */
    wartezeitLangjaehrigYears: 35,
    /**
     * §35 Satz 1 Nr. 2 / §50 Abs. 1 SGB VI: allgemeine Wartezeit for the
     * Regelaltersrente. Shown in copy only; the engine does not check it.
     */
    allgemeineWartezeitYears: 5,
    /** §38 Nr. 2 / §236b SGB VI: Wartezeit for besonders langjährig Versicherte. */
    wartezeitBesondersLangjaehrigYears: 45,
    /** §35 Satz 2 SGB VI: Regelaltersgrenze for cohorts born 1964 or later (67 years). */
    regelaltersgrenzeMonths: 67 * 12,
    /** §235 Abs. 2 Satz 1 SGB VI: Regelaltersgrenze for cohorts born before 1947 (65 years). */
    regelaltersgrenzePre1947Months: 65 * 12,
    /**
     * §235 Abs. 2 Satz 2 SGB VI: Anhebung der Regelaltersgrenze — months
     * added to 65 years, by birth year (1947–1963).
     * Source: https://www.gesetze-im-internet.de/sgb_6/__235.html
     */
    regelaltersgrenzeAnhebungMonthsByBirthYear: {
      1947: 1, 1948: 2, 1949: 3, 1950: 4, 1951: 5, 1952: 6, 1953: 7, 1954: 8,
      1955: 9, 1956: 10, 1957: 11, 1958: 12, 1959: 14, 1960: 16, 1961: 18,
      1962: 20, 1963: 22,
    } as Readonly<Record<number, number>>,
    /**
     * §38 SGB VI: Altersrente für besonders langjährig Versicherte (45 Jahre
     * Wartezeit) — unreduced from 65 for cohorts born 1964 or later.
     * Source: https://www.gesetze-im-internet.de/sgb_6/__38.html
     */
    besondersLangjaehrigMonths: 65 * 12,
    /** §236b Abs. 2 Satz 1 SGB VI: 63 years for cohorts born before 1953. */
    besondersLangjaehrigPre1953Months: 63 * 12,
    /**
     * §236b Abs. 2 Satz 2 SGB VI: months added to 63 years, by birth year
     * (1953–1963). Source: https://www.gesetze-im-internet.de/sgb_6/__236b.html
     */
    besondersLangjaehrigAnhebungMonthsByBirthYear: {
      1953: 2, 1954: 4, 1955: 6, 1956: 8, 1957: 10, 1958: 12, 1959: 14,
      1960: 16, 1961: 18, 1962: 20, 1963: 22,
    } as Readonly<Record<number, number>>,
  },
  childEligibility: {
    /**
     * Under-25 window: children count toward child-related relief only
     * through the year they turn 25 (Kinderbegriff per §55 Abs. 3a SGB XI for
     * Pflege relief, as cited in this repo; the same window gates child
     * allowances in the Riester/AVD funding paths). Value moved from
     * src/engine/childEligibility.ts (#376 review). Do NOT change without a
     * law-amendment citation.
     */
    under25WindowYears: 25,
  },
} as const

/**
 * Type of the `legalConstants` value object. The rule-set content identity
 * (`ruleSetFingerprint`) hashes this object alongside the year rules, so an
 * amendment here moves the fingerprint — see `ruleMetadata.ts`.
 */
export type LegalConstants = typeof legalConstants

export function halbeinkuenfteMinAgeForContractStartYear(contractStartYear: number): number {
  const {
    halbeinkuenfteMinAgePre2012Contracts,
    halbeinkuenfteRaisedMinAgeContractStartYear,
    halbeinkuenfteMinAgePost2011Contracts,
  } = legalConstants.insurance

  return contractStartYear >= halbeinkuenfteRaisedMinAgeContractStartYear
    ? halbeinkuenfteMinAgePost2011Contracts
    : halbeinkuenfteMinAgePre2012Contracts
}

// ---------------------------------------------------------------------------
// InvStG — Investment-tax partial exemptions
// ---------------------------------------------------------------------------

/**
 * §20 Abs. 1 Nr. 1 InvStG — Teilfreistellung für Aktienfonds im Privatvermögen.
 * 30 % der Erträge bleiben steuerfrei, sofern der Aktienfonds dauerhaft
 * mindestens 51 % seines Vermögens in Aktien anlegt.
 * Cross-year: changes only on law amendment.
 * Source: §20 Abs. 1 InvStG (gesetze-im-internet.de/invstg/__20.html)
 */
export const aktienfondsTeilfreistellungPrivat = 0.30

// ---------------------------------------------------------------------------
// SGB XI — Pflegeversicherung childless surcharge age threshold
// ---------------------------------------------------------------------------

/**
 * §55 Abs. 3 SGB XI — Pflegeversicherung-Beitragszuschlag für Kinderlose.
 * Versicherte ohne Kinder zahlen ab Vollendung des 23. Lebensjahrs einen
 * Zuschlag zum PV-Beitrag (in der Rente: ohne Arbeitgeberanteil).
 * Cross-year: changes only on law amendment.
 * Source: §55 Abs. 3 SGB XI (gesetze-im-internet.de/sgb_11/__55.html)
 */
export const pvBeitragszuschlagKinderloseMinAge = 23

/**
 * Ertragsanteil für lebenslange Leibrenten nach §22 Nr. 1 Satz 3 Buchst. a Doppelbuchst. bb EStG.
 * Bands are [fromAge, percent], with the last band applying from age 97 onwards.
 * Source: https://www.gesetze-im-internet.de/estg/__22.html (verified 2026-10-30).
 */
export const ertragsanteilBands: readonly (readonly [fromAge: number, percent: number])[] = [
  [0, 59], [2, 58], [4, 57], [6, 56], [9, 55], [11, 54], [13, 53],
  [15, 52], [17, 51], [19, 50], [21, 49], [23, 48], [25, 47], [27, 46],
  [28, 45], [30, 44], [32, 43], [33, 42], [35, 41], [36, 40], [38, 39],
  [39, 38], [41, 37], [42, 36], [43, 35], [45, 34], [46, 33], [48, 32],
  [49, 31], [50, 30], [51, 29], [53, 28], [54, 27], [55, 26], [57, 25],
  [58, 24], [59, 23], [60, 22], [62, 21], [63, 20], [64, 19], [65, 18],
  [67, 17], [68, 16], [69, 15], [71, 14], [72, 13], [74, 12], [75, 11],
  [76, 10], [78, 9], [80, 8], [81, 7], [83, 6], [85, 5], [88, 4],
  [92, 3], [94, 2], [97, 1],
]

/**
 * Returns the fraction (0–1) of each pension payment that is taxable at the personal income-tax rate.
 * Applies to ungefoerderte private Leibrenten (Schicht 3); NOT to bAV (§22 Nr. 5 EStG) or GRV.
 *
 * The remaining fraction is treated as a tax-free capital-return component.
 *
 * @param age - vollendetes Lebensjahr bei Beginn der Rente (age at annuity start)
 */
export function ertragsanteilByAge(age: number): number {
  const completedAge = Math.max(0, Math.floor(age))
  for (let i = ertragsanteilBands.length - 1; i >= 0; i--) {
    const [fromAge, percent] = ertragsanteilBands[i]
    if (completedAge >= fromAge) return percent / 100
  }
  return 0.01
}

// ---------------------------------------------------------------------------
// Rule-data catalog — the complete set of exported non-function data
// ---------------------------------------------------------------------------

/**
 * Catalog of EVERY exported non-function rule datum in this module: the
 * `legalConstants` groups plus the standalone Pauschbeträge, the InvStG
 * Teilfreistellung, childless-surcharge age and Ertragsanteil bands. The rule-set
 * content identity (`ruleSetFingerprint`) hashes this catalog alongside the
 * year rules, so an amendment to any exported value moves the fingerprint —
 * see `ruleMetadata.ts`.
 *
 * Exhaustiveness is enforced by a test (`ruleMetadata.test.ts`), so a future
 * `export const` here must be added to this catalog or the identity silently
 * misses it.
 *
 * NOT covered (code, not data): the functions of this module —
 * `besteuerungsanteilGrv`, `versorgungsfreibetrag`,
 * `halbeinkuenfteMinAgeForContractStartYear`, `ertragsanteilByAge` — whose
 * lookup behavior is pinned by the engine revision. The Ertragsanteil band
 * values themselves are included in this catalog.
 */
export const legalRuleData = {
  legalConstants,
  werbungskostenPauschalVersorgungsbezuege,
  werbungskostenPauschalRenten,
  sonderausgabenPauschbetrag,
  aktienfondsTeilfreistellungPrivat,
  pvBeitragszuschlagKinderloseMinAge,
  ertragsanteilBands,
} as const

export type LegalRuleData = typeof legalRuleData
