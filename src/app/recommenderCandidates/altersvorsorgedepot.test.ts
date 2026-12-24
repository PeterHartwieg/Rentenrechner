/**
 * Altersvorsorgedepot (AVD) candidate generator — per-product unit tests.
 *
 * Coverage:
 *   - Visible candidate: always emits a NEW-instance candidate when marginal
 *     > 0; clamps to the AltZertG per-contract annual cap; returns null when
 *     marginal is non-positive.
 *   - Reasons: `cappedToRemaining` fires when marginal exceeds the monthly
 *     cap; `afterTaxLumpSum` is null (≤30 % partial-capital under §22 Nr. 5).
 *   - Ranking inputs: gross matches the sized contribution after cap clamp;
 *     mcInputs honor the default AVD fee profile.
 *   - Materialized what-if: passing the candidate through `recommendNextEuro`
 *     + `buildWhatIfFromCandidate` appends a fresh AVD instance with the
 *     sized monthly own contribution.
 */

import { describe, expect, it } from 'vitest'
import { activeRules } from '../../rules'
import {
  buildWhatIfFromCandidate,
  recommendNextEuro,
  type RecommendNextEuroInput,
} from '../recommender'
import { runCombineSimulation } from '../useCombineSimulation'
import { avdFirstContributionYearIndex, maxAvdMonthlyOwnContribution } from '../../engine/altersvorsorgedepot'
import { buildPortfolioFunding } from '../../engine/portfolioFunding'
import { makeAvdCandidate } from './altersvorsorgedepot'
import { buildBerndWorkspace, buildGeneratorContext } from './testHelpers'
import type { AltersvorsorgedepotInstance } from '../../domain/instances'

describe('makeAvdCandidate — visible candidate behavior', () => {
  it('always emits a NEW-instance candidate when marginal > 0', () => {
    const ws = buildBerndWorkspace()
    const g = buildGeneratorContext(ws, 200)
    const draft = makeAvdCandidate(g)
    expect(draft).not.toBeNull()
    expect(draft!.productId).toBe('altersvorsorgedepot')
    expect(draft!.isNewInstance).toBe(true)
    expect(draft!.id).toBe('new_avd')
    expect(draft!.newInstance).toBeDefined()
  })

  it('returns null when marginal is non-positive', () => {
    const ws = buildBerndWorkspace()
    const g = buildGeneratorContext(ws, 0)
    expect(makeAvdCandidate(g)).toBeNull()
  })

  it('clamps the gross to the AltZertG per-contract monthly cap', () => {
    const ws = buildBerndWorkspace()
    const capMonthly = maxAvdMonthlyOwnContribution(activeRules)
    const g = buildGeneratorContext(ws, capMonthly + 200)
    const draft = makeAvdCandidate(g)!
    expect(draft.grossMonthlyEUR).toBeCloseTo(capMonthly, 4)
    expect(draft.cappedToRemaining).toBe(true)
  })

  it('sizes to the full own-payment ceiling regardless of child allowances', () => {
    const ws = buildBerndWorkspace()
    ws.baseline.profile.childBirthYears = [2018]
    ws.baseline.assumptions.riester = []
    ws.baseline.assumptions.altersvorsorgedepot = []
    const capMonthly = maxAvdMonthlyOwnContribution(activeRules)
    const draft = makeAvdCandidate(buildGeneratorContext(ws, capMonthly + 100))!

    // Zulagen do not count towards the AltZertG ceiling.
    expect(draft.grossMonthlyEUR).toBe(capMonthly)
    expect(draft.cappedToRemaining).toBe(true)
    expect(
      (draft.newInstance as AltersvorsorgedepotInstance).eligibility.eligibleChildren,
    ).toBe(1)
  })

  it('starts the new contract in the first AV-Depot year, not in 2026', () => {
    const ws = buildBerndWorkspace()
    const g = buildGeneratorContext(ws, 200)
    const created = makeAvdCandidate(g)!.newInstance as AltersvorsorgedepotInstance
    expect(created.contractStartYear).toBe(activeRules.altersvorsorgedepot.productStartYear)
    expect(created.eligibility.ageAtContractStart).toBe(
      ws.baseline.profile.age + activeRules.altersvorsorgedepot.productStartYear - activeRules.year,
    )
  })

  it.each(['riester', 'altersvorsorgedepot'] as const)(
    'does not claim children already claimed by an existing %s contract', (product) => {
      const ws = buildBerndWorkspace()
      ws.baseline.profile.childBirthYears = [2018, 2020]
      const claimant = ws.baseline.assumptions[product][0]
      claimant.status = 'active'
      claimant.eligibility.claimsChildAllowance = true
      const draft = makeAvdCandidate(buildGeneratorContext(ws, 200))!
      const created = draft.newInstance as AltersvorsorgedepotInstance
      ws.baseline.assumptions.altersvorsorgedepot.push(created)
      const funding = buildPortfolioFunding(ws, activeRules)
      expect(created.eligibility.claimsChildAllowance).toBe(false)
      // 2027: one Kinderzulage per child for the saver, shared by the pooled
      // contracts (the switched Riester contract included), never doubled.
      const firstAvdYear = activeRules.altersvorsorgedepot.productStartYear - activeRules.year
      const total = [
        ...Object.values(funding.altersvorsorgedepotYearlyByInstanceId),
        ...Object.values(funding.riesterYearlyByInstanceId),
      ].reduce((sum, schedule) => sum + schedule[firstAvdYear].childAllowanceAnnual, 0)
      expect(total).toBeCloseTo(2 * activeRules.altersvorsorgedepot.childAllowanceMax, 8)
    },
  )

  it.each(['riester', 'altersvorsorgedepot'] as const)(
    'an unaccepted %s offer does not reserve child allowances', (product) => {
      const ws = buildBerndWorkspace()
      ws.baseline.profile.childBirthYears = [2018, 2020]
      const offer = ws.baseline.assumptions[product][0]
      ws.baseline.assumptions.riester = []
      ws.baseline.assumptions.altersvorsorgedepot = []
      offer.status = 'offered'
      offer.eligibility.claimsChildAllowance = true
      if (product === 'riester') ws.baseline.assumptions.riester.push(offer as typeof ws.baseline.assumptions.riester[number])
      else ws.baseline.assumptions.altersvorsorgedepot.push(offer as AltersvorsorgedepotInstance)
      const draft = makeAvdCandidate(buildGeneratorContext(ws, 200))!
      const created = draft.newInstance as AltersvorsorgedepotInstance
      ws.baseline.assumptions.altersvorsorgedepot.push(created)
      const funding = buildPortfolioFunding(ws, activeRules)
      expect(funding.altersvorsorgedepotByInstanceId[created.instanceId].childAllowanceAnnual).toBe(600)
    },
  )

  it('uses the age at the product start and keeps the full ceiling with a career-starter bonus', () => {
    const ws = buildBerndWorkspace()
    ws.baseline.profile.age = 23
    const cap = maxAvdMonthlyOwnContribution(activeRules)
    const draft = makeAvdCandidate(buildGeneratorContext(ws, cap + 100))!
    const created = draft.newInstance as AltersvorsorgedepotInstance

    expect(draft.grossMonthlyEUR).toBe(cap)
    expect(created.eligibility.ageAtContractStart).toBe(23 + avdFirstContributionYearIndex(activeRules))
    expect(created.eligibility.careerStarterBonusUsed).toBe(false)
  })

  it('does NOT clamp when marginal stays below the per-contract cap', () => {
    const ws = buildBerndWorkspace()
    const capMonthly = activeRules.altersvorsorgedepot.contractContributionCapAnnual / 12
    const g = buildGeneratorContext(ws, Math.min(200, capMonthly - 1))
    const draft = makeAvdCandidate(g)!
    expect(draft.cappedToRemaining).toBe(false)
  })
})

describe('makeAvdCandidate — reasons', () => {
  it('afterTaxLumpSum is null (≤30 % partial-capital cap under §22 Nr. 5)', () => {
    const ws = buildBerndWorkspace()
    const g = buildGeneratorContext(ws, 200)
    const draft = makeAvdCandidate(g)!
    expect(draft.candidateResult.afterTaxLumpSum).toBeNull()
  })
})

describe('makeAvdCandidate — ranking inputs', () => {
  it('gross == netCash (no accumulation tax leverage)', () => {
    const ws = buildBerndWorkspace()
    const g = buildGeneratorContext(ws, 250)
    const draft = makeAvdCandidate(g)!
    expect(draft.netCashOutEUR).toBe(draft.grossMonthlyEUR)
  })

  it('totalContributions = gross × 12 × contribution years from 2027', () => {
    const ws = buildBerndWorkspace()
    const g = buildGeneratorContext(ws, 250)
    const draft = makeAvdCandidate(g)!
    // No AV-Depot inflow in 2026.
    const contributionYears = g.yearsToRetirement -
      (activeRules.altersvorsorgedepot.productStartYear - activeRules.year)
    expect(draft.candidateResult.totalProductContributions).toBeCloseTo(
      draft.grossMonthlyEUR * 12 * contributionYears,
      1,
    )
  })

  it('mcInputs.monthlyContribution matches the sized contribution', () => {
    const ws = buildBerndWorkspace()
    const g = buildGeneratorContext(ws, 250)
    const draft = makeAvdCandidate(g)!
    expect(draft.mcInputs.monthlyContribution).toBeCloseTo(draft.grossMonthlyEUR, 6)
    expect(draft.mcInputs.totalFeeDecimal).toBeGreaterThanOrEqual(0)
  })

  it('candidateResult capital is positive and finite', () => {
    const ws = buildBerndWorkspace()
    const g = buildGeneratorContext(ws, 200)
    const draft = makeAvdCandidate(g)!
    expect(Number.isFinite(draft.candidateResult.capitalAtRetirement)).toBe(true)
    expect(draft.candidateResult.capitalAtRetirement).toBeGreaterThan(0)
  })
})

describe('makeAvdCandidate — materialized what-if effects', () => {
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

  it('appends a new AVD instance with monthlyOwnContribution = grossMonthlyEUR', () => {
    const ws = buildBerndWorkspace()
    const candidates = recommendNextEuro(buildInput(ws, 200))
    const cand = candidates.find((c) => c.productId === 'altersvorsorgedepot')
    expect(cand).toBeDefined()
    const whatIf = buildWhatIfFromCandidate(ws.baseline, cand!)
    expect(whatIf.assumptions.altersvorsorgedepot.length).toBe(
      ws.baseline.assumptions.altersvorsorgedepot.length + 1,
    )
    const added = whatIf.assumptions.altersvorsorgedepot[
      whatIf.assumptions.altersvorsorgedepot.length - 1
    ]
    expect(added.monthlyOwnContribution).toBeCloseTo(cand!.grossMonthlyEUR, 1)
    expect(added.status).toBe('active')
  })

  it('preserves the career-starter eligibility used to size a saved AVD candidate', () => {
    const ws = buildBerndWorkspace()
    ws.baseline.profile.age = 23
    const cap = maxAvdMonthlyOwnContribution(activeRules)
    const candidates = recommendNextEuro(buildInput(ws, cap + 100))
    const cand = candidates.find((c) => c.productId === 'altersvorsorgedepot')
    expect(cand).toBeDefined()

    const whatIf = buildWhatIfFromCandidate(ws.baseline, cand!)
    const added = whatIf.assumptions.altersvorsorgedepot.at(-1)!

    expect(added.monthlyOwnContribution).toBeCloseTo(cand!.grossMonthlyEUR, 8)
    // Age at the start of 2027, the first AV-Depot year.
    expect(added.eligibility.ageAtContractStart).toBe(23 + avdFirstContributionYearIndex(activeRules))
    expect(added.eligibility.careerStarterBonusUsed).toBe(false)
  })

  it('shares the saver bonus with an existing eligible contract instead of granting a second one', () => {
    const ws = buildBerndWorkspace()
    ws.baseline.profile.age = 23
    ws.baseline.assumptions.riester = []
    const existing = ws.baseline.assumptions.altersvorsorgedepot[0]
    existing.status = 'active'
    existing.monthlyOwnContribution = 100
    existing.eligibility = {
      ...existing.eligibility,
      directlyEligible: true,
      ageAtContractStart: 23,
      careerStarterBonusUsed: false,
    }

    const cap = maxAvdMonthlyOwnContribution(activeRules)
    const draft = makeAvdCandidate(buildGeneratorContext(ws, cap + 100))!
    const created = draft.newInstance as AltersvorsorgedepotInstance

    expect(draft.grossMonthlyEUR).toBe(cap)
    expect(created.eligibility.careerStarterBonusUsed).toBe(false)

    ws.baseline.assumptions.altersvorsorgedepot.push(created)
    const funding = buildPortfolioFunding(ws, activeRules)
    const funded = Object.values(funding.altersvorsorgedepotByInstanceId)
    // One bonus for the saver, split across both contracts by contribution share.
    expect(
      funded.reduce((sum, entry) => sum + entry.careerStarterBonusAnnual, 0),
    ).toBeCloseTo(activeRules.altersvorsorgedepot.careerStarterBonus, 8)
    expect(
      funding.altersvorsorgedepotByInstanceId[existing.instanceId].careerStarterBonusAnnual,
    ).toBeCloseTo(activeRules.altersvorsorgedepot.careerStarterBonus * 1_200 / (1_200 + cap * 12), 8)
  })

  it('carries historical career-starter use from a surrendered contract', () => {
    const ws = buildBerndWorkspace()
    ws.baseline.profile.age = 23
    ws.baseline.assumptions.riester = []
    const historical = ws.baseline.assumptions.altersvorsorgedepot[0]
    historical.status = 'surrendered'
    historical.eligibility = {
      ...historical.eligibility,
      directlyEligible: true,
      ageAtContractStart: 23,
      careerStarterBonusUsed: true,
    }

    const draft = makeAvdCandidate(buildGeneratorContext(ws, 100))!
    const created = draft.newInstance as AltersvorsorgedepotInstance

    expect(created.eligibility.careerStarterBonusUsed).toBe(true)
  })

  it('what-if carries origin=recommender', () => {
    const ws = buildBerndWorkspace()
    const candidates = recommendNextEuro(buildInput(ws, 200))
    const cand = candidates.find((c) => c.productId === 'altersvorsorgedepot')!
    const whatIf = buildWhatIfFromCandidate(ws.baseline, cand)
    expect(whatIf.origin).toBe('recommender')
  })
})
