import { describe, expect, it } from 'vitest'
import type { ProductId } from '../domain'
import type { Workspace } from '../domain/workspace'
import { PRODUCT_REGISTRY } from '../engine/productRegistry'
import { activeRules } from '../rules'
import { defaultWorkspace } from '../storage'
import { taxFreeLimitCopy, affordableContributionCopy, assumedContributionCopy } from '../content/assumedContributionCopy'
import { contributionFieldId, draftFieldState, draftFieldValue, newDraftFromWorkspace, patchDraftField, setDraftFieldUnknown } from '../features/inventory/contractDraft'
import { assumedContribution, assumedContributionReason, withAssumedTaxHistory, withEstimates } from './assumedDefaults'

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

  it('says where the amount comes from', () => {
    const reason = (id: ProductId, gross: number) => assumedContributionReason(id, workspaceOf(gross), draftOf(id, workspaceOf(gross)))
    expect(reason('etf', 50_000)).toBe(assumedContributionCopy.etf)
    expect(reason('etf', 20_000)).toBe(affordableContributionCopy)
    expect(reason('bav', 50_000)).toBe(assumedContributionCopy.bav)
    expect(reason('bav', 300_000)).toBe(taxFreeLimitCopy)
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
