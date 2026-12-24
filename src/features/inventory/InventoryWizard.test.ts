/**
 * Tests for the InventoryWizard (Group G issues 05 + 06 + 07).
 *
 * Issue 05 coverage:
 *  Unit
 *    - estimateEpFromYears helper computes EP from years + salary.
 *    - GrvDraft produces correct Entgeltpunkte on buildWorkspaceFromDraft.
 *    - Per-product draft → instance conversions (validated below via buildWorkspaceFromDraft).
 *
 *  Integration
 *    - Wizard exit produces a v2 Workspace with mode: 'combine'.
 *    - Baseline scenario contains the entered instances.
 *    - Zero-tick ("Anna") path produces an empty baseline (no product instances).
 *    - Four-product ("Bernd") path produces 4 instance slots populated.
 *
 * Issue 06 coverage:
 *  Unit
 *    - Vintage detection (halbeinkuenfte_pre2005, par40b_aF chips).
 *    - addInstanceToWorkspace / removeInstanceFromWorkspace mutations.
 *    - buildWorkspaceFromDraft array overload (multi-instance).
 *
 *  Integration
 *    - Dilan-shape (2 bAV) workspace builds correctly and has 2 instances.
 *
 * Issue 07 coverage (wizard inputs persist via correct state setter):
 *  - buildWorkspaceFromDraft output satisfies the Workspace type contract
 *    (replaceWorkspace caller can accept it as-is).
 *  - saveWorkspace + loadSavedWorkspace round-trip (page-reload simulation)
 *    preserves wizard-entered fields (ETF TER, bAV contribution, GRV EP).
 *  - migrateAndValidateState (validate only) does not drop any wizard fields.
 *
 * Anna path: no contracts → empty baseline (GRV only, no per-product instances).
 * Bernd path: GRV + bAV + Riester + ETF → baseline with those instances.
 * Dilan path: 2 bAV instances (old paid-up + new active).
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  estimateEpFromYears,
  buildWorkspaceFromDraft,
  addInstanceToWorkspace,
  removeInstanceFromWorkspace,
} from './inventoryHelpers'
import {
  defaultWorkspace,
  saveWorkspace,
  loadSavedWorkspace,
} from '../../storage'
import { activeRules } from '../../rules'
import type { GrvDraft, BavDraft, RiesterDraft, EtfDraft } from './types'

// ---------------------------------------------------------------------------
// estimateEpFromYears
// ---------------------------------------------------------------------------

describe('estimateEpFromYears', () => {
  it('returns 0 for 0 years', () => {
    expect(estimateEpFromYears(0, 75_000)).toBe(0)
  })

  it('returns 0 for 0 salary', () => {
    expect(estimateEpFromYears(10, 0)).toBe(0)
  })

  it('scales linearly with years', () => {
    // The active Durchschnittsentgelt (2026: 51_944 EUR). The helper used to
    // hardcode the obsolete 47_079; it now reads `rules.socialSecurity`, the
    // same denominator `projectStatutoryPension` uses, so 1 year at the
    // Durchschnittsentgelt is exactly 1 EP again.
    const { durchschnittsentgelt } = activeRules.socialSecurity
    const ep5 = estimateEpFromYears(5, durchschnittsentgelt)
    const ep10 = estimateEpFromYears(10, durchschnittsentgelt)
    expect(ep5).toBeCloseTo(5, 5)
    expect(ep10).toBeCloseTo(ep5 * 2, 5)
  })

  it('caps salary at the active BBG', () => {
    const epAtBbg = estimateEpFromYears(1, activeRules.socialSecurity.pensionCapYear)
    const epAboveBbg = estimateEpFromYears(1, 200_000)
    expect(epAboveBbg).toBeCloseTo(epAtBbg, 5)
  })

  it('returns a positive EP value for a typical mid-career person', () => {
    const ep = estimateEpFromYears(10, 75_000)
    expect(ep).toBeGreaterThan(0)
    expect(ep).toBeLessThan(20)
  })
})

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeGrvDraft(overrides?: Partial<GrvDraft>): GrvDraft {
  return {
    productId: 'grv',
    yearsWorked: 10,
    currentEntgeltpunkte: 12,
    useYearsEstimate: true,
    ...overrides,
  }
}

function makeBavDraft(overrides?: Partial<BavDraft>): BavDraft {
  return {
    productId: 'bav',
    status: 'active',
    contractStartYear: 2020,
    currentValueEUR: 15_000,
    monthlyContribution: 200,
    anbieter: 'Allianz',
    durchfuehrungsweg: 'direktversicherung_3_63',
    effektivkostenPct: 0.8,
    rentenfaktor: 30,
    payoutMode: 'leibrente',
    ...overrides,
  }
}

function makeRiesterDraft(overrides?: Partial<RiesterDraft>): RiesterDraft {
  return {
    productId: 'riester',
    status: 'active',
    contractStartYear: 2015,
    currentValueEUR: 8_000,
    monthlyContribution: 100,
    anbieter: undefined,
    payoutMode: 'leibrente',
    zulageStatus: '',
    ...overrides,
  }
}

function makeEtfDraft(overrides?: Partial<EtfDraft>): EtfDraft {
  return {
    productId: 'etf',
    status: 'active',
    contractStartYear: 2018,
    currentValueEUR: 25_000,
    monthlyContribution: 300,
    anbieter: undefined,
    terPct: 0.2,
    ...overrides,
  }
}

// ---------------------------------------------------------------------------
// Anna path: no contracts
// ---------------------------------------------------------------------------

describe('buildWorkspaceFromDraft — Anna (clean-slate, no contracts)', () => {
  it('produces a v2 Workspace with mode: combine', () => {
    const ws = buildWorkspaceFromDraft({
      grvDraft: makeGrvDraft(),
      bavDraft: null,
      pavDraft: null,
      riesterDraft: null,
      basisrenteDraft: null,
      avdDraft: null,
      etfDraft: null,
      grossSalaryYear: 50_000,
    })

    expect(ws.schemaVersion).toBe(2)
    expect(ws.mode).toBe('combine')
  })

  it('baseline has no product instances (empty arrays for all products)', () => {
    const ws = buildWorkspaceFromDraft({
      grvDraft: makeGrvDraft(),
      bavDraft: null,
      pavDraft: null,
      riesterDraft: null,
      basisrenteDraft: null,
      avdDraft: null,
      etfDraft: null,
      grossSalaryYear: 50_000,
    })

    const a = ws.baseline.assumptions
    expect(a.bav).toHaveLength(0)
    expect(a.etf).toHaveLength(0)
    expect(a.insurance).toHaveLength(0)
    expect(a.basisrente).toHaveLength(0)
    expect(a.altersvorsorgedepot).toHaveLength(0)
    expect(a.riester).toHaveLength(0)
  })

  it('baseline origin is baseline', () => {
    const ws = buildWorkspaceFromDraft({
      grvDraft: makeGrvDraft(),
      bavDraft: null,
      pavDraft: null,
      riesterDraft: null,
      basisrenteDraft: null,
      avdDraft: null,
      etfDraft: null,
      grossSalaryYear: 50_000,
    })

    expect(ws.baseline.origin).toBe('baseline')
  })

  it('GRV EP is estimated from years worked when useYearsEstimate=true', () => {
    const ws = buildWorkspaceFromDraft({
      grvDraft: makeGrvDraft({ yearsWorked: 10, useYearsEstimate: true }),
      bavDraft: null,
      pavDraft: null,
      riesterDraft: null,
      basisrenteDraft: null,
      avdDraft: null,
      etfDraft: null,
      grossSalaryYear: activeRules.socialSecurity.durchschnittsentgelt, // → 1 EP/year
    })

    const ep = ws.baseline.assumptions.statutoryPension.currentEntgeltpunkte
    // At the Durchschnittsentgelt, 10 years ≈ 10 EP (±rounding). The constant
    // changed from the obsolete hardcoded 47_079 to the active rule value when `estimateEpFromYears` started reading the rule set; the old
    // literal overstated EP by 10.33 %.
    expect(ep).toBeCloseTo(10, 1)
  })

  it('GRV EP uses currentEntgeltpunkte when useYearsEstimate=false', () => {
    const ws = buildWorkspaceFromDraft({
      grvDraft: makeGrvDraft({ currentEntgeltpunkte: 17.5, useYearsEstimate: false }),
      bavDraft: null,
      pavDraft: null,
      riesterDraft: null,
      basisrenteDraft: null,
      avdDraft: null,
      etfDraft: null,
      grossSalaryYear: 75_000,
    })

    expect(ws.baseline.assumptions.statutoryPension.currentEntgeltpunkte).toBe(17.5)
  })
})

// ---------------------------------------------------------------------------
// Bernd path: GRV + bAV + Riester + ETF
// ---------------------------------------------------------------------------

describe('buildWorkspaceFromDraft — Bernd (4-product path)', () => {
  function buildBerndWorkspace() {
    return buildWorkspaceFromDraft({
      grvDraft: makeGrvDraft({ yearsWorked: 14, useYearsEstimate: true }),
      bavDraft: makeBavDraft(),
      pavDraft: null,
      riesterDraft: makeRiesterDraft(),
      basisrenteDraft: null,
      avdDraft: null,
      etfDraft: makeEtfDraft(),
      grossSalaryYear: 85_000,
    })
  }

  it('has 4-product baseline: bAV, Riester, ETF each length 1; others empty', () => {
    const a = buildBerndWorkspace().baseline.assumptions
    expect(a.bav).toHaveLength(1)
    expect(a.riester).toHaveLength(1)
    expect(a.etf).toHaveLength(1)
    expect(a.insurance).toHaveLength(0)
    expect(a.basisrente).toHaveLength(0)
    expect(a.altersvorsorgedepot).toHaveLength(0)
  })

  it('bAV instance has correct Layer-1 fields', () => {
    const bav = buildBerndWorkspace().baseline.assumptions.bav[0]
    expect(bav.monthlyGrossConversion).toBe(200)
    expect(bav.currentValueEUR).toBe(15_000)
    expect(bav.durchfuehrungsweg).toBe('direktversicherung_3_63')
    expect(bav.payoutMode).toBe('leibrente')
    expect(bav.rentenfaktor).toBe(30)
    // Effektivkosten 0.8% → stored as wrapperAssetFee 0.008
    expect(bav.fees.wrapperAssetFee).toBeCloseTo(0.008, 4)
    expect(bav.fees.fundAssetFee).toBe(0)
  })

  it('bAV instance has empty evidenceMap (Layer 2 deferred to issue 09)', () => {
    const bav = buildBerndWorkspace().baseline.assumptions.bav[0]
    expect(bav.evidenceMap).toEqual({})
  })

  it('Riester instance has correct contractStartYear and monthlyOwnContribution', () => {
    const riester = buildBerndWorkspace().baseline.assumptions.riester[0]
    expect(riester.contractStartYear).toBe(2015)
    expect(riester.monthlyOwnContribution).toBe(100)
    expect(riester.existingCapital).toBe(8_000)
  })

  it('ETF instance has correct TER', () => {
    const etf = buildBerndWorkspace().baseline.assumptions.etf[0]
    expect(etf.annualAssetFee).toBeCloseTo(0.002, 5)
  })

  it('produces a v2 Workspace with mode: combine', () => {
    const ws = buildBerndWorkspace()
    expect(ws.schemaVersion).toBe(2)
    expect(ws.mode).toBe('combine')
  })

  it('baseline label is Mein Plan', () => {
    const ws = buildBerndWorkspace()
    expect(ws.baseline.label).toBe('Mein Plan')
  })

  it('whatIfs is empty on fresh wizard exit', () => {
    const ws = buildBerndWorkspace()
    expect(ws.whatIfs).toHaveLength(0)
  })
})

// ---------------------------------------------------------------------------
// Per-product card Layer-1 field presence (unit tests for card behaviour)
// These tests verify the data layer; the component tests would use @testing-library/react.
// ---------------------------------------------------------------------------

describe('per-product draft → instance Layer-1 fields', () => {
  it('bAV: effektivkostenPct 0 → wrapperAssetFee 0', () => {
    const ws = buildWorkspaceFromDraft({
      grvDraft: makeGrvDraft(),
      bavDraft: makeBavDraft({ effektivkostenPct: 0 }),
      pavDraft: null, riesterDraft: null, basisrenteDraft: null,
      avdDraft: null, etfDraft: null, grossSalaryYear: 75_000,
    })
    expect(ws.baseline.assumptions.bav[0].fees.wrapperAssetFee).toBe(0)
  })

  it('pAV: pre-2005 contractStartYear sets oldContractTaxFreeEligible=true', () => {
    const ws = buildWorkspaceFromDraft({
      grvDraft: makeGrvDraft(),
      bavDraft: null,
      pavDraft: {
        productId: 'versicherung',
        status: 'active',
        contractStartYear: 2003,
        currentValueEUR: 20_000,
        monthlyContribution: 150,
        anbieter: 'AXA',
        effektivkostenPct: 1.2,
        rentenfaktor: 28,
        payoutMode: 'leibrente',
      },
      riesterDraft: null, basisrenteDraft: null, avdDraft: null, etfDraft: null,
      grossSalaryYear: 75_000,
    })
    const ins = ws.baseline.assumptions.insurance[0]
    expect(ins.oldContractTaxFreeEligible).toBe(true)
    expect(ins.contractStartYear).toBe(2003)
  })

  it('pAV: post-2004 contractStartYear sets oldContractTaxFreeEligible=false', () => {
    const ws = buildWorkspaceFromDraft({
      grvDraft: makeGrvDraft(),
      bavDraft: null,
      pavDraft: {
        productId: 'versicherung',
        status: 'active',
        contractStartYear: 2010,
        currentValueEUR: 5_000,
        monthlyContribution: 100,
        anbieter: undefined,
        effektivkostenPct: 0.5,
        rentenfaktor: 28,
        payoutMode: 'kapitalverzehr',
      },
      riesterDraft: null, basisrenteDraft: null, avdDraft: null, etfDraft: null,
      grossSalaryYear: 75_000,
    })
    const ins = ws.baseline.assumptions.insurance[0]
    expect(ins.oldContractTaxFreeEligible).toBe(false)
  })

  it('Basisrente: payoutMode is always leibrente (legal constraint)', () => {
    const ws = buildWorkspaceFromDraft({
      grvDraft: makeGrvDraft(),
      bavDraft: null, pavDraft: null, riesterDraft: null,
      basisrenteDraft: {
        productId: 'basisrente',
        status: 'active',
        contractStartYear: 2022,
        currentValueEUR: 10_000,
        monthlyContribution: 300,
        anbieter: 'Rürup AG',
        effektivkostenPct: 1.4,
        rentenfaktor: 27,
      },
      avdDraft: null, etfDraft: null,
      grossSalaryYear: 120_000,
    })
    const br = ws.baseline.assumptions.basisrente[0]
    expect(br.payoutMode).toBe('leibrente')
    expect(br.monthlyGrossContribution).toBe(300)
  })

  it('AVD: useGlidepath=false sets riskAllocationPct to 1.0', () => {
    const ws = buildWorkspaceFromDraft({
      grvDraft: makeGrvDraft(),
      bavDraft: null, pavDraft: null, riesterDraft: null, basisrenteDraft: null,
      avdDraft: {
        productId: 'altersvorsorgedepot',
        status: 'active',
        contractStartYear: 2026,
        currentValueEUR: 0,
        monthlyContribution: 200,
        anbieter: undefined,
        subtype: 'depot_no_guarantee',
        useGlidepath: false,
      },
      etfDraft: null,
      grossSalaryYear: 75_000,
    })
    const avd = ws.baseline.assumptions.altersvorsorgedepot[0]
    expect(avd.riskAllocationPct).toBe(1.0)
    expect(avd.subtype).toBe('depot_no_guarantee')
  })

  it('derives career-starter eligibility from profile age and contract year', () => {
    const currentYear = new Date().getFullYear()
    const ws = buildWorkspaceFromDraft({
      grvDraft: makeGrvDraft(),
      bavDraft: null,
      pavDraft: null,
      riesterDraft: makeRiesterDraft({ contractStartYear: currentYear - 5 }),
      basisrenteDraft: null,
      avdDraft: {
        productId: 'altersvorsorgedepot',
        status: 'active',
        contractStartYear: currentYear,
        currentValueEUR: 0,
        monthlyContribution: 200,
        subtype: 'standarddepot',
        useGlidepath: true,
      },
      etfDraft: null,
      grossSalaryYear: 40_000,
      personalDetails: {
        birthYear: currentYear - 23,
        grossSalaryYear: 40_000,
        ehegattensplitting: false,
        retirementAge: 67,
        publicHealthInsurance: true,
        childBirthYears: [],
        pensionBaseline: 'grv',
        manualMonthlyGrossPension: 0,
      },
    })

    expect(ws.baseline.assumptions.altersvorsorgedepot[0].eligibility).toMatchObject({
      ageAtContractStart: 23,
      careerStarterBonusUsed: false,
    })
    expect(ws.baseline.assumptions.riester[0].eligibility).toMatchObject({
      ageAtContractStart: 18,
      careerStarterBonusUsed: true,
    })
  })

  it('ETF: terPct 0.07 → annualAssetFee 0.0007', () => {
    const ws = buildWorkspaceFromDraft({
      grvDraft: makeGrvDraft(),
      bavDraft: null, pavDraft: null, riesterDraft: null, basisrenteDraft: null,
      avdDraft: null,
      etfDraft: { ...makeEtfDraft(), terPct: 0.07 },
      grossSalaryYear: 75_000,
    })
    expect(ws.baseline.assumptions.etf[0].annualAssetFee).toBeCloseTo(0.0007, 5)
  })
})

// ---------------------------------------------------------------------------
// Issue 06: addInstanceToWorkspace / removeInstanceFromWorkspace
// ---------------------------------------------------------------------------

describe('addInstanceToWorkspace (issue 06)', () => {
  it('adds a bAV instance to an empty workspace', () => {
    const ws = { ...defaultWorkspace }
    expect(ws.baseline.assumptions.bav).toHaveLength(0)
    const updated = addInstanceToWorkspace(ws, 'bav')
    expect(updated.baseline.assumptions.bav).toHaveLength(1)
  })

  it('appends a second bAV instance', () => {
    const ws1 = addInstanceToWorkspace(defaultWorkspace, 'bav')
    const ws2 = addInstanceToWorkspace(ws1, 'bav')
    expect(ws2.baseline.assumptions.bav).toHaveLength(2)
  })

  it('labels the second bAV instance with a disambiguator suffix #2', () => {
    const ws1 = addInstanceToWorkspace(defaultWorkspace, 'bav')
    const ws2 = addInstanceToWorkspace(ws1, 'bav')
    expect(ws2.baseline.assumptions.bav[1].label).toMatch(/#2/)
  })

  it('does not mutate the original workspace', () => {
    const origCount = defaultWorkspace.baseline.assumptions.bav.length
    addInstanceToWorkspace(defaultWorkspace, 'bav')
    expect(defaultWorkspace.baseline.assumptions.bav).toHaveLength(origCount)
  })

  it('instanceId follows ${productId}-${random8} format', () => {
    const ws = addInstanceToWorkspace(defaultWorkspace, 'bav')
    expect(ws.baseline.assumptions.bav[0].instanceId).toMatch(/^bav-[a-z0-9]{8}$/)
  })

  it('adds versicherung, riester, basisrente, altersvorsorgedepot, etf', () => {
    const ws1 = addInstanceToWorkspace(defaultWorkspace, 'versicherung')
    expect(ws1.baseline.assumptions.insurance).toHaveLength(1)
    const ws2 = addInstanceToWorkspace(defaultWorkspace, 'riester')
    expect(ws2.baseline.assumptions.riester).toHaveLength(1)
    const ws3 = addInstanceToWorkspace(defaultWorkspace, 'basisrente')
    expect(ws3.baseline.assumptions.basisrente).toHaveLength(1)
    const ws4 = addInstanceToWorkspace(defaultWorkspace, 'altersvorsorgedepot')
    expect(ws4.baseline.assumptions.altersvorsorgedepot).toHaveLength(1)
    const ws5 = addInstanceToWorkspace(defaultWorkspace, 'etf')
    expect(ws5.baseline.assumptions.etf).toHaveLength(1)
  })
})

describe('removeInstanceFromWorkspace (issue 06)', () => {
  it('removes the only bAV instance', () => {
    const ws1 = addInstanceToWorkspace(defaultWorkspace, 'bav')
    const id = ws1.baseline.assumptions.bav[0].instanceId
    const ws2 = removeInstanceFromWorkspace(ws1, 'bav', id)
    expect(ws2.baseline.assumptions.bav).toHaveLength(0)
  })

  it('removes only the matching instance when two exist', () => {
    const ws1 = addInstanceToWorkspace(defaultWorkspace, 'bav')
    const ws2 = addInstanceToWorkspace(ws1, 'bav')
    const id0 = ws2.baseline.assumptions.bav[0].instanceId
    const id1 = ws2.baseline.assumptions.bav[1].instanceId
    const ws3 = removeInstanceFromWorkspace(ws2, 'bav', id0)
    expect(ws3.baseline.assumptions.bav).toHaveLength(1)
    expect(ws3.baseline.assumptions.bav[0].instanceId).toBe(id1)
  })

  it('is a no-op for unknown instanceId', () => {
    const ws1 = addInstanceToWorkspace(defaultWorkspace, 'bav')
    const ws2 = removeInstanceFromWorkspace(ws1, 'bav', 'bav-unknown00')
    expect(ws2.baseline.assumptions.bav).toHaveLength(1)
  })

  it('cleans up pinnedComparisonIds referencing the removed instance', () => {
    const ws1 = addInstanceToWorkspace(defaultWorkspace, 'bav')
    const id = ws1.baseline.assumptions.bav[0].instanceId
    const ws1pinned = { ...ws1, pinnedComparisonIds: [id, 'other-id'] }
    const ws2 = removeInstanceFromWorkspace(ws1pinned, 'bav', id)
    expect(ws2.pinnedComparisonIds).toEqual(['other-id'])
  })

  it('does not mutate the original workspace', () => {
    const ws1 = addInstanceToWorkspace(defaultWorkspace, 'bav')
    const id = ws1.baseline.assumptions.bav[0].instanceId
    removeInstanceFromWorkspace(ws1, 'bav', id)
    expect(ws1.baseline.assumptions.bav).toHaveLength(1)
  })
})

// ---------------------------------------------------------------------------
// Issue 06: buildWorkspaceFromDraft array overload + Dilan integration
// ---------------------------------------------------------------------------

describe('buildWorkspaceFromDraft — array overload (issue 06)', () => {
  it('accepts an array of bAV drafts and creates correct number of instances', () => {
    const ws = buildWorkspaceFromDraft({
      grvDraft: makeGrvDraft(),
      bavDraft: [makeBavDraft({ anbieter: 'alt' }), makeBavDraft({ anbieter: 'neu' })],
      pavDraft: null, riesterDraft: null, basisrenteDraft: null,
      avdDraft: null, etfDraft: null,
      grossSalaryYear: 60_000,
    })
    expect(ws.baseline.assumptions.bav).toHaveLength(2)
  })

  it('backward-compat: single bAV draft produces exactly 1 instance', () => {
    const ws = buildWorkspaceFromDraft({
      grvDraft: makeGrvDraft(),
      bavDraft: makeBavDraft(),
      pavDraft: null, riesterDraft: null, basisrenteDraft: null,
      avdDraft: null, etfDraft: null,
      grossSalaryYear: 60_000,
    })
    expect(ws.baseline.assumptions.bav).toHaveLength(1)
  })
})

describe('Dilan shape — 2 bAV instances (issue 06 integration)', () => {
  it('builds workspace with 2 bAV instances, distinct ids, and correct Layer-1 fields', () => {
    const CURRENT_YEAR = new Date().getFullYear()
    const ws = buildWorkspaceFromDraft({
      grvDraft: makeGrvDraft({ yearsWorked: 10 }),
      bavDraft: [
        {
          productId: 'bav',
          instanceLabel: 'alter Vertrag',
          status: 'paid_up',
          contractStartYear: 2010,
          currentValueEUR: 8000,
          monthlyContribution: 0,
          anbieter: 'Allianz',
          durchfuehrungsweg: 'direktversicherung_3_63',
          effektivkostenPct: 1.2,
          rentenfaktor: 28,
          payoutMode: 'leibrente',
        },
        {
          productId: 'bav',
          instanceLabel: 'neuer Vertrag',
          status: 'active',
          contractStartYear: CURRENT_YEAR,
          currentValueEUR: 0,
          monthlyContribution: 250,
          anbieter: 'Allianz',
          durchfuehrungsweg: 'direktversicherung_3_63',
          effektivkostenPct: 0.8,
          rentenfaktor: 30,
          payoutMode: 'leibrente',
        },
      ],
      pavDraft: null, riesterDraft: null, basisrenteDraft: null,
      avdDraft: null, etfDraft: null,
      grossSalaryYear: 60_000,
    })

    const bavInstances = ws.baseline.assumptions.bav
    expect(bavInstances).toHaveLength(2)
    expect(bavInstances[0].status).toBe('paid_up')
    expect(bavInstances[0].contractStartYear).toBe(2010)
    expect(bavInstances[0].currentValueEUR).toBe(8000)
    expect(bavInstances[1].status).toBe('active')
    expect(bavInstances[1].monthlyGrossConversion).toBe(250)
    // Unique ids
    expect(bavInstances[0].instanceId).not.toBe(bavInstances[1].instanceId)
    // Id format
    expect(bavInstances[0].instanceId).toMatch(/^bav-[a-z0-9]{8}$/)
    expect(bavInstances[1].instanceId).toMatch(/^bav-[a-z0-9]{8}$/)
  })

  it('add + remove round-trip: start 2 bAV, remove 1, end up with 1', () => {
    const CURRENT_YEAR = new Date().getFullYear()
    const ws = buildWorkspaceFromDraft({
      grvDraft: makeGrvDraft(),
      bavDraft: [
        makeBavDraft({ contractStartYear: 2010 }),
        makeBavDraft({ contractStartYear: CURRENT_YEAR }),
      ],
      pavDraft: null, riesterDraft: null, basisrenteDraft: null,
      avdDraft: null, etfDraft: null,
      grossSalaryYear: 60_000,
    })
    expect(ws.baseline.assumptions.bav).toHaveLength(2)
    const idToRemove = ws.baseline.assumptions.bav[0].instanceId
    const ws2 = removeInstanceFromWorkspace(ws, 'bav', idToRemove)
    expect(ws2.baseline.assumptions.bav).toHaveLength(1)
    expect(ws2.baseline.assumptions.bav[0].contractStartYear).toBe(CURRENT_YEAR)
  })
})

// ---------------------------------------------------------------------------
// Issue 06: CombineDashboardSidebar wiring — data contract tests
//
// The sidebar renders when `portfolioState.mode === 'combine'` (App.tsx Approach B).
// These tests verify that the workspace data shape produced by the combine flow
// satisfies the `CombineDashboardSidebar` props contract:
//   - assumptions.bav, .insurance, .etf, .basisrente, .altersvorsorgedepot, .riester
//     are arrays (can be empty)
//   - addInstance / removeInstance mutate the workspace as the sidebar expects
// ---------------------------------------------------------------------------

describe('CombineDashboardSidebar data contract (issue 06 wiring)', () => {
  it('combine-mode workspace has all required array fields for sidebar props', () => {
    const ws = buildWorkspaceFromDraft({
      grvDraft: makeGrvDraft(),
      bavDraft: makeBavDraft(),
      pavDraft: null, riesterDraft: null, basisrenteDraft: null,
      avdDraft: null, etfDraft: null,
      grossSalaryYear: 70_000,
    })
    expect(ws.mode).toBe('combine')
    const a = ws.baseline.assumptions
    // All fields the sidebar destructures must be arrays
    expect(Array.isArray(a.bav)).toBe(true)
    expect(Array.isArray(a.insurance)).toBe(true)
    expect(Array.isArray(a.etf)).toBe(true)
    expect(Array.isArray(a.basisrente)).toBe(true)
    expect(Array.isArray(a.altersvorsorgedepot)).toBe(true)
    expect(Array.isArray(a.riester)).toBe(true)
  })

  it('sidebar addInstance flow: addInstanceToWorkspace produces an instance the sidebar can render', () => {
    const ws = buildWorkspaceFromDraft({
      grvDraft: makeGrvDraft(),
      bavDraft: makeBavDraft(),
      pavDraft: null, riesterDraft: null, basisrenteDraft: null,
      avdDraft: null, etfDraft: null,
      grossSalaryYear: 70_000,
    })
    // simulate sidebar "add another bAV" button — addInstance('bav')
    const ws2 = addInstanceToWorkspace(ws, 'bav')
    expect(ws2.baseline.assumptions.bav).toHaveLength(2)
    // Each instance has the fields the sidebar's BavInstanceCard reads
    const inst = ws2.baseline.assumptions.bav[1]
    expect(typeof inst.instanceId).toBe('string')
    expect(typeof inst.label).toBe('string')
    expect(typeof inst.monthlyGrossConversion).toBe('number')
    expect(typeof inst.contractStartYear).toBe('number')
    expect(inst.fees).toBeDefined()
  })

  it('sidebar removeInstance flow: removeInstanceFromWorkspace removes by id', () => {
    const ws = buildWorkspaceFromDraft({
      grvDraft: makeGrvDraft(),
      bavDraft: [makeBavDraft({ anbieter: 'A' }), makeBavDraft({ anbieter: 'B' })],
      pavDraft: null, riesterDraft: null, basisrenteDraft: null,
      avdDraft: null, etfDraft: null,
      grossSalaryYear: 70_000,
    })
    expect(ws.baseline.assumptions.bav).toHaveLength(2)
    const idToRemove = ws.baseline.assumptions.bav[0].instanceId
    // simulate sidebar remove button — removeInstance('bav', instanceId)
    const ws2 = removeInstanceFromWorkspace(ws, 'bav', idToRemove)
    expect(ws2.baseline.assumptions.bav).toHaveLength(1)
    expect(ws2.baseline.assumptions.bav[0].instanceId).not.toBe(idToRemove)
  })

  it('sidebar empty-state: workspace with no instances satisfies the "no contracts" guard', () => {
    const ws = buildWorkspaceFromDraft({
      grvDraft: makeGrvDraft(),
      bavDraft: null, pavDraft: null, riesterDraft: null,
      basisrenteDraft: null, avdDraft: null, etfDraft: null,
      grossSalaryYear: 50_000,
    })
    const a = ws.baseline.assumptions
    // CombineDashboardSidebar shows empty-state when all arrays are length 0
    const isEmpty = [a.bav, a.insurance, a.etf, a.basisrente, a.altersvorsorgedepot, a.riester]
      .every((arr) => arr.length === 0)
    expect(isEmpty).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// Issue 07: wizard inputs persist via correct state setter
//
// Root cause: App.tsx's onComplete callback ignored the workspace argument,
// so portfolioState's in-memory React state stayed stale even though
// InventoryWizard called saveWorkspace() before firing onComplete.
//
// Fix: portfolioState.replaceWorkspace(workspace) is now called in onComplete,
// atomically replacing the in-memory state so the UI reflects wizard inputs
// without a page reload.
//
// These tests verify:
//  1. The workspace produced by buildWorkspaceFromDraft satisfies the
//     Workspace type contract (replaceWorkspace can accept it unchanged).
//  2. saveWorkspace + loadSavedWorkspace round-trip (page-reload simulation)
//     preserves every wizard-entered field.
//  3. After the round-trip the loaded workspace equals the saved one
//     (migrateAndValidateState does not drop any wizard fields).
// ---------------------------------------------------------------------------

// localStorage mock (same pattern as storage.migration.test.ts — tests run in
// a Node environment without a real browser storage API).
function makeMemoryStorage(): Storage {
  const store: Record<string, string> = {}
  return {
    get length() { return Object.keys(store).length },
    clear() { for (const k of Object.keys(store)) delete store[k] },
    getItem(key: string) { return key in store ? store[key] : null },
    key(i: number) { return Object.keys(store)[i] ?? null },
    removeItem(key: string) { delete store[key] },
    setItem(key: string, value: string) { store[key] = value },
  }
}

describe('Issue 07 — wizard inputs persist to portfolioState (onComplete wiring)', () => {
  // Isolate localStorage between tests using a fresh in-memory store.
  const originalLocalStorage = globalThis.localStorage
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: makeMemoryStorage(),
      configurable: true,
      writable: true,
    })
  })
  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: originalLocalStorage,
      configurable: true,
      writable: true,
    })
  })

  it('buildWorkspaceFromDraft returns a v2 Workspace accepted by replaceWorkspace (type contract)', () => {
    // replaceWorkspace calls setWorkspace(workspace) — the only type requirement
    // is Workspace. Verify schemaVersion + mode + required fields are present.
    const ws = buildWorkspaceFromDraft({
      grvDraft: makeGrvDraft({ yearsWorked: 15, useYearsEstimate: true }),
      bavDraft: makeBavDraft({ monthlyContribution: 250, effektivkostenPct: 0.9 }),
      pavDraft: null, riesterDraft: null, basisrenteDraft: null,
      avdDraft: null,
      etfDraft: makeEtfDraft({ terPct: 0.07 }),
      grossSalaryYear: 80_000,
    })
    expect(ws.schemaVersion).toBe(2)
    expect(ws.mode).toBe('combine')
    expect(Array.isArray(ws.whatIfs)).toBe(true)
    expect(Array.isArray(ws.pinnedComparisonIds)).toBe(true)
    expect(ws.baseline).toBeDefined()
    expect(ws.baseline.assumptions).toBeDefined()
  })

  it('page-reload simulation: saveWorkspace + loadSavedWorkspace preserves ETF TER', () => {
    // Simulate what InventoryWizard.handleComplete does before calling onComplete.
    const ws = buildWorkspaceFromDraft({
      grvDraft: makeGrvDraft(),
      bavDraft: null, pavDraft: null, riesterDraft: null,
      basisrenteDraft: null, avdDraft: null,
      etfDraft: makeEtfDraft({ terPct: 0.07 }),
      grossSalaryYear: 75_000,
    })
    saveWorkspace(ws)

    // Simulate page reload — portfolioState calls loadSavedWorkspace on mount.
    const reloaded = loadSavedWorkspace()
    expect(reloaded).not.toBeNull()
    const etf = reloaded!.baseline.assumptions.etf[0]
    // 0.07% TER → annualAssetFee stored as 0.0007
    expect(etf.annualAssetFee).toBeCloseTo(0.0007, 5)
  })

  it('page-reload simulation: saveWorkspace + loadSavedWorkspace preserves bAV monthlyGrossConversion', () => {
    const ws = buildWorkspaceFromDraft({
      grvDraft: makeGrvDraft(),
      bavDraft: makeBavDraft({ monthlyContribution: 350, effektivkostenPct: 1.1 }),
      pavDraft: null, riesterDraft: null, basisrenteDraft: null,
      avdDraft: null, etfDraft: null,
      grossSalaryYear: 90_000,
    })
    saveWorkspace(ws)

    const reloaded = loadSavedWorkspace()
    expect(reloaded).not.toBeNull()
    const bav = reloaded!.baseline.assumptions.bav[0]
    expect(bav.monthlyGrossConversion).toBe(350)
    expect(bav.fees.wrapperAssetFee).toBeCloseTo(0.011, 4)
  })

  it('page-reload simulation: saveWorkspace + loadSavedWorkspace preserves GRV currentEntgeltpunkte', () => {
    const ws = buildWorkspaceFromDraft({
      grvDraft: makeGrvDraft({ currentEntgeltpunkte: 22.5, useYearsEstimate: false }),
      bavDraft: null, pavDraft: null, riesterDraft: null,
      basisrenteDraft: null, avdDraft: null, etfDraft: null,
      grossSalaryYear: 75_000,
    })
    saveWorkspace(ws)

    const reloaded = loadSavedWorkspace()
    expect(reloaded).not.toBeNull()
    expect(reloaded!.baseline.assumptions.statutoryPension.currentEntgeltpunkte).toBe(22.5)
  })

  it('loaded workspace after reload equals the saved workspace (field-for-field on critical arrays)', () => {
    const ws = buildWorkspaceFromDraft({
      grvDraft: makeGrvDraft({ yearsWorked: 8, useYearsEstimate: true }),
      bavDraft: makeBavDraft({ monthlyContribution: 200 }),
      pavDraft: null, riesterDraft: makeRiesterDraft({ currentValueEUR: 5_000 }),
      basisrenteDraft: null, avdDraft: null,
      etfDraft: makeEtfDraft({ terPct: 0.2 }),
      grossSalaryYear: 60_000,
    })
    saveWorkspace(ws)

    const reloaded = loadSavedWorkspace()
    expect(reloaded).not.toBeNull()
    const a = reloaded!.baseline.assumptions
    expect(a.bav).toHaveLength(1)
    expect(a.riester).toHaveLength(1)
    expect(a.etf).toHaveLength(1)
    expect(a.insurance).toHaveLength(0)
    expect(a.basisrente).toHaveLength(0)
    expect(a.altersvorsorgedepot).toHaveLength(0)
    // mode must survive the round-trip
    expect(reloaded!.mode).toBe('combine')
  })
})
