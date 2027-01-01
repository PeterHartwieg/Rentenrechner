export interface GermanRules {
  year: number
  employeeAllowance: number
  specialExpensesAllowance: number
  /** §24b EStG Entlastungsbetrag für Alleinerziehende — base amount for first child (Steuerklasse II). */
  entlastungsbetragAlleinerziehende: number
  /** §24b Abs. 2 EStG: additional amount per each child beyond the first. */
  entlastungsbetragAlleinerziehendePro: number
  /**
   * Altersvorsorgedepot 2027 constants.
   * Source: Altersvorsorgereformgesetz vom 26.05.2026 (BGBl. 2026 I Nr. 156).
   */
  altersvorsorgedepot: {
    /** First year new AVD contracts are available (2027). */
    productStartYear: number
    /** §10a EStG: own contributions deductible up to this amount per year. */
    specialExpenseOwnContributionCap: number
    /** Maximum annual contract own contribution (no extra allowance above subsidy band). */
    contractContributionCapAnnual: number
    /**
     * Minimum own contribution required for any allowances (120 EUR/year).
     * § 86 EStG i.d.F. des Altersvorsorgereformgesetzes (BGBl. 2026 I Nr. 156):
     * from Beitragsjahr 2027, Zulagen require this amount. The old 4 % calculation
     * is gone; this floor is not.
     */
    minimumOwnContributionAnnual: number
    /** Separate minimum for indirect eligibility under §79 Satz 2 Nr. 4 EStG (reform). */
    indirectEligibilityMinimumAnnual: number
    /** Tier-1 basic allowance: 50% of own contributions up to this amount (360 EUR). */
    basicAllowanceTier1MaxContribution: number
    basicAllowanceTier1Rate: number
    /** Tier-2 basic allowance: 25% of own contributions from tier-1 max up to 1 800 EUR. */
    basicAllowanceTier2MaxContribution: number
    basicAllowanceTier2Rate: number
    /** Maximum direct basic allowance per year (540 EUR). */
    basicAllowanceMax: number
    /** Maximum indirect spouse basic allowance per year (175 EUR). */
    indirectSpouseBasicAllowanceMax: number
    /** One-time career-starter bonus in EUR (200 EUR). */
    careerStarterBonus: number
    /** Maximum age (inclusive) for career-starter bonus (under 25 = age ≤ 24). */
    careerStarterMaxAge: number
    /** Child allowance rate: 100% of own contribution per eligible child. */
    childAllowanceRate: number
    /** Maximum child allowance per eligible child per year (300 EUR). */
    childAllowanceMax: number
    /** Standarddepot Effektivkosten cap in decimal (1.0 pp = 0.01). */
    standarddepotEffektivkostenCap: number
    /** High-risk allocation max 5 years before payout start (Standarddepot glidepath). */
    glidepathHighRiskMax5YearsBefore: number
    /** High-risk allocation max 2 years before and at payout start (Standarddepot glidepath). */
    glidepathHighRiskMax2YearsBefore: number
    /** Minimum payout start age (65). */
    payoutMinAge: number
    /** Maximum first payout age (70). */
    payoutMaxFirstAge: number
    /** Maximum partial capital payout fraction at payout start (30%). */
    partialCapitalMaxPct: number
    /** Minimum payout plan end age (85). */
    payoutPlanMinEndAge: number
    /** Max transfer cost from old provider within first 5 years (150 EUR). */
    transferCostOldProviderWithin5YearsEUR: number
    /** Max one-time admin fee from new provider (150 EUR). */
    transferCostNewProviderEUR: number
    /** Self-employed savers are eligible while younger than this age (67). */
    selfEmployedEligibilityAgeLimit: number
    /** Number of contracts concluded after 2026 that are subsidised (2). */
    maxSubsidisedNewContracts: number
    /** Contracts per saver and contribution year that can receive the Zulage (2). */
    maxAllowanceRecipientContracts: number
    /** § 10a Abs. 3 EStG n.F.: increase of the directly eligible spouse's own-contribution
     *  ceiling for the indirectly eligible spouse's own payments (120 EUR). */
    indirectSpouseDeductionIncreaseAnnual: number
    /** Garantieprodukt partial guarantee level, decimal (0.80). */
    guaranteeLevelPartial: number
    /** Garantieprodukt full guarantee level, decimal (1.0). */
    guaranteeLevelFull: number
    /** Highest permitted risk class of eligible funds (5). */
    maxRiskClass: number
    /** Number of provider-defined funds in the Standarddepot (2). */
    standarddepotFundCount: number
    /** First Standarddepot glidepath checkpoint, years before payout start (5). */
    glidepathFirstCheckpointYearsBefore: number
    /** Second Standarddepot glidepath checkpoint, years before payout start (2). */
    glidepathSecondCheckpointYearsBefore: number
    /** Years after contract start in which the old provider may charge transfer costs (5). */
    transferCostWindowYears: number
    /** Notice period for a provider switch in months, to quarter end (3). */
    terminationNoticeMonths: number
  }
  incomeTax: {
    basicAllowance: number
    firstProgressionEnd: number
    secondProgressionEnd: number
    topTaxStart: number
    /**
     * §32a Abs. 1 Satz 2 EStG Grundtarif formula coefficients, named by
     * their role in the expanded polynomial. Year-specific rules data —
     * values live in the active year file; the engine holds no tariff
     * literals of its own.
     */
    tariff: {
      /** First progression zone: coefficient of the squared progression term (y²). */
      zoneBQuadratic: number
      /** First progression zone: coefficient of the linear progression term (y). */
      zoneBLinear: number
      /** Second progression zone: coefficient of the squared progression term (z²). */
      zoneCQuadratic: number
      /** Second progression zone: coefficient of the linear progression term (z). */
      zoneCLinear: number
      /** Second progression zone: additive constant. */
      zoneCConstant: number
      /** Proportional zone: marginal rate. */
      proportionalRate: number
      /** Proportional zone: fixed deduction from the proportional amount. */
      proportionalDeduction: number
      /** Top zone: marginal rate. */
      topRate: number
      /** Top zone: fixed deduction from the top-rate amount. */
      topRateDeduction: number
      /** Denominator scaling (x − zone start) into the progression variables. */
      progressionDenominator: number
    }
    /** §3 Abs. 3 SolzG: Soli-Freigrenze for Einzelveranlagung. */
    solidarityFreeTax: number
    /** §3 Abs. 3 SolzG: Soli-Freigrenze for Zusammenveranlagung (= 2 × Einzelveranlagung). */
    solidarityFreeTaxMarried: number
  }
  socialSecurity: {
    pensionCapYear: number
    /**
     * GKV (KV) Beitragsbemessungsgrenze, annual EUR. In 2026 the §6 Abs. 7
     * SGB V value; from 2027 set separately under §223 Abs. 4 SGB V (raised
     * above the §6 Abs. 7 base). Pflege uses `careCapYear`.
     */
    healthCareCapYear: number
    /**
     * Soziale Pflegeversicherung Beitragsbemessungsgrenze, annual EUR
     * (§55 Abs. 2 SGB XI). Equal to `healthCareCapYear` in 2026 and in 2027
     * (the PNOG points §55 Abs. 2 to §223 Abs. 4 SGB V); kept separate because
     * the two ceilings have different legal bases.
     */
    careCapYear: number
    pensionEmployeeRate: number
    pensionEmployerRate: number
    unemploymentEmployeeRate: number
    unemploymentEmployerRate: number
    healthGeneralRate: number
  /** Average additional rate (§242a SGB V), used for the §106 PKV subsidy. */
  healthAverageAdditionalRate: number
    // ermäßigter Beitragssatz (without Krankengeld) — used for Vorsorgepauschale §39b EStG
    healthReducedRate: number
    careEmployeeBaseRate: number
    careEmployeeChildlessRate: number
    careEmployerRate: number
    careRetirementChildlessRate: number
    kvFreibetragVersorgungMonthly: number
    // KV Beitragsbemessungsgrenze monthly ceiling (= healthCareCapYear / 12). The name is
    // historical (from when KV and PV had a single field); PV uses `careCapMonth`.
    healthAndCareCapMonth: number
    // §55 Abs. 2 SGB XI PV Beitragsbemessungsgrenze monthly ceiling (= careCapYear / 12)
    careCapMonth: number
    // §18 SGB IV Bezugsgröße — used for bAV minimum entitlement (§1a BetrAVG)
    bezugsgroesseMonthly: number
    // SGB VI Anlage 1 vorläufiges Durchschnittsentgelt — denominator for Entgeltpunkte
    durchschnittsentgelt: number
    // Aktueller Rentenwert (monthly EUR per Entgeltpunkt) — for GRV pension estimation
    aktuellerRentenwert: number
  }
  bav: {
    taxFreePctOfPensionCap: number
    socialSecurityFreePctOfPensionCap: number
    statutoryEmployerSubsidyPct: number
  }
  basisrente: {
    /** §10 Abs. 3 EStG Höchstbetrag for single filers (Einzelveranlagung). */
    schicht1CapSingle: number
    /** Deductible fraction of contributions (§10 Abs. 3 EStG: 100% from 2023). */
    deductibleFraction: number
  }
  /**
   * Legacy Riester / Altersvorsorgevertrag constants (§84–§86, §10a EStG old law).
   * Applies to existing contracts. No new contracts from 2027 under the reform.
   */
  riester: {
    /** §84 EStG Grundzulage per year (175 EUR). */
    grundzulage: number
    /** §85 EStG Kinderzulage for children born before 2008 (185 EUR/year). */
    childAllowancePre2008: number
    /** §85 EStG Kinderzulage for children born from 2008 onwards (300 EUR/year). */
    childAllowancePost2007: number
    /** §84 EStG Berufseinsteiger-Bonus: one-time 200 EUR for new savers under 25. */
    careerStarterBonus: number
    /** Maximum age (inclusive) for career-starter bonus (under 25 = age ≤ 24). */
    careerStarterMaxAge: number
    /** §86 EStG Mindesteigenbeitragssatz: 4% of prior-year relevant income. */
    minEigenbeitragPct: number
    /** §86 EStG Sockelbetrag: minimum own contribution regardless of income (60 EUR/year). */
    sockelbetrag: number
    /** §79 Satz 2 Nr. 4 EStG; independent of the §86 allowance minimum. */
    indirectEligibilityMinimumAnnual: number
    /** §10a EStG annual deductible cap including own contributions + allowances (2,100 EUR). */
    annualCapInclAllowances: number
    /** Legacy §10a(3): increase of the shared direct/indirect deduction ceiling. */
    indirectSpouseDeductionIncreaseAnnual: number
    /** AltZertG: payout plan must run at least through this age (85). */
    payoutPlanMinEndAge: number
  }
  capitalGains: {
    taxRate: number
    solidarityRate: number
    saverAllowance: number
    // Basiszins nach §203 BewG — published by BMF each January, used for InvStG §18 Vorabpauschale
    basiszins: number
  }
}
