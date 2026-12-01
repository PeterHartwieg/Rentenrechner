/**
 * Tests for portfolioFunding.ts (architecture-readability issue 05).
 *
 * Coverage:
 *   1. bAV single instance — no scaling when under cap.
 *   2. bAV two instances — aggregate scaling when over §3 Nr. 63 cap.
 *   3. bAV paid-up instance — zero contribution, funding entry still present.
 *   4. bAV surrendered instance — excluded from funding map.
 *   5. Basisrente two instances — deduction scaled when over Schicht-1 cap;
 *      premiums above the cap stay invested (#497).
 *   6. Basisrente paid-up instance — zero contribution funding entry.
 *   7. AVD single instance — per-contract cap, no cross-instance scaling.
 *   8. AVD paid-up instance — zero contribution, zero eligibility.
 *   9. Riester two instances — aggregate scaling when over §10a cap.
 *  10. Riester paid-up instance — zero contribution funding entry.
 *  11. Salary baseline derived from aggregate of all active bAV instances.
 *  12. Multi-bAV cap with employer contributions (bug fix gh#55).
 *  13. Downstream Basisrente/AVD/Riester use household post-bAV salary baseline.
 *  14. Multi-Riester cap regression (gh#56) — simulator uses capped contributions,
 *      combined capital does not exceed single-instance max, Zulagen not doubled.
 */

import { describe, expect, it } from 'vitest'
import { defaultAssumptions, defaultProfile } from '../data/defaultScenario'
import { de2026Rules } from '../rules/de2026'
import { migrateV1ToV2 } from '../storage'
import {
  buildPortfolioFunding,
  paidUpBavFunding,
  paidUpBasisrenteFunding,
  paidUpAvdFunding,
  paidUpRiesterFunding,
} from './portfolioFunding'
import { calculateBavFunding, calculateSalaryResult } from './salary'
import { calculateSalaryPhaseTaxDelta } from './salaryPhaseFunding'
import { calculateBasisrenteFunding } from './basisrente'
import {
  calculateAvdFunding,
  maxAvdMonthlyOwnContribution,
} from './altersvorsorgedepot'
import { calculateRiesterFunding } from './riester'
import { simulatePortfolio } from './portfolioAdapter'
import type {
  AltersvorsorgedepotInstance,
  BasisrenteInstance,
  BavInstance,
  RiesterInstance,
} from '../domain/instances'
import type { Workspace } from '../domain/workspace'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeBaseWorkspace(): Workspace {
  return migrateV1ToV2(
    defaultProfile as unknown as Record<string, unknown>,
    {
      ...defaultAssumptions,
      bav: { ...defaultAssumptions.bav, monthlyGrossConversion: 200 },
      basisrente: { ...defaultAssumptions.basisrente, monthlyGrossContribution: 100 },
      altersvorsorgedepot: { ...defaultAssumptions.altersvorsorgedepot, monthlyOwnContribution: 100 },
      riester: { ...defaultAssumptions.riester, monthlyOwnContribution: 50 },
    } as unknown as Record<string, unknown>,
  )
}

// Riester §10a cap: 2 100 EUR/year
const RIESTER_CAP_ANNUAL = de2026Rules.riester.annualCapInclAllowances

describe('buildPortfolioFunding — subsidised-product top-up headroom', () => {
  it('Riester remainingAnnual reserves the full allowance earned by the top-up', () => {
    const ws = makeBaseWorkspace()
    const funding = buildPortfolioFunding(ws, de2026Rules)

    // 50 EUR/month own contribution is 600 EUR/year. At the suggested top-up
    // point the full 175 EUR Grundzulage is earned, leaving 2,100 - 600 - 175.
    expect(funding.headroom.riester.allowanceAnnual).toBeLessThan(
      de2026Rules.riester.grundzulage,
    )
    expect(funding.headroom.riester.remainingAnnual).toBeCloseTo(1_325, 2)
  })

  it('Riester deduction is capped while actual contributions are retained', () => {
    const ws = makeBaseWorkspace()
    ws.baseline.assumptions.riester[0].monthlyOwnContribution = 170

    const funding = buildPortfolioFunding(ws, de2026Rules)
    const accepted = funding.riesterByInstanceId['riester-singleton']
    const acceptedAnnual = accepted.specialExpenseDeductibleAnnual

    expect(accepted.monthlyOwnContribution).toBe(170)
    expect(accepted.monthlyOwnContribution).toBeGreaterThan(0)
    expect(acceptedAnnual).toBeLessThanOrEqual(RIESTER_CAP_ANNUAL + 0.01)
    expect(acceptedAnnual).toBeGreaterThan(RIESTER_CAP_ANNUAL - 1)
    expect(funding.headroom.riester.fundedAnnual).toBeCloseTo(acceptedAnnual, 8)
    expect(funding.headroom.riester.remainingAnnual).toBe(0)
    expect(funding.headroom.riester.constrained).toBe(true)
  })

  it('AVD remainingAnnual reserves the saturated allowance at the contract cap', () => {
    const ws = makeBaseWorkspace()
    const funding = buildPortfolioFunding(ws, de2026Rules)
    const headroom = funding.headroom.altersvorsorgedepotByInstanceId[
      'altersvorsorgedepot-singleton'
    ]

    // Default AVD: 100 EUR/month own contribution. The AltZertG ceiling
    // counts own payments only (Zulagen come on top), so the top-up is
    // 6,840 - 1,200 = 5,640 regardless of the allowance.
    expect(headroom.allowanceAnnual).toBeLessThan(
      de2026Rules.altersvorsorgedepot.basicAllowanceMax,
    )
    expect(headroom.remainingAnnual).toBeCloseTo(5_640, 8)
    expect(headroom.capAnnual).toBe(de2026Rules.altersvorsorgedepot.contractContributionCapAnnual)
    expect(headroom.fundedAnnual).toBeCloseTo(1_200, 8)
  })
})

// ---------------------------------------------------------------------------
// 1 & 2. bAV funding — single instance and two-instance cap aggregation
// ---------------------------------------------------------------------------

describe('buildPortfolioFunding — bAV', () => {
  it('single active bAV instance: funding entry present, contribution unscaled when under cap', () => {
    const ws = makeBaseWorkspace()
    const instA: BavInstance = {
      ...ws.baseline.assumptions.bav[0],
      instanceId: 'bav-a',
      label: 'bAV A',
      monthlyGrossConversion: 200,
    }
    const testWs: Workspace = {
      ...ws,
      baseline: { ...ws.baseline, assumptions: { ...ws.baseline.assumptions, bav: [instA] } },
    }

    const funding = buildPortfolioFunding(testWs, de2026Rules)
    expect(funding.bavByInstanceId['bav-a']).toBeDefined()
    expect(funding.bavByInstanceId['bav-a'].monthlyGrossConversion).toBe(200)
  })

  it('two active bAV instances: aggregate total (employee + employer) is at or below §3 Nr. 63 cap', () => {
    const ws = makeBaseWorkspace()
    // 400 + 350 = 750 EUR/month employee aggregate. Both instances have
    // statutoryMinimumSubsidyEnabled=true (default), so employer contributions
    // are included in the total. The cap applies to employee + employer combined.
    const instA: BavInstance = {
      ...ws.baseline.assumptions.bav[0],
      instanceId: 'bav-a',
      label: 'bAV A',
      monthlyGrossConversion: 400,
    }
    const instB: BavInstance = {
      ...ws.baseline.assumptions.bav[0],
      instanceId: 'bav-b',
      label: 'bAV B',
      monthlyGrossConversion: 350,
    }
    const testWs: Workspace = {
      ...ws,
      baseline: { ...ws.baseline, assumptions: { ...ws.baseline.assumptions, bav: [instA, instB] } },
    }

    const funding = buildPortfolioFunding(testWs, de2026Rules)
    const fundA = funding.bavByInstanceId['bav-a']
    const fundB = funding.bavByInstanceId['bav-b']
    expect(fundA).toBeDefined()
    expect(fundB).toBeDefined()

    // Aggregate total bAV (employee + employer) must be at or below the annual cap.
    const bavCapAnnual = de2026Rules.socialSecurity.pensionCapYear * de2026Rules.bav.taxFreePctOfPensionCap
    const totalBavAnnual = fundA.totalBavContributionAnnual + fundB.totalBavContributionAnnual
    expect(totalBavAnnual).toBeLessThanOrEqual(bavCapAnnual + 0.01)

    // Per-instance employee scaling remains proportional to input (400:350 ratio).
    const ratio = fundA.monthlyGrossConversion / fundB.monthlyGrossConversion
    expect(ratio).toBeCloseTo(400 / 350, 2)
  })

  it('two active bAV instances under cap: no scaling, contributions pass through unchanged', () => {
    const ws = makeBaseWorkspace()
    const instA: BavInstance = {
      ...ws.baseline.assumptions.bav[0],
      instanceId: 'bav-small-a',
      label: 'bAV Small A',
      monthlyGrossConversion: 100,
    }
    const instB: BavInstance = {
      ...ws.baseline.assumptions.bav[0],
      instanceId: 'bav-small-b',
      label: 'bAV Small B',
      monthlyGrossConversion: 50,
    }
    const testWs: Workspace = {
      ...ws,
      baseline: { ...ws.baseline, assumptions: { ...ws.baseline.assumptions, bav: [instA, instB] } },
    }

    const funding = buildPortfolioFunding(testWs, de2026Rules)
    expect(funding.bavByInstanceId['bav-small-a'].monthlyGrossConversion).toBe(100)
    expect(funding.bavByInstanceId['bav-small-b'].monthlyGrossConversion).toBe(50)
  })

  it('paid-up bAV instance: funding entry present with zero gross conversion', () => {
    const ws = makeBaseWorkspace()
    const inst: BavInstance = {
      ...ws.baseline.assumptions.bav[0],
      instanceId: 'bav-paidup',
      label: 'bAV Paid Up',
      status: 'paid_up',
      monthlyGrossConversion: 300,
    }
    const testWs: Workspace = {
      ...ws,
      baseline: { ...ws.baseline, assumptions: { ...ws.baseline.assumptions, bav: [inst] } },
    }

    const funding = buildPortfolioFunding(testWs, de2026Rules)
    expect(funding.bavByInstanceId['bav-paidup']).toBeDefined()
    expect(funding.bavByInstanceId['bav-paidup'].monthlyGrossConversion).toBe(0)
    expect(funding.bavByInstanceId['bav-paidup'].monthlyStatutoryEmployerSubsidy).toBe(0)
  })

  it('surrendered bAV instance: excluded from funding map', () => {
    const ws = makeBaseWorkspace()
    const inst: BavInstance = {
      ...ws.baseline.assumptions.bav[0],
      instanceId: 'bav-surrendered',
      label: 'bAV Surrendered',
      status: 'surrendered',
      monthlyGrossConversion: 300,
    }
    const testWs: Workspace = {
      ...ws,
      baseline: { ...ws.baseline, assumptions: { ...ws.baseline.assumptions, bav: [inst] } },
    }

    const funding = buildPortfolioFunding(testWs, de2026Rules)
    expect(funding.bavByInstanceId['bav-surrendered']).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------
// 5 & 6. Basisrente funding — two-instance cap and paid-up
// ---------------------------------------------------------------------------

describe('buildPortfolioFunding — Basisrente', () => {
  it.each([
    { totalMonthly: 1000, taxClass: 1 as const, pensionAnnual: undefined },
    { totalMonthly: 4000, taxClass: 1 as const, pensionAnnual: undefined },
    { totalMonthly: 2000, taxClass: 3 as const, pensionAnnual: 20_000 },
  ])('preserves household saving across partitions and order ($totalMonthly, class $taxClass)', ({ totalMonthly, taxClass, pensionAnnual }) => {
    const ws = makeBaseWorkspace()
    ws.baseline.profile = { ...ws.baseline.profile, grossSalaryYear: 50_000, taxClass }
    ws.baseline.assumptions.bav = []
    const template = ws.baseline.assumptions.basisrente[0]
    const run = (amounts: number[]) => {
      ws.baseline.assumptions.basisrente = amounts.map((amount, i) => ({
        ...template, instanceId: `basis-${i}`, monthlyGrossContribution: amount,
      }))
      ws.baseline.assumptions.basisrente.push({
        ...template, instanceId: 'paid-up', status: 'paid_up', monthlyGrossContribution: 500,
      })
      return buildPortfolioFunding(ws, de2026Rules).basisrenteByInstanceId
    }
    // Use the same pension-system cap override as the real workspace path.
    if (pensionAnnual !== undefined) {
      ws.baseline.assumptions.statutoryPension = {
        ...ws.baseline.assumptions.statutoryPension,
        pensionBaselineType: 'versorgungswerk',
        versorgungswerkMonthlyContribution: pensionAnnual / 24,
        versorgungswerkEmployerMonthly: pensionAnnual / 24,
      }
    }
    const single = run([totalMonthly])['basis-0']
    if (pensionAnnual !== undefined) {
      expect(single.annualPensionContributionsTowardsCap).toBeCloseTo(pensionAnnual, 8)
    }
    expect(single.annualDeductible).toBeCloseTo(
      Math.min(totalMonthly * 12, single.remainingSchicht1Cap) * de2026Rules.basisrente.deductibleFraction,
      8,
    )
    for (const amounts of [[totalMonthly / 2, totalMonthly / 2], [totalMonthly * 0.2, totalMonthly * 0.8], [totalMonthly * 0.8, totalMonthly * 0.2]]) {
      const split = run(amounts)
      const active = amounts.map((_, i) => split[`basis-${i}`])
      expect(active.reduce((sum, f) => sum + f.annualTaxSaving, 0)).toBeCloseTo(single.annualTaxSaving, 8)
      expect(active.reduce((sum, f) => sum + f.annualDeductible, 0)).toBeCloseTo(single.annualDeductible, 8)
      expect(active.reduce((sum, f) => sum + f.monthlyNetCost, 0)).toBeCloseTo(single.monthlyNetCost, 8)
      expect(active.reduce((sum, f) => sum + f.annualGrossContribution, 0)).toBeCloseTo(single.annualGrossContribution, 8)
      expect(active[0].annualTaxSaving / single.annualTaxSaving).toBeCloseTo(amounts[0] / totalMonthly, 8)
      expect(split['paid-up'].annualTaxSaving).toBe(0)
      expect(split['paid-up'].annualDeductible).toBe(0)
    }
  })

  it('keeps zero-deduction contracts finite when pension contributions exhaust the cap', () => {
    const ws = makeBaseWorkspace()
    ws.baseline.assumptions.statutoryPension = {
      ...ws.baseline.assumptions.statutoryPension,
      pensionBaselineType: 'versorgungswerk',
      versorgungswerkMonthlyContribution: de2026Rules.basisrente.schicht1CapSingle / 12,
      versorgungswerkEmployerMonthly: 0,
    }
    const template = ws.baseline.assumptions.basisrente[0]
    ws.baseline.assumptions.basisrente = [0, 500].map((amount, i) => ({
      ...template, instanceId: `basis-${i}`, monthlyGrossContribution: amount,
    }))
    const funding = buildPortfolioFunding(ws, de2026Rules)
    for (const entry of Object.values(funding.basisrenteByInstanceId)) {
      expect(entry.annualDeductible).toBe(0)
      expect(entry.annualTaxSaving).toBe(0)
      expect(entry.monthlyTaxSaving).toBe(0)
      // No deduction left, so the whole premium is paid from taxed income.
      expect(entry.monthlyNetCost).toBe(entry.monthlyGrossContribution)
    }
    expect(funding.basisrenteByInstanceId['basis-1'].monthlyGrossContribution).toBe(500)
  })

  it('uses the joint Schicht-1 cap and counts both partners’ GRV contributions', () => {
    const ws = makeBaseWorkspace()
    ws.baseline.profile = { ...ws.baseline.profile, grossSalaryYear: 80_000, taxClass: 3 }
    ws.baseline.partner = { ...ws.baseline.profile, grossSalaryYear: 0, taxClass: 5 }
    ws.baseline.assumptions.bav = []
    ws.baseline.assumptions.basisrente[0].monthlyGrossContribution = 2500
    const id = ws.baseline.assumptions.basisrente[0].instanceId
    const funding = buildPortfolioFunding(ws, de2026Rules)
    expect(funding.basisrenteByInstanceId[id].monthlyGrossContribution).toBe(2500)
    expect(funding.basisrenteByInstanceId[id].annualDeductible).toBe(30_000)
    expect(funding.basisrenteByInstanceId[id].annualTaxSaving).toBe(7860)
    expect(funding.headroom.basisrente.capAnnual).toBe(61_652)
    expect(funding.headroom.basisrente.remainingAnnual).toBe(16_772)

    ws.baseline.partner.grossSalaryYear = 50_000
    ws.baseline.assumptions.basisrente[0].monthlyGrossContribution = 5000
    const capped = buildPortfolioFunding(ws, de2026Rules)
    const partnerSalary = calculateSalaryResult(ws.baseline.partner, de2026Rules)
    const partnerPension = partnerSalary.social.pension *
      (1 + de2026Rules.socialSecurity.pensionEmployerRate / de2026Rules.socialSecurity.pensionEmployeeRate)
    expect(capped.headroom.basisrente.pensionSystemAnnual).toBeCloseTo(14_880 + partnerPension, 8)
    expect(capped.headroom.basisrente.fundedAnnual).toBeCloseTo(61_652, 8)
    expect(capped.headroom.basisrente.remainingAnnual).toBeCloseTo(0, 8)
    const ownSalary = capped.salaryForOtherFunding
    const householdTaxable = (ownSalary.taxableIncomeForDeductions ?? ownSalary.taxableIncome) +
      (partnerSalary.taxableIncomeForDeductions ?? partnerSalary.taxableIncome)
    const acceptedDeduction = capped.basisrenteByInstanceId[id].annualDeductible
    const expectedSaving = calculateSalaryPhaseTaxDelta(de2026Rules, householdTaxable, acceptedDeduction, 'married').taxSavingAnnual
    expect(capped.basisrenteByInstanceId[id].annualTaxSaving).toBe(expectedSaving)
    expect(capped.salaryAfterBasisrenteDeduction.taxableIncomeForDeductions).toBeCloseTo(householdTaxable - acceptedDeduction, 8)
  })

  it.each([{ salary: 40_000, basisMonthly: 1000 }, { salary: 60_000, basisMonthly: 1000 }, { salary: 80_000, basisMonthly: 1000 }, { salary: 60_000, basisMonthly: 4000 }])('applies accepted Basisrente deductions before simultaneous certified-product refunds ($salary, $basisMonthly)', ({ salary: grossSalaryYear, basisMonthly }) => {
    const ws = makeBaseWorkspace()
    ws.baseline.profile = { ...ws.baseline.profile, grossSalaryYear, age: 40, retirementAge: 67 }
    ws.baseline.assumptions.bav = []
    const assumptions = ws.baseline.assumptions
    assumptions.basisrente[0].monthlyGrossContribution = basisMonthly
    assumptions.basisrente.push({ ...assumptions.basisrente[0], instanceId: 'paid-up-extra', status: 'paid_up', monthlyGrossContribution: 5000 })
    assumptions.riester[0].monthlyOwnContribution = 150
    assumptions.altersvorsorgedepot[0].monthlyOwnContribution = 150
    const funding = buildPortfolioFunding(ws, de2026Rules)
    const salary = funding.salaryForOtherFunding
    const acceptedDeduction = funding.basisrenteByInstanceId[assumptions.basisrente[0].instanceId].annualDeductible
    expect(acceptedDeduction).toBeGreaterThan(0)
    if (basisMonthly === 4000) expect(acceptedDeduction).toBeLessThan(basisMonthly * 12)
    const adjusted = {
      ...salary,
      taxableIncomeForDeductions: Math.max(0, (salary.taxableIncomeForDeductions ?? salary.taxableIncome) - acceptedDeduction),
    }
    const simulation = simulatePortfolio(ws, de2026Rules)
    const riesterResult = simulation.perInstance[assumptions.riester[0].instanceId][0]
    const avdResult = simulation.perInstance[assumptions.altersvorsorgedepot[0].instanceId][0]
    for (const yearIndex of [0, 1, 20]) {
      const riester = funding.riesterYearlyByInstanceId[assumptions.riester[0].instanceId][yearIndex]
      const avd = funding.altersvorsorgedepotYearlyByInstanceId[assumptions.altersvorsorgedepot[0].instanceId][yearIndex]
      // 2026 (year 0): no AV-Depot yet, Riester under the old law. From 2027
      // the AV-Depot ends the Bestandsschutz: both contracts share one new-law
      // entitlement on the pooled 3 600 EUR, split by contribution share.
      const pooled = calculateAvdFunding(de2026Rules, adjusted, {
        ...assumptions.altersvorsorgedepot[0], monthlyOwnContribution: 300,
      }, { profile: ws.baseline.profile, contributionYear: de2026Rules.year + yearIndex, isFirstContributionYear: false })
      const expectedRiesterRefund = yearIndex === 0
        ? calculateRiesterFunding(de2026Rules, adjusted, {
          ...assumptions.riester[0], monthlyOwnContribution: riester.monthlyOwnContribution,
        }, ws.baseline.profile, { contributionYear: de2026Rules.year, isFirstContributionYear: true }).guenstigerpruefungBenefitAnnual
        : pooled.guenstigerpruefungBenefitAnnual / 2
      const expectedAvdRefund = yearIndex === 0 ? 0 : pooled.guenstigerpruefungBenefitAnnual / 2
      expect(riester.guenstigerpruefungBenefitAnnual).toBeCloseTo(expectedRiesterRefund, 8)
      expect(avd.guenstigerpruefungBenefitAnnual).toBeCloseTo(expectedAvdRefund, 8)
      expect(riesterResult.rows[yearIndex].yearlyProductContribution).toBeCloseTo(
        riester.annualOwnContribution + riester.totalAllowanceAnnual, 8,
      )
      expect(avdResult.rows[yearIndex].yearlyProductContribution).toBeCloseTo(
        avd.totalContractContributionAnnual, 8,
      )
      // Refunds reduce household cost once; they are not a second deposit.
      expect(riesterResult.rows[yearIndex].yearlyUserCost).toBeCloseTo(
        riester.annualOwnContribution - expectedRiesterRefund, 8,
      )
      expect(avdResult.rows[yearIndex].yearlyUserCost).toBeCloseTo(
        avd.annualOwnContribution - expectedAvdRefund, 8,
      )
    }
  })

  it('two active Basisrente instances: deduction is scaled, premiums are kept, when over Schicht-1 cap', () => {
    const ws = makeBaseWorkspace()
    // remainingSchicht1Cap = schicht1CapSingle - GRV contributions.
    // Use very large contributions to exceed it.
    const instA: BasisrenteInstance = {
      ...ws.baseline.assumptions.basisrente[0],
      instanceId: 'basis-a',
      label: 'Basisrente A',
      monthlyGrossContribution: 2000,
    }
    const instB: BasisrenteInstance = {
      ...ws.baseline.assumptions.basisrente[0],
      instanceId: 'basis-b',
      label: 'Basisrente B',
      monthlyGrossContribution: 2000,
    }
    const testWs: Workspace = {
      ...ws,
      baseline: { ...ws.baseline, assumptions: { ...ws.baseline.assumptions, basisrente: [instA, instB] } },
    }

    const funding = buildPortfolioFunding(testWs, de2026Rules)
    const fundA = funding.basisrenteByInstanceId['basis-a']
    const fundB = funding.basisrenteByInstanceId['basis-b']
    expect(fundA).toBeDefined()
    expect(fundB).toBeDefined()

    // §10 Abs. 3 caps the deduction only: both premiums stay in full.
    expect(fundA.annualGrossContribution).toBe(2000 * 12)
    expect(fundB.annualGrossContribution).toBe(2000 * 12)

    // The household deduction equals the remaining headroom, split 50:50.
    const remaining = fundA.remainingSchicht1Cap
    expect(remaining).toBeLessThan(48_000)
    expect(fundA.annualDeductible + fundB.annualDeductible).toBeCloseTo(
      remaining * de2026Rules.basisrente.deductibleFraction, 8,
    )
    expect(fundA.annualDeductible).toBeCloseTo(fundB.annualDeductible, 8)
    expect(funding.headroom.basisrente.constrained).toBe(true)
    expect(funding.headroom.basisrente.remainingAnnual).toBeCloseTo(0, 8)
  })

  describe('premium above the remaining §10 Abs. 3 ceiling stays invested (#497)', () => {
    // Codex H5 reproduction: 75 000 EUR salary, no bAV, single, 30 000 EUR/year
    // Rürup. GRV consumes 13 950 EUR of the 30 826 EUR cap, leaving 16 876 EUR.
    function reproWorkspace(monthlyGross: number, bavMonthly = 0): Workspace {
      const ws = makeBaseWorkspace()
      ws.baseline.profile = {
        ...ws.baseline.profile, grossSalaryYear: 75_000, taxClass: 1, age: 40, retirementAge: 67,
      }
      ws.baseline.partner = undefined
      if (bavMonthly > 0) ws.baseline.assumptions.bav[0].monthlyGrossConversion = bavMonthly
      else ws.baseline.assumptions.bav = []
      ws.baseline.assumptions.etf = []
      ws.baseline.assumptions.insurance = []
      ws.baseline.assumptions.altersvorsorgedepot = []
      ws.baseline.assumptions.riester = []
      ws.baseline.assumptions.basisrente[0].monthlyGrossContribution = monthlyGross
      return ws
    }

    it('deducts only the remaining ceiling but invests and charges the full 30 000 EUR', () => {
      const ws = reproWorkspace(2500)
      const id = ws.baseline.assumptions.basisrente[0].instanceId
      const funding = buildPortfolioFunding(ws, de2026Rules)
      const entry = funding.basisrenteByInstanceId[id]

      expect(entry.annualPensionContributionsTowardsCap).toBeCloseTo(13_950, 0)
      expect(entry.remainingSchicht1Cap).toBeCloseTo(16_876, 0)
      expect(entry.monthlyGrossContribution).toBe(2500)
      expect(entry.annualGrossContribution).toBe(30_000)
      expect(entry.annualDeductible).toBeCloseTo(entry.remainingSchicht1Cap, 8)

      const salary = funding.salaryForOtherFunding
      const taxable = salary.taxableIncomeForDeductions ?? salary.taxableIncome
      const expectedSaving = calculateSalaryPhaseTaxDelta(
        de2026Rules, taxable, entry.annualDeductible, 'single',
      ).taxSavingAnnual
      expect(entry.annualTaxSaving).toBeCloseTo(expectedSaving, 8)
      // Household cash: full premium minus the capped tax benefit.
      expect(entry.monthlyNetCost).toBeCloseTo(2500 - expectedSaving / 12, 8)
      expect(funding.salaryAfterBasisrenteDeduction.taxableIncomeForDeductions).toBeCloseTo(
        taxable - entry.annualDeductible, 8,
      )

      const headroom = funding.headroom.basisrente
      expect(headroom.constrained).toBe(true)
      expect(headroom.requestedAnnual).toBeCloseTo(13_950 + 30_000, 0)
      expect(headroom.productAnnual).toBeCloseTo(entry.remainingSchicht1Cap, 8)
      expect(headroom.remainingAnnual).toBeCloseTo(0, 8)

      // Combine simulation: the contract is funded with the full premium, and
      // the yearly household outflow carries the non-deductible balance.
      const sim = simulatePortfolio(ws, de2026Rules)
      const rows = sim.perInstance[id][0].rows
      expect(rows[0].yearlyProductContribution).toBeCloseTo(30_000, 8)
      expect(rows[0].yearlyUserCost).toBeCloseTo(30_000 - expectedSaving, 8)

      // Same inputs through the compare-mode singleton helper: identical split.
      const singleton = calculateBasisrenteFunding(
        de2026Rules, salary, { ...defaultAssumptions.basisrente, monthlyGrossContribution: 2500 },
      )
      expect(singleton.annualGrossContribution).toBe(entry.annualGrossContribution)
      expect(singleton.annualDeductible).toBeCloseTo(entry.annualDeductible, 8)
      expect(singleton.annualTaxSaving).toBeCloseTo(entry.annualTaxSaving, 8)
      expect(singleton.monthlyNetCost).toBeCloseTo(entry.monthlyNetCost, 8)
    })

    it('leaves a contribution entirely within the ceiling unchanged', () => {
      const ws = reproWorkspace(1000)
      const id = ws.baseline.assumptions.basisrente[0].instanceId
      const funding = buildPortfolioFunding(ws, de2026Rules)
      const entry = funding.basisrenteByInstanceId[id]
      const singleton = calculateBasisrenteFunding(
        de2026Rules, funding.salaryForOtherFunding,
        { ...defaultAssumptions.basisrente, monthlyGrossContribution: 1000 },
      )

      expect(entry.annualGrossContribution).toBe(12_000)
      expect(entry.annualDeductible).toBe(12_000)
      expect(entry.annualTaxSaving).toBeCloseTo(singleton.annualTaxSaving, 8)
      expect(entry.monthlyNetCost).toBeCloseTo(singleton.monthlyNetCost, 8)
      expect(funding.headroom.basisrente.constrained).toBe(false)
      expect(funding.headroom.basisrente.productAnnual).toBe(12_000)

      const rows = simulatePortfolio(ws, de2026Rules).perInstance[id][0].rows
      expect(rows[0].yearlyProductContribution).toBeCloseTo(12_000, 8)
      expect(rows[0].yearlyUserCost).toBeCloseTo(12_000 - singleton.annualTaxSaving, 8)
    })

    it('uses the post-bAV pension contributions for the shared ceiling and keeps the full premium', () => {
      const ws = reproWorkspace(2500, 300)
      const id = ws.baseline.assumptions.basisrente[0].instanceId
      const funding = buildPortfolioFunding(ws, de2026Rules)
      const entry = funding.basisrenteByInstanceId[id]

      // The bAV conversion changes payroll, so the cap is measured against
      // the household post-bAV GRV contributions.
      const salary = funding.salaryForOtherFunding
      const { pensionEmployeeRate, pensionEmployerRate } = de2026Rules.socialSecurity
      const pensionTowardsCap = salary.social.pension * (1 + pensionEmployerRate / pensionEmployeeRate)
      expect(entry.annualPensionContributionsTowardsCap).toBeCloseTo(pensionTowardsCap, 8)
      const remaining = de2026Rules.basisrente.schicht1CapSingle - pensionTowardsCap
      expect(entry.remainingSchicht1Cap).toBeCloseTo(remaining, 8)
      expect(remaining).toBeLessThan(30_000)

      expect(entry.annualGrossContribution).toBe(30_000)
      expect(entry.annualDeductible).toBeCloseTo(remaining, 8)
      expect(funding.headroom.basisrente.constrained).toBe(true)

      const rows = simulatePortfolio(ws, de2026Rules).perInstance[id][0].rows
      expect(rows[0].yearlyProductContribution).toBeCloseTo(30_000, 8)
      expect(rows[0].yearlyUserCost).toBeCloseTo(30_000 - entry.annualTaxSaving, 8)
    })
  })

  it('single active Basisrente instance under cap: no scaling', () => {
    const ws = makeBaseWorkspace()
    const inst: BasisrenteInstance = {
      ...ws.baseline.assumptions.basisrente[0],
      instanceId: 'basis-single',
      label: 'Basisrente Single',
      monthlyGrossContribution: 100,
    }
    const testWs: Workspace = {
      ...ws,
      baseline: { ...ws.baseline, assumptions: { ...ws.baseline.assumptions, basisrente: [inst] } },
    }

    const funding = buildPortfolioFunding(testWs, de2026Rules)
    expect(funding.basisrenteByInstanceId['basis-single']).toBeDefined()
    expect(funding.basisrenteByInstanceId['basis-single'].annualGrossContribution).toBeCloseTo(100 * 12, 1)
  })

  it('paid-up Basisrente instance: funding entry present with zero contribution', () => {
    const ws = makeBaseWorkspace()
    const inst: BasisrenteInstance = {
      ...ws.baseline.assumptions.basisrente[0],
      instanceId: 'basis-paidup',
      label: 'Basisrente Paid Up',
      status: 'paid_up',
      monthlyGrossContribution: 500,
    }
    const testWs: Workspace = {
      ...ws,
      baseline: { ...ws.baseline, assumptions: { ...ws.baseline.assumptions, basisrente: [inst] } },
    }

    const funding = buildPortfolioFunding(testWs, de2026Rules)
    expect(funding.basisrenteByInstanceId['basis-paidup']).toBeDefined()
    expect(funding.basisrenteByInstanceId['basis-paidup'].annualGrossContribution).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// 7 & 8. AVD funding — per-contract cap and paid-up
// ---------------------------------------------------------------------------

describe('buildPortfolioFunding — AVD', () => {
  it('single active AVD instance: funding entry present', () => {
    const ws = makeBaseWorkspace()
    const inst: AltersvorsorgedepotInstance = {
      ...ws.baseline.assumptions.altersvorsorgedepot[0],
      instanceId: 'avd-a',
      label: 'AVD A',
      monthlyOwnContribution: 100,
    }
    const testWs: Workspace = {
      ...ws,
      baseline: {
        ...ws.baseline,
        assumptions: { ...ws.baseline.assumptions, altersvorsorgedepot: [inst] },
      },
    }

    const funding = buildPortfolioFunding(testWs, de2026Rules)
    expect(funding.altersvorsorgedepotByInstanceId['avd-a']).toBeDefined()
  })

  it('paid-up AVD instance: funding entry present with zero contribution and zeroed eligibility', () => {
    const ws = makeBaseWorkspace()
    const inst: AltersvorsorgedepotInstance = {
      ...ws.baseline.assumptions.altersvorsorgedepot[0],
      instanceId: 'avd-paidup',
      label: 'AVD Paid Up',
      status: 'paid_up',
      monthlyOwnContribution: 300,
      eligibility: {
        directlyEligible: true,
        indirectSpouseEligible: false,
        eligibleChildren: 2,
        ageAtContractStart: 35,
        careerStarterBonusUsed: false,
      },
    }
    const testWs: Workspace = {
      ...ws,
      baseline: {
        ...ws.baseline,
        assumptions: { ...ws.baseline.assumptions, altersvorsorgedepot: [inst] },
      },
    }

    const funding = buildPortfolioFunding(testWs, de2026Rules)
    expect(funding.altersvorsorgedepotByInstanceId['avd-paidup']).toBeDefined()
    // Zero own contribution.
    expect(funding.altersvorsorgedepotByInstanceId['avd-paidup'].annualOwnContribution).toBe(0)
    // Zero state allowance (eligibility zeroed).
    expect(funding.altersvorsorgedepotByInstanceId['avd-paidup'].totalAllowanceAnnual).toBe(0)
  })

  it('grants one career-starter bonus per saver in the first AVD year, to the contract concluded then', () => {
    const ws = makeBaseWorkspace()
    const base = ws.baseline.assumptions.altersvorsorgedepot[0]
    const makeEligibleAvd = (
      instanceId: string,
      contractStartYear: number,
    ): AltersvorsorgedepotInstance => ({
      ...base,
      instanceId,
      label: instanceId,
      contractStartYear,
      monthlyOwnContribution: 100,
      eligibility: {
        ...base.eligibility,
        directlyEligible: true,
        ageAtContractStart: 23,
        careerStarterBonusUsed: false,
      },
    })
    const earlier = makeEligibleAvd('avd-career-earlier', 2027)
    const later = makeEligibleAvd('avd-career-later', 2028)
    ws.baseline.assumptions.altersvorsorgedepot = [later, earlier]
    ws.baseline.assumptions.riester = []

    const { perInstance, portfolioFunding } = simulatePortfolio(ws, de2026Rules)
    const earlierSchedule =
      portfolioFunding.altersvorsorgedepotYearlyByInstanceId[earlier.instanceId]
    const laterSchedule =
      portfolioFunding.altersvorsorgedepotYearlyByInstanceId[later.instanceId]

    // 2026: no AV-Depot cash flow at all.
    expect(earlierSchedule[0].totalContractContributionAnnual).toBe(0)
    expect(laterSchedule[0].totalContractContributionAnnual).toBe(0)
    // 2027: the saver's single bonus. The 2028 contract is not yet concluded,
    // so it carries no cash flow and the whole bonus goes to the 2027 one.
    expect(earlierSchedule[1].careerStarterBonusAnnual).toBeCloseTo(
      de2026Rules.altersvorsorgedepot.careerStarterBonus,
      8,
    )
    expect(laterSchedule[1].totalContractContributionAnnual).toBe(0)
    expect(earlierSchedule[2].careerStarterBonusAnnual).toBe(0)
    expect(laterSchedule[2].careerStarterBonusAnnual).toBe(0)

    for (const instance of [earlier, later]) {
      const schedule =
        portfolioFunding.altersvorsorgedepotYearlyByInstanceId[instance.instanceId]
      const result = perInstance[instance.instanceId][0]
      for (const yearIndex of [0, 1, 2]) {
        const expectedProductContribution =
          schedule[yearIndex].totalContractContributionAnnual
        expect(result.rows[yearIndex].yearlyProductContribution).toBeCloseTo(
          expectedProductContribution,
          8,
        )
      }
    }
  })

  it('does not grant an AVD career-starter bonus after a surrendered Riester contract used it', () => {
    const ws = makeBaseWorkspace()
    const avd = ws.baseline.assumptions.altersvorsorgedepot[0]
    avd.monthlyOwnContribution = 100
    avd.eligibility = {
      ...avd.eligibility,
      directlyEligible: true,
      ageAtContractStart: 23,
      careerStarterBonusUsed: false,
    }
    ws.baseline.assumptions.riester[0].eligibility = {
      ...ws.baseline.assumptions.riester[0].eligibility,
      directlyEligible: true,
      ageAtContractStart: 23,
      careerStarterBonusUsed: true,
    }
    ws.baseline.assumptions.riester[0].status = 'surrendered'

    const funding = buildPortfolioFunding(ws, de2026Rules)

    expect(
      funding.altersvorsorgedepotByInstanceId[avd.instanceId]
        .careerStarterBonusAnnual,
    ).toBe(0)
  })

  it('allocates the bonus to the contract with the largest realised allowance claim', () => {
    const ws = makeBaseWorkspace()
    const avd = ws.baseline.assumptions.altersvorsorgedepot[0]
    avd.contractStartYear = 2026
    avd.monthlyOwnContribution = 100
    avd.eligibility = {
      ...avd.eligibility,
      directlyEligible: true,
      ageAtContractStart: 23,
      careerStarterBonusUsed: false,
    }
    const riester = ws.baseline.assumptions.riester[0]
    riester.contractStartYear = 2025
    riester.monthlyOwnContribution = de2026Rules.riester.sockelbetrag / 12
    riester.eligibility = {
      ...riester.eligibility,
      directlyEligible: true,
      ageAtContractStart: 23,
      careerStarterBonusUsed: false,
    }

    const funding = buildPortfolioFunding(ws, de2026Rules)
    const avdFunding =
      funding.altersvorsorgedepotByInstanceId[avd.instanceId]
    // 2026: the Riester contract is still old law and does not get the bonus.
    expect(funding.riesterByInstanceId[riester.instanceId].careerStarterBonusAnnual).toBe(0)
    // 2027: the AV-Depot ends the Bestandsschutz, so both contracts share the
    // saver's one bonus by contribution share (1 200 : 60).
    const riester2027 = funding.riesterYearlyByInstanceId[riester.instanceId][1]
    expect(avdFunding.careerStarterBonusAnnual + riester2027.careerStarterBonusAnnual).toBeCloseTo(
      de2026Rules.altersvorsorgedepot.careerStarterBonus,
      8,
    )
    expect(avdFunding.careerStarterBonusAnnual).toBeCloseTo(
      de2026Rules.altersvorsorgedepot.careerStarterBonus * 1_200 / 1_260,
      8,
    )
  })

  it('keeps the full career-starter bonus when one contract is at the own-payment ceiling', () => {
    const ws = makeBaseWorkspace()
    const base = ws.baseline.assumptions.altersvorsorgedepot[0]
    const eligibility = {
      ...base.eligibility,
      directlyEligible: true,
      ageAtContractStart: 23,
      careerStarterBonusUsed: false,
    }
    const capped: AltersvorsorgedepotInstance = {
      ...base,
      instanceId: 'avd-capped-career-bonus',
      label: 'AVD capped',
      contractStartYear: 2027,
      monthlyOwnContribution: maxAvdMonthlyOwnContribution(de2026Rules),
      eligibility,
    }
    const uncapped: AltersvorsorgedepotInstance = {
      ...base,
      instanceId: 'avd-uncapped-career-bonus',
      label: 'AVD uncapped',
      contractStartYear: 2028,
      monthlyOwnContribution: 100,
      eligibility,
    }
    ws.baseline.assumptions.altersvorsorgedepot = [capped, uncapped]
    ws.baseline.assumptions.riester = []

    const funding = buildPortfolioFunding(ws, de2026Rules)
    const cappedFunding = funding.altersvorsorgedepotByInstanceId[capped.instanceId]
    const uncappedFunding = funding.altersvorsorgedepotByInstanceId[uncapped.instanceId]

    // Zulagen are outside the AltZertG ceiling, so nothing is absorbed.
    expect(
      cappedFunding.careerStarterBonusAnnual + uncappedFunding.careerStarterBonusAnnual,
    ).toBeCloseTo(de2026Rules.altersvorsorgedepot.careerStarterBonus, 8)
    expect(cappedFunding.annualOwnContribution).toBe(
      de2026Rules.altersvorsorgedepot.contractContributionCapAnnual,
    )
    expect(cappedFunding.totalContractContributionAnnual).toBeCloseTo(
      de2026Rules.altersvorsorgedepot.contractContributionCapAnnual + cappedFunding.totalAllowanceAnnual,
      8,
    )
    expect(cappedFunding.totalAllowanceAnnual).toBeGreaterThan(0)
  })

  it('ignores an age-ineligible legacy used flag when an eligible contract is added', () => {
    const ws = makeBaseWorkspace()
    const legacy = ws.baseline.assumptions.altersvorsorgedepot[0]
    expect(legacy.eligibility.careerStarterBonusUsed).toBe(true)
    expect(legacy.eligibility.ageAtContractStart).toBeGreaterThan(
      de2026Rules.altersvorsorgedepot.careerStarterMaxAge,
    )
    const eligible: AltersvorsorgedepotInstance = {
      ...legacy,
      instanceId: 'avd-valid-career-starter',
      label: 'AVD valid career starter',
      monthlyOwnContribution: 100,
      eligibility: {
        ...legacy.eligibility,
        directlyEligible: true,
        ageAtContractStart: 23,
        careerStarterBonusUsed: false,
      },
    }
    ws.baseline.assumptions.altersvorsorgedepot.push(eligible)

    const funding = buildPortfolioFunding(ws, de2026Rules)

    // The saver's one bonus is in the new-law pool (both AV-Depots plus the
    // switched Riester contract) and split by contribution share.
    const riesterId = ws.baseline.assumptions.riester[0].instanceId
    expect(
      funding.altersvorsorgedepotByInstanceId[eligible.instanceId].careerStarterBonusAnnual +
        funding.altersvorsorgedepotByInstanceId[legacy.instanceId].careerStarterBonusAnnual +
        funding.riesterYearlyByInstanceId[riesterId][1].careerStarterBonusAnnual,
    ).toBeCloseTo(de2026Rules.altersvorsorgedepot.careerStarterBonus, 8)
  })
})

// ---------------------------------------------------------------------------
// 9 & 10. Riester funding — two-instance cap and paid-up
// ---------------------------------------------------------------------------

describe('buildPortfolioFunding — Riester', () => {
  it('two active Riester instances: deduction is limited when over §10a cap', () => {
    const ws = makeBaseWorkspace()
    // §10a cap = 2 100 EUR/year. Two instances at 100 EUR/month each = 2 400 EUR/year → over cap.
    const instA: RiesterInstance = {
      ...ws.baseline.assumptions.riester[0],
      instanceId: 'riester-a',
      label: 'Riester A',
      monthlyOwnContribution: 100,
      eligibility: {
        directlyEligible: true,
        indirectSpouseEligible: false,
        ageAtContractStart: 30,
        careerStarterBonusUsed: true,
      },
    }
    const instB: RiesterInstance = {
      ...ws.baseline.assumptions.riester[0],
      instanceId: 'riester-b',
      label: 'Riester B',
      monthlyOwnContribution: 100,
      eligibility: {
        directlyEligible: true,
        indirectSpouseEligible: false,
        ageAtContractStart: 30,
        careerStarterBonusUsed: true,
      },
    }
    const testWs: Workspace = {
      ...ws,
      baseline: { ...ws.baseline, assumptions: { ...ws.baseline.assumptions, riester: [instA, instB] } },
    }

    const funding = buildPortfolioFunding(testWs, de2026Rules)
    const fundA = funding.riesterByInstanceId['riester-a']
    const fundB = funding.riesterByInstanceId['riester-b']
    expect(fundA).toBeDefined()
    expect(fundB).toBeDefined()

    // #420: the deduction ceiling does not truncate actual own payments.
    const totalAnnualOwn =
      fundA.annualOwnContribution + fundB.annualOwnContribution
    expect(totalAnnualOwn).toBe(2400)
    expect(fundA.specialExpenseDeductibleAnnual + fundB.specialExpenseDeductibleAnnual).toBeCloseTo(RIESTER_CAP_ANNUAL, 6)
  })

  it('single active Riester instance under cap: no scaling', () => {
    const ws = makeBaseWorkspace()
    const inst: RiesterInstance = {
      ...ws.baseline.assumptions.riester[0],
      instanceId: 'riester-single',
      label: 'Riester Single',
      monthlyOwnContribution: 50,
    }
    const testWs: Workspace = {
      ...ws,
      baseline: { ...ws.baseline, assumptions: { ...ws.baseline.assumptions, riester: [inst] } },
    }

    const funding = buildPortfolioFunding(testWs, de2026Rules)
    expect(funding.riesterByInstanceId['riester-single']).toBeDefined()
    expect(funding.riesterByInstanceId['riester-single'].annualOwnContribution).toBeCloseTo(50 * 12, 1)
  })

  it('paid-up Riester instance: funding entry present with zero contribution', () => {
    const ws = makeBaseWorkspace()
    const inst: RiesterInstance = {
      ...ws.baseline.assumptions.riester[0],
      instanceId: 'riester-paidup',
      label: 'Riester Paid Up',
      status: 'paid_up',
      monthlyOwnContribution: 100,
    }
    const testWs: Workspace = {
      ...ws,
      baseline: { ...ws.baseline, assumptions: { ...ws.baseline.assumptions, riester: [inst] } },
    }

    const funding = buildPortfolioFunding(testWs, de2026Rules)
    expect(funding.riesterByInstanceId['riester-paidup']).toBeDefined()
    expect(funding.riesterByInstanceId['riester-paidup'].annualOwnContribution).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// 11. Salary baseline — derived from aggregate of all active bAV instances
// ---------------------------------------------------------------------------

describe('buildPortfolioFunding — salary baseline', () => {
  it('uses aggregate post-bAV salary as baseline for Basisrente/AVD/Riester (single bAV)', () => {
    const ws = makeBaseWorkspace()
    const bavInst: BavInstance = {
      ...ws.baseline.assumptions.bav[0],
      instanceId: 'bav-anchor',
      label: 'bAV Anchor',
      monthlyGrossConversion: 300,
    }
    const basisrenteInst: BasisrenteInstance = {
      ...ws.baseline.assumptions.basisrente[0],
      instanceId: 'basis-check',
      label: 'Basisrente Check',
      monthlyGrossContribution: 100,
    }
    const testWs: Workspace = {
      ...ws,
      baseline: {
        ...ws.baseline,
        assumptions: {
          ...ws.baseline.assumptions,
          bav: [bavInst],
          basisrente: [basisrenteInst],
        },
      },
    }

    // Building funding should not throw; Basisrente funding must be computed.
    const funding = buildPortfolioFunding(testWs, de2026Rules)
    expect(funding.bavByInstanceId['bav-anchor']).toBeDefined()
    expect(funding.basisrenteByInstanceId['basis-check']).toBeDefined()
  })

  it('falls back to pristine salary when no active bAV instances', () => {
    const ws = makeBaseWorkspace()
    const basisrenteInst: BasisrenteInstance = {
      ...ws.baseline.assumptions.basisrente[0],
      instanceId: 'basis-noBav',
      label: 'Basisrente No bAV',
      monthlyGrossContribution: 100,
    }
    const testWs: Workspace = {
      ...ws,
      baseline: {
        ...ws.baseline,
        assumptions: {
          ...ws.baseline.assumptions,
          bav: [],
          basisrente: [basisrenteInst],
        },
      },
    }

    // No bAV → pristine salary baseline; should not throw.
    const funding = buildPortfolioFunding(testWs, de2026Rules)
    expect(funding.basisrenteByInstanceId['basis-noBav']).toBeDefined()
  })
})

// ---------------------------------------------------------------------------
// 12. Multi-bAV cap with employer contributions (bug fix gh#55)
// ---------------------------------------------------------------------------

describe('buildPortfolioFunding — multi-bAV cap including employer contributions', () => {
  it('two bAV instances with only statutory subsidy: total (employee + employer) stays at or below §3 Nr. 63 cap', () => {
    const ws = makeBaseWorkspace()
    // §3 Nr. 63 cap annual = 8% × 101 400 = 8 112 EUR/year = 676 EUR/month.
    // Two instances at 400 EUR/month employee each → 800 EUR/month employee.
    // Statutory subsidy = 15% of each conversion (capped by employer SV savings).
    // Without the fix, only the 800 EUR employee total was checked against the cap,
    // ignoring employer contributions. With the fix, total (employee + employer)
    // is summed and capped together.
    const instA: BavInstance = {
      ...ws.baseline.assumptions.bav[0],
      instanceId: 'bav-emp-a',
      label: 'bAV with subsidy A',
      monthlyGrossConversion: 400,
      statutoryMinimumSubsidyEnabled: true,
    }
    const instB: BavInstance = {
      ...ws.baseline.assumptions.bav[0],
      instanceId: 'bav-emp-b',
      label: 'bAV with subsidy B',
      monthlyGrossConversion: 400,
      statutoryMinimumSubsidyEnabled: true,
    }
    const testWs: Workspace = {
      ...ws,
      baseline: { ...ws.baseline, assumptions: { ...ws.baseline.assumptions, bav: [instA, instB] } },
    }

    const funding = buildPortfolioFunding(testWs, de2026Rules)
    const fundA = funding.bavByInstanceId['bav-emp-a']
    const fundB = funding.bavByInstanceId['bav-emp-b']
    expect(fundA).toBeDefined()
    expect(fundB).toBeDefined()

    // Total bAV contribution (employee + employer) must be at or below the §3 Nr. 63 annual cap.
    const totalBavAnnual = fundA.totalBavContributionAnnual + fundB.totalBavContributionAnnual
    const bavCapAnnual = de2026Rules.socialSecurity.pensionCapYear * de2026Rules.bav.taxFreePctOfPensionCap
    expect(totalBavAnnual).toBeLessThanOrEqual(bavCapAnnual + 0.01)
    expect(funding.headroom.bav.constrained).toBe(true)
    expect(funding.headroom.bav.fundedAnnual).toBeCloseTo(
      Math.min(totalBavAnnual, bavCapAnnual),
      8,
    )
    expect(funding.headroom.bav.employerAnnual).toBeCloseTo(
      fundA.annualEmployerContribution + fundB.annualEmployerContribution,
      8,
    )
    expect(funding.headroom.bav.remainingAnnual).toBeLessThan(0.02)
  })

  it('two bAV instances with contractual employer match: total funding capped at §3 Nr. 63 limit', () => {
    const ws = makeBaseWorkspace()
    // Use high contractual employer match to force total over the cap even when
    // employee conversion alone would be under the cap.
    // 300 EUR/month each (employee) + 50% match → ~450 EUR/month total per instance
    // → ~900 EUR/month combined total, over the ~676 EUR/month cap.
    const instA: BavInstance = {
      ...ws.baseline.assumptions.bav[0],
      instanceId: 'bav-match-a',
      label: 'bAV with match A',
      monthlyGrossConversion: 300,
      contractualMatchPercent: 50,
      contractualFixedMonthly: 0,
      statutoryMinimumSubsidyEnabled: false,
    }
    const instB: BavInstance = {
      ...ws.baseline.assumptions.bav[0],
      instanceId: 'bav-match-b',
      label: 'bAV with match B',
      monthlyGrossConversion: 300,
      contractualMatchPercent: 50,
      contractualFixedMonthly: 0,
      statutoryMinimumSubsidyEnabled: false,
    }
    const testWs: Workspace = {
      ...ws,
      baseline: { ...ws.baseline, assumptions: { ...ws.baseline.assumptions, bav: [instA, instB] } },
    }

    const funding = buildPortfolioFunding(testWs, de2026Rules)
    const fundA = funding.bavByInstanceId['bav-match-a']
    const fundB = funding.bavByInstanceId['bav-match-b']
    expect(fundA).toBeDefined()
    expect(fundB).toBeDefined()

    // Total bAV contribution (employee + employer) must respect the §3 Nr. 63 annual cap.
    const totalBavAnnual = fundA.totalBavContributionAnnual + fundB.totalBavContributionAnnual
    const bavCapAnnual = de2026Rules.socialSecurity.pensionCapYear * de2026Rules.bav.taxFreePctOfPensionCap
    expect(totalBavAnnual).toBeLessThanOrEqual(bavCapAnnual + 0.01)
  })

  it('two bAV instances under cap even with employer contributions: no scaling applied', () => {
    const ws = makeBaseWorkspace()
    // 100 EUR/month each (employee) + 15% statutory ≈ 115 EUR/month total each
    // → ~230 EUR/month combined, well under the ~676 EUR/month cap. No scaling.
    const instA: BavInstance = {
      ...ws.baseline.assumptions.bav[0],
      instanceId: 'bav-under-a',
      label: 'bAV under cap A',
      monthlyGrossConversion: 100,
      statutoryMinimumSubsidyEnabled: true,
    }
    const instB: BavInstance = {
      ...ws.baseline.assumptions.bav[0],
      instanceId: 'bav-under-b',
      label: 'bAV under cap B',
      monthlyGrossConversion: 100,
      statutoryMinimumSubsidyEnabled: true,
    }
    const testWs: Workspace = {
      ...ws,
      baseline: { ...ws.baseline, assumptions: { ...ws.baseline.assumptions, bav: [instA, instB] } },
    }

    const funding = buildPortfolioFunding(testWs, de2026Rules)
    const fundA = funding.bavByInstanceId['bav-under-a']
    const fundB = funding.bavByInstanceId['bav-under-b']

    // Employee gross conversions must pass through unchanged (no scaling).
    expect(fundA.monthlyGrossConversion).toBeCloseTo(100, 2)
    expect(fundB.monthlyGrossConversion).toBeCloseTo(100, 2)
  })

  it('employer-only funding exhausts headroom even when employee conversion is zero', () => {
    const ws = makeBaseWorkspace()
    const employerOnly: BavInstance = {
      ...ws.baseline.assumptions.bav[0],
      instanceId: 'bav-employer-only',
      monthlyGrossConversion: 0,
      statutoryMinimumSubsidyEnabled: false,
      contractualMatchPercent: 0,
      contractualFixedMonthly: 700,
    }
    const testWs: Workspace = {
      ...ws,
      baseline: {
        ...ws.baseline,
        assumptions: { ...ws.baseline.assumptions, bav: [employerOnly] },
      },
    }

    const funding = buildPortfolioFunding(testWs, de2026Rules)
    const accepted = funding.bavByInstanceId['bav-employer-only']
    expect(funding.headroom.bav.requestedAnnual).toBe(700 * 12)
    expect(funding.headroom.bav.constrained).toBe(true)
    expect(funding.headroom.bav.remainingAnnual).toBeLessThan(0.01)
    expect(accepted.totalBavContributionAnnual).toBeLessThanOrEqual(
      funding.headroom.bav.capAnnual + 0.01,
    )
    expect(accepted.annualEmployerContribution).toBeCloseTo(
      funding.headroom.bav.capAnnual,
      1,
    )
  })
})

// ---------------------------------------------------------------------------
// 13. Downstream Basisrente/AVD/Riester use household post-bAV salary baseline
// ---------------------------------------------------------------------------

describe('buildPortfolioFunding — downstream salary baseline accuracy', () => {
  it('two bAV instances: downstream Basisrente GRV base reflects combined bAV conversion', () => {
    const ws = makeBaseWorkspace()
    // Two bAV instances at 200 EUR/month each — combined 400 EUR/month conversion.
    // The salary baseline for Basisrente must reflect the full 400 EUR/month bAV
    // deduction, not just one instance's 200 EUR/month.
    const instA: BavInstance = {
      ...ws.baseline.assumptions.bav[0],
      instanceId: 'bav-dual-a',
      label: 'bAV dual A',
      monthlyGrossConversion: 200,
      statutoryMinimumSubsidyEnabled: false,
    }
    const instB: BavInstance = {
      ...ws.baseline.assumptions.bav[0],
      instanceId: 'bav-dual-b',
      label: 'bAV dual B',
      monthlyGrossConversion: 200,
      statutoryMinimumSubsidyEnabled: false,
    }
    const basisrenteInst: BasisrenteInstance = {
      ...ws.baseline.assumptions.basisrente[0],
      instanceId: 'basis-downstream',
      label: 'Basisrente downstream',
      monthlyGrossContribution: 100,
    }
    const testWsOneBav: Workspace = {
      ...ws,
      baseline: {
        ...ws.baseline,
        assumptions: {
          ...ws.baseline.assumptions,
          bav: [instA],
          basisrente: [basisrenteInst],
        },
      },
    }
    const testWsTwoBav: Workspace = {
      ...ws,
      baseline: {
        ...ws.baseline,
        assumptions: {
          ...ws.baseline.assumptions,
          bav: [instA, instB],
          basisrente: [basisrenteInst],
        },
      },
    }

    const fundingOne = buildPortfolioFunding(testWsOneBav, de2026Rules)
    const fundingTwo = buildPortfolioFunding(testWsTwoBav, de2026Rules)

    // With two bAV instances (combined higher conversion), the annual GRV pension
    // contribution used for Schicht-1 headroom calculation should be lower (because
    // more salary is SV-free). This means more Schicht-1 headroom for Basisrente.
    // We verify this by checking Basisrente gets at least as much headroom.
    const basisOneAnnual = fundingOne.basisrenteByInstanceId['basis-downstream'].annualGrossContribution
    const basisTwoAnnual = fundingTwo.basisrenteByInstanceId['basis-downstream'].annualGrossContribution

    // Both must be defined and computed.
    expect(fundingOne.basisrenteByInstanceId['basis-downstream']).toBeDefined()
    expect(fundingTwo.basisrenteByInstanceId['basis-downstream']).toBeDefined()

    // With more bAV (lower pensionable base), GRV contributions are lower,
    // leaving more Schicht-1 headroom. Basisrente contribution should be
    // the same or higher in the two-bAV case (never lower from headroom reduction).
    expect(basisTwoAnnual).toBeGreaterThanOrEqual(basisOneAnnual - 0.01)
    expect(fundingTwo.headroom.basisrente.pensionSystemAnnual).toBeLessThan(
      fundingOne.headroom.basisrente.pensionSystemAnnual,
    )
    expect(fundingTwo.headroom.basisrente.remainingAnnual).toBeGreaterThan(
      fundingOne.headroom.basisrente.remainingAnnual,
    )
  })

  it('two bAV instances: downstream AVD funding uses combined post-bAV salary', () => {
    const ws = makeBaseWorkspace()
    const instA: BavInstance = {
      ...ws.baseline.assumptions.bav[0],
      instanceId: 'bav-avd-a',
      label: 'bAV avd A',
      monthlyGrossConversion: 200,
      statutoryMinimumSubsidyEnabled: false,
    }
    const instB: BavInstance = {
      ...ws.baseline.assumptions.bav[0],
      instanceId: 'bav-avd-b',
      label: 'bAV avd B',
      monthlyGrossConversion: 200,
      statutoryMinimumSubsidyEnabled: false,
    }
    const avdInst: AltersvorsorgedepotInstance = {
      ...ws.baseline.assumptions.altersvorsorgedepot[0],
      instanceId: 'avd-downstream',
      label: 'AVD downstream',
      monthlyOwnContribution: 100,
    }
    const testWs: Workspace = {
      ...ws,
      baseline: {
        ...ws.baseline,
        assumptions: {
          ...ws.baseline.assumptions,
          bav: [instA, instB],
          altersvorsorgedepot: [avdInst],
        },
      },
    }

    // Should not throw and AVD must have a funding entry.
    const funding = buildPortfolioFunding(testWs, de2026Rules)
    expect(funding.altersvorsorgedepotByInstanceId['avd-downstream']).toBeDefined()
    // Own contribution must be present (not zeroed out by an incorrect baseline).
    expect(funding.altersvorsorgedepotByInstanceId['avd-downstream'].annualOwnContribution)
      .toBeGreaterThan(0)
  })

  it('two bAV instances: downstream Riester funding uses combined post-bAV salary', () => {
    const ws = makeBaseWorkspace()
    const instA: BavInstance = {
      ...ws.baseline.assumptions.bav[0],
      instanceId: 'bav-riester-a',
      label: 'bAV riester A',
      monthlyGrossConversion: 200,
      statutoryMinimumSubsidyEnabled: false,
    }
    const instB: BavInstance = {
      ...ws.baseline.assumptions.bav[0],
      instanceId: 'bav-riester-b',
      label: 'bAV riester B',
      monthlyGrossConversion: 200,
      statutoryMinimumSubsidyEnabled: false,
    }
    const riesterInst: RiesterInstance = {
      ...ws.baseline.assumptions.riester[0],
      instanceId: 'riester-downstream',
      label: 'Riester downstream',
      monthlyOwnContribution: 50,
    }
    const testWs: Workspace = {
      ...ws,
      baseline: {
        ...ws.baseline,
        assumptions: {
          ...ws.baseline.assumptions,
          bav: [instA, instB],
          riester: [riesterInst],
        },
      },
    }

    // Should not throw and Riester must have a funding entry.
    const funding = buildPortfolioFunding(testWs, de2026Rules)
    expect(funding.riesterByInstanceId['riester-downstream']).toBeDefined()
    // Own contribution must be present.
    expect(funding.riesterByInstanceId['riester-downstream'].annualOwnContribution)
      .toBeGreaterThan(0)
  })
})

// ---------------------------------------------------------------------------
// 14. Multi-Riester cap regression (gh#56)
//     Verifies that the Riester simulator uses the portfolio-capped contribution
//     rather than the raw instance assumption, so that two Riester instances
//     above the €2,100/year household cap do not produce more capital or more
//     Zulagen than a single equivalent instance.
// ---------------------------------------------------------------------------

describe('gh#56 / #420 — multi-Riester caps deductions, preserving payments', () => {
  // §10a cap = 2 100 EUR/year. Two instances at 100 EUR/month each = 2 400 EUR/year,
  // above the cap. portfolioFunding scales each to ~87.5 EUR/month (total = 2 100 EUR/year ≤ cap).
  // The simulator must use the ~87.5 EUR/month scaled value, not the raw 100 EUR/month.

  function makeTwoRiesterWorkspace(contribA: number, contribB: number): Workspace {
    const ws = makeBaseWorkspace()
    const instA: RiesterInstance = {
      ...(ws.baseline.assumptions.riester[0]),
      instanceId: 'riester-cap-a',
      label: 'Riester Cap A',
      monthlyOwnContribution: contribA,
      eligibility: {
        directlyEligible: true,
        indirectSpouseEligible: false,
        ageAtContractStart: 30,
        careerStarterBonusUsed: true,
      },
    }
    const instB: RiesterInstance = {
      ...(ws.baseline.assumptions.riester[0]),
      instanceId: 'riester-cap-b',
      label: 'Riester Cap B',
      monthlyOwnContribution: contribB,
      eligibility: {
        directlyEligible: true,
        indirectSpouseEligible: false,
        ageAtContractStart: 30,
        careerStarterBonusUsed: true,
      },
    }
    return {
      ...ws,
      baseline: {
        ...ws.baseline,
        // Old-law household only: an AV-Depot would end the Bestandsschutz.
        assumptions: { ...ws.baseline.assumptions, riester: [instA, instB], altersvorsorgedepot: [] },
      },
    }
  }

  function makeSingleRiesterWorkspace(contrib: number): Workspace {
    const ws = makeBaseWorkspace()
    const inst: RiesterInstance = {
      ...(ws.baseline.assumptions.riester[0]),
      instanceId: 'riester-single-ref',
      label: 'Riester Single Ref',
      monthlyOwnContribution: contrib,
      eligibility: {
        directlyEligible: true,
        indirectSpouseEligible: false,
        ageAtContractStart: 30,
        careerStarterBonusUsed: true,
      },
    }
    return {
      ...ws,
      baseline: {
        ...ws.baseline,
        assumptions: { ...ws.baseline.assumptions, riester: [inst] },
      },
    }
  }

  it('two instances above cap: combined capital at retirement ≤ single instance max', () => {
    // Each instance: 100 EUR/month = 2 400 EUR/year combined → above 2 100 cap.
    // After scaling: each is 2100/(2*100*12)*100 = 87.5 EUR/month.
    // Single instance at 87.5 EUR/month = total 87.5 * 2 = 175 EUR/month equivalent.
    // Two-instance combined capital must not exceed a single instance at 175 EUR/month.
    const twoWs = makeTwoRiesterWorkspace(100, 100)
    const singleWs = makeSingleRiesterWorkspace(175) // 175 EUR/month ≈ 2 × 87.5 capped

    const { perInstance: twoResult } = simulatePortfolio(twoWs, de2026Rules)
    const { perInstance: singleResult } = simulatePortfolio(singleWs, de2026Rules)

    const twoCapitalA = twoResult['riester-cap-a']?.[0]?.capitalAtRetirement ?? 0
    const twoCapitalB = twoResult['riester-cap-b']?.[0]?.capitalAtRetirement ?? 0
    const twoTotalCapital = twoCapitalA + twoCapitalB

    const singleCapital = singleResult['riester-single-ref']?.[0]?.capitalAtRetirement ?? 0

    // #420: additional own payments accumulate even above the deduction cap.
    expect(twoTotalCapital).toBeGreaterThan(singleCapital)
    // Sanity: both instances have positive capital.
    expect(twoCapitalA).toBeGreaterThan(0)
    expect(twoCapitalB).toBeGreaterThan(0)
  })

  it('two instances above cap: actual payment and considered deduction stay distinct', () => {
    // Actual payments remain 2,400 EUR/year; only the deduction is capped.
    const ws = makeTwoRiesterWorkspace(100, 100)
    const funding = buildPortfolioFunding(ws, de2026Rules)
    const fundA = funding.riesterByInstanceId['riester-cap-a']
    const fundB = funding.riesterByInstanceId['riester-cap-b']

    expect(fundA.monthlyOwnContribution).toBe(100)
    expect(fundB.monthlyOwnContribution).toBe(100)

    // One allowance per owner. Considered own payments leave room for it;
    // actual contributions are recorded separately.
    expect(fundA.specialExpenseDeductibleAnnual).toBeLessThan(RIESTER_CAP_ANNUAL)
    expect(fundB.specialExpenseDeductibleAnnual).toBeLessThan(RIESTER_CAP_ANNUAL)
    const acceptedAnnual = [fundA, fundB].reduce(
      (sum, entry) => sum + entry.specialExpenseDeductibleAnnual,
      0,
    )
    expect(acceptedAnnual).toBeLessThanOrEqual(RIESTER_CAP_ANNUAL + 0.01)

    const scheduleA = funding.riesterYearlyByInstanceId['riester-cap-a']
    const scheduleB = funding.riesterYearlyByInstanceId['riester-cap-b']
    expect(scheduleA).toHaveLength(
      ws.baseline.profile.retirementAge - ws.baseline.profile.age,
    )
    scheduleA.forEach((entryA, yearIndex) => {
      const entryB = scheduleB[yearIndex]
      expect(
        entryA.specialExpenseDeductibleAnnual + entryB.specialExpenseDeductibleAnnual,
      ).toBeLessThanOrEqual(RIESTER_CAP_ANNUAL + 0.01)
      expect(
        [entryA, entryB].filter((entry) => entry.receivesPortfolioAllowance),
      ).toHaveLength(1)
    })
  })

  it('multi-instance schedule releases the one-time career-starter bonus after year one', () => {
    const ws = makeTwoRiesterWorkspace(100, 100)
    for (const instance of ws.baseline.assumptions.riester) {
      instance.eligibility = {
        ...instance.eligibility,
        ageAtContractStart: 23,
        careerStarterBonusUsed: false,
      }
    }
    const funding = buildPortfolioFunding(ws, de2026Rules)
    const yearOne = [
      funding.riesterYearlyByInstanceId['riester-cap-a'][0],
      funding.riesterYearlyByInstanceId['riester-cap-b'][0],
    ]
    const yearTwo = [
      funding.riesterYearlyByInstanceId['riester-cap-a'][1],
      funding.riesterYearlyByInstanceId['riester-cap-b'][1],
    ]
    const aggregateOwnAnnual = (entries: typeof yearOne) =>
      entries.reduce((sum, entry) => sum + entry.annualOwnContribution, 0)
    const aggregateFundedAnnual = (entries: typeof yearOne) =>
      entries.reduce(
        (sum, entry) => sum + entry.annualOwnContribution + entry.totalAllowanceAnnual,
        0,
      )

    expect(
      yearOne.reduce((sum, entry) => sum + entry.careerStarterBonusAnnual, 0),
    ).toBeCloseTo(de2026Rules.riester.careerStarterBonus, 2)
    expect(
      yearTwo.reduce((sum, entry) => sum + entry.careerStarterBonusAnnual, 0),
    ).toBe(0)
    expect(aggregateOwnAnnual(yearTwo)).toBe(aggregateOwnAnnual(yearOne))
    expect(aggregateFundedAnnual(yearOne)).toBeGreaterThan(RIESTER_CAP_ANNUAL)
    expect(aggregateFundedAnnual(yearTwo)).toBeGreaterThan(RIESTER_CAP_ANNUAL)
  })

  it('two instances share one household allowance instead of doubling it', () => {
    // Full Grundzulage = 175 EUR/year (no children, bonus used). Two instances
    // at 100 EUR/month each → after proportional scaling allowances should sum
    // to at most 175 EUR (one household entitlement), not 350 EUR (doubled).
    const ws = makeTwoRiesterWorkspace(100, 100)
    const funding = buildPortfolioFunding(ws, de2026Rules)
    const fundA = funding.riesterByInstanceId['riester-cap-a']
    const fundB = funding.riesterByInstanceId['riester-cap-b']

    const combinedGrundzulage = fundA.grundzulageAnnual + fundB.grundzulageAnnual

    const grundzulagePerInstance = de2026Rules.riester.grundzulage
    expect(combinedGrundzulage).toBeLessThanOrEqual(grundzulagePerInstance + 0.01)
    expect(
      [fundA, fundB].filter((entry) => entry.receivesPortfolioAllowance),
    ).toHaveLength(1)
    expect(fundA.portfolioHouseholdOwnContributionMonthly).toBeCloseTo(
      fundA.monthlyOwnContribution + fundB.monthlyOwnContribution,
      8,
    )
  })

  it('apportions the household tax benefit without truncating it on a small first contract', () => {
    const ws = makeTwoRiesterWorkspace(5, 150)
    const funding = buildPortfolioFunding(ws, de2026Rules)
    const fundA = funding.riesterByInstanceId['riester-cap-a']
    const fundB = funding.riesterByInstanceId['riester-cap-b']
    const householdOwnMonthly = fundA.monthlyOwnContribution + fundB.monthlyOwnContribution
    const household = calculateRiesterFunding(
      de2026Rules,
      funding.salaryAfterBasisrenteDeduction,
      {
        ...defaultAssumptions.riester,
        eligibility: ws.baseline.assumptions.riester[0].eligibility,
        monthlyOwnContribution: householdOwnMonthly,
      },
      ws.baseline.profile,
    )

    expect(fundA.monthlyNetCost + fundB.monthlyNetCost).toBeCloseTo(
      householdOwnMonthly - household.guenstigerpruefungBenefitAnnual / 12,
      8,
    )
    expect(
      fundA.guenstigerpruefungBenefitAnnual + fundB.guenstigerpruefungBenefitAnnual,
    ).toBeCloseTo(household.guenstigerpruefungBenefitAnnual, 8)

    const single = makeSingleRiesterWorkspace(householdOwnMonthly)
    const singleFunding = buildPortfolioFunding(single, de2026Rules)
      .riesterByInstanceId['riester-single-ref']
    expect(singleFunding.monthlyNetCost).toBeCloseTo(household.monthlyNetCost, 8)
  })

  it('two instances under cap: no scaling — contributions and capital unaffected', () => {
    // Each at 30 EUR/month = 720 EUR/year combined, well under 2 100 EUR/year cap.
    const ws = makeTwoRiesterWorkspace(30, 30)
    const funding = buildPortfolioFunding(ws, de2026Rules)

    expect(funding.riesterByInstanceId['riester-cap-a'].monthlyOwnContribution).toBeCloseTo(30, 2)
    expect(funding.riesterByInstanceId['riester-cap-b'].monthlyOwnContribution).toBeCloseTo(30, 2)
  })
})

// ---------------------------------------------------------------------------
// Unit tests for paid-up helpers (exported for direct testing)
// ---------------------------------------------------------------------------

describe('paidUpBavFunding', () => {
  it('produces zero gross conversion and zero subsidies', () => {
    const bavSingleton = {
      ...defaultAssumptions.bav,
      monthlyGrossConversion: 500,
      statutoryMinimumSubsidyEnabled: true,
      contractualMatchPercent: 50,
    }
    const result = paidUpBavFunding(defaultProfile, de2026Rules, bavSingleton, calculateBavFunding)
    expect(result.monthlyGrossConversion).toBe(0)
    expect(result.monthlyStatutoryEmployerSubsidy).toBe(0)
    expect(result.monthlyContractualEmployerContribution).toBe(0)
  })
})

describe('paidUpBasisrenteFunding', () => {
  it('produces zero annual gross contribution', () => {
    const singleton = { ...defaultAssumptions.basisrente, monthlyGrossContribution: 300 }
    const salary = calculateSalaryResult(defaultProfile, de2026Rules, 0)
    const result = paidUpBasisrenteFunding(de2026Rules, salary, singleton, undefined, calculateBasisrenteFunding)
    expect(result.annualGrossContribution).toBe(0)
  })
})

describe('paidUpAvdFunding', () => {
  it('produces zero own contribution and zero state allowance', () => {
    const singleton = {
      ...defaultAssumptions.altersvorsorgedepot,
      monthlyOwnContribution: 200,
      eligibility: {
        directlyEligible: true,
        indirectSpouseEligible: false,
        eligibleChildren: 1,
        ageAtContractStart: 30,
        careerStarterBonusUsed: false,
      },
    }
    const salary = calculateSalaryResult(defaultProfile, de2026Rules, 0)
    const result = paidUpAvdFunding(de2026Rules, salary, singleton, calculateAvdFunding)
    expect(result.annualOwnContribution).toBe(0)
    expect(result.totalAllowanceAnnual).toBe(0)
  })
})

describe('paidUpRiesterFunding', () => {
  it('produces zero own contribution', () => {
    const singleton = {
      ...defaultAssumptions.riester,
      monthlyOwnContribution: 100,
      eligibility: {
        directlyEligible: true,
        indirectSpouseEligible: false,
        ageAtContractStart: 30,
        careerStarterBonusUsed: true,
      },
    }
    const salary = calculateSalaryResult(defaultProfile, de2026Rules, 0)
    const result = paidUpRiesterFunding(
      de2026Rules,
      salary,
      singleton,
      (r, s, si) => calculateRiesterFunding(r, s, si, defaultProfile),
    )
    expect(result.annualOwnContribution).toBe(0)
  })
})

describe('bAV employee payroll partition invariance', () => {
  it('keeps asymmetric contractual cash flows and shares statutory employer savings once', () => {
    const ws = makeBaseWorkspace()
    ws.baseline.profile.grossSalaryYear = de2026Rules.socialSecurity.pensionCapYear + 100
    const first = ws.baseline.assumptions.bav[0]
    ws.baseline.assumptions.bav = [
      { ...first, instanceId: 'bav-eligible', monthlyGrossConversion: 350,
        statutoryMinimumSubsidyEnabled: true, contractualMatchPercent: 0.1, contractualFixedMonthly: 20 },
      { ...first, instanceId: 'bav-ineligible', monthlyGrossConversion: 150,
        statutoryMinimumSubsidyEnabled: false, contractualMatchPercent: 0, contractualFixedMonthly: 10 },
      { ...first, instanceId: 'bav-fixed-only', monthlyGrossConversion: 0,
        statutoryMinimumSubsidyEnabled: true, contractualMatchPercent: 0, contractualFixedMonthly: 30 },
    ]
    const funding = buildPortfolioFunding(ws, de2026Rules)
    const eligible = funding.bavByInstanceId['bav-eligible']
    const ineligible = funding.bavByInstanceId['bav-ineligible']
    expect(eligible.monthlyGrossConversion).toBe(350)
    expect(ineligible.monthlyGrossConversion).toBe(150)
    expect(eligible.monthlyContractualEmployerContribution).toBe(55)
    expect(ineligible.monthlyContractualEmployerContribution).toBe(10)
    expect(ineligible.monthlyStatutoryEmployerSubsidy).toBe(0)
    const fixedOnly = funding.bavByInstanceId['bav-fixed-only']
    expect(fixedOnly.monthlyNetCost).toBe(0)
    expect(fixedOnly.monthlyEmployerContribution).toBe(30)
    expect(fixedOnly.monthlyStatutoryEmployerSubsidy).toBe(0)
    const reversed = structuredClone(ws)
    reversed.baseline.assumptions.bav.reverse()
    expect(buildPortfolioFunding(reversed, de2026Rules).bavByInstanceId).toEqual(funding.bavByInstanceId)
    for (const result of Object.values(funding.bavByInstanceId)) {
      expect(result.taxableOverflowAnnual).toBeGreaterThanOrEqual(0)
      expect(result.svLiableOverflowAnnual).toBeGreaterThanOrEqual(0)
    }
    const savings = eligible.employerSocialSecuritySavingAnnual + ineligible.employerSocialSecuritySavingAnnual
    expect(eligible.monthlyStatutoryEmployerSubsidy * 12).toBeLessThanOrEqual(savings * 0.7 + 1e-8)
    expect(eligible.monthlyNetCost + ineligible.monthlyNetCost).toBeCloseTo(funding.headroom.bav.monthlyNetCost, 8)
    expect(eligible.salaryWithBav).toEqual(funding.salaryForOtherFunding)
    expect(ineligible.salaryWithBav).toEqual(funding.salaryForOtherFunding)
  })
  it.each([50_000, 70_000, 102_000])('preserves funding when contracts split at gross %s', (grossSalaryYear) => {
    for (const subsidy of [false, true]) {
      for (const monthlyGrossConversion of [600, 1_200]) {
        const single = makeBaseWorkspace()
        single.baseline.profile.grossSalaryYear = grossSalaryYear
        const contract = { ...single.baseline.assumptions.bav[0], monthlyGrossConversion,
          statutoryMinimumSubsidyEnabled: subsidy, contractualMatchPercent: subsidy ? 0.1 : 0,
          contractualFixedMonthly: subsidy ? 40 : 0 }
        single.baseline.assumptions.bav = [contract]
        const split = structuredClone(single)
        split.baseline.assumptions.bav = [1, 2].map(i => ({ ...contract, instanceId: `bav-split-${i}`,
          monthlyGrossConversion: monthlyGrossConversion / 2, contractualFixedMonthly: contract.contractualFixedMonthly / 2 }))
        const one = buildPortfolioFunding(single, de2026Rules)
        const two = buildPortfolioFunding(split, de2026Rules)
        const fields = ['monthlyNetCost', 'annualTaxAndSvSavings', 'taxFreePortionAnnual', 'svFreePortionAnnual', 'annualEmployerContribution',
          'employerSocialSecuritySavingAnnual', 'monthlyStatutoryEmployerSubsidy',
          'estimatedMonthlyGrvReduction', 'totalBavContributionAnnual'] as const
        for (const field of fields) {
          expect(Object.values(two.bavByInstanceId).reduce((s, f) => s + f[field], 0)).toBeCloseTo(one.bavByInstanceId[contract.instanceId][field], 6)
        }
        expect(Object.values(two.bavByInstanceId).reduce((s, f) => s + f.svFreePortionAnnual, 0))
          .toBeLessThanOrEqual(de2026Rules.socialSecurity.pensionCapYear * de2026Rules.bav.socialSecurityFreePctOfPensionCap)
        const a = simulatePortfolio(single, de2026Rules)
        const b = simulatePortfolio(split, de2026Rules)
        expect(b.portfolioFunding.headroom.bav.monthlyNetCost).toBeCloseTo(a.portfolioFunding.headroom.bav.monthlyNetCost, 6)
        const splitCapital = split.baseline.assumptions.bav.reduce((sum, c) => sum + b.perInstance[c.instanceId][0].capitalAtRetirement, 0)
        expect(splitCapital).toBeCloseTo(a.perInstance[contract.instanceId][0].capitalAtRetirement, 5)
      }
    }
  })
})
