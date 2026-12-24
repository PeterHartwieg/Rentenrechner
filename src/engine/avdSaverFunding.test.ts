/**
 * Regression tests for issue #485 (Wave 2b): AV-Depot per-saver subsidy,
 * single regime switch, own-payment ceiling and no accrual before 2027.
 *
 * Paired-test guardrail: the compare-mode singleton must stay equal to the
 * single-contract helper; the combine cases cover 2×/3× AV-Depot and
 * Riester + AV-Depot.
 */

import { describe, expect, it } from 'vitest'
import { defaultAssumptions, defaultProfile } from '../data/defaultScenario'
import { de2026Rules as rules } from '../rules/de2026'
import { migrateV1ToV2 } from '../storage'
import type { AltersvorsorgedepotInstance, RiesterInstance } from '../domain/instances'
import type { Workspace } from '../domain/workspace'
import {
  avdFirstContributionYearIndex,
  calculateAvdFunding,
  computeBasicAllowance,
} from './altersvorsorgedepot'
import { calculateAvdSaverFunding } from './avdSaverFunding'
import { buildPortfolioFunding } from './portfolioFunding'
import { evaluateRiesterTopUp, riesterTopUpHeadroomAnnual } from './portfolioRiesterTopUp'
import { calculateRiesterFunding } from './riester'
import { riesterHouseholdInputIssues } from './riesterHousehold'
import { de2027Rules } from '../rules/de2027'
import { calculateSalaryResult } from './salary'
import { calculateAllowanceExcessBenefit, calculateSalaryPhaseTaxDelta } from './salaryPhaseFunding'
import { simulateRetirementComparison } from './simulate'

const avdRules = rules.altersvorsorgedepot
/** Projection index of 2027, the first AV-Depot year, under the 2026 rules. */
const Y2027 = avdFirstContributionYearIndex(rules)

const childless = { ...defaultProfile, age: 30, retirementAge: 67, childBirthYears: [] as number[] }

function makeWorkspace(profile = childless): Workspace {
  const ws = migrateV1ToV2(
    profile as unknown as Record<string, unknown>,
    {
      ...defaultAssumptions,
      bav: { ...defaultAssumptions.bav, monthlyGrossConversion: 0 },
      basisrente: { ...defaultAssumptions.basisrente, monthlyGrossContribution: 0 },
      altersvorsorgedepot: { ...defaultAssumptions.altersvorsorgedepot, monthlyOwnContribution: 150 },
      riester: { ...defaultAssumptions.riester, monthlyOwnContribution: 50 },
    } as unknown as Record<string, unknown>,
  )
  ws.baseline.assumptions.bav = []
  ws.baseline.assumptions.basisrente = []
  return ws
}

function avd(ws: Workspace, instanceId: string, monthly: number, contractStartYear = 2027): AltersvorsorgedepotInstance {
  const base = ws.baseline.assumptions.altersvorsorgedepot[0]
  return {
    ...base,
    instanceId,
    label: instanceId,
    status: 'active',
    contractStartYear,
    monthlyOwnContribution: monthly,
    eligibility: {
      ...base.eligibility,
      directlyEligible: true,
      indirectSpouseEligible: false,
      careerStarterBonusUsed: true,
    },
  }
}

function riester(ws: Workspace, over: Partial<RiesterInstance> = {}): RiesterInstance {
  const base = ws.baseline.assumptions.riester[0]
  return {
    ...base,
    instanceId: 'riester-legacy',
    label: 'Riester',
    status: 'active',
    contractStartYear: 2015,
    monthlyOwnContribution: 50,
    eligibility: { ...base.eligibility, directlyEligible: true, careerStarterBonusUsed: true },
    ...over,
  }
}

describe('AV-Depot subsidy is per saver, not per contract (§§ 84–87 EStG n.F.)', () => {
  it('three 150 EUR contracts: one 540 EUR Grundzulage, only two new contracts subsidised', () => {
    const ws = makeWorkspace()
    ws.baseline.assumptions.riester = []
    ws.baseline.assumptions.altersvorsorgedepot = [
      avd(ws, 'avd-c', 150, 2029), avd(ws, 'avd-a', 150, 2027), avd(ws, 'avd-b', 150, 2028),
    ]
    const funding = buildPortfolioFunding(ws, rules)
    const schedule = (id: string) => funding.altersvorsorgedepotYearlyByInstanceId[id]
    // Each contract takes part from its conclusion year only.
    expect([2027, 2028].map(year => schedule('avd-b')[year - rules.year].annualOwnContribution)).toEqual([0, 1_800])
    expect(schedule('avd-c')[2028 - rules.year].annualOwnContribution).toBe(0)
    expect(schedule('avd-a')[Y2027].basicAllowanceAnnual).toBe(avdRules.basicAllowanceMax)
    const Y2029 = 2029 - rules.year
    const at = (id: string) => schedule(id)[Y2029]

    // Was [540, 540, 540]. Conclusion order a, b, c; c is the third new contract.
    expect([at('avd-a'), at('avd-b'), at('avd-c')].map(f => f.basicAllowanceAnnual))
      .toEqual([avdRules.basicAllowanceMax / 2, avdRules.basicAllowanceMax / 2, 0])
    expect(at('avd-c').specialExpenseBaseAnnual).toBe(0)
    expect(at('avd-c').guenstigerpruefungBenefitAnnual).toBe(0)
    // The unsubsidised contract still receives (and costs) its own payments.
    expect(at('avd-c').annualOwnContribution).toBe(1_800)
    expect(at('avd-c').monthlyNetCost).toBe(150)
  })

  it('two 150 EUR contracts at 75 000 EUR: one § 10a base and one refund, not two', () => {
    const profile = { ...childless, grossSalaryYear: 75_000 }
    const ws = makeWorkspace(profile)
    ws.baseline.assumptions.riester = []
    ws.baseline.assumptions.altersvorsorgedepot = [avd(ws, 'avd-a', 150), avd(ws, 'avd-b', 150)]
    const funding = buildPortfolioFunding(ws, rules)
    const pair = ['avd-a', 'avd-b'].map(id => funding.altersvorsorgedepotByInstanceId[id])

    const single = calculateAvdFunding(rules, funding.salaryAfterBasisrenteDeduction,
      { ...pair[0], ...avd(ws, 'avd-a', 150) }, { profile })
    const sum = (key: 'basicAllowanceAnnual' | 'specialExpenseBaseAnnual' | 'guenstigerpruefungBenefitAnnual') =>
      pair.reduce((total, f) => total + f[key], 0)

    // Was 1 080 / 4 680 / twice the refund.
    expect(sum('basicAllowanceAnnual')).toBeCloseTo(avdRules.basicAllowanceMax, 8)
    expect(sum('specialExpenseBaseAnnual')).toBeCloseTo(
      avdRules.specialExpenseOwnContributionCap + avdRules.basicAllowanceMax, 8,
    )
    expect(single.guenstigerpruefungBenefitAnnual).toBeGreaterThan(0)
    expect(sum('guenstigerpruefungBenefitAnnual')).toBeCloseTo(single.guenstigerpruefungBenefitAnnual, 8)
  })

  it('two 360 EUR/year contracts run one tier ladder on the combined 720 EUR', () => {
    const ws = makeWorkspace()
    ws.baseline.assumptions.riester = []
    ws.baseline.assumptions.altersvorsorgedepot = [avd(ws, 'avd-a', 30), avd(ws, 'avd-b', 30)]
    const funding = buildPortfolioFunding(ws, rules)
    const total = ['avd-a', 'avd-b']
      .reduce((sum, id) => sum + funding.altersvorsorgedepotByInstanceId[id].basicAllowanceAnnual, 0)
    // Was 360 (2 × 180). The saver's 720 EUR earn 50 % of 360 + 25 % of 360.
    expect(total).toBeCloseTo(computeBasicAllowance(720, rules), 8)
    expect(total).toBeCloseTo(270, 8)
  })

  it('reduces to the single-contract helper for one contract (compare-mode singleton)', () => {
    const salary = calculateSalaryResult(childless, rules)
    for (const monthly of [5, 30, 150, 600]) {
      const contract = { ...defaultAssumptions.altersvorsorgedepot, monthlyOwnContribution: monthly }
      const options = { profile: childless, contributionYear: 2027, isFirstContributionYear: false }
      const pooled = calculateAvdSaverFunding(rules, salary, contract.eligibility, [{
        instanceId: 'only', requestedMonthlyOwnContribution: monthly, appliesContractCeiling: true, subsidised: true,
      }], options).only
      expect(pooled).toEqual(calculateAvdFunding(rules, salary, contract, options))
    }
  })
})

describe('single regime switch (§ 52 Abs. 50a EStG n.F.)', () => {
  it('Riester 50 EUR + AV-Depot 150 EUR: old law in 2026, one new-law pool from 2027', () => {
    const ws = makeWorkspace()
    ws.baseline.assumptions.riester = [riester(ws)]
    ws.baseline.assumptions.altersvorsorgedepot = [avd(ws, 'avd-new', 150)]
    const funding = buildPortfolioFunding(ws, rules)
    const riesterYears = funding.riesterYearlyByInstanceId['riester-legacy']
    const avdYears = funding.altersvorsorgedepotYearlyByInstanceId['avd-new']

    // 2026: no AV-Depot yet, Riester keeps its old-law Grundzulage.
    expect(avdYears[0].totalAllowanceAnnual).toBe(0)
    expect(riesterYears[0].grundzulageAnnual).toBeGreaterThan(0)
    expect(riesterYears[0].grundzulageAnnual).toBeLessThan(rules.riester.grundzulage)

    // 2027: was 540 new-law + 54.55 old-law at the same time. Now one
    // entitlement on the pooled 2 400 EUR, split 600 : 1 800.
    const total = riesterYears[Y2027].grundzulageAnnual + avdYears[Y2027].basicAllowanceAnnual
    expect(total).toBeCloseTo(computeBasicAllowance(2_400, rules), 8)
    expect(riesterYears[Y2027].grundzulageAnnual).toBeCloseTo(total * 600 / 2_400, 8)
    expect(avdYears[Y2027].basicAllowanceAnnual).toBeCloseTo(total * 1_800 / 2_400, 8)
    expect(riesterYears[Y2027].minEigenbeitragAnnual).toBe(avdRules.minimumOwnContributionAnnual)
  })

  it('an election switches an existing contract without a new AV-Depot', () => {
    const ws = makeWorkspace()
    ws.baseline.assumptions.altersvorsorgedepot = []
    const grandfathered = riester(ws, { reformRegimeElected: false })
    ws.baseline.assumptions.riester = [{ ...grandfathered, reformRegimeElected: true }]
    const elected = buildPortfolioFunding(ws, rules).riesterYearlyByInstanceId['riester-legacy']
    ws.baseline.assumptions.riester = [grandfathered]
    const kept = buildPortfolioFunding(ws, rules).riesterYearlyByInstanceId['riester-legacy']

    expect(elected[0]).toEqual(kept[0])
    expect(elected[Y2027].grundzulageAnnual).toBeCloseTo(computeBasicAllowance(600, rules), 8)
    // Without a trigger the grandfathered contract keeps the old formula.
    const oldLaw = calculateRiesterFunding(rules, calculateSalaryResult(childless, rules), grandfathered,
      childless, { contributionYear: rules.year + Y2027, isFirstContributionYear: false })
    expect(kept[Y2027].grundzulageAnnual).toBeCloseTo(oldLaw.grundzulageAnnual, 8)
  })

  it('cannot switch back: a surrendered AV-Depot still ends the Bestandsschutz', () => {
    const ws = makeWorkspace()
    const surrendered = { ...avd(ws, 'avd-gone', 150), status: 'surrendered' as const }
    ws.baseline.assumptions.altersvorsorgedepot = [surrendered]
    ws.baseline.assumptions.riester = [riester(ws)]
    const funding = buildPortfolioFunding(ws, rules)
    expect(funding.riesterYearlyByInstanceId['riester-legacy'][Y2027].grundzulageAnnual)
      .toBeCloseTo(computeBasicAllowance(600, rules), 8)
  })

  it('an offered AV-Depot does not switch the saver', () => {
    const ws = makeWorkspace()
    const offered = { ...avd(ws, 'avd-offer', 150), status: 'offered' as const }
    ws.baseline.assumptions.altersvorsorgedepot = [offered]
    ws.baseline.assumptions.riester = [riester(ws)]
    const withOffer = buildPortfolioFunding(ws, rules).riesterYearlyByInstanceId['riester-legacy']
    ws.baseline.assumptions.altersvorsorgedepot = []
    const without = buildPortfolioFunding(ws, rules).riesterYearlyByInstanceId['riester-legacy']
    expect(withOffer).toEqual(without)
  })

  it('switches only the saver who opened the AV-Depot, not the partner', () => {
    const ws = makeWorkspace()
    ws.baseline.partner = { ...childless, grossSalaryYear: 40_000 }
    ws.baseline.assumptions.altersvorsorgedepot = [avd(ws, 'avd-self', 150)]
    ws.baseline.assumptions.riester = [riester(ws, { instanceId: 'riester-partner', ownedBy: 'partner' })]
    const switched = buildPortfolioFunding(ws, rules).riesterYearlyByInstanceId['riester-partner']
    ws.baseline.assumptions.altersvorsorgedepot = []
    const baseline = buildPortfolioFunding(ws, rules).riesterYearlyByInstanceId['riester-partner']
    // The partner keeps the old-law Zulage and minimum; only the refund comes
    // from the joint return's single Günstigerprüfung across both regimes.
    const regime = (row: typeof switched[number]) =>
      ({ ...row, guenstigerpruefungBenefitAnnual: 0, monthlyNetCost: 0 })
    expect(regime(switched[Y2027])).toEqual(regime(baseline[Y2027]))
  })
})

describe('AltZertG ceiling of 6 840 EUR applies to own payments only', () => {
  it('a childless direct saver may pay 570 EUR/month and still receive the full Zulage', () => {
    const salary = calculateSalaryResult(childless, rules)
    const funding = calculateAvdFunding(rules, salary, {
      ...defaultAssumptions.altersvorsorgedepot,
      monthlyOwnContribution: 570,
      eligibility: { ...defaultAssumptions.altersvorsorgedepot.eligibility, directlyEligible: true, careerStarterBonusUsed: true },
    }, { profile: childless, contributionYear: 2027 })
    // Was cut to 525 EUR (6 300 own + 540 Zulage).
    expect(funding.annualOwnContribution).toBe(6_840)
    expect(funding.cappedAtContractMax).toBe(false)
    expect(funding.basicAllowanceAnnual).toBe(540)
    expect(funding.totalContractContributionAnnual).toBe(7_380)
    // The independent 1 800 EUR funding tier is unchanged.
    expect(funding.specialExpenseBaseAnnual).toBe(avdRules.specialExpenseOwnContributionCap + 540)
  })

  it('clamps own payments above the ceiling, with the Zulage still on top', () => {
    const salary = calculateSalaryResult(childless, rules)
    const funding = calculateAvdFunding(rules, salary, {
      ...defaultAssumptions.altersvorsorgedepot, monthlyOwnContribution: 700,
    }, { profile: childless, contributionYear: 2027 })
    expect(funding.cappedAtContractMax).toBe(true)
    expect(funding.annualOwnContribution).toBe(avdRules.contractContributionCapAnnual)
    expect(funding.totalContractContributionAnnual).toBeGreaterThan(avdRules.contractContributionCapAnnual)
  })
})

describe('no AV-Depot accrual in 2026 (Art. 14 Altersvorsorgereformgesetz)', () => {
  it('an explicit 2026 call yields no contribution and no Zulage; 2027 does', () => {
    const salary = calculateSalaryResult(childless, rules)
    const contract = { ...defaultAssumptions.altersvorsorgedepot, monthlyOwnContribution: 150 }
    const in2026 = calculateAvdFunding(rules, salary, contract, { profile: childless, contributionYear: 2026 })
    const in2027 = calculateAvdFunding(rules, salary, contract, { profile: childless, contributionYear: 2027 })
    // Was 540 EUR Grundzulage and 2 340 EUR inflow in 2026.
    expect(in2026.totalAllowanceAnnual).toBe(0)
    expect(in2026.totalContractContributionAnnual).toBe(0)
    expect(in2026.monthlyNetCost).toBe(0)
    expect(in2027.basicAllowanceAnnual).toBe(540)
    expect(in2027.totalContractContributionAnnual).toBe(2_340)
    // The default contribution year is the product start.
    expect(calculateAvdFunding(rules, salary, contract, { profile: childless })).toEqual(in2027)
  })

  it('compare mode: the first projection year carries no AV-Depot cash flow', () => {
    const assumptions = {
      ...structuredClone(defaultAssumptions),
      visibleProducts: ['altersvorsorgedepot' as const],
    }
    const simulation = simulateRetirementComparison(childless, assumptions, rules)
    const result = simulation.products[0]
    expect(result.rows[0].yearlyProductContribution).toBe(0)
    expect(result.rows[0].yearlyUserCost).toBe(0)
    expect(result.rows[Y2027].yearlyProductContribution).toBeCloseTo(
      simulation.altersvorsorgedepotFunding.totalContractContributionAnnual, 8,
    )
  })

  it('combine mode: no AV-Depot contribution or Zulage in 2026', () => {
    const ws = makeWorkspace()
    ws.baseline.assumptions.riester = []
    ws.baseline.assumptions.altersvorsorgedepot = [avd(ws, 'avd-a', 150)]
    const schedule = buildPortfolioFunding(ws, rules).altersvorsorgedepotYearlyByInstanceId['avd-a']
    expect(schedule[0].totalContractContributionAnnual).toBe(0)
    expect(schedule[0].totalAllowanceAnnual).toBe(0)
    expect(schedule[Y2027].totalContractContributionAnnual).toBeGreaterThan(0)
  })
})

describe('audit wave 2b review round 1', () => {
  it('an active third AV-Depot behind two paid-up ones gets a row without subsidy (Sol-r1-1)', () => {
    const ws = makeWorkspace()
    ws.baseline.assumptions.riester = []
    ws.baseline.assumptions.altersvorsorgedepot = [
      { ...avd(ws, 'avd-paid-1', 150, 2027), status: 'paid_up' },
      { ...avd(ws, 'avd-paid-2', 150, 2027), status: 'paid_up' },
      avd(ws, 'avd-third', 150, 2028),
    ]
    const funding = buildPortfolioFunding(ws, rules)
    const third = funding.altersvorsorgedepotYearlyByInstanceId['avd-third'][2028 - rules.year]
    expect(third.annualOwnContribution).toBe(1_800)
    expect(third.totalAllowanceAnnual).toBe(0)
    expect(third.specialExpenseBaseAnnual).toBe(0)
    expect(third.monthlyNetCost).toBe(150)
    expect(funding.altersvorsorgedepotByInstanceId['avd-third'].annualOwnContribution).toBe(1_800)
  })

  it('the Zulage goes to at most two contracts; § 10a still counts all three (Sol-r1-4)', () => {
    const ws = makeWorkspace()
    ws.baseline.assumptions.riester = [riester(ws, { monthlyOwnContribution: 30 })]
    ws.baseline.assumptions.altersvorsorgedepot = [avd(ws, 'avd-a', 60), avd(ws, 'avd-b', 60)]
    const funding = buildPortfolioFunding(ws, rules)
    const a = funding.altersvorsorgedepotYearlyByInstanceId['avd-a'][Y2027]
    const b = funding.altersvorsorgedepotYearlyByInstanceId['avd-b'][Y2027]
    const r = funding.riesterYearlyByInstanceId['riester-legacy'][Y2027]
    // Was 216 + 216 + 108: the switched Riester was a third recipient.
    expect(r.totalAllowanceAnnual).toBe(0)
    expect(a.basicAllowanceAnnual + b.basicAllowanceAnnual).toBeCloseTo(computeBasicAllowance(1_440, rules), 8)
    expect(a.specialExpenseBaseAnnual + b.specialExpenseBaseAnnual + r.specialExpenseDeductibleAnnual)
      .toBeCloseTo(1_800 + computeBasicAllowance(1_440, rules), 8)
    expect(r.specialExpenseDeductibleAnnual).toBeGreaterThan(0)
  })

  it('a contract concluded in 2028 neither receives funding nor switches the saver in 2027 (Sol-r1-5)', () => {
    const ws = makeWorkspace()
    ws.baseline.assumptions.riester = [riester(ws)]
    ws.baseline.assumptions.altersvorsorgedepot = [avd(ws, 'avd-2028', 150, 2028)]
    const withFuture = buildPortfolioFunding(ws, rules)
    ws.baseline.assumptions.altersvorsorgedepot = []
    const without = buildPortfolioFunding(ws, rules)
    const Y2028 = 2028 - rules.year

    const avdYears = withFuture.altersvorsorgedepotYearlyByInstanceId['avd-2028']
    // Was 1 800 EUR own payments and 405 EUR Grundzulage in 2027.
    expect(avdYears[Y2027].annualOwnContribution).toBe(0)
    expect(avdYears[Y2027].totalAllowanceAnnual).toBe(0)
    expect(withFuture.altersvorsorgedepotByInstanceId['avd-2028']).toEqual(avdYears[Y2028])
    // Riester keeps the old law until the AV-Depot is concluded.
    expect(withFuture.riesterYearlyByInstanceId['riester-legacy'][Y2027])
      .toEqual(without.riesterYearlyByInstanceId['riester-legacy'][Y2027])
    expect(withFuture.riesterYearlyByInstanceId['riester-legacy'][Y2028].minEigenbeitragAnnual)
      .toBe(avdRules.minimumOwnContributionAnnual)
    expect(withFuture.riesterYearlyByInstanceId['riester-legacy'][Y2028].grundzulageAnnual
      + avdYears[Y2028].basicAllowanceAnnual).toBeCloseTo(computeBasicAllowance(2_400, rules), 8)
  })

  it('an indirectly eligible spouse follows the direct saver into the new regime (Sol-r1-6)', () => {
    const ws = makeWorkspace()
    ws.baseline.partner = { ...childless, grossSalaryYear: 0 }
    ws.baseline.assumptions.altersvorsorgedepot = [avd(ws, 'avd-self', 150)]
    const spouse = riester(ws, {
      instanceId: 'riester-spouse', ownedBy: 'partner', monthlyOwnContribution: 10,
      eligibility: { ...riester(ws).eligibility, directlyEligible: false, indirectSpouseEligible: true },
    })
    ws.baseline.assumptions.riester = [riester(ws, { monthlyOwnContribution: 30 }), spouse]
    const funding = buildPortfolioFunding(ws, rules)
    const spouseYear = funding.riesterYearlyByInstanceId['riester-spouse'][Y2027]
    // Was the old-law 36 EUR with a 60 EUR minimum. The new-law Grundzulage of
    // the mittelbar spouse is computed on the direct saver's 2 160 EUR.
    expect(spouseYear.minEigenbeitragAnnual).toBe(avdRules.minimumOwnContributionAnnual)
    expect(spouseYear.grundzulageAnnual).toBe(avdRules.indirectSpouseBasicAllowanceMax)
    // 2026 stays on the old law for both.
    expect(funding.riesterYearlyByInstanceId['riester-spouse'][0].minEigenbeitragAnnual)
      .not.toBe(avdRules.minimumOwnContributionAnnual)
  })

  it('flags a Kinderzulage claimed by both owners across AV-Depot and Riester (Sol-r1-3)', () => {
    const ws = makeWorkspace({ ...childless, childBirthYears: [2020] })
    ws.baseline.partner = { ...childless, grossSalaryYear: 40_000 }
    ws.baseline.assumptions.altersvorsorgedepot = [avd(ws, 'avd-self', 150)]
    ws.baseline.assumptions.riester = [riester(ws, {
      instanceId: 'riester-partner', ownedBy: 'partner', monthlyOwnContribution: 150, reformRegimeElected: true,
    })]
    expect(riesterHouseholdInputIssues(ws.baseline).some(issue => issue.startsWith('Altersvorsorgedepot:')))
      .toBe(true)
    ws.baseline.assumptions.riester[0].eligibility.claimsChildAllowance = false
    expect(riesterHouseholdInputIssues(ws.baseline)).toEqual([])
  })
})

describe('audit wave 2b review round 2: the indirectly eligible spouse', () => {
  function indirectAvd(ws: Workspace, instanceId: string, monthly: number): AltersvorsorgedepotInstance {
    const base = avd(ws, instanceId, monthly)
    return {
      ...base,
      ownedBy: 'partner',
      eligibility: { ...base.eligibility, directlyEligible: false, indirectSpouseEligible: true },
    }
  }
  function spouseWorkspace(profile = childless, partnerSalary = 0): Workspace {
    const ws = makeWorkspace(profile)
    ws.baseline.partner = { ...childless, grossSalaryYear: partnerSalary }
    ws.baseline.assumptions.riester = []
    return ws
  }

  it('gets no Zulage when the direct spouse pays nothing (Sol-r1-2)', () => {
    const ws = spouseWorkspace()
    ws.baseline.assumptions.altersvorsorgedepot = [avd(ws, 'avd-self', 0), indirectAvd(ws, 'avd-spouse', 30)]
    const spouse = buildPortfolioFunding(ws, rules).altersvorsorgedepotYearlyByInstanceId['avd-spouse'][Y2027]
    // Was 175 EUR, computed on the spouse's own 360 EUR.
    expect(spouse.totalAllowanceAnnual).toBe(0)
  })

  it('gets no new-law Zulage while the direct spouse keeps a grandfathered Riester (Sol-r1-2)', () => {
    const ws = spouseWorkspace()
    ws.baseline.assumptions.riester = [riester(makeWorkspace(), { monthlyOwnContribution: 150 })]
    ws.baseline.assumptions.altersvorsorgedepot = [indirectAvd(ws, 'avd-spouse', 30)]
    const spouse = buildPortfolioFunding(ws, rules).altersvorsorgedepotYearlyByInstanceId['avd-spouse'][Y2027]
    expect(spouse.totalAllowanceAnnual).toBe(0)
    expect(spouse.specialExpenseBaseAnnual).toBe(0)
  })

  it('receives the assigned Kinderzulage on the direct spouse\'s funded payments (Sol-r1-4)', () => {
    const ws = spouseWorkspace({ ...childless, childBirthYears: [2020] })
    const self = avd(ws, 'avd-self', 30)
    self.eligibility = { ...self.eligibility, claimsChildAllowance: false }
    ws.baseline.assumptions.altersvorsorgedepot = [self, indirectAvd(ws, 'avd-spouse', 30)]
    const funding = buildPortfolioFunding(ws, rules)
    const spouse = funding.altersvorsorgedepotYearlyByInstanceId['avd-spouse'][Y2027]
    // Was 0: the Kinderzulage required direct eligibility.
    expect(spouse.childAllowanceAnnual).toBe(300)
    expect(funding.altersvorsorgedepotYearlyByInstanceId['avd-self'][Y2027].childAllowanceAnnual).toBe(0)
    expect(riesterHouseholdInputIssues(ws.baseline)).toEqual([])
    // Both claiming is flagged, the indirect spouse included.
    ws.baseline.assumptions.altersvorsorgedepot[0].eligibility.claimsChildAllowance = true
    expect(riesterHouseholdInputIssues(ws.baseline).some(issue => issue.startsWith('Altersvorsorgedepot:')))
      .toBe(true)
  })

  it('claims the grant for one contract only (Sol-r1-5)', () => {
    const ws = spouseWorkspace()
    ws.baseline.assumptions.altersvorsorgedepot = [
      avd(ws, 'avd-self', 150), indirectAvd(ws, 'avd-spouse-a', 12), indirectAvd(ws, 'avd-spouse-b', 15),
    ]
    const funding = buildPortfolioFunding(ws, rules).altersvorsorgedepotYearlyByInstanceId
    // Was 77.78 + 97.22 EUR across both contracts.
    expect(funding['avd-spouse-a'][Y2027].totalAllowanceAnnual).toBe(avdRules.indirectSpouseBasicAllowanceMax)
    expect(funding['avd-spouse-b'][Y2027].totalAllowanceAnnual).toBe(0)
  })

  it('an AV-Depot of the direct spouse satisfies the readiness check (Sol-r1-6)', () => {
    const ws = spouseWorkspace()
    ws.baseline.assumptions.altersvorsorgedepot = [avd(ws, 'avd-self', 150)]
    ws.baseline.assumptions.riester = [riester(makeWorkspace(), {
      instanceId: 'riester-spouse', ownedBy: 'partner', monthlyOwnContribution: 10,
      eligibility: { ...riester(makeWorkspace()).eligibility, directlyEligible: false, indirectSpouseEligible: true },
    })]
    expect(riesterHouseholdInputIssues(ws.baseline)).toEqual([])
    const spouse = buildPortfolioFunding(ws, rules).riesterYearlyByInstanceId['riester-spouse'][Y2027]
    expect(spouse.grundzulageAnnual).toBe(avdRules.indirectSpouseBasicAllowanceMax)
    // Without any direct-spouse contract the prerequisite is still missing.
    ws.baseline.assumptions.altersvorsorgedepot = []
    expect(riesterHouseholdInputIssues(ws.baseline).length).toBeGreaterThan(0)
  })
})

describe('audit wave 2b review round 2: joint § 10a Günstigerprüfung (Sol-r1-3)', () => {
  it('runs one Günstigerprüfung on the joint return for both savers', () => {
    const ws = makeWorkspace({ ...childless, grossSalaryYear: 75_000 })
    ws.baseline.partner = { ...childless, grossSalaryYear: 35_000 }
    ws.baseline.assumptions.riester = []
    const partnerAvd = { ...avd(ws, 'avd-partner', 150), ownedBy: 'partner' as const }
    ws.baseline.assumptions.altersvorsorgedepot = [avd(ws, 'avd-self', 240), partnerAvd]
    const funding = buildPortfolioFunding(ws, rules)
    const joint = funding.riesterFundingContext!.jointTaxableIncome!
    expect(joint).toBeGreaterThan(0)
    const rows = Object.values(funding.altersvorsorgedepotYearlyByInstanceId).map(schedule => schedule[Y2027])
    const base = rows.reduce((sum, row) => sum + row.specialExpenseBaseAnnual, 0)
    const allowance = rows.reduce((sum, row) => sum + row.totalAllowanceAnnual, 0)
    const refund = rows.reduce((sum, row) => sum + row.guenstigerpruefungBenefitAnnual, 0)
    const expected = calculateAllowanceExcessBenefit(
      calculateSalaryPhaseTaxDelta(rules, joint, base, 'married').taxSavingAnnual, allowance)
    expect(refund).toBeCloseTo(expected, 8)
    expect(refund).toBeGreaterThan(0)
  })

  it('limits the indirect spouse\'s own payments to the 120 EUR increase of the direct ceiling', () => {
    const ws = makeWorkspace({ ...childless, grossSalaryYear: 75_000 })
    ws.baseline.partner = { ...childless, grossSalaryYear: 0 }
    ws.baseline.assumptions.riester = []
    const spouseBase = avd(ws, 'avd-spouse', 30)
    ws.baseline.assumptions.altersvorsorgedepot = [avd(ws, 'avd-self', 150), {
      ...spouseBase, ownedBy: 'partner',
      eligibility: { ...spouseBase.eligibility, directlyEligible: false, indirectSpouseEligible: true },
    }]
    const spouse = buildPortfolioFunding(ws, rules).altersvorsorgedepotYearlyByInstanceId['avd-spouse'][Y2027]
    // Was the spouse's own 360 EUR plus the Zulage, as if they had a 1 800 EUR ceiling.
    expect(spouse.specialExpenseBaseAnnual)
      .toBeCloseTo(avdRules.indirectSpouseDeductionIncreaseAnnual + spouse.totalAllowanceAnnual, 8)
  })
})

describe('audit wave 2b review round 2: Riester transfer before the product start (Sol-r1-7)', () => {
  it('compare mode: the transferred capital enters in 2027 and earns nothing in 2026', () => {
    const assumptions = {
      ...structuredClone(defaultAssumptions),
      visibleProducts: ['altersvorsorgedepot' as const],
    }
    assumptions.altersvorsorgedepot = {
      ...assumptions.altersvorsorgedepot, riesterTransferCapital: 10_000, transferCostEUR: 0,
    }
    const result = simulateRetirementComparison(childless, assumptions, rules).products[0]
    // Was 10 248.50 EUR with 50.81 EUR fees at the end of 2026.
    expect(result.rows[0].balance).toBe(0)
    expect(result.rows[0].yearlyFees).toBe(0)
    expect(result.rows[Y2027].balance).toBeGreaterThan(10_000)
  })
})

describe('audit wave 2b review round 3', () => {
  function partnerOf(contract: AltersvorsorgedepotInstance, indirect = false): AltersvorsorgedepotInstance {
    return {
      ...contract,
      ownedBy: 'partner',
      eligibility: indirect
        ? { ...contract.eligibility, directlyEligible: false, indirectSpouseEligible: true }
        : contract.eligibility,
    }
  }

  it('an ineligible indirect AV-Depot claim does not block a grandfathered direct spouse (Sol-r2-2)', () => {
    const ws = makeWorkspace({ ...childless, childBirthYears: [2020] })
    ws.baseline.partner = { ...childless, grossSalaryYear: 0 }
    ws.baseline.assumptions.riester = [riester(makeWorkspace(), { monthlyOwnContribution: 150 })]
    ws.baseline.assumptions.altersvorsorgedepot = [partnerOf(avd(ws, 'avd-spouse', 30), true)]
    expect(riesterHouseholdInputIssues(ws.baseline)).toEqual([])
    // Once the direct spouse switches, the indirect claim is real and duplicates.
    ws.baseline.assumptions.riester[0].reformRegimeElected = true
    expect(riesterHouseholdInputIssues(ws.baseline).some(issue => issue.startsWith('Altersvorsorgedepot:')))
      .toBe(true)
  })

  it('a planned 2028 switch does not unlock the indirect deduction in 2027 (Sol-r2-4)', () => {
    const ws = makeWorkspace()
    ws.baseline.partner = { ...childless, grossSalaryYear: 0 }
    ws.baseline.assumptions.riester = [riester(makeWorkspace(), { monthlyOwnContribution: 150 })]
    ws.baseline.assumptions.altersvorsorgedepot = [
      avd(ws, 'avd-self-2028', 150, 2028), partnerOf(avd(ws, 'avd-spouse', 30), true),
    ]
    const schedule = buildPortfolioFunding(ws, rules).altersvorsorgedepotYearlyByInstanceId['avd-spouse']
    // Was a 360 EUR base and a 102 EUR refund in 2027.
    expect(schedule[Y2027].specialExpenseBaseAnnual).toBe(0)
    expect(schedule[Y2027].guenstigerpruefungBenefitAnnual).toBe(0)
    expect(schedule[2028 - rules.year].specialExpenseBaseAnnual).toBeGreaterThan(0)
  })

  it('allocates the joint refund by considered own payments, not Zulagen (Sol-r2-6)', () => {
    const ws = makeWorkspace({ ...childless, grossSalaryYear: 75_000, childBirthYears: [2020] })
    ws.baseline.partner = { ...childless, grossSalaryYear: 35_000 }
    ws.baseline.assumptions.riester = []
    const partner = partnerOf(avd(ws, 'avd-partner', 150))
    partner.eligibility = { ...partner.eligibility, claimsChildAllowance: false }
    ws.baseline.assumptions.altersvorsorgedepot = [avd(ws, 'avd-self', 150), partner]
    const funding = buildPortfolioFunding(ws, rules).altersvorsorgedepotYearlyByInstanceId
    const self = funding['avd-self'][Y2027]
    const other = funding['avd-partner'][Y2027]
    expect(self.childAllowanceAnnual).toBeGreaterThan(0)
    expect(self.guenstigerpruefungBenefitAnnual).toBeGreaterThan(0)
    expect(self.guenstigerpruefungBenefitAnnual).toBeCloseTo(other.guenstigerpruefungBenefitAnnual, 8)
  })

  it('one joint Günstigerprüfung across an old-law and a new-law spouse (Sol-r2-3)', () => {
    const ws = makeWorkspace({ ...childless, grossSalaryYear: 75_000, childBirthYears: [2018, 2020] })
    ws.baseline.partner = { ...childless, grossSalaryYear: 35_000 }
    ws.baseline.assumptions.altersvorsorgedepot = [avd(ws, 'avd-self', 150)]
    ws.baseline.assumptions.riester = [riester(makeWorkspace(), {
      instanceId: 'riester-partner', ownedBy: 'partner', monthlyOwnContribution: 150,
      eligibility: { ...riester(makeWorkspace()).eligibility, claimsChildAllowance: false },
    })]
    const funding = buildPortfolioFunding(ws, rules)
    const joint = funding.riesterFundingContext!.jointTaxableIncome!
    const avdRow = funding.altersvorsorgedepotYearlyByInstanceId['avd-self'][Y2027]
    const riesterRow = funding.riesterYearlyByInstanceId['riester-partner'][Y2027]
    expect(riesterRow.minEigenbeitragAnnual).not.toBe(avdRules.minimumOwnContributionAnnual)
    const base = avdRow.specialExpenseBaseAnnual + riesterRow.specialExpenseDeductibleAnnual
    const allowance = avdRow.totalAllowanceAnnual + riesterRow.totalAllowanceAnnual
    const expected = calculateAllowanceExcessBenefit(
      calculateSalaryPhaseTaxDelta(rules, joint, base, 'married').taxSavingAnnual, allowance)
    expect(avdRow.guenstigerpruefungBenefitAnnual + riesterRow.guenstigerpruefungBenefitAnnual)
      .toBeCloseTo(expected, 8)
  })
})

describe('audit wave 2b review round 4', () => {
  /** Direct spouse in grandfathered Riester; indirect spouse switched by a 2027 AV-Depot. */
  function mixedRegimeHousehold(childBirthYears: number[] = []) {
    const ws = makeWorkspace({ ...childless, grossSalaryYear: 75_000, childBirthYears })
    ws.baseline.partner = { ...childless, grossSalaryYear: 0 }
    const template = makeWorkspace()
    const spouseAvd = avd(ws, 'avd-spouse', 30)
    ws.baseline.assumptions.altersvorsorgedepot = [{
      ...spouseAvd, ownedBy: 'partner',
      eligibility: { ...spouseAvd.eligibility, directlyEligible: false, indirectSpouseEligible: true },
    }]
    ws.baseline.assumptions.riester = [
      riester(template, { instanceId: 'riester-direct', monthlyOwnContribution: 150 }),
      riester(template, {
        instanceId: 'riester-spouse', ownedBy: 'partner', monthlyOwnContribution: 30,
        eligibility: { ...riester(template).eligibility, directlyEligible: false, indirectSpouseEligible: true },
      }),
    ]
    return ws
  }

  it('a zero-base switched spouse leaves the old-law joint refund on its own base (Sol-r3-1)', () => {
    const ws = mixedRegimeHousehold()
    const funding = buildPortfolioFunding(ws, rules)
    const joint = funding.riesterFundingContext!.jointTaxableIncome!
    const direct = funding.riesterYearlyByInstanceId['riester-direct'][Y2027]
    expect(funding.riesterYearlyByInstanceId['riester-spouse'][Y2027].specialExpenseDeductibleAnnual).toBe(0)
    expect(funding.altersvorsorgedepotYearlyByInstanceId['avd-spouse'][Y2027].specialExpenseBaseAnnual).toBe(0)
    const expected = calculateAllowanceExcessBenefit(calculateSalaryPhaseTaxDelta(
      rules, joint, direct.specialExpenseDeductibleAnnual, 'married').taxSavingAnnual, direct.totalAllowanceAnnual)
    // Was 243.65 EUR, computed with the switched spouse still in the legacy pool.
    expect(direct.guenstigerpruefungBenefitAnnual).toBeCloseTo(expected, 8)
    // The top-up evaluator reproduces the funding pass.
    const evaluated = evaluateRiesterTopUp(funding.riesterFundingContext!, rules, 'riester-direct', 0,
      { yearIndex: Y2027 }).riester['riester-direct']
    expect(evaluated.guenstigerpruefungBenefitAnnual).toBeCloseTo(direct.guenstigerpruefungBenefitAnnual, 8)
  })

  it('an ineligible switched Riester claim does not block the household (Sol-r3-2)', () => {
    const ws = mixedRegimeHousehold([2027])
    expect(riesterHouseholdInputIssues(ws.baseline)).toEqual([])
    const funding = buildPortfolioFunding(ws, rules)
    expect(funding.riesterYearlyByInstanceId['riester-direct'][Y2027].childAllowanceAnnual).toBe(300)
    expect(funding.riesterYearlyByInstanceId['riester-spouse'][Y2027].childAllowanceAnnual).toBe(0)
  })

  it('an indirect saver whose AV-Depot meets the minimum keeps small top-up room (Sol-r3-3)', () => {
    const ws = makeWorkspace({ ...childless, grossSalaryYear: 75_000 })
    ws.baseline.partner = { ...childless, grossSalaryYear: 0 }
    const template = makeWorkspace()
    const spouseAvd = avd(ws, 'avd-spouse', 55)
    ws.baseline.assumptions.altersvorsorgedepot = [avd(ws, 'avd-self', 100), {
      ...spouseAvd, ownedBy: 'partner',
      eligibility: { ...spouseAvd.eligibility, directlyEligible: false, indirectSpouseEligible: true },
    }]
    ws.baseline.assumptions.riester = [riester(template, {
      instanceId: 'riester-spouse', ownedBy: 'partner', monthlyOwnContribution: 0,
      eligibility: { ...riester(template).eligibility, directlyEligible: false, indirectSpouseEligible: true },
    })]
    const funding = buildPortfolioFunding(ws, rules)
    const headroom = riesterTopUpHeadroomAnnual(funding.riesterFundingContext!, rules, 'riester-spouse',
      funding.headroom.riester.capAnnual, Y2027)
    // Was 0: the search started at the 120 EUR contract minimum.
    expect(headroom).toBeCloseTo(avdRules.specialExpenseOwnContributionCap +
      avdRules.indirectSpouseDeductionIncreaseAnnual - 1_200 - 660, 6)
  })
})

describe('audit wave 2b review round 5', () => {
  it.each([2026, 2027])('an ineligible switched Riester claim does not block a projection starting in %s (Sol-r4-1)', (startYear) => {
    const ws = makeWorkspace({ ...childless, grossSalaryYear: 75_000, childBirthYears: [2027] })
    ws.baseline.partner = { ...childless, grossSalaryYear: 0 }
    const template = makeWorkspace()
    const spouseAvd = avd(ws, 'avd-spouse', 30)
    ws.baseline.assumptions.altersvorsorgedepot = [{
      ...spouseAvd, ownedBy: 'partner',
      eligibility: { ...spouseAvd.eligibility, directlyEligible: false, indirectSpouseEligible: true },
    }]
    ws.baseline.assumptions.riester = [
      riester(template, { instanceId: 'riester-direct', monthlyOwnContribution: 150 }),
      riester(template, {
        instanceId: 'riester-spouse', ownedBy: 'partner', monthlyOwnContribution: 30,
        eligibility: { ...riester(template).eligibility, directlyEligible: false, indirectSpouseEligible: true },
      }),
    ]
    expect(riesterHouseholdInputIssues(ws.baseline, startYear)).toEqual([])
    const startRules = startYear === 2027 ? de2027Rules : rules
    const funding = buildPortfolioFunding(ws, startRules)
    const index = 2027 - startRules.year
    expect(funding.riesterYearlyByInstanceId['riester-direct'][index].childAllowanceAnnual).toBeGreaterThan(0)
    expect(funding.riesterYearlyByInstanceId['riester-spouse'][index].childAllowanceAnnual).toBe(0)
  })

  it('cent payments summing to the minimum in floats keep the top-up room (Sol-r4-2)', () => {
    const ws = makeWorkspace({ ...childless, grossSalaryYear: 75_000 })
    ws.baseline.partner = { ...childless, grossSalaryYear: 0 }
    const template = makeWorkspace()
    const spouseAvd = avd(ws, 'avd-spouse', 4.5)
    ws.baseline.assumptions.altersvorsorgedepot = [avd(ws, 'avd-self', 100), {
      ...spouseAvd, ownedBy: 'partner',
      eligibility: { ...spouseAvd.eligibility, directlyEligible: false, indirectSpouseEligible: true },
    }]
    ws.baseline.assumptions.riester = [riester(template, {
      instanceId: 'riester-spouse', ownedBy: 'partner', monthlyOwnContribution: 5.4,
      eligibility: { ...riester(template).eligibility, directlyEligible: false, indirectSpouseEligible: true },
    })]
    // 4.50 + 5.40 EUR/month = 118.80 EUR/year; topping up exactly the 1.20 EUR
    // deficit lands just below the 120 EUR minimum in the pool's float sums.
    const funding = buildPortfolioFunding(ws, rules)
    const headroom = riesterTopUpHeadroomAnnual(funding.riesterFundingContext!, rules, 'riester-spouse',
      funding.headroom.riester.capAnnual, Y2027)
    // Was 0. Room: 1 800 + 120 EUR minus the direct 1 200 EUR and the pooled 118.80 EUR.
    expect(headroom).toBeCloseTo(avdRules.specialExpenseOwnContributionCap +
      avdRules.indirectSpouseDeductionIncreaseAnnual - 1_200 - 4.5 * 12 - 5.4 * 12, 3)
  })
})

describe('audit wave 2b review round 6', () => {
  it('a top-up reaching the minimum with exactly the remaining deduction room is kept (Sol-r5-1)', () => {
    const ws = makeWorkspace({ ...childless, grossSalaryYear: 75_000 })
    ws.baseline.partner = { ...childless, grossSalaryYear: 0 }
    const template = makeWorkspace()
    ws.baseline.assumptions.altersvorsorgedepot = [avd(ws, 'avd-self', 150)]
    ws.baseline.assumptions.riester = [riester(template, {
      instanceId: 'riester-spouse', ownedBy: 'partner', monthlyOwnContribution: 4,
      eligibility: { ...riester(template).eligibility, directlyEligible: false, indirectSpouseEligible: true },
    })]
    const funding = buildPortfolioFunding(ws, rules)
    const headroom = riesterTopUpHeadroomAnnual(funding.riesterFundingContext!, rules, 'riester-spouse',
      funding.headroom.riester.capAnnual, Y2027)
    // The direct spouse's 1 800 EUR leaves the 120 EUR increase; 48 EUR are paid.
    // Was 0 with a probe nudge larger than the deduction-fit tolerance.
    expect(headroom).toBeCloseTo(avdRules.indirectSpouseDeductionIncreaseAnnual - 48, 6)
    const toppedUp = evaluateRiesterTopUp(funding.riesterFundingContext!, rules, 'riester-spouse', headroom / 12,
      { yearIndex: Y2027 }).riester['riester-spouse']
    expect(toppedUp.grundzulageAnnual).toBe(avdRules.indirectSpouseBasicAllowanceMax)
  })
})

describe('career-starter bonus of a Riester recipient once the rule year reaches the product start', () => {
  const young = { ...childless, age: 23, grossSalaryYear: 30_000 }
  const starter = { ageAtContractStart: 23, careerStarterBonusUsed: false }
  const bonus = de2027Rules.altersvorsorgedepot.careerStarterBonus

  function starterWorkspace(over: Partial<RiesterInstance>, avdMonthly?: number): Workspace {
    const ws = makeWorkspace(young)
    const base = riester(ws)
    ws.baseline.assumptions.riester = [{ ...base, contractStartYear: 2026, monthlyOwnContribution: 100,
      ...over, eligibility: { ...base.eligibility, ...starter } }]
    // The bonus entitlement is recorded on the Riester contract only, so it is the recipient.
    ws.baseline.assumptions.altersvorsorgedepot = avdMonthly === undefined
      ? [] : [{ ...avd(ws, 'avd-a', avdMonthly), eligibility: { ...avd(ws, 'avd-a', avdMonthly).eligibility, ageAtContractStart: 40 } }]
    return ws
  }
  /** Bonus per projection year, summed over all of the saver's contracts. */
  const bonusByYear = (ws: Workspace, ruleSet: typeof rules) => {
    const funding = buildPortfolioFunding(ws, ruleSet)
    const schedules = [...Object.values(funding.riesterYearlyByInstanceId),
      ...Object.values(funding.altersvorsorgedepotYearlyByInstanceId)]
    return schedules[0].map((_, year) =>
      schedules.reduce((sum, schedule) => sum + schedule[year].careerStarterBonusAnnual, 0))
  }

  it.each([
    { name: 'switched by an AV-Depot', over: {}, avdMonthly: 50 },
    { name: 'switched by election only', over: { reformRegimeElected: true }, avdMonthly: undefined },
    { name: 'not switched', over: {}, avdMonthly: undefined },
  ])('combine mode pays it exactly once, in year 0: $name', ({ over, avdMonthly }) => {
    for (const ruleSet of [rules, de2027Rules]) {
      const paid = bonusByYear(starterWorkspace(over, avdMonthly), ruleSet)
      // Was 0 in every year for both switched cases under the 2027 rules.
      expect(paid[0]).toBeCloseTo(bonus, 8)
      expect(paid.slice(1).every(amount => amount === 0)).toBe(true)
    }
  })

  /** Bonus per saver and projection year; `ids` are the saver's contracts. */
  const bonusOf = (funding: ReturnType<typeof buildPortfolioFunding>, ids: string[], year: number) => ids.reduce((sum, id) =>
    sum + (funding.riesterYearlyByInstanceId[id] ?? funding.altersvorsorgedepotYearlyByInstanceId[id])[year].careerStarterBonusAnnual, 0)

  function coupleWorkspace(reformRegimeElected: boolean): Workspace {
    const ws = starterWorkspace({ reformRegimeElected })
    ws.baseline.partner = { ...young }
    const own = ws.baseline.assumptions.riester[0]
    ws.baseline.assumptions.riester.push({ ...structuredClone(own), instanceId: 'riester-partner', ownedBy: 'partner' })
    return ws
  }

  it.each([true, false])('partner-owned Riester gets the bonus like a self-owned one (elected: %s)', (elected) => {
    for (const ruleSet of [rules, de2027Rules]) {
      const ws = coupleWorkspace(elected)
      ws.baseline.assumptions.riester.shift()
      const funding = buildPortfolioFunding(ws, ruleSet)
      // Was 0 for the elected partner contract under the 2027 rules.
      expect(bonusOf(funding, ['riester-partner'], 0)).toBeCloseTo(bonus, 8)
      expect(bonusOf(funding, ['riester-partner'], 1)).toBe(0)
      // The recommender's evaluator uses the same allocation.
      expect(evaluateRiesterTopUp(funding.riesterFundingContext!, ruleSet, 'riester-partner', 0)
        .riester['riester-partner'].careerStarterBonusAnnual).toBeCloseTo(bonus, 8)
    }
  })

  it.each(['self', 'partner'] as const)('float cancellation in the benefit does not drop the bonus (%s)', (owner) => {
    const id = owner === 'self' ? 'riester-legacy' : 'riester-partner'
    for (const ruleSet of [rules, de2027Rules]) {
      for (const elected of [true, false]) {
        const ws = coupleWorkspace(elected)
        const contract = ws.baseline.assumptions.riester.find(r => r.instanceId === id)!
        ws.baseline.assumptions.riester = [contract]
        const missing: number[] = []
        // Includes 160.43, where the bonus benefit computed as -2.27e-13 and the bonus was lost.
        for (let cents = 15_900; cents <= 16_200; cents++) {
          contract.monthlyOwnContribution = cents / 100
          const funding = buildPortfolioFunding(ws, ruleSet)
          const evaluated = evaluateRiesterTopUp(funding.riesterFundingContext!, ruleSet, id, 0).riester[id]
          if (Math.abs(bonusOf(funding, [id], 0) - bonus) > 1e-8 ||
            Math.abs(evaluated.careerStarterBonusAnnual - bonus) > 1e-8) missing.push(cents / 100)
        }
        expect(missing).toEqual([])
      }
    }
  })

  it.each([true, false])('two eligible spouses each get one bonus; one spouse\'s history does not count for the other (elected: %s)', (elected) => {
    for (const ruleSet of [rules, de2027Rules]) {
      const ws = coupleWorkspace(elected)
      const amounts = () => {
        const funding = buildPortfolioFunding(ws, ruleSet)
        return [bonusOf(funding, ['riester-legacy'], 0), bonusOf(funding, ['riester-partner'], 0)]
      }
      expect(amounts()).toEqual([bonus, bonus])
      const [self, partner] = ws.baseline.assumptions.riester
      partner.eligibility = { ...partner.eligibility, careerStarterBonusUsed: true }
      expect(amounts()).toEqual([bonus, 0])
      partner.eligibility = { ...partner.eligibility, careerStarterBonusUsed: false }
      self.eligibility = { ...self.eligibility, careerStarterBonusUsed: true }
      expect(amounts()).toEqual([0, bonus])
    }
  })

  it('two spouses with AV-Depots each get one bonus, and a partner with both products only one', () => {
    for (const ruleSet of [rules, de2027Rules]) {
      const ws = coupleWorkspace(false)
      const template = makeWorkspace(young)
      const depot = (id: string) => {
        const contract = avd(template, id, 100)
        return { ...contract, eligibility: { ...contract.eligibility, ...starter } }
      }
      ws.baseline.assumptions.altersvorsorgedepot = [depot('avd-self'), { ...depot('avd-partner'), ownedBy: 'partner' }]
      const funding = buildPortfolioFunding(ws, ruleSet)
      const total = (ids: string[]) => funding.altersvorsorgedepotYearlyByInstanceId['avd-self']
        .reduce((sum, _, year) => sum + bonusOf(funding, ids, year), 0)
      expect(total(['riester-legacy', 'avd-self'])).toBeCloseTo(bonus, 8)
      expect(total(['riester-partner', 'avd-partner'])).toBeCloseTo(bonus, 8)
    }
  })

  it('a switched saver without the entitlement still gets none', () => {
    const ws = starterWorkspace({}, 50)
    ws.baseline.assumptions.riester[0].eligibility.careerStarterBonusUsed = true
    expect(bonusByYear(ws, de2027Rules).every(amount => amount === 0)).toBe(true)
  })

  it('compare-mode singletons keep paying it once under both rule years', () => {
    for (const ruleSet of [rules, de2027Rules]) {
      const salary = calculateSalaryResult(young, ruleSet)
      const contract = { ...defaultAssumptions.riester, monthlyOwnContribution: 100,
        eligibility: { ...defaultAssumptions.riester.eligibility, directlyEligible: true, ...starter } }
      const inYear = (isFirstContributionYear: boolean) =>
        calculateRiesterFunding(ruleSet, salary, contract, young, { isFirstContributionYear }).careerStarterBonusAnnual
      expect([inYear(true), inYear(false)]).toEqual([ruleSet.riester.careerStarterBonus, 0])
    }
  })
})
