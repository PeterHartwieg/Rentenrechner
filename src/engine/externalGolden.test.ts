import { describe, expect, it } from 'vitest'
import { defaultAssumptions, defaultProfile, defaultRiesterAssumptions } from '../data/defaultScenario'
import type { PersonalProfile } from '../domain'
import { de2026Rules } from '../rules/de2026'
import { de2027Rules } from '../rules/de2027'
import { besteuerungsanteilGrv, versorgungsfreibetrag } from '../rules/legalConstants'
import {
  bavContributionLimitGoldenValues,
  bavFundingBoundaryGoldenCases,
  bayernAlterseinkuenfte2026GoldenCases,
  besteuerungsanteilGoldenValues,
  bmfEinkommensteuerRechner2026GoldenCases,
  capitalGains2026GoldenValues,
  derivedLimits2027GoldenValues,
  etfExitTaxGoldenCases,
  etfVorabpauschaleGoldenCases,
  incomeTax2026GoldenCases,
  payroll2026GoldenCases,
  riester2026GoldenCases,
  retirementTaxGoldenCases,
  socialSecurity2026GoldenValues,
  socialSecurity2027GoldenValues,
  statutoryPensionGoldenCases,
  validationSources,
  versorgungsfreibetragGoldenValues,
  zfaRiesterCalculatorGoldenCases,
} from '../test/externalGoldenFixtures'
import { projectStatutoryPension } from './grv'
import { projectAccumulation } from './accumulation'
import { afterTaxInvestmentCapital } from './etfPayout'
import { calculateRetirementTax } from './retirementTax'
import { calculateRiesterFunding } from './riester'
import { calculateBavFunding, calculateSalaryResult } from './salary'
import { calculateCapitalGainsTax, calculateIncomeTax2026, calculateSolidarityTax } from './tax'

const sourceIds = new Set(validationSources.map(source => source.id))

function expectCloseToGolden(actual: number, expected: number, toleranceEUR: number): void {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(toleranceEUR)
}

function socialSecurityValue(field: (typeof socialSecurity2026GoldenValues)[number]['field']): number {
  return de2026Rules.socialSecurity[field]
}

function capitalGainsValue(field: (typeof capitalGains2026GoldenValues)[number]['field']): number {
  return de2026Rules.capitalGains[field]
}

describe('external golden validation sources', () => {
  it('keeps every fixture linked to a declared outside source', () => {
    const fixtureSourceIds = [
      ...incomeTax2026GoldenCases.map(c => c.sourceId),
      ...bmfEinkommensteuerRechner2026GoldenCases.map(c => c.sourceId),
      ...payroll2026GoldenCases.map(c => c.sourceId),
      ...socialSecurity2026GoldenValues.map(c => c.sourceId),
      ...socialSecurity2027GoldenValues.map(c => c.sourceId),
      ...derivedLimits2027GoldenValues.map(c => c.sourceId),
      ...capitalGains2026GoldenValues.map(c => c.sourceId),
      ...riester2026GoldenCases.map(c => c.sourceId),
      ...zfaRiesterCalculatorGoldenCases.map(c => c.sourceId),
      ...besteuerungsanteilGoldenValues.map(c => c.sourceId),
      ...versorgungsfreibetragGoldenValues.map(c => c.sourceId),
      ...statutoryPensionGoldenCases.map(c => c.sourceId),
      ...bavContributionLimitGoldenValues.map(c => c.sourceId),
      ...retirementTaxGoldenCases.map(c => c.sourceId),
      ...bayernAlterseinkuenfte2026GoldenCases.map(c => c.sourceId),
      ...etfVorabpauschaleGoldenCases.map(c => c.sourceId),
      ...etfExitTaxGoldenCases.map(c => c.sourceId),
      ...bavFundingBoundaryGoldenCases.map(c => c.sourceId),
    ]

    for (const sourceId of fixtureSourceIds) {
      expect(sourceIds.has(sourceId)).toBe(true)
    }
  })
})

describe('external golden: BMF 2026 income tax tariff', () => {
  it.each(incomeTax2026GoldenCases)('$id', (fixture) => {
    const actual = calculateIncomeTax2026(fixture.taxableIncome, de2026Rules)
    expectCloseToGolden(actual, fixture.expectedIncomeTax, fixture.toleranceEUR)
  })
})

describe('external golden: BMF 2026 Einkommensteuer-Rechner captures', () => {
  it.each(bmfEinkommensteuerRechner2026GoldenCases)('$id', (fixture) => {
    const actualEst = calculateIncomeTax2026(fixture.taxableIncome, de2026Rules)
    const actualSoli = calculateSolidarityTax(actualEst, de2026Rules)
    expectCloseToGolden(actualEst, fixture.expectedIncomeTax, fixture.toleranceEUR)
    expectCloseToGolden(actualSoli, fixture.expectedSolidarityTax, fixture.toleranceEUR)
  })
})

describe('external golden: BMF 2026 payroll cases', () => {
  it.each(payroll2026GoldenCases)('$id', (fixture) => {
    const profileOverrides = 'profile' in fixture ? fixture.profile : {}
    const profile: PersonalProfile = {
      ...defaultProfile,
      grossSalaryYear: fixture.grossSalaryYear,
      childBirthYears: [],
      churchTax: false,
      publicHealthInsurance: true,
      healthAdditionalContributionPct: 2.9,
      ...profileOverrides,
    }

    const actual = calculateSalaryResult(profile, de2026Rules)

    if ('expectedTaxableIncome' in fixture) {
      expectCloseToGolden(
        actual.taxableIncome,
        fixture.expectedTaxableIncome,
        fixture.toleranceEUR,
      )
    }
    expectCloseToGolden(actual.incomeTax, fixture.expectedIncomeTax, fixture.toleranceEUR)
    expectCloseToGolden(
      actual.solidarityTax,
      fixture.expectedSolidarityTax,
      fixture.toleranceEUR,
    )
  })
})

describe('external golden: 2026 statutory constants', () => {
  it.each(socialSecurity2026GoldenValues)('$id', (fixture) => {
    expect(socialSecurityValue(fixture.field)).toBe(fixture.expected)
  })

  it.each(capitalGains2026GoldenValues)('$id', (fixture) => {
    expect(capitalGainsValue(fixture.field)).toBe(fixture.expected)
  })
})

// These pin the officially published 2027 values directly against the year file.
describe('external golden: 2027 statutory constants (de2027Rules)', () => {
  it.each(socialSecurity2027GoldenValues)('$id', (fixture) => {
    expect(de2027Rules.socialSecurity[fixture.field]).toBe(fixture.expected)
  })

  it.each(derivedLimits2027GoldenValues)('$id', (fixture) => {
    const actual = {
      bavTaxFreeAnnual: de2027Rules.socialSecurity.pensionCapYear * de2027Rules.bav.taxFreePctOfPensionCap,
      bavSvFreeAnnual:
        de2027Rules.socialSecurity.pensionCapYear * de2027Rules.bav.socialSecurityFreePctOfPensionCap,
      basisrenteCapSingle: de2027Rules.basisrente.schicht1CapSingle,
    }[fixture.kind]
    expectCloseToGolden(actual, fixture.expected, 1e-9)
  })

  it('keeps 2026 law for items unchanged, still draft or unpublished on 2026-12-30', () => {
    // ESt-Reformgesetz 2027 (draft), Basiszins 2027 (published in January),
    // Rentenwert 2027 (July ordinance); RV, ALV and Pflege base rates are unchanged.
    expect(de2027Rules.incomeTax).toEqual(de2026Rules.incomeTax)
    expect(de2027Rules.employeeAllowance).toBe(de2026Rules.employeeAllowance)
    expect(de2027Rules.capitalGains.basiszins).toBe(de2026Rules.capitalGains.basiszins)
    expect(de2027Rules.socialSecurity.aktuellerRentenwert).toBe(de2026Rules.socialSecurity.aktuellerRentenwert)
    for (const field of [
      'careEmployeeBaseRate',
      'careEmployerRate',
      'unemploymentEmployeeRate',
      'unemploymentEmployerRate',
      'pensionEmployeeRate',
      'pensionEmployerRate',
    ] as const) {
      expect(de2027Rules.socialSecurity[field], field).toBe(de2026Rules.socialSecurity[field])
    }
  })

  it('raises the childless Pflege supplement from 0.6 to 0.9 points for 2027 only (PNOG)', () => {
    const supplements = (rules: typeof de2027Rules) => [
      rules.socialSecurity.careEmployeeChildlessRate - rules.socialSecurity.careEmployeeBaseRate,
      rules.socialSecurity.careRetirementChildlessRate -
        rules.socialSecurity.careEmployeeBaseRate - rules.socialSecurity.careEmployerRate,
    ]
    for (const points of supplements(de2027Rules)) expect(points).toBeCloseTo(0.009, 12)
    for (const points of supplements(de2026Rules)) expect(points).toBeCloseTo(0.006, 12)
  })

  it('puts the 2027 KV ceiling on Pflege (§55 Abs. 2 SGB XI as amended by the PNOG)', () => {
    expect(de2027Rules.socialSecurity.careCapYear).toBe(de2027Rules.socialSecurity.healthCareCapYear)
    expect(de2027Rules.socialSecurity.careCapMonth * 12).toBe(de2027Rules.socialSecurity.careCapYear)
    expect(de2027Rules.socialSecurity.healthAndCareCapMonth * 12).toBe(de2027Rules.socialSecurity.healthCareCapYear)
  })
})

describe('external golden: Riester allowance scenarios', () => {
  it.each(riester2026GoldenCases)('$id', (fixture) => {
    const profile: PersonalProfile = {
      ...defaultProfile,
      grossSalaryYear: fixture.grossSalaryYear,
      childBirthYears: [...fixture.childBirthYears],
    }
    const salary = calculateSalaryResult(profile, de2026Rules)
    const actual = calculateRiesterFunding(
      de2026Rules,
      salary,
      {
        ...defaultRiesterAssumptions,
        monthlyOwnContribution: fixture.monthlyOwnContribution,
        eligibility: {
          ...defaultRiesterAssumptions.eligibility,
          ageAtContractStart: 28,
          careerStarterBonusUsed: true,
          directlyEligible: true,
        },
      },
      profile,
    )

    expectCloseToGolden(
      actual.minEigenbeitragAnnual,
      fixture.expectedMinEigenbeitragAnnual,
      fixture.toleranceEUR,
    )
    expectCloseToGolden(
      actual.totalAllowanceAnnual,
      fixture.expectedTotalAllowanceAnnual,
      fixture.toleranceEUR,
    )
    expect(actual.meetsMinContribution).toBe(fixture.expectedMeetsMinContribution)
  })
})

describe('external golden: ZfA Riester calculator captures', () => {
  it.each(zfaRiesterCalculatorGoldenCases)('$id', (fixture) => {
    const profile: PersonalProfile = {
      ...defaultProfile,
      grossSalaryYear: fixture.profile.grossSalaryYear,
      childBirthYears: [...fixture.profile.childBirthYears],
    }
    const salary = calculateSalaryResult(profile, de2026Rules)
    // Drive the engine off the oracle's unrounded yearly amount; otherwise
    // 12 × (rounded-to-2-decimals monthly) drifts by up to ~0.04 EUR.
    const actual = calculateRiesterFunding(
      de2026Rules,
      salary,
      {
        ...defaultRiesterAssumptions,
        monthlyOwnContribution: fixture.expected.copaymentYearly / 12,
        eligibility: {
          directlyEligible: fixture.eligibility.directlyEligible,
          indirectSpouseEligible: fixture.eligibility.indirectSpouseEligible,
          ageAtContractStart: fixture.eligibility.ageAtContractStart,
          careerStarterBonusUsed: fixture.eligibility.careerStarterBonusUsed,
        },
      },
      profile,
    )
    const actualChildrenBonus = actual.childAllowanceAnnual + actual.careerStarterBonusAnnual
    const actualInvestmentAmount = actual.annualOwnContribution + actual.totalAllowanceAnnual

    expectCloseToGolden(
      actual.monthlyOwnContribution,
      fixture.expected.copaymentMonthly,
      fixture.toleranceEUR,
    )
    expectCloseToGolden(
      actual.annualOwnContribution,
      fixture.expected.copaymentYearly,
      fixture.toleranceEUR,
    )
    expectCloseToGolden(
      actual.grundzulageAnnual,
      fixture.expected.fundamentalBonus,
      fixture.toleranceEUR,
    )
    expectCloseToGolden(
      actualChildrenBonus,
      fixture.expected.childrenBonus,
      fixture.toleranceEUR,
    )
    expectCloseToGolden(
      actualInvestmentAmount,
      fixture.expected.investmentAmount,
      fixture.toleranceEUR,
    )
    expect(actual.meetsMinContribution).toBe(true)
  })
})

describe('external golden: retirement cohort tables', () => {
  it.each(besteuerungsanteilGoldenValues)('$id', (fixture) => {
    expect(besteuerungsanteilGrv(fixture.retirementYear)).toBe(fixture.expected)
  })

  it.each(versorgungsfreibetragGoldenValues)('$id', (fixture) => {
    const actual = versorgungsfreibetrag(fixture.retirementYear)
    expect(actual.prozent).toBeCloseTo(fixture.expectedProzent, 6)
    expect(actual.hoechstbetrag).toBe(fixture.expectedHoechstbetrag)
    expect(actual.zuschlag).toBe(fixture.expectedZuschlag)
  })
})

describe('external golden: statutory pension gross projection', () => {
  it.each(statutoryPensionGoldenCases)('$id', (fixture) => {
    const rules = {
      ...de2026Rules,
      socialSecurity: {
        ...de2026Rules.socialSecurity,
        aktuellerRentenwert: fixture.rulesAktuellerRentenwert,
      },
    }
    const profile: PersonalProfile = {
      ...defaultProfile,
      age: fixture.age,
      retirementAge: fixture.retirementAge,
      grossSalaryYear: fixture.grossSalaryYear,
    }

    const actual = projectStatutoryPension(
      profile,
      rules,
      {
        pensionBaselineType: 'grv',
        manualMonthlyGross: null,
        currentEntgeltpunkte: fixture.currentEntgeltpunkte,
        includeGrvReduction: false,
        annualSalaryGrowthRate: 0,
        rentenwertGrowthRate: 0,
      },
      0,
      rules.year + fixture.retirementAge - fixture.age,
    )

    expect(actual.projectedEntgeltpunkte).toBeCloseTo(
      fixture.expectedProjectedEntgeltpunkte,
      10,
    )
    expectCloseToGolden(
      actual.grossMonthlyPension,
      fixture.expectedGrossMonthlyPension,
      fixture.toleranceEUR,
    )
  })
})

describe('external golden: bAV contribution limits', () => {
  function bavLimit(kind: (typeof bavContributionLimitGoldenValues)[number]['kind']): number {
    const annualTaxFreeLimit =
      de2026Rules.socialSecurity.pensionCapYear * de2026Rules.bav.taxFreePctOfPensionCap
    const annualSvFreeLimit =
      de2026Rules.socialSecurity.pensionCapYear * de2026Rules.bav.socialSecurityFreePctOfPensionCap

    switch (kind) {
      case 'taxFreeAnnual':
        return annualTaxFreeLimit
      case 'taxFreeMonthly':
        return annualTaxFreeLimit / 12
      case 'svFreeAnnual':
        return annualSvFreeLimit
      case 'svFreeMonthly':
        return annualSvFreeLimit / 12
    }
  }

  it.each(bavContributionLimitGoldenValues)('$id', (fixture) => {
    expect(bavLimit(fixture.kind)).toBe(fixture.expected)
  })
})

describe('external golden: Bavarian Alterseinkünfte-Rechner 2026 captures', () => {
  it.each(bayernAlterseinkuenfte2026GoldenCases)('$id', (fixture) => {
    const actual = calculateRetirementTax(
      fixture.components,
      de2026Rules,
      fixture.filingStatus,
    )
    expectCloseToGolden(
      actual.zuVersteuerndesEinkommen,
      fixture.expected.zuVersteuerndesEinkommen,
      fixture.toleranceEUR,
    )
    expectCloseToGolden(
      actual.einkommensteuer,
      fixture.expected.einkommensteuer,
      fixture.toleranceEUR,
    )
  })
})

describe('external golden: retirement taxable-income pipeline', () => {
  it.each(retirementTaxGoldenCases)('$id', (fixture) => {
    const actual = calculateRetirementTax(fixture.components, de2026Rules)

    expectCloseToGolden(
      actual.statutoryPensionTaxable,
      fixture.expected.statutoryPensionTaxable,
      fixture.toleranceEUR,
    )
    expectCloseToGolden(
      actual.bavPensionTaxable,
      fixture.expected.bavPensionTaxable,
      fixture.toleranceEUR,
    )
    expectCloseToGolden(
      actual.privateInsuranceTaxable,
      fixture.expected.privateInsuranceTaxable,
      fixture.toleranceEUR,
    )
    expectCloseToGolden(
      actual.zuVersteuerndesEinkommen,
      fixture.expected.zuVersteuerndesEinkommen,
      fixture.toleranceEUR,
    )
    expectCloseToGolden(
      actual.einkommensteuer,
      fixture.expected.einkommensteuer,
      fixture.toleranceEUR,
    )
    expectCloseToGolden(
      actual.totalTaxAnnual,
      fixture.expected.totalTaxAnnual,
      fixture.toleranceEUR,
    )
  })
})

describe('external golden: ETF Vorabpauschale gross accrual', () => {
  it.each(etfVorabpauschaleGoldenCases)('$id', (fixture) => {
    const actual = projectAccumulation({
      productId: 'etf',
      currentAge: 40,
      months: fixture.months,
      monthlyUserCost: fixture.monthlyContribution,
      monthlyProductContribution: fixture.monthlyContribution,
      monthlyEmployerContribution: 0,
      annualReturn: fixture.annualReturn,
      inflationRate: 0,
      scenario: { id: 'basis', label: 'Basis', annualReturn: fixture.annualReturn },
      fees: {
        wrapperAssetFee: 0,
        fundAssetFee: 0,
        contributionFee: 0,
        fixedMonthlyFee: 0,
        acquisitionCostPct: 0,
        acquisitionCostSpreadYears: 1,
        pensionPayoutFeePct: 0,
      },
      policy: {
        initialCapital: fixture.initialCapital,
        vorabpauschale: {
          rules: de2026Rules,
          partialExemption: fixture.partialExemption,
        },
      },
    })

    expectCloseToGolden(
      actual.cumulativeVorabpauschale,
      fixture.expectedCumulativeVorabpauschale,
      fixture.toleranceEUR,
    )
  })
})

describe('external golden: ETF exit tax basis', () => {
  it.each(etfExitTaxGoldenCases)('$id', (fixture) => {
    const actualGain = Math.max(
      0,
      fixture.capital - fixture.totalContributions - fixture.cumulativeVorabpauschale,
    )
    const actualTaxDue = calculateCapitalGainsTax(
      actualGain,
      de2026Rules,
      fixture.partialExemption,
      de2026Rules.capitalGains.saverAllowance,
    )
    const actualAfterTaxCapital = afterTaxInvestmentCapital(
      fixture.capital,
      fixture.totalContributions,
      de2026Rules,
      fixture.partialExemption,
      fixture.cumulativeVorabpauschale,
    )

    expectCloseToGolden(
      actualGain,
      fixture.expectedTaxableExitGainBeforeExemption,
      fixture.toleranceEUR,
    )
    expectCloseToGolden(actualTaxDue, fixture.expectedTaxDue, fixture.toleranceEUR)
    expectCloseToGolden(
      actualAfterTaxCapital,
      fixture.expectedAfterTaxCapital,
      fixture.toleranceEUR,
    )
  })
})

describe('external golden: bAV funding at statutory boundaries', () => {
  it.each(bavFundingBoundaryGoldenCases)('$id', (fixture) => {
    const profileOverrides = 'profile' in fixture ? fixture.profile : {}
    const profile: PersonalProfile = {
      ...defaultProfile,
      ...profileOverrides,
    }
    const statutoryEnabled =
      'statutoryMinimumSubsidyEnabled' in fixture
        ? fixture.statutoryMinimumSubsidyEnabled
        : defaultAssumptions.bav.statutoryMinimumSubsidyEnabled
    const actual = calculateBavFunding(profile, de2026Rules, {
      ...defaultAssumptions.bav,
      monthlyGrossConversion: fixture.monthlyGrossConversion,
      contractualMatchPercent: fixture.contractualMatchPercent ?? 0,
      contractualFixedMonthly: fixture.contractualFixedMonthly ?? 0,
      statutoryMinimumSubsidyEnabled: statutoryEnabled,
    })

    expectCloseToGolden(
      actual.annualGrossConversion,
      fixture.expectedAnnualGrossConversion,
      fixture.toleranceEUR,
    )
    expectCloseToGolden(
      actual.annualEmployerContribution,
      fixture.expectedAnnualEmployerContribution,
      fixture.toleranceEUR,
    )
    expectCloseToGolden(
      actual.totalBavContributionAnnual,
      fixture.expectedTotalBavContributionAnnual,
      fixture.toleranceEUR,
    )
    expectCloseToGolden(
      actual.taxFreePortionAnnual,
      fixture.expectedTaxFreePortionAnnual,
      fixture.toleranceEUR,
    )
    expectCloseToGolden(
      actual.svFreePortionAnnual,
      fixture.expectedSvFreePortionAnnual,
      fixture.toleranceEUR,
    )
    expectCloseToGolden(
      actual.taxableOverflowAnnual,
      fixture.expectedTaxableOverflowAnnual,
      fixture.toleranceEUR,
    )
    expectCloseToGolden(
      actual.svLiableOverflowAnnual,
      fixture.expectedSvLiableOverflowAnnual,
      fixture.toleranceEUR,
    )
    if ('expectedMonthlyStatutoryEmployerSubsidy' in fixture) {
      expectCloseToGolden(
        actual.monthlyStatutoryEmployerSubsidy,
        fixture.expectedMonthlyStatutoryEmployerSubsidy,
        fixture.toleranceEUR,
      )
    }
    if ('expectedMonthlyContractualEmployerContribution' in fixture) {
      expectCloseToGolden(
        actual.monthlyContractualEmployerContribution,
        fixture.expectedMonthlyContractualEmployerContribution,
        fixture.toleranceEUR,
      )
    }
  })
})
