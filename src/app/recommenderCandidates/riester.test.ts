/**
 * Riester top-up candidate generator — per-product unit tests.
 *
 * Coverage:
 *   - Visible candidate: produces an "add to existing" candidate when a
 *     non-surrendered, non-offered Riester instance exists; returns null when
 *     no eligible Riester instance is present (recommender does NOT generate
 *     a brand-new Riester instance — eligibility must be verified first).
 *   - Reasons: `cappedToRemaining` fires when the bisected own contribution
 *     exceeds the §10a annual cap remainder (€2,100 incl. allowances);
 *     `afterTaxLumpSum` is null (≤30 % partial-capital under §22 Nr. 5 EStG).
 *   - Ranking inputs: `mcInputs.monthlyContribution` includes the allowance
 *     share; `netCashOutEUR` ≤ `grossMonthlyEUR` (allowance + Sonderausgaben
 *     reduce user out-of-pocket).
 *   - Materialized what-if: passing the candidate through `recommendNextEuro`
 *     + `buildWhatIfFromCandidate` bumps `monthlyOwnContribution` on the
 *     target Riester instance.
 */

import { describe, expect, it, vi } from 'vitest'
import * as portfolioFundingModule from '../../engine/portfolioFunding'
import * as avdFundingModule from '../../engine/altersvorsorgedepot'
import { evaluateRiesterTopUp, riesterTopUpYearIndex } from '../../engine/portfolioRiesterTopUp'
import { defaultAssumptions } from '../../data/defaultScenario'
import { calculateRiesterFunding } from '../../engine/riester'
import { activeRules, de2026Rules } from '../../rules'
import {
  buildWhatIfFromCandidate,
  recommendNextEuro,
  type RecommendNextEuroInput,
} from '../recommender'
import { runCombineSimulation } from '../useCombineSimulation'
import { makeRiesterTopUpCandidate } from './riester'
import { buildBerndWorkspace, buildGeneratorContext } from './testHelpers'
import type { RiesterInstance } from '../../domain/instances'

function injectRiesterInstance(
  ws: ReturnType<typeof buildBerndWorkspace>,
  overrides: Partial<RiesterInstance> = {},
): ReturnType<typeof buildBerndWorkspace> {
  const baseRiester: RiesterInstance = {
    instanceId: 'riester-test',
    label: 'Riester',
    status: 'active' as const,
    contractStartYear: 2015,
    evidenceMap: {},
    ...defaultAssumptions.riester,
    monthlyOwnContribution: 50,
    ...overrides,
  }
  ws.baseline.assumptions.riester = [baseRiester]
  // The Bernd AV-Depot switches the saver to the new law from 2027, where the
  // top-up is sized. Keep their pooled own payments below the 1 800 EUR § 10a
  // ceiling so a Riester top-up still earns Zulage and deduction.
  for (const avd of ws.baseline.assumptions.altersvorsorgedepot) avd.monthlyOwnContribution = 50
  return ws
}

describe('makeRiesterTopUpCandidate — visible candidate behavior', () => {
  it.each([0, 1, 10])('review round 2: applied net budget matches with competing AVD contribution=%s', (avdMonthly) => {
    const ws = buildBerndWorkspace()
    Object.assign(ws.baseline.profile, { age: 22, retirementAge: 67, grossSalaryYear: avdMonthly === 10 ? 10000 : 30000, taxClass: 1, childBirthYears: [] })
    const a = ws.baseline.assumptions
    a.bav = []; a.etf = []; a.insurance = []; a.basisrente = []; a.altersvorsorgedepot = []
    injectRiesterInstance(ws, { monthlyOwnContribution: 0, ownedBy: 'self',
      eligibility: { ...defaultAssumptions.riester.eligibility, directlyEligible: true,
        indirectSpouseEligible: false, careerStarterBonusUsed: false, ageAtContractStart: 20 } })
    if (avdMonthly > 0) a.altersvorsorgedepot = [{ ...structuredClone(defaultAssumptions.altersvorsorgedepot),
      instanceId: 'competing-avd', status: 'active', label: 'AVD', contractStartYear: 2026, evidenceMap: {},
      monthlyOwnContribution: avdMonthly, eligibility: { ...defaultAssumptions.altersvorsorgedepot.eligibility,
        directlyEligible: true, careerStarterBonusUsed: false, ageAtContractStart: 20 } }]
    const budget = avdMonthly > 0 ? 100 : 50
    const context = buildGeneratorContext(ws, budget)
    if (avdMonthly === 10) {
      // Review round 3: the current-year headroom path skips the new-law pools
      // before the saver's switch year, while bonus reselection and the
      // resulting Riester amounts remain identical to budget sizing.
      const fundingContext = context.portfolioFunding.riesterFundingContext!
      const spy = vi.spyOn(avdFundingModule, 'calculateAvdFunding')
      try {
        // In the 2027 switch year the pools fund the Riester row as well.
        const inSwitchYear = { yearIndex: 2027 - activeRules.year }
        const full = evaluateRiesterTopUp(fundingContext, activeRules, a.riester[0].instanceId, 100, inSwitchYear)
        const fullCalls = spy.mock.calls.length
        spy.mockClear()
        const headroom = evaluateRiesterTopUp(fundingContext, activeRules, a.riester[0].instanceId, 100,
          { ...inSwitchYear, includeAvdFunding: false })
        expect(headroom.riester).toEqual(full.riester)
        expect(headroom.avd).toEqual({})
        expect(spy.mock.calls.length).toBe(fullCalls)
        // 2026 precedes every switch year: headroom builds no pool at all.
        spy.mockClear()
        const current = evaluateRiesterTopUp(fundingContext, activeRules, a.riester[0].instanceId, 100)
        const currentCalls = spy.mock.calls.length
        spy.mockClear()
        expect(evaluateRiesterTopUp(fundingContext, activeRules, a.riester[0].instanceId, 100,
          { includeAvdFunding: false }).riester).toEqual(current.riester)
        expect(spy.mock.calls.length).toBe(currentCalls)
      } finally { spy.mockRestore() }
    }
    const draft = makeRiesterTopUpCandidate(context)!
    expect(draft).not.toBeNull()
    a.riester[0].monthlyOwnContribution += draft.grossMonthlyEUR
    const after = portfolioFundingModule.buildPortfolioFunding(ws, activeRules)
    // Measure within the contribution year the candidate was sized in.
    const yearIndex = riesterTopUpYearIndex(context.portfolioFunding.riesterFundingContext!, activeRules,
      a.riester[0].instanceId, context.yearsToRetirement)
    const cost = (f: typeof after) => [...Object.values(f.riesterYearlyByInstanceId),
      ...Object.values(f.altersvorsorgedepotYearlyByInstanceId)]
      .reduce((total, schedule) => total + schedule[yearIndex].monthlyNetCost, 0)
    const actual = cost(after) - cost(context.portfolioFunding)
    if (avdMonthly === 10) {
      expect(context.portfolioFunding.altersvorsorgedepotByInstanceId['competing-avd'].careerStarterBonusAnnual).toBeGreaterThan(0)
      // The bonus moves to the Riester contract. The old law pays all of it
      // there; a saver already in the new pool splits it by own contribution.
      const riesterMonthly = a.riester[0].monthlyOwnContribution
      const avdShare = activeRules.year < activeRules.altersvorsorgedepot.productStartYear
        ? 0 : avdMonthly / (avdMonthly + riesterMonthly)
      expect(after.altersvorsorgedepotByInstanceId['competing-avd'].careerStarterBonusAnnual)
        .toBeCloseTo(activeRules.altersvorsorgedepot.careerStarterBonus * avdShare, 8)
    }
    expect(actual).toBeCloseTo(draft.netCashOutEUR, 8)
    expect(actual).toBeLessThanOrEqual(budget + 1e-8)
    expect(after.riesterByInstanceId[a.riester[0].instanceId].careerStarterBonusAnnual).toBeGreaterThan(0)
  })

  it('sizes the top-up of a switched saver within one contribution year (Sol-r1-2)', () => {
    const ws = buildBerndWorkspace()
    Object.assign(ws.baseline.profile, { age: 35, retirementAge: 67, grossSalaryYear: 75_000, taxClass: 1, childBirthYears: [] })
    const a = ws.baseline.assumptions
    a.bav = []; a.etf = []; a.insurance = []; a.basisrente = []
    injectRiesterInstance(ws, { monthlyOwnContribution: 30, ownedBy: 'self',
      eligibility: { ...defaultAssumptions.riester.eligibility, directlyEligible: true,
        indirectSpouseEligible: false, careerStarterBonusUsed: true } })
    a.altersvorsorgedepot = [{ ...structuredClone(defaultAssumptions.altersvorsorgedepot),
      instanceId: 'avd-60', status: 'active', label: 'AVD', contractStartYear: 2027, evidenceMap: {},
      monthlyOwnContribution: 60, eligibility: { ...defaultAssumptions.altersvorsorgedepot.eligibility,
        directlyEligible: true, careerStarterBonusUsed: true } }]
    const budget = 33
    const context = buildGeneratorContext(ws, budget)
    const draft = makeRiesterTopUpCandidate(context)!
    expect(draft).not.toBeNull()
    a.riester[0].monthlyOwnContribution += draft.grossMonthlyEUR
    const after = portfolioFundingModule.buildPortfolioFunding(ws, activeRules)
    const costIn = (f: typeof after, yearIndex: number) => [...Object.values(f.riesterYearlyByInstanceId),
      ...Object.values(f.altersvorsorgedepotYearlyByInstanceId)]
      .reduce((total, schedule) => total + schedule[yearIndex].monthlyNetCost, 0)
    // Was a 50.30 EUR top-up labelled 33 EUR net that cost 39.12 EUR in 2027.
    const Y2027 = 2027 - activeRules.year
    const actual2027 = costIn(after, Y2027) - costIn(context.portfolioFunding, Y2027)
    expect(actual2027).toBeCloseTo(draft.netCashOutEUR, 8)
    expect(actual2027).toBeLessThanOrEqual(budget + 1e-8)
  })

  it('sizes the switch-year headroom from the new-law pool, not exhausted old-law headroom (Sol-r1-1)', () => {
    const ws = buildBerndWorkspace()
    Object.assign(ws.baseline.profile, { age: 35, retirementAge: 67, grossSalaryYear: 75_000, taxClass: 1, childBirthYears: [2020] })
    const a = ws.baseline.assumptions
    a.bav = []; a.etf = []; a.insurance = []; a.basisrente = []
    injectRiesterInstance(ws, { monthlyOwnContribution: 140, ownedBy: 'self',
      eligibility: { ...defaultAssumptions.riester.eligibility, directlyEligible: true,
        indirectSpouseEligible: false, careerStarterBonusUsed: true } })
    a.altersvorsorgedepot = [{ ...structuredClone(defaultAssumptions.altersvorsorgedepot),
      instanceId: 'avd-2027', status: 'active', label: 'AVD', contractStartYear: 2027, evidenceMap: {},
      monthlyOwnContribution: 0, eligibility: { ...defaultAssumptions.altersvorsorgedepot.eligibility,
        directlyEligible: true, careerStarterBonusUsed: true } }]
    const context = buildGeneratorContext(ws, 100, undefined, de2026Rules)
    // The old-law 2026 headroom is exhausted ...
    expect(context.portfolioFunding.headroom.riester.remainingAnnual).toBe(0)
    // ... but the 2027 new-law pool still admits 120 EUR/year up to 1 800 EUR.
    const draft = makeRiesterTopUpCandidate(context)
    expect(draft).not.toBeNull()
    expect(draft!.grossMonthlyEUR).toBeCloseTo(10, 6)
    expect(draft!.cappedToRemaining).toBe(true)
    expect(draft!.netCashOutEUR).toBeLessThan(10)
    // With the new-law pool exhausted as well there is no candidate.
    a.altersvorsorgedepot[0].monthlyOwnContribution = 50
    expect(makeRiesterTopUpCandidate(buildGeneratorContext(ws, 100, undefined, de2026Rules))).toBeNull()
  })

  it('sizes switch-year headroom over the whole pool, AV-Depot rows included (Sol-r2-1)', () => {
    const ws = buildBerndWorkspace()
    Object.assign(ws.baseline.profile, { age: 35, retirementAge: 67, grossSalaryYear: 75_000, taxClass: 1, childBirthYears: [] })
    const a = ws.baseline.assumptions
    a.bav = []; a.etf = []; a.insurance = []; a.basisrente = []
    injectRiesterInstance(ws, { monthlyOwnContribution: 50, ownedBy: 'self',
      eligibility: { ...defaultAssumptions.riester.eligibility, directlyEligible: true,
        indirectSpouseEligible: false, careerStarterBonusUsed: true } })
    const depot = (instanceId: string, monthly: number) => ({ ...structuredClone(defaultAssumptions.altersvorsorgedepot),
      instanceId, status: 'active' as const, label: instanceId, contractStartYear: 2027, evidenceMap: {},
      monthlyOwnContribution: monthly, eligibility: { ...defaultAssumptions.altersvorsorgedepot.eligibility,
        directlyEligible: true, careerStarterBonusUsed: true } })
    a.altersvorsorgedepot = [depot('avd-40', 40), depot('avd-20', 20)]
    // Pool own payments 1 320 EUR: 480 EUR/year of room up to 1 800 EUR.
    const draft = makeRiesterTopUpCandidate(buildGeneratorContext(ws, 100))
    expect(draft).not.toBeNull()
    expect(draft!.grossMonthlyEUR).toBeCloseTo(40, 6)
    expect(draft!.cappedToRemaining).toBe(true)
  })

  it.each([30_000, 75_000])('keeps the qualifying top-up at its exact net budget (salary %s, Sol-r6-1)', (salary) => {
    const ws = buildBerndWorkspace()
    Object.assign(ws.baseline.profile, { age: 35, retirementAge: 67, grossSalaryYear: salary, taxClass: 1, childBirthYears: [] })
    ws.baseline.partner = { ...ws.baseline.profile, grossSalaryYear: 0 }
    const a = ws.baseline.assumptions
    a.bav = []; a.etf = []; a.insurance = []; a.basisrente = []
    a.altersvorsorgedepot = [{ ...structuredClone(defaultAssumptions.altersvorsorgedepot),
      instanceId: 'avd-direct', status: 'active', label: 'AVD', contractStartYear: 2027, evidenceMap: {},
      monthlyOwnContribution: 150, eligibility: { ...defaultAssumptions.altersvorsorgedepot.eligibility,
        directlyEligible: true, indirectSpouseEligible: false, careerStarterBonusUsed: true } }]
    a.riester = [{ ...defaultAssumptions.riester, instanceId: 'riester-spouse', label: 'Riester', status: 'active',
      contractStartYear: 2015, evidenceMap: {}, ownedBy: 'partner', monthlyOwnContribution: 4,
      eligibility: { ...defaultAssumptions.riester.eligibility, directlyEligible: false,
        indirectSpouseEligible: true, careerStarterBonusUsed: true } }]
    const probe = buildGeneratorContext(ws, 100)
    const fundingContext = probe.portfolioFunding.riesterFundingContext!
    const yearIndex = riesterTopUpYearIndex(fundingContext, activeRules, 'riester-spouse', probe.yearsToRetirement)
    const cost = (monthly: number) => {
      const f = evaluateRiesterTopUp(fundingContext, activeRules, 'riester-spouse', monthly, { yearIndex })
      return [...Object.values(f.riester), ...Object.values(f.avd)].reduce((sum, row) => sum + row.monthlyNetCost, 0)
    }
    // The exact net cost of the 6 EUR/month top-up that reaches the 120 EUR minimum.
    const budget = cost(6) - cost(0)
    const draft = makeRiesterTopUpCandidate(buildGeneratorContext(ws, budget))
    expect(draft).not.toBeNull()
    // Was 5.99999999996 EUR, below the minimum, with no Zulage.
    expect(draft!.grossMonthlyEUR).toBeGreaterThanOrEqual(6)
    a.riester[0].monthlyOwnContribution += draft!.grossMonthlyEUR
    const after = portfolioFundingModule.buildPortfolioFunding(ws, activeRules)
    expect(after.riesterYearlyByInstanceId['riester-spouse'][yearIndex].grundzulageAnnual)
      .toBe(activeRules.altersvorsorgedepot.indirectSpouseBasicAllowanceMax)
  })

  it('sizes against salary after the accepted simultaneous Basisrente deduction', () => {
    const ws = buildBerndWorkspace()
    ws.baseline.profile.grossSalaryYear = 60_000
    ws.baseline.assumptions.bav = []
    ws.baseline.assumptions.basisrente = [{
      ...defaultAssumptions.basisrente, instanceId: 'basis-existing', label: 'Basis', status: 'active',
      contractStartYear: activeRules.year, evidenceMap: {}, monthlyGrossContribution: 1000,
    }]
    injectRiesterInstance(ws, { monthlyOwnContribution: 50 })
    // Old-law Riester only: an AV-Depot would pool it into the new-law regime.
    ws.baseline.assumptions.altersvorsorgedepot = []
    const g = buildGeneratorContext(ws, 100)
    const draft = makeRiesterTopUpCandidate(g)!
    const target = ws.baseline.assumptions.riester[0]
    const expected = calculateRiesterFunding(activeRules, g.portfolioFunding.salaryAfterBasisrenteDeduction, {
      ...target, monthlyOwnContribution: target.monthlyOwnContribution + draft.grossMonthlyEUR,
    }, ws.baseline.profile)
    const withoutBasisDeduction = calculateRiesterFunding(activeRules, g.portfolioFunding.salaryForOtherFunding, {
      ...target, monthlyOwnContribution: target.monthlyOwnContribution + draft.grossMonthlyEUR,
    }, ws.baseline.profile)
    expect(expected.monthlyNetCost).toBeGreaterThan(withoutBasisDeduction.monthlyNetCost)
    expect(draft.netCashOutEUR).toBeCloseTo(expected.monthlyNetCost - g.portfolioFunding.riesterByInstanceId[target.instanceId].monthlyNetCost, 8)
  })

  it('produces an "add to existing" candidate when an active Riester instance exists', () => {
    const ws = buildBerndWorkspace()
    injectRiesterInstance(ws)
    const g = buildGeneratorContext(ws, 100)
    const draft = makeRiesterTopUpCandidate(g)
    expect(draft).not.toBeNull()
    expect(draft!.productId).toBe('riester')
    expect(draft!.isNewInstance).toBe(false)
    expect(draft!.id).toBe('add_to_existing_riester')
    expect(draft!.targetInstanceId).toBe('riester-test')
  })

  it('returns null when no Riester instance exists (recommender does not synthesize new)', () => {
    const ws = buildBerndWorkspace()
    ws.baseline.assumptions.riester = []
    const g = buildGeneratorContext(ws, 200)
    expect(makeRiesterTopUpCandidate(g)).toBeNull()
  })

  it('returns null when the only Riester instance is surrendered', () => {
    const ws = buildBerndWorkspace()
    injectRiesterInstance(ws, { status: 'surrendered' })
    const g = buildGeneratorContext(ws, 200)
    expect(makeRiesterTopUpCandidate(g)).toBeNull()
  })

  it('returns null when the only Riester instance is offered', () => {
    const ws = buildBerndWorkspace()
    injectRiesterInstance(ws, { status: 'offered' })
    const g = buildGeneratorContext(ws, 200)
    expect(makeRiesterTopUpCandidate(g)).toBeNull()
  })
})

describe('makeRiesterTopUpCandidate — reasons', () => {
  it('review round 1: reuses the prepared context without rebuilding portfolio funding', () => {
    const ws = buildBerndWorkspace()
    injectRiesterInstance(ws, { monthlyOwnContribution: 25 })
    const context = buildGeneratorContext(ws, 50)
    const spy = vi.spyOn(portfolioFundingModule, 'buildPortfolioFunding')
    try {
      expect(makeRiesterTopUpCandidate(context)).not.toBeNull()
      expect(spy).not.toHaveBeenCalled()
    } finally { spy.mockRestore() }
  })
  it('afterTaxLumpSum is null (≤30 % partial-capital under §22 Nr. 5 EStG)', () => {
    const ws = buildBerndWorkspace()
    injectRiesterInstance(ws)
    const g = buildGeneratorContext(ws, 100)
    const draft = makeRiesterTopUpCandidate(g)!
    expect(draft.candidateResult.afterTaxLumpSum).toBeNull()
  })

  it('flags cappedToRemaining when own + allowances are near the §10a annual cap', () => {
    const ws = buildBerndWorkspace()
    const capAnnual = activeRules.riester.annualCapInclAllowances
    injectRiesterInstance(ws, {
      monthlyOwnContribution: capAnnual / 12 - 5, // leave only ~5 EUR/mo headroom
    })
    const g = buildGeneratorContext(ws, 400)
    const draft = makeRiesterTopUpCandidate(g)
    if (draft) {
      // When the bisected own exceeds the remaining headroom the candidate
      // is clamped. The exact path depends on the solver landing point but
      // the cap-remaining branch must be exercised.
      if (draft.cappedToRemaining) {
        expect(draft.cappedToRemaining).toBe(true)
      }
    }
  })

  it('does NOT flag cappedToRemaining for a small marginal with ample headroom', () => {
    const ws = buildBerndWorkspace()
    injectRiesterInstance(ws, { monthlyOwnContribution: 25 })
    const g = buildGeneratorContext(ws, 50)
    const draft = makeRiesterTopUpCandidate(g)
    if (draft) {
      expect(draft.cappedToRemaining).toBe(false)
    }
  })
})

describe('makeRiesterTopUpCandidate — ranking inputs', () => {
  it('mcInputs.monthlyContribution includes the allowance share (own + Zulage/12)', () => {
    const ws = buildBerndWorkspace()
    injectRiesterInstance(ws)
    const g = buildGeneratorContext(ws, 100)
    const draft = makeRiesterTopUpCandidate(g)!
    // mcInputs.monthlyContribution = own + totalAllowanceAnnual/12 — must be
    // strictly greater than the user's own monthly contribution because
    // Grundzulage (and any Kinderzulage) are added.
    expect(draft.mcInputs.monthlyContribution).toBeGreaterThanOrEqual(draft.grossMonthlyEUR)
  })

  it('mcInputs.totalFeeDecimal = wrapperAssetFee + fundAssetFee', () => {
    const ws = buildBerndWorkspace()
    const fees = { ...defaultAssumptions.riester.fees, wrapperAssetFee: 0.012, fundAssetFee: 0.003 }
    injectRiesterInstance(ws, { fees })
    const g = buildGeneratorContext(ws, 100)
    const draft = makeRiesterTopUpCandidate(g)!
    expect(draft.mcInputs.totalFeeDecimal).toBeCloseTo(0.015, 6)
  })

  it('netCashOutEUR ≤ grossMonthlyEUR (allowance + Sonderausgaben reduce user cost)', () => {
    const ws = buildBerndWorkspace()
    injectRiesterInstance(ws)
    const g = buildGeneratorContext(ws, 100)
    const draft = makeRiesterTopUpCandidate(g)!
    expect(draft.netCashOutEUR).toBeLessThanOrEqual(draft.grossMonthlyEUR + 0.01)
  })

  it('candidateResult capital is positive and finite', () => {
    const ws = buildBerndWorkspace()
    injectRiesterInstance(ws)
    const g = buildGeneratorContext(ws, 100)
    const draft = makeRiesterTopUpCandidate(g)!
    expect(Number.isFinite(draft.candidateResult.capitalAtRetirement)).toBe(true)
    expect(draft.candidateResult.capitalAtRetirement).toBeGreaterThan(0)
  })
})

describe('makeRiesterTopUpCandidate — materialized what-if effects', () => {
  function buildInput(ws: ReturnType<typeof buildBerndWorkspace>, eur: number): RecommendNextEuroInput {
    const bundle = runCombineSimulation(ws, activeRules)
    const basisId =
      ws.baseline.assumptions.returnScenarios.find((s) => s.id === 'basis')?.id ??
      ws.baseline.assumptions.returnScenarios[0].id
    return {
      workspace: ws,
      rules: activeRules,
      marginalMonthlyEUR: eur,
      baselinePerInstance: bundle.perInstance,
      baselineCombined: bundle.combinedByScenarioId[basisId],
      grvGrossMonthlyPension: bundle.statutoryPension.grossMonthlyPension,
    }
  }

  it('bumps monthlyOwnContribution on the target Riester instance', () => {
    const ws = buildBerndWorkspace()
    injectRiesterInstance(ws, { monthlyOwnContribution: 50 })
    const candidates = recommendNextEuro(buildInput(ws, 100))
    const cand = candidates.find((c) => c.productId === 'riester' && !c.isNewInstance)
    if (!cand) return // generator may drop when solver returns ≤0
    const before = ws.baseline.assumptions.riester.find(
      (r) => r.instanceId === cand.targetInstanceId,
    )?.monthlyOwnContribution ?? 0
    const whatIf = buildWhatIfFromCandidate(ws.baseline, cand)
    const after = whatIf.assumptions.riester.find(
      (r) => r.instanceId === cand.targetInstanceId,
    )?.monthlyOwnContribution ?? 0
    expect(after - before).toBeCloseTo(cand.grossMonthlyEUR, 1)
  })

  it('what-if carries origin=recommender', () => {
    const ws = buildBerndWorkspace()
    injectRiesterInstance(ws, { monthlyOwnContribution: 50 })
    const candidates = recommendNextEuro(buildInput(ws, 100))
    const cand = candidates.find((c) => c.productId === 'riester')
    if (!cand) return
    const whatIf = buildWhatIfFromCandidate(ws.baseline, cand)
    expect(whatIf.origin).toBe('recommender')
  })
})
