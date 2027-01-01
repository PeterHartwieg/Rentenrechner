import { describe, expect, it } from 'vitest'
import type { ProductId } from '../domain'
import type { Workspace } from '../domain/workspace'
import { PRODUCT_REGISTRY } from '../engine/productRegistry'
import { activeRules } from '../rules'
import { defaultWorkspace } from '../storage'
import { taxFreeLimitCopy, affordableContributionCopy, assumedContributionCopy } from '../content/assumedContributionCopy'
import { contributionFieldId, draftFieldState, draftFromInstance, draftFieldValue, newDraftFromWorkspace, patchDraftField, setDraftFieldUnknown } from '../features/inventory/contractDraft'
import { INVENTORY_PRODUCT_REGISTRY } from '../features/inventory/inventoryProductRegistry'
import type { BavInstance, EtfInstance, RiesterInstance } from '../domain/instances'
import {
  applyInstanceEdit, assumedContribution, assumedContributionReason, effectiveEmployerSubsidyShare, withAssumedTaxHistory, withEstimates,
} from './assumedDefaults'
import { listWorkspaceInstances } from './resultReadiness'
import { quickContract } from './quickPlan'
import { runCombineSimulation } from './useCombineSimulation'

const PRODUCT_IDS = PRODUCT_REGISTRY.map(({ metadata }) => metadata.id)

function workspaceOf(grossSalaryYear: number, childBirthYears: number[] = []): Workspace {
  const workspace = structuredClone(defaultWorkspace)
  Object.assign(workspace.baseline.profile, { age: 35, grossSalaryYear, childBirthYears })
  return workspace
}
const draftOf = (id: ProductId, workspace = workspaceOf(50_000)) => newDraftFromWorkspace(id, workspace)
const amounts = (workspace: Workspace) => Object.fromEntries(
  PRODUCT_IDS.map((id) => [id, assumedContribution(id, workspace, draftOf(id, workspace))]))

describe('assumedContribution', () => {
  it('starts every product type at a likely amount of its own', () => {
    expect(amounts(workspaceOf(50_000))).toEqual({
      etf: 175, bav: 125, versicherung: 100, basisrente: 200, altersvorsorgedepot: 150, riester: 155,
    })
  })

  it('stays affordable on a small income, and keeps the Riester amount the allowances need', () => {
    const small = amounts(workspaceOf(20_000))
    expect(small).toMatchObject({ etf: 85, basisrente: 85, altersvorsorgedepot: 85, bav: 50 })
    for (const amount of Object.values(small)) expect(amount).toBeGreaterThan(0)
    expect(amounts(workspaceOf(3_000)).etf).toBe(25)
  })

  it('follows the rules in force, not a copy of them', () => {
    const { altersvorsorgedepot, bav, riester, socialSecurity } = activeRules
    expect(amounts(workspaceOf(50_000)).altersvorsorgedepot * 12).toBe(altersvorsorgedepot.basicAllowanceTier2MaxContribution)
    const rich = amounts(workspaceOf(300_000))
    expect(rich.bav * 12).toBeLessThanOrEqual(socialSecurity.pensionCapYear * bav.socialSecurityFreePctOfPensionCap)
    expect(rich.riester * 12).toBeLessThanOrEqual(riester.annualCapInclAllowances)
    // Children raise the allowance, so less has to come from the saver.
    expect(amounts(workspaceOf(50_000, [2015, 2018])).riester).toBeLessThan(155)
  })

})

/** The plan after adding these products at `gross`, as the result page does. */
function planWith(gross: number, ...ids: ProductId[]): Workspace {
  const workspace = workspaceOf(gross)
  workspace.mode = 'combine'
  for (const id of ids) {
    const key = INVENTORY_PRODUCT_REGISTRY[id].wsKey
    const list = workspace.baseline.assumptions[key] as unknown[]
    list.push(quickContract(id, workspace))
  }
  return workspace
}
const fundingOf = (workspace: Workspace) => runCombineSimulation(workspace, activeRules).portfolioFunding
function reasonIn(workspace: Workspace, id: ProductId): string | undefined {
  const { instance } = listWorkspaceInstances(workspace.baseline.assumptions).find(({ productId }) => productId === id)!
  return assumedContributionReason(id, workspace, draftFromInstance(id, instance), fundingOf(workspace))
}

describe('assumedContributionReason', () => {
  it('says where the amount comes from', () => {
    for (const id of PRODUCT_IDS) expect(reasonIn(planWith(50_000, id), id), id).toBe(assumedContributionCopy[id])
    expect(reasonIn(planWith(20_000, 'etf'), 'etf')).toBe(affordableContributionCopy)
    expect(reasonIn(planWith(300_000, 'bav'), 'bav')).toBe(taxFreeLimitCopy)
  })

  it.each<[ProductId, number, number]>([
    ['etf', 50_000, 20_000], ['etf', 20_000, 50_000], ['bav', 50_000, 90_000], ['bav', 90_000, 50_000],
    ['riester', 20_000, 60_000], ['riester', 50_000, 90_000], ['altersvorsorgedepot', 20_000, 50_000],
  ])('is dropped for %s when the income goes from %i to %i, and the amount stays', (id, before, after) => {
    const workspace = planWith(before, id)
    expect(reasonIn(workspace, id)).toBeDefined()
    workspace.baseline.profile.grossSalaryYear = after
    expect(reasonIn(workspace, id)).toBeUndefined()
    workspace.baseline.profile.grossSalaryYear = before
    expect(reasonIn(workspace, id)).toBeDefined()
  })

  it('names no allowance the calculation does not grant, even for an unchanged amount', () => {
    const riester = planWith(50_000, 'riester')
    riester.baseline.assumptions.riester[0].eligibility.priorYearRelevantIncome = 60_000
    expect(reasonIn(riester, 'riester')).toBeUndefined()
    // A new Altersvorsorgedepot moves the saver to the new law.
    expect(reasonIn(planWith(50_000, 'riester', 'altersvorsorgedepot'), 'riester')).toBeUndefined()
    // Two contracts share one basic allowance.
    expect(reasonIn(planWith(50_000, 'altersvorsorgedepot', 'altersvorsorgedepot'), 'altersvorsorgedepot')).toBeUndefined()
    // Together they leave the range free of social contributions.
    expect(reasonIn(planWith(300_000, 'bav', 'bav'), 'bav')).toBeUndefined()
  })

  it('does not call the smallest contribution a share it is not', () => {
    expect(reasonIn(planWith(3_000, 'etf'), 'etf')).toBeUndefined()
  })
})

describe('effectiveEmployerSubsidyShare', () => {
  const share = (gross: number, patch: Partial<BavInstance> = {}) => {
    const workspace = planWith(gross, 'bav')
    Object.assign(workspace.baseline.assumptions.bav[0], patch)
    return effectiveEmployerSubsidyShare(workspace.baseline.assumptions.bav[0].instanceId, fundingOf(workspace))
  }

  it('is the statutory rate only while the employer saves that much', () => {
    expect(share(50_000)).toBeCloseTo(activeRules.bav.statutoryEmployerSubsidyPct, 6)
    expect(share(80_000)).toBeGreaterThan(0.09)
    expect(share(80_000)).toBeLessThan(0.12)
    expect(share(130_000)).toBe(0)
  })

  it('is zero on a route without the claim, and nothing without a contribution', () => {
    expect(share(50_000, { durchfuehrungsweg: 'direktzusage' })).toBe(0)
    expect(share(50_000, { status: 'paid_up' })).toBeNull()
  })
})

describe('applyInstanceEdit', () => {
  const etf = (balance = 10_000) => applyInstanceEdit('etf',
    quickContract('etf', workspaceOf(50_000)) as EtfInstance, { currentValueEUR: balance }, false)

  it('marks what was edited, and only that, and lets the estimate follow the balance', () => {
    const start = etf()
    expect(start).toMatchObject({ historicalCostBasisEUR: 8_000, inputStatus: { currentValueEUR: 'entered', monthlyContribution: 'assumed' } })
    const next = applyInstanceEdit('etf', applyInstanceEdit('etf', start, { monthlyContribution: 300 }, false), { currentValueEUR: 20_000 }, false)
    expect(next).toMatchObject({
      monthlyContribution: 300, currentValueEUR: 20_000, historicalCostBasisEUR: 16_000,
      inputStatus: { monthlyContribution: 'entered', historicalCostBasisEUR: 'assumed', annualAssetFee: 'assumed' },
    })
  })

  it.each(['entered', 'document'] as const)('keeps a tax history that is %s', (status) => {
    const start = etf()
    const answered = { ...start, historicalCostBasisEUR: 9_999, inputStatus: { ...start.inputStatus, historicalCostBasisEUR: status } }
    expect(applyInstanceEdit('etf', answered, { currentValueEUR: 20_000 }, false))
      .toMatchObject({ historicalCostBasisEUR: 9_999, inputStatus: { historicalCostBasisEUR: status } })
  })

  it('finds the edited field in a group and keeps what has no field of its own', () => {
    const start = quickContract('riester', workspaceOf(50_000)) as RiesterInstance
    const next = applyInstanceEdit('riester', start, { ownedBy: 'partner',
      eligibility: { ...start.eligibility, ageAtContractStart: 22, priorYearRelevantIncome: 41_000 } }, false)
    expect(next).toMatchObject({ ownedBy: 'partner', existingCapital: start.existingCapital,
      eligibility: { ageAtContractStart: 22, priorYearRelevantIncome: 41_000 } })
    expect(next.inputStatus?.['eligibility.ageAtContractStart']).toBe('entered')
    expect(next.inputStatus?.['eligibility.directlyEligible']).toBe('assumed')
  })
})

describe('withAssumedTaxHistory', () => {
  it('estimates only what nobody answered', () => {
    const draft = patchDraftField(draftOf('etf'), 'currentValueEUR', 10_000)
    const estimated = withAssumedTaxHistory(draft)
    expect(draftFieldValue(estimated, 'historicalCostBasisEUR')).toBe(8_000)
    expect(draftFieldState(estimated, 'historicalCostBasisEUR')).toBe('assumed')
    expect(draftFieldState(estimated, 'historicalVorabpauschaleEUR')).toBe('assumed')
    const answered = patchDraftField(estimated, 'historicalCostBasisEUR', 9_999)
    expect(draftFieldValue(withAssumedTaxHistory(answered), 'historicalCostBasisEUR')).toBe(9_999)
  })

  it('leaves a contract without a known balance alone', () => {
    const draft = setDraftFieldUnknown(draftOf('etf'), 'currentValueEUR')
    expect(withAssumedTaxHistory(draft)).toBe(draft)
  })
})

describe('withEstimates', () => {
  it('answers an unknown contribution and tax history, marked as assumed', () => {
    const workspace = workspaceOf(50_000)
    const id = contributionFieldId('etf')
    const draft = setDraftFieldUnknown(patchDraftField(draftOf('etf'), 'currentValueEUR', 5_000), id)
    const next = withEstimates(draft, workspace)
    expect(draftFieldValue(next, id)).toBe(175)
    expect(draftFieldState(next, id)).toBe('assumed')
    expect(draftFieldValue(next, 'historicalCostBasisEUR')).toBe(4_000)
    // An answer stays an answer.
    const typed = patchDraftField(next, id, 40)
    expect(draftFieldValue(withEstimates(typed, workspace), id)).toBe(40)
  })
})
