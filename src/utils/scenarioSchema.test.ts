import { describe, expect, it } from 'vitest'
import { defaultAssumptions, defaultProfile } from '../data/defaultScenario'
import { buildStateJson, buildWorkspaceJson, migrateV1ToV2, parseStateFromJson, parseWorkspaceJson } from '../storage'
import type { StatutoryPensionAssumptions } from '../domain'
import { runCombineSimulation } from '../app/useCombineSimulation'
import { selectPlanSummary } from '../app/planSummary'
import { selectResultReadiness } from '../app/resultReadiness'
import { de2026Rules } from '../rules/de2026'
import {
  MAX_MANUAL_MONTHLY_GROSS,
  validateAssumptions,
  validateProfile,
  validateReturnScenarios,
  validateState,
  validateWhatIfScenario,
  validateWorkspace,
  validateWorkspaceAssumptions,
} from './scenarioSchema'
import type { Workspace, WhatIfScenario } from '../domain/workspace'

describe('validateProfile', () => {
  it('accepts the default profile', () => {
    expect(validateProfile(defaultProfile)).not.toBeNull()
  })

  it('rejects null/non-objects', () => {
    expect(validateProfile(null)).toBeNull()
    expect(validateProfile(42)).toBeNull()
    expect(validateProfile('x')).toBeNull()
  })

  it('rejects NaN/Infinity in numeric fields', () => {
    expect(validateProfile({ ...defaultProfile, age: Number.NaN })).toBeNull()
    expect(validateProfile({ ...defaultProfile, age: Number.POSITIVE_INFINITY })).toBeNull()
    expect(validateProfile({ ...defaultProfile, grossSalaryYear: Number.NaN })).toBeNull()
    expect(validateProfile({ ...defaultProfile, retirementAge: Number.NaN })).toBeNull()
    expect(validateProfile({ ...defaultProfile, healthAdditionalContributionPct: Number.POSITIVE_INFINITY })).toBeNull()
  })

  it('rejects negative age and negative salary', () => {
    expect(validateProfile({ ...defaultProfile, age: -1 })).toBeNull()
    expect(validateProfile({ ...defaultProfile, grossSalaryYear: -1 })).toBeNull()
  })

  it('rejects retirementAge < age', () => {
    expect(validateProfile({ ...defaultProfile, age: 70, retirementAge: 65 })).toBeNull()
  })

  it('rejects retirementAge > 120', () => {
    expect(validateProfile({ ...defaultProfile, retirementAge: 121 })).toBeNull()
  })

  it('rejects invalid childBirthYears', () => {
    // not an array
    expect(validateProfile({ ...defaultProfile, childBirthYears: 2 as unknown as number[] })).toBeNull()
    // birth year out of valid range
    expect(validateProfile({ ...defaultProfile, childBirthYears: [1800] })).toBeNull()
    // non-integer birth year
    expect(validateProfile({ ...defaultProfile, childBirthYears: [2005.5] })).toBeNull()
    // more than 20 children
    expect(validateProfile({ ...defaultProfile, childBirthYears: Array(21).fill(2000) })).toBeNull()
  })

  it('accepts valid childBirthYears including over-25 children', () => {
    expect(validateProfile({ ...defaultProfile, childBirthYears: [] })).not.toBeNull()
    expect(validateProfile({ ...defaultProfile, childBirthYears: [1990, 2010] })).not.toBeNull()
  })

  it('accepts taxClass 1 through 6', () => {
    for (const taxClass of [1, 2, 3, 4, 5, 6] as const) {
      expect(validateProfile({ ...defaultProfile, taxClass })).not.toBeNull()
    }
  })

  it('rejects taxClass outside 1 through 6', () => {
    expect(validateProfile({ ...defaultProfile, taxClass: 0 as unknown as 1 })).toBeNull()
    expect(validateProfile({ ...defaultProfile, taxClass: 7 as unknown as 1 })).toBeNull()
  })

  it('rejects healthAdditionalContributionPct out of [0,10]', () => {
    expect(validateProfile({ ...defaultProfile, healthAdditionalContributionPct: -0.1 })).toBeNull()
    expect(validateProfile({ ...defaultProfile, healthAdditionalContributionPct: 10.5 })).toBeNull()
  })
})

describe('validateReturnScenarios', () => {
  it('accepts the default array', () => {
    expect(validateReturnScenarios(defaultAssumptions.returnScenarios)).not.toBeNull()
  })

  it('rejects non-arrays', () => {
    expect(validateReturnScenarios({})).toBeNull()
    expect(validateReturnScenarios(null)).toBeNull()
  })

  it('rejects empty arrays', () => {
    expect(validateReturnScenarios([])).toBeNull()
  })

  it('rejects arrays > 10', () => {
    const big = Array.from({ length: 11 }, (_, i) => ({
      id: 'basis',
      label: `s${i}`,
      annualReturn: 0.05,
    }))
    expect(validateReturnScenarios(big)).toBeNull()
  })

  it('rejects duplicate ids', () => {
    expect(
      validateReturnScenarios([
        { id: 'basis', label: 'a', annualReturn: 0.04 },
        { id: 'basis', label: 'b', annualReturn: 0.05 },
      ]),
    ).toBeNull()
  })

  it('rejects unknown ids', () => {
    expect(
      validateReturnScenarios([{ id: 'aggressiv', label: 'x', annualReturn: 0.05 }]),
    ).toBeNull()
  })

  it('rejects non-finite annualReturn', () => {
    expect(
      validateReturnScenarios([{ id: 'basis', label: 'b', annualReturn: Number.NaN }]),
    ).toBeNull()
    expect(
      validateReturnScenarios([{ id: 'basis', label: 'b', annualReturn: Number.POSITIVE_INFINITY }]),
    ).toBeNull()
  })

  it('rejects annualReturn out of [-0.5, 0.5]', () => {
    expect(
      validateReturnScenarios([{ id: 'basis', label: 'b', annualReturn: 0.51 }]),
    ).toBeNull()
    expect(
      validateReturnScenarios([{ id: 'basis', label: 'b', annualReturn: -0.51 }]),
    ).toBeNull()
  })

  it('rejects empty label', () => {
    expect(
      validateReturnScenarios([{ id: 'basis', label: '', annualReturn: 0.05 }]),
    ).toBeNull()
  })
})

describe('validateAssumptions', () => {
  it('accepts the default assumptions', () => {
    expect(validateAssumptions(defaultAssumptions)).not.toBeNull()
  })

  it('rejects inflationRate out of [-0.10, 0.20]', () => {
    expect(validateAssumptions({ ...defaultAssumptions, inflationRate: 0.21 })).toBeNull()
    expect(validateAssumptions({ ...defaultAssumptions, inflationRate: -0.11 })).toBeNull()
    expect(validateAssumptions({ ...defaultAssumptions, inflationRate: Number.NaN })).toBeNull()
  })

  it('rejects retirementEndAge > 120', () => {
    expect(validateAssumptions({ ...defaultAssumptions, retirementEndAge: 121 })).toBeNull()
  })

  it('rejects invalid Monte Carlo settings', () => {
    expect(
      validateAssumptions({
        ...defaultAssumptions,
        monteCarlo: { ...defaultAssumptions.monteCarlo, runs: 99 },
      }),
    ).toBeNull()
    expect(
      validateAssumptions({
        ...defaultAssumptions,
        monteCarlo: { ...defaultAssumptions.monteCarlo, runs: 5001 },
      }),
    ).toBeNull()
    expect(
      validateAssumptions({
        ...defaultAssumptions,
        monteCarlo: { ...defaultAssumptions.monteCarlo, annualVolatility: 0.61 },
      }),
    ).toBeNull()
    expect(
      validateAssumptions({
        ...defaultAssumptions,
        monteCarlo: { ...defaultAssumptions.monteCarlo, seed: 0 },
      }),
    ).toBeNull()
    expect(
      validateAssumptions({
        ...defaultAssumptions,
        monteCarlo: { ...defaultAssumptions.monteCarlo, enabled: 'yes' as never },
      }),
    ).toBeNull()
  })

  it('rejects invalid capital guarantee settings', () => {
    expect(
      validateAssumptions({
        ...defaultAssumptions,
        insurance: {
          ...defaultAssumptions.insurance,
          capitalGuarantee: {
            ...defaultAssumptions.insurance.capitalGuarantee,
            floorPctOfContributions: 1.01,
          },
        },
      }),
    ).toBeNull()
    expect(
      validateAssumptions({
        ...defaultAssumptions,
        riester: {
          ...defaultAssumptions.riester,
          capitalGuarantee: {
            ...defaultAssumptions.riester.capitalGuarantee,
            enabled: 'yes' as never,
          },
        },
      }),
    ).toBeNull()
  })

  it('rejects unknown equityPartialExemption', () => {
    expect(
      validateAssumptions({
        ...defaultAssumptions,
        etf: { ...defaultAssumptions.etf, equityPartialExemption: 0.5 },
      }),
    ).toBeNull()
  })

  it('accepts each allowed equityPartialExemption', () => {
    for (const v of [0, 0.15, 0.3, 0.6, 0.8]) {
      expect(
        validateAssumptions({
          ...defaultAssumptions,
          etf: { ...defaultAssumptions.etf, equityPartialExemption: v },
        }),
      ).not.toBeNull()
    }
  })

  it('rejects fee > 0.5', () => {
    expect(
      validateAssumptions({
        ...defaultAssumptions,
        bav: {
          ...defaultAssumptions.bav,
          fees: { ...defaultAssumptions.bav.fees, wrapperAssetFee: 0.51 },
        },
      }),
    ).toBeNull()
    expect(
      validateAssumptions({
        ...defaultAssumptions,
        insurance: {
          ...defaultAssumptions.insurance,
          fees: { ...defaultAssumptions.insurance.fees, contributionFee: 0.51 },
        },
      }),
    ).toBeNull()
  })

  it('rejects negative fee', () => {
    expect(
      validateAssumptions({
        ...defaultAssumptions,
        bav: {
          ...defaultAssumptions.bav,
          fees: { ...defaultAssumptions.bav.fees, acquisitionCostPct: -0.01 },
        },
      }),
    ).toBeNull()
  })

  it('rejects acquisitionCostSpreadYears out of [1, 50] or non-integer', () => {
    expect(
      validateAssumptions({
        ...defaultAssumptions,
        bav: {
          ...defaultAssumptions.bav,
          fees: { ...defaultAssumptions.bav.fees, acquisitionCostSpreadYears: 0 },
        },
      }),
    ).toBeNull()
    expect(
      validateAssumptions({
        ...defaultAssumptions,
        bav: {
          ...defaultAssumptions.bav,
          fees: { ...defaultAssumptions.bav.fees, acquisitionCostSpreadYears: 51 },
        },
      }),
    ).toBeNull()
    expect(
      validateAssumptions({
        ...defaultAssumptions,
        bav: {
          ...defaultAssumptions.bav,
          fees: { ...defaultAssumptions.bav.fees, acquisitionCostSpreadYears: 5.5 },
        },
      }),
    ).toBeNull()
  })

  it('rejects unknown durchfuehrungsweg', () => {
    expect(
      validateAssumptions({
        ...defaultAssumptions,
        bav: { ...defaultAssumptions.bav, durchfuehrungsweg: 'bogus' as never },
      }),
    ).toBeNull()
  })

  it('rejects contractualMatchPercent out of [0,1]', () => {
    expect(
      validateAssumptions({
        ...defaultAssumptions,
        bav: { ...defaultAssumptions.bav, contractualMatchPercent: 1.01 },
      }),
    ).toBeNull()
    expect(
      validateAssumptions({
        ...defaultAssumptions,
        bav: { ...defaultAssumptions.bav, contractualMatchPercent: -0.01 },
      }),
    ).toBeNull()
  })

  it('rejects negative monthlyGrossConversion / contractualFixedMonthly / monthlyOtherRetirementIncome', () => {
    expect(
      validateAssumptions({
        ...defaultAssumptions,
        bav: { ...defaultAssumptions.bav, monthlyGrossConversion: -1 },
      }),
    ).toBeNull()
    expect(
      validateAssumptions({
        ...defaultAssumptions,
        bav: { ...defaultAssumptions.bav, contractualFixedMonthly: -1 },
      }),
    ).toBeNull()
    expect(
      validateAssumptions({
        ...defaultAssumptions,
        insurance: { ...defaultAssumptions.insurance, monthlyOtherRetirementIncome: -1 },
      }),
    ).toBeNull()
  })

  it('#54: rejects unknown payoutMode for bAV or pAV', () => {
    expect(
      validateAssumptions({
        ...defaultAssumptions,
        bav: { ...defaultAssumptions.bav, payoutMode: 'bogus' as never },
      }),
    ).toBeNull()
    expect(
      validateAssumptions({
        ...defaultAssumptions,
        insurance: { ...defaultAssumptions.insurance, payoutMode: 'bogus' as never },
      }),
    ).toBeNull()
  })

  it('#54: rejects rentenfaktor out of [0, 100]', () => {
    expect(
      validateAssumptions({
        ...defaultAssumptions,
        bav: { ...defaultAssumptions.bav, rentenfaktor: -0.01 },
      }),
    ).toBeNull()
    expect(
      validateAssumptions({
        ...defaultAssumptions,
        insurance: { ...defaultAssumptions.insurance, rentenfaktor: 100.01 },
      }),
    ).toBeNull()
  })

  it('#54: rejects zeitrenteYears non-integer or out of [1, 50]', () => {
    expect(
      validateAssumptions({
        ...defaultAssumptions,
        bav: { ...defaultAssumptions.bav, zeitrenteYears: 0 },
      }),
    ).toBeNull()
    expect(
      validateAssumptions({
        ...defaultAssumptions,
        insurance: { ...defaultAssumptions.insurance, zeitrenteYears: 51 },
      }),
    ).toBeNull()
    expect(
      validateAssumptions({
        ...defaultAssumptions,
        bav: { ...defaultAssumptions.bav, zeitrenteYears: 12.5 },
      }),
    ).toBeNull()
  })

  it('#51: rejects non-boolean statutoryMinimumSubsidyEnabled', () => {
    expect(
      validateAssumptions({
        ...defaultAssumptions,
        bav: { ...defaultAssumptions.bav, statutoryMinimumSubsidyEnabled: 'yes' as never },
      }),
    ).toBeNull()
  })

  it('rejects contractStartYear out of [1900, 2100] or non-integer', () => {
    expect(
      validateAssumptions({
        ...defaultAssumptions,
        insurance: { ...defaultAssumptions.insurance, contractStartYear: 1899 },
      }),
    ).toBeNull()
    expect(
      validateAssumptions({
        ...defaultAssumptions,
        insurance: { ...defaultAssumptions.insurance, contractStartYear: 2101 },
      }),
    ).toBeNull()
    expect(
      validateAssumptions({
        ...defaultAssumptions,
        insurance: { ...defaultAssumptions.insurance, contractStartYear: 2024.5 },
      }),
    ).toBeNull()
  })

  it('rejects NaN/Infinity in any nested numeric field', () => {
    expect(
      validateAssumptions({
        ...defaultAssumptions,
        etf: { ...defaultAssumptions.etf, annualAssetFee: Number.NaN },
      }),
    ).toBeNull()
    expect(
      validateAssumptions({
        ...defaultAssumptions,
        bav: {
          ...defaultAssumptions.bav,
          fees: { ...defaultAssumptions.bav.fees, fixedMonthlyFee: Number.POSITIVE_INFINITY },
        },
      }),
    ).toBeNull()
  })
})

describe('validateState', () => {
  it('accepts default profile + default assumptions', () => {
    expect(validateState(defaultProfile, defaultAssumptions)).not.toBeNull()
  })

  it('rejects retirementEndAge <= retirementAge', () => {
    expect(
      validateState(
        { ...defaultProfile, retirementAge: 67 },
        { ...defaultAssumptions, retirementEndAge: 67 },
      ),
    ).toBeNull()
    expect(
      validateState(
        { ...defaultProfile, retirementAge: 67 },
        { ...defaultAssumptions, retirementEndAge: 60 },
      ),
    ).toBeNull()
  })

  it('rejects when either side is invalid', () => {
    expect(validateState({ ...defaultProfile, age: -1 }, defaultAssumptions)).toBeNull()
    expect(
      validateState(defaultProfile, { ...defaultAssumptions, inflationRate: Number.NaN }),
    ).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// Storage / URL share integration: validation runs after mergeDeep
// ---------------------------------------------------------------------------

describe('parseStateFromJson + validation (#49)', () => {
  it('round-trips defaults non-null', () => {
    const raw = buildStateJson(defaultProfile, defaultAssumptions)
    const result = parseStateFromJson(raw)
    expect(result).not.toBeNull()
    expect(result!.profile).toEqual(defaultProfile)
    expect(result!.assumptions).toEqual(defaultAssumptions)
  })

  it('returns null for poisoned numeric (NaN serialises as null but bypassing JSON)', () => {
    // JSON.stringify converts NaN/Infinity to null. Build the string manually.
    const raw = `{"version":1,"profile":${JSON.stringify({ ...defaultProfile, age: 200 })},"assumptions":${JSON.stringify(defaultAssumptions)}}`
    expect(parseStateFromJson(raw)).toBeNull()
  })

  it('returns null when retirementEndAge <= retirementAge', () => {
    const raw = buildStateJson(
      { ...defaultProfile, retirementAge: 90 },
      { ...defaultAssumptions, retirementEndAge: 80 },
    )
    expect(parseStateFromJson(raw)).toBeNull()
  })

  it('returns null when fee is out of range', () => {
    const raw = buildStateJson(defaultProfile, {
      ...defaultAssumptions,
      bav: {
        ...defaultAssumptions.bav,
        fees: { ...defaultAssumptions.bav.fees, wrapperAssetFee: 0.6 },
      },
    })
    expect(parseStateFromJson(raw)).toBeNull()
  })

  it('returns null for unknown equityPartialExemption', () => {
    const raw = buildStateJson(defaultProfile, {
      ...defaultAssumptions,
      etf: { ...defaultAssumptions.etf, equityPartialExemption: 0.42 },
    })
    expect(parseStateFromJson(raw)).toBeNull()
  })

  it('normalizes saved returnScenarios back to the canonical three baseline rows', () => {
    // The editor no longer exposes the baseline rates; storage forces them to the
    // canonical rates/labels on load so legacy tweaks don't survive.
    const raw = buildStateJson(defaultProfile, {
      ...defaultAssumptions,
      returnScenarios: [
        { id: 'basis', label: 'a', annualReturn: 0.04 },
        { id: 'basis', label: 'b', annualReturn: 0.05 },
      ],
    })
    const parsed = parseStateFromJson(raw)
    expect(parsed).not.toBeNull()
    expect(parsed?.assumptions.returnScenarios).toEqual(defaultAssumptions.returnScenarios)
  })

  it('preserves legacy equal-cash saves as bAV-net anchored instead of injecting the default 200 EUR anchor', () => {
    const legacyAssumptions = {
      ...defaultAssumptions,
      compareSubMode: 'equal_cash',
      bav: { ...defaultAssumptions.bav, monthlyGrossConversion: 500 },
    } as Record<string, unknown>
    delete legacyAssumptions.equalInputAmountEUR
    const raw = JSON.stringify({
      version: 1,
      profile: defaultProfile,
      assumptions: legacyAssumptions,
    })

    const parsed = parseStateFromJson(raw)

    expect(parsed).not.toBeNull()
    expect(parsed?.assumptions.compareSubMode).toBe('equal_cash')
    expect(parsed?.assumptions.equalInputAmountEUR).toBeUndefined()
  })

  it('preserves a saved custom return scenario alongside the canonical baselines', () => {
    const raw = buildStateJson(defaultProfile, {
      ...defaultAssumptions,
      returnScenarios: [
        ...defaultAssumptions.returnScenarios,
        { id: 'custom', label: 'Eigene Annahme', annualReturn: 0.045 },
      ],
    })
    const parsed = parseStateFromJson(raw)
    expect(parsed?.assumptions.returnScenarios).toEqual([
      ...defaultAssumptions.returnScenarios,
      { id: 'custom', label: 'Eigene Annahme', annualReturn: 0.045 },
    ])
  })

  it('returns null for unknown durchfuehrungsweg in saved state', () => {
    const raw = `{"version":1,"profile":${JSON.stringify(defaultProfile)},"assumptions":${JSON.stringify({
      ...defaultAssumptions,
      bav: { ...defaultAssumptions.bav, durchfuehrungsweg: 'bogus' },
    })}}`
    expect(parseStateFromJson(raw)).toBeNull()
  })
})

describe('URL share round-trip parity (#49)', () => {
  // urlShare.ts is a thin base64url wrapper around parseStateFromJson.
  // Replicate the encoding here so tests don't need a window/DOM.
  function toBase64Url(json: string): string {
    const bytes = new TextEncoder().encode(json)
    let binary = ''
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
  }
  function fromBase64Url(encoded: string): string {
    const binary = atob(encoded.replace(/-/g, '+').replace(/_/g, '/'))
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return new TextDecoder().decode(bytes)
  }

  it('clean URL → defaults', () => {
    const encoded = toBase64Url(buildStateJson(defaultProfile, defaultAssumptions))
    const result = parseStateFromJson(fromBase64Url(encoded))
    expect(result).not.toBeNull()
    expect(result!.profile).toEqual(defaultProfile)
  })

  it('URL with poisoned numeric → null', () => {
    const poisoned = `{"version":1,"profile":${JSON.stringify({ ...defaultProfile, age: -5 })},"assumptions":${JSON.stringify(defaultAssumptions)}}`
    const encoded = toBase64Url(poisoned)
    const result = parseStateFromJson(fromBase64Url(encoded))
    expect(result).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// V2 workspace validators — what-if + transfer event source/target invariants
// ---------------------------------------------------------------------------

describe('validateWhatIfScenario', () => {
  function makeBaseline() {
    const ws = migrateV1ToV2(
      defaultProfile as unknown as Record<string, unknown>,
      defaultAssumptions as unknown as Record<string, unknown>,
    )
    return ws.baseline
  }

  function makeValidWhatIf(): WhatIfScenario {
    const baseline = makeBaseline()
    return {
      id: 'wi-1',
      label: 'Was-wäre-wenn',
      profile: baseline.profile,
      assumptions: JSON.parse(JSON.stringify(baseline.assumptions)),
      createdAt: new Date(0).toISOString(),
      origin: 'manual',
      derivedFromBaselineId: baseline.id,
      derivedFromBaselineSnapshot: JSON.parse(JSON.stringify(baseline)),
    }
  }

  it('accepts a valid what-if scenario with snapshot', () => {
    expect(validateWhatIfScenario(makeValidWhatIf())).not.toBeNull()
  })

  it('rejects a what-if missing derivedFromBaselineId', () => {
    const wi = makeValidWhatIf()
    delete (wi as unknown as Record<string, unknown>).derivedFromBaselineId
    expect(validateWhatIfScenario(wi)).toBeNull()
  })

  it('rejects a what-if missing derivedFromBaselineSnapshot', () => {
    const wi = makeValidWhatIf()
    delete (wi as unknown as Record<string, unknown>).derivedFromBaselineSnapshot
    expect(validateWhatIfScenario(wi)).toBeNull()
  })

  it('rejects a what-if with malformed snapshot (invalid origin)', () => {
    const wi = makeValidWhatIf()
    ;(wi.derivedFromBaselineSnapshot as unknown as Record<string, unknown>).origin = 'bogus'
    expect(validateWhatIfScenario(wi)).toBeNull()
  })

  it('rejects a what-if with malformed assumptions in the snapshot', () => {
    const wi = makeValidWhatIf()
    wi.derivedFromBaselineSnapshot.assumptions.inflationRate = 99
    expect(validateWhatIfScenario(wi)).toBeNull()
  })

  it('rejects non-finite frozenAt', () => {
    const wi = makeValidWhatIf()
    wi.frozenAt = Number.NaN
    expect(validateWhatIfScenario(wi)).toBeNull()
  })
})

describe('validateWorkspace — deep what-if validation', () => {
  function makeWorkspace(): Workspace {
    return migrateV1ToV2(
      defaultProfile as unknown as Record<string, unknown>,
      defaultAssumptions as unknown as Record<string, unknown>,
    )
  }

  it('rejects when a what-if has malformed assumptions', () => {
    const ws = makeWorkspace()
    const baseline = ws.baseline
    ws.whatIfs = [{
      id: 'wi-1',
      label: 'wi',
      profile: baseline.profile,
      assumptions: { ...JSON.parse(JSON.stringify(baseline.assumptions)), inflationRate: 99 },
      createdAt: new Date(0).toISOString(),
      origin: 'manual',
      derivedFromBaselineId: baseline.id,
      derivedFromBaselineSnapshot: JSON.parse(JSON.stringify(baseline)),
    }]
    expect(validateWorkspace(ws)).toBeNull()
  })

  it('rejects when a what-if snapshot is malformed', () => {
    const ws = makeWorkspace()
    const baseline = ws.baseline
    const snapshot = JSON.parse(JSON.stringify(baseline)) as Record<string, unknown>
    snapshot.origin = 'bogus'
    ws.whatIfs = [{
      id: 'wi-1',
      label: 'wi',
      profile: baseline.profile,
      assumptions: JSON.parse(JSON.stringify(baseline.assumptions)),
      createdAt: new Date(0).toISOString(),
      origin: 'manual',
      derivedFromBaselineId: baseline.id,
      derivedFromBaselineSnapshot: snapshot as unknown as WhatIfScenario['derivedFromBaselineSnapshot'],
    }]
    expect(validateWorkspace(ws)).toBeNull()
  })

  it('accepts a workspace with a valid what-if + snapshot', () => {
    const ws = makeWorkspace()
    const baseline = ws.baseline
    ws.whatIfs = [{
      id: 'wi-1',
      label: 'wi',
      profile: baseline.profile,
      assumptions: JSON.parse(JSON.stringify(baseline.assumptions)),
      createdAt: new Date(0).toISOString(),
      origin: 'manual',
      derivedFromBaselineId: baseline.id,
      derivedFromBaselineSnapshot: JSON.parse(JSON.stringify(baseline)),
    }]
    // Round-trip through buildWorkspaceJson (the realistic share-URL/local payload path).
    const json = buildWorkspaceJson(ws)
    const reparsed = JSON.parse(json) as Workspace
    expect(validateWorkspace(reparsed)).not.toBeNull()
  })
})

describe('validateWorkspaceAssumptions — strict monteCarlo / statutoryPension / duplicate instanceId (#60)', () => {
  function makeWorkspaceAssumptions() {
    const ws = migrateV1ToV2(
      defaultProfile as unknown as Record<string, unknown>,
      defaultAssumptions as unknown as Record<string, unknown>,
    )
    return ws.baseline.assumptions
  }

  it('accepts valid workspace assumptions', () => {
    expect(validateWorkspaceAssumptions(makeWorkspaceAssumptions())).not.toBeNull()
  })

  it('rejects invalid monteCarlo.annualVolatility (negative)', () => {
    const a = makeWorkspaceAssumptions()
    const patched = {
      ...a,
      monteCarlo: { ...a.monteCarlo, annualVolatility: -0.01 },
    }
    expect(validateWorkspaceAssumptions(patched)).toBeNull()
  })

  it('rejects invalid monteCarlo.runs (too low)', () => {
    const a = makeWorkspaceAssumptions()
    const patched = {
      ...a,
      monteCarlo: { ...a.monteCarlo, runs: 99 },
    }
    expect(validateWorkspaceAssumptions(patched)).toBeNull()
  })

  it('rejects invalid monteCarlo.seed (zero)', () => {
    const a = makeWorkspaceAssumptions()
    const patched = {
      ...a,
      monteCarlo: { ...a.monteCarlo, seed: 0 },
    }
    expect(validateWorkspaceAssumptions(patched)).toBeNull()
  })

  it('rejects invalid monteCarlo.enabled (non-boolean)', () => {
    const a = makeWorkspaceAssumptions()
    const patched = {
      ...a,
      monteCarlo: { ...a.monteCarlo, enabled: 'yes' },
    }
    expect(validateWorkspaceAssumptions(patched)).toBeNull()
  })

  it('rejects invalid statutoryPension.currentEntgeltpunkte (out of range)', () => {
    const a = makeWorkspaceAssumptions()
    const patched = {
      ...a,
      statutoryPension: { ...a.statutoryPension, currentEntgeltpunkte: 201 },
    }
    expect(validateWorkspaceAssumptions(patched)).toBeNull()
  })

  it('rejects invalid statutoryPension.pensionBaselineType (unknown enum)', () => {
    const a = makeWorkspaceAssumptions()
    const patched = {
      ...a,
      statutoryPension: { ...a.statutoryPension, pensionBaselineType: 'bogus' },
    }
    expect(validateWorkspaceAssumptions(patched)).toBeNull()
  })

  it('rejects invalid statutoryPension.includeGrvReduction (non-boolean)', () => {
    const a = makeWorkspaceAssumptions()
    const patched = {
      ...a,
      statutoryPension: { ...a.statutoryPension, includeGrvReduction: 'yes' },
    }
    expect(validateWorkspaceAssumptions(patched)).toBeNull()
  })

  it('rejects duplicate instanceId across ETF and bAV arrays', () => {
    const a = makeWorkspaceAssumptions()
    // Force bAV instance to use the same instanceId as the ETF instance
    const etfId = a.etf[0].instanceId
    const patchedBav = [{ ...a.bav[0], instanceId: etfId }]
    const patched = { ...a, bav: patchedBav }
    expect(validateWorkspaceAssumptions(patched)).toBeNull()
  })

  it('rejects duplicate instanceId within the same product array', () => {
    const a = makeWorkspaceAssumptions()
    const etfId = a.etf[0].instanceId
    // Add a second ETF instance with the same instanceId
    const patchedEtf = [a.etf[0], { ...a.etf[0], instanceId: etfId }]
    const patched = { ...a, etf: patchedEtf }
    expect(validateWorkspaceAssumptions(patched)).toBeNull()
  })

  it('drops an out-of-range instance and keeps every other contract (issue #395 sibling)', () => {
    const a = makeWorkspaceAssumptions()
    // A rentenfaktor the editor used to accept (its spec allowed 200) but the
    // bAV validator rejects (`inRange(0, 100)`).
    const patched = {
      ...a,
      bav: [{ ...a.bav[0], rentenfaktor: 120 }],
    }
    const result = validateWorkspaceAssumptions(patched)
    expect(result).not.toBeNull()
    expect(result!.bav).toHaveLength(0)
    expect(result!.etf).toHaveLength(a.etf.length)
    expect(result!.insurance).toHaveLength(a.insurance.length)
    expect(result!.riester).toHaveLength(a.riester.length)
  })

  it('drops an instance whose product prefix does not match its array, keeping the rest', () => {
    const a = makeWorkspaceAssumptions()
    const patched = {
      ...a,
      etf: [{ ...a.etf[0], instanceId: 'versicherung-wrong-slot' }],
    }
    const result = validateWorkspaceAssumptions(patched)
    expect(result).not.toBeNull()
    expect(result!.etf).toHaveLength(0)
    // The user's other contracts survive the misfiled one.
    expect(result!.bav).toHaveLength(a.bav.length)
  })

  // Combine-mode instance validators delegate to the product validators, so a
  // malformed flag poisons the whole instance instead of counting as a claim.
  it.each(['riester', 'altersvorsorgedepot'] as const)(
    'drops a %s instance with a non-boolean claimsChildAllowance',
    (slot) => {
      const a = makeWorkspaceAssumptions()
      const inst = a[slot][0] as unknown as Record<string, unknown>
      inst.eligibility = {
        ...(inst.eligibility as Record<string, unknown>),
        claimsChildAllowance: 'false',
      }
      const result = validateWorkspaceAssumptions(a)
      expect(result).not.toBeNull()
      expect(result![slot]).toHaveLength(0)
    },
  )
})

describe('validateTransferEvent — both source and target must exist', () => {
  function makeWorkspaceWithTwoInstances() {
    return migrateV1ToV2(
      defaultProfile as unknown as Record<string, unknown>,
      {
        ...defaultAssumptions,
        bav: { ...defaultAssumptions.bav, monthlyGrossConversion: 200 },
      } as unknown as Record<string, unknown>,
    )
  }

  it('drops a transfer event with a missing sourceInstanceId without losing the workspace', () => {
    const ws = makeWorkspaceWithTwoInstances()
    const etfInst = ws.baseline.assumptions.etf[0] as unknown as Record<string, unknown>
    etfInst.transferEvents = [
      {
        type: 'certified',
        year: 2030,
        sourceInstanceId: 'no-such-source',
        targetInstanceId: ws.baseline.assumptions.etf[0].instanceId,
        amountEUR: 1000,
      },
    ]
    const validated = validateWorkspaceAssumptions(ws.baseline.assumptions)
    expect(validated).not.toBeNull()
    expect(validated!.etf[0].transferEvents).toEqual([])
  })

  it('drops a transfer event with a missing targetInstanceId without losing the workspace', () => {
    const ws = makeWorkspaceWithTwoInstances()
    const etfInst = ws.baseline.assumptions.etf[0] as unknown as Record<string, unknown>
    etfInst.transferEvents = [
      {
        type: 'certified',
        year: 2030,
        sourceInstanceId: ws.baseline.assumptions.etf[0].instanceId,
        targetInstanceId: 'no-such-target',
        amountEUR: 1000,
      },
    ]
    const validated = validateWorkspaceAssumptions(ws.baseline.assumptions)
    expect(validated).not.toBeNull()
    expect(validated!.etf[0].transferEvents).toEqual([])
  })

  it('accepts a transfer event whose source and target both exist', () => {
    const ws = makeWorkspaceWithTwoInstances()
    const bavInst = ws.baseline.assumptions.bav[0]
    const etfInst = ws.baseline.assumptions.etf[0] as unknown as Record<string, unknown>
    etfInst.transferEvents = [
      {
        type: 'surrender_reinvest',
        year: 2035,
        sourceInstanceId: bavInst.instanceId,
        targetInstanceId: ws.baseline.assumptions.etf[0].instanceId,
        amountEUR: 5000,
        surrenderHaircutPct: 0.02,
      },
    ]
    expect(validateWorkspaceAssumptions(ws.baseline.assumptions)).not.toBeNull()
  })

  it('drops a certified transfer outside the exhaustive legal allowlist', () => {
    const ws = makeWorkspaceWithTwoInstances()
    const bavInst = ws.baseline.assumptions.bav[0] as unknown as Record<string, unknown>
    bavInst.transferEvents = [
      {
        type: 'certified',
        year: 2030,
        sourceInstanceId: ws.baseline.assumptions.bav[0].instanceId,
        targetInstanceId: ws.baseline.assumptions.etf[0].instanceId,
        amountEUR: 1000,
      },
    ]
    const validated = validateWorkspaceAssumptions(ws.baseline.assumptions)
    expect(validated).not.toBeNull()
    expect(validated!.bav[0].transferEvents).toEqual([])
  })

  it('drops a stale certified bAV transfer across different Durchführungswege without losing the workspace', () => {
    const ws = makeWorkspaceWithTwoInstances()
    const source = ws.baseline.assumptions.bav[0]
    const target = {
      ...source,
      instanceId: 'bav-second',
      durchfuehrungsweg: 'direktzusage' as const,
      transferEvents: undefined,
    }
    ;(source as unknown as Record<string, unknown>).transferEvents = [
      {
        type: 'certified',
        year: 2030,
        sourceInstanceId: source.instanceId,
        targetInstanceId: target.instanceId,
        amountEUR: 1000,
      },
    ]
    ws.baseline.assumptions.bav.push(target)
    const validated = validateWorkspaceAssumptions(ws.baseline.assumptions)
    expect(validated).not.toBeNull()
    expect(validated!.bav[0].transferEvents).toEqual([])
  })

  it('accepts a certified bAV transfer using the same Durchführungsweg', () => {
    const ws = makeWorkspaceWithTwoInstances()
    const source = ws.baseline.assumptions.bav[0]
    const target = {
      ...source,
      instanceId: 'bav-second',
      transferEvents: undefined,
    }
    ;(source as unknown as Record<string, unknown>).transferEvents = [
      {
        type: 'certified',
        year: 2030,
        sourceInstanceId: source.instanceId,
        targetInstanceId: target.instanceId,
        amountEUR: 1000,
      },
    ]
    ws.baseline.assumptions.bav.push(target)
    const validated = validateWorkspaceAssumptions(ws.baseline.assumptions)
    expect(validated).not.toBeNull()
    expect(validated!.bav[0].transferEvents).toEqual([
      {
        type: 'certified',
        year: 2030,
        sourceInstanceId: source.instanceId,
        targetInstanceId: target.instanceId,
        amountEUR: 1000,
      },
    ])
  })

  it.each(['riester', 'altersvorsorgedepot'] as const)(
    'preserves a certified %s provider transfer between distinct contracts',
    (slot) => {
      const ws = makeWorkspaceWithTwoInstances()
      const source = ws.baseline.assumptions[slot][0]
      const event = {
        type: 'certified' as const,
        year: 2030,
        sourceInstanceId: source.instanceId,
        targetInstanceId: `${slot}-provider-target`,
        amountEUR: 1000,
      }
      const target = {
        ...source,
        instanceId: event.targetInstanceId,
        transferEvents: [event],
      }
      source.transferEvents = [event]
      ;(ws.baseline.assumptions[slot] as Array<typeof target>).push(target)

      const validated = validateWorkspaceAssumptions(ws.baseline.assumptions)

      expect(validated).not.toBeNull()
      expect(validated![slot][0].transferEvents).toEqual(source.transferEvents)
      expect(validated![slot][1].transferEvents).toEqual(target.transferEvents)
    },
  )

  it.each(['bav', 'basisrente', 'riester'] as const)(
    'drops a certified %s self-target transfer',
    (slot) => {
      const ws = makeWorkspaceWithTwoInstances()
      const inst = ws.baseline.assumptions[slot][0] as unknown as Record<string, unknown>
      inst.transferEvents = [
        {
          type: 'certified',
          year: 2030,
          sourceInstanceId: inst.instanceId,
          targetInstanceId: inst.instanceId,
          amountEUR: 1000,
        },
      ]

      const validated = validateWorkspaceAssumptions(ws.baseline.assumptions)
      expect(validated).not.toBeNull()
      expect(validated![slot][0].transferEvents).toEqual([])
    },
  )
})

describe('#494 GRV claim inputs', () => {
  it('normalizes decimal ages to whole years (Sol-r1-4)', () => {
    const p = validateProfile({ ...defaultProfile, age: 63.5, retirementAge: 65.4 })
    expect(p?.age).toBe(63)
    expect(p?.retirementAge).toBe(65)
    // Whole-year profiles pass through unchanged.
    const same = { ...defaultProfile }
    expect(validateProfile(same)).toBe(same)
  })

  it('compare-state reload keeps a valid payout horizon (Sol-r2-1)', () => {
    // Valid before normalization: 66.8 < retirementEndAge 67.
    const state = validateState(
      { ...defaultProfile, age: 66.2, retirementAge: 66.8 },
      { ...defaultAssumptions, retirementEndAge: 67 },
    )
    expect(state).not.toBeNull()
    expect(state?.profile.age).toBe(66)
    expect(state?.profile.retirementAge).toBe(66)
  })

  it('workspace reload keeps a valid payout horizon in baseline and what-ifs (Sol-r2-1)', () => {
    const ws = migrateV1ToV2(
      { ...defaultProfile, age: 40.4, retirementAge: 66.8 } as unknown as Record<string, unknown>,
      { ...defaultAssumptions, retirementEndAge: 67 } as unknown as Record<string, unknown>,
    )
    const whatIf = {
      ...ws.baseline,
      id: 'wi-1',
      origin: 'manual' as const,
      derivedFromBaselineId: ws.baseline.id,
      derivedFromBaselineSnapshot: ws.baseline,
    }
    const validated = validateWorkspace({ ...ws, whatIfs: [whatIf] })
    expect(validated).not.toBeNull()
    expect(validated?.baseline.profile.age).toBe(40)
    expect(validated?.baseline.profile.retirementAge).toBe(66)
    expect(validated?.whatIfs[0].profile.retirementAge).toBe(66)
    expect(validated?.whatIfs[0].derivedFromBaselineSnapshot.profile.retirementAge).toBe(66)
  })

  it('accepts the manual-amount basis enum and rejects other values (Sol-r1-1)', () => {
    const withBasis = (basis: unknown) => ({
      ...defaultAssumptions,
      statutoryPension: { ...defaultAssumptions.statutoryPension, manualMonthlyGross: 1600, manualMonthlyGrossBasis: basis },
    })
    expect(validateAssumptions(withBasis('rentenbeginn'))).not.toBeNull()
    expect(validateAssumptions(withBasis('regelaltersrente'))).not.toBeNull()
    expect(validateAssumptions(withBasis('bescheid'))).toBeNull()
  })
})

describe('#494 manual GRV statements through the production loaders (Sol-r3-4, Sol-r4-1)', () => {
  const legacyProfile = { ...defaultProfile, age: 63, retirementAge: 63 }
  const legacyAssumptions = {
    ...defaultAssumptions,
    statutoryPension: { ...defaultAssumptions.statutoryPension, manualMonthlyGross: 1600 },
  }
  const explicitAssumptions = {
    ...defaultAssumptions,
    statutoryPension: {
      ...defaultAssumptions.statutoryPension,
      manualMonthlyGross: 1600,
      manualMonthlyGrossBasis: 'rentenbeginn' as const,
      manualMonthlyGrossClaimAge: 63,
    },
  }
  const expectStatement = (sp: StatutoryPensionAssumptions | undefined) => {
    expect(sp?.manualMonthlyGross).toBe(1600)
    expect(sp?.manualMonthlyGrossBasis).toBe('rentenbeginn')
    expect(sp?.manualMonthlyGrossClaimAge).toBe(63)
  }

  it('compare loader keeps the amount and resolves the legacy basis', () => {
    expectStatement(parseStateFromJson(buildStateJson(legacyProfile, legacyAssumptions))?.assumptions.statutoryPension)
    expectStatement(parseStateFromJson(buildStateJson(legacyProfile, explicitAssumptions))?.assumptions.statutoryPension)
  })

  it('V1→V2 migration keeps the amount and resolves the legacy basis', () => {
    for (const a of [legacyAssumptions, explicitAssumptions]) {
      const ws = migrateV1ToV2(
        legacyProfile as unknown as Record<string, unknown>,
        a as unknown as Record<string, unknown>,
      )
      expectStatement(validateWorkspace(ws)?.baseline.assumptions.statutoryPension)
    }
  })

  it('workspace loader keeps the amount, basis and claim age', () => {
    for (const a of [legacyAssumptions, explicitAssumptions]) {
      const ws = migrateV1ToV2(
        legacyProfile as unknown as Record<string, unknown>,
        a as unknown as Record<string, unknown>,
      )
      expectStatement(parseWorkspaceJson(buildWorkspaceJson(ws))?.baseline.assumptions.statutoryPension)
    }
  })

  it('leaves future-Rentenbeginn manual amounts as Regelaltersrente', () => {
    const state = parseStateFromJson(buildStateJson({ ...defaultProfile, age: 40, retirementAge: 67 }, legacyAssumptions))
    expect(state?.assumptions.statutoryPension.manualMonthlyGross).toBe(1600)
    expect(state?.assumptions.statutoryPension.manualMonthlyGrossBasis).toBeUndefined()
  })
})

describe('#494 out-of-range manual GRV amount (Sol-r5-1)', () => {
  it('drops only the pension amount and keeps saved contracts on workspace reload', () => {
    const ws = migrateV1ToV2(
      defaultProfile as unknown as Record<string, unknown>,
      defaultAssumptions as unknown as Record<string, unknown>,
    )
    const etf = ws.baseline.assumptions.etf[0]
    expect(etf).toBeDefined()
    ws.baseline.assumptions.etf = [{ ...etf, label: 'Mein Depot' }]
    ws.baseline.assumptions.statutoryPension = {
      ...ws.baseline.assumptions.statutoryPension,
      manualMonthlyGross: 160_000,
      manualMonthlyGrossBasis: 'rentenbeginn',
      manualMonthlyGrossClaimAge: 63,
    }
    const reloaded = parseWorkspaceJson(buildWorkspaceJson(ws))
    expect(reloaded).not.toBeNull()
    expect(reloaded?.baseline.assumptions.etf.map((e) => e.label)).toEqual(['Mein Depot'])
    const sp = reloaded?.baseline.assumptions.statutoryPension
    expect(sp?.manualMonthlyGross).toBeNull()
    expect(sp?.manualMonthlyGrossBasis).toBeUndefined()
    expect(sp?.manualMonthlyGrossClaimAge).toBeUndefined()
  })

  it('compare loader keeps the plan and drops the out-of-range amount', () => {
    const state = parseStateFromJson(buildStateJson(defaultProfile, {
      ...defaultAssumptions,
      statutoryPension: { ...defaultAssumptions.statutoryPension, manualMonthlyGross: 160_000 },
    }))
    expect(state).not.toBeNull()
    expect(state?.assumptions.statutoryPension.manualMonthlyGross).toBeNull()
  })

  it('keeps an in-range amount at the bound', () => {
    const state = parseStateFromJson(buildStateJson(defaultProfile, {
      ...defaultAssumptions,
      statutoryPension: { ...defaultAssumptions.statutoryPension, manualMonthlyGross: MAX_MANUAL_MONTHLY_GROSS },
    }))
    expect(state?.assumptions.statutoryPension.manualMonthlyGross).toBe(MAX_MANUAL_MONTHLY_GROSS)
  })
})

describe('#494 recovering an untrusted manual GRV amount (Sol-r6-1, Sol-r6-2)', () => {
  function workspaceWith(sp: Partial<StatutoryPensionAssumptions>, inputStatus: Record<string, string>) {
    const ws = migrateV1ToV2(
      { ...defaultProfile, age: 40, retirementAge: 67 } as unknown as Record<string, unknown>,
      defaultAssumptions as unknown as Record<string, unknown>,
    )
    ws.baseline.assumptions.statutoryPension = { ...ws.baseline.assumptions.statutoryPension, ...sp }
    ws.baseline.assumptions.inputStatus = {
      ...ws.baseline.assumptions.inputStatus,
      ...inputStatus,
    } as Workspace['baseline']['assumptions']['inputStatus']
    return ws
  }

  it('an invalid stored claim age discards the claim-specific statement, not just the age (Sol-r6-1)', () => {
    const ws = workspaceWith(
      {
        manualMonthlyGross: 1600,
        manualMonthlyGrossBasis: 'rentenbeginn',
        manualMonthlyGrossClaimAge: '65' as unknown as number,
      },
      {},
    )
    const reloaded = parseWorkspaceJson(buildWorkspaceJson(ws))
    expect(reloaded).not.toBeNull()
    const sp = reloaded!.baseline.assumptions.statutoryPension
    expect(sp.manualMonthlyGross).toBeNull()
    expect(sp.manualMonthlyGrossBasis).toBeUndefined()
    expect(sp.manualMonthlyGrossClaimAge).toBeUndefined()
    // The engine no longer counts the €1,600 as covering 67.
    const bundle = runCombineSimulation(reloaded!, de2026Rules)
    expect(bundle.statutoryPension.grossMonthlyPension).not.toBe(1600)
  })

  it('an invalid claim age on a Regelaltersrente amount only drops the age', () => {
    const ws = workspaceWith(
      { manualMonthlyGross: 1600, manualMonthlyGrossBasis: 'regelaltersrente', manualMonthlyGrossClaimAge: -3 },
      {},
    )
    const sp = parseWorkspaceJson(buildWorkspaceJson(ws))!.baseline.assumptions.statutoryPension
    expect(sp.manualMonthlyGross).toBe(1600)
    expect(sp.manualMonthlyGrossBasis).toBe('regelaltersrente')
    expect(sp.manualMonthlyGrossClaimAge).toBeUndefined()
  })

  it('the Entgeltpunkte fallback is labelled an estimate, not "lt. Renteninformation" (Sol-r6-2)', () => {
    const ws = workspaceWith(
      { manualMonthlyGross: 160_000, pensionEntryMethod: { kind: 'document', monthlyGrossEUR: 160_000 } },
      { 'statutoryPension.manualMonthlyGross': 'document' },
    )
    const reloaded = parseWorkspaceJson(buildWorkspaceJson(ws))!
    const a = reloaded.baseline.assumptions
    expect(a.statutoryPension.manualMonthlyGross).toBeNull()
    expect(a.statutoryPension.pensionEntryMethod).toBeUndefined()
    expect(a.inputStatus?.['statutoryPension.manualMonthlyGross']).toBeUndefined()
    expect(a.inputStatus?.['statutoryPension.currentEntgeltpunkte']).toBe('assumed')
    const summary = selectPlanSummary(reloaded, runCombineSimulation(reloaded, de2026Rules), 'basis')
    const statutory = summary.rows.find((r) => r.key === 'statutory')
    expect(statutory?.provenanceLabel).not.toBe('lt. Renteninformation')
    expect(statutory?.status).toBe('assumed')
  })

  it('compare loader recovers the same way', () => {
    const state = parseStateFromJson(buildStateJson(defaultProfile, {
      ...defaultAssumptions,
      statutoryPension: {
        ...defaultAssumptions.statutoryPension,
        manualMonthlyGross: 160_000,
        pensionEntryMethod: { kind: 'projected-gross', monthlyGrossEUR: 160_000 },
      },
      inputStatus: { 'statutoryPension.manualMonthlyGross': 'entered' },
    }))
    expect(state).not.toBeNull()
    expect(state?.assumptions.statutoryPension.pensionEntryMethod).toBeUndefined()
    expect(state?.assumptions.inputStatus?.['statutoryPension.manualMonthlyGross']).toBeUndefined()
    expect(state?.assumptions.inputStatus?.['statutoryPension.currentEntgeltpunkte']).toBe('assumed')
  })
})

describe('#494 claim-age and Entgeltpunkte status on recovery (Sol-r7-1, Sol-r7-2)', () => {
  const profile67 = { ...defaultProfile, age: 40, retirementAge: 67 }
  const statementWithClaimAge = (claimAge: unknown) => ({
    ...defaultAssumptions,
    statutoryPension: {
      ...defaultAssumptions.statutoryPension,
      manualMonthlyGross: 1600,
      manualMonthlyGrossBasis: 'rentenbeginn' as const,
      manualMonthlyGrossClaimAge: claimAge as number,
    },
  })

  it('a stored null claim age discards the statement in the compare loader (Sol-r7-1)', () => {
    const state = parseStateFromJson(buildStateJson(profile67, statementWithClaimAge(null)))
    expect(state).not.toBeNull()
    expect(state?.assumptions.statutoryPension.manualMonthlyGross).toBeNull()
    expect(state?.assumptions.statutoryPension.manualMonthlyGrossBasis).toBeUndefined()
  })

  it('a stored null claim age discards the statement in the workspace loader and does not count €1,600 at 67 (Sol-r7-1)', () => {
    for (const claimAge of [null, undefined]) {
      const ws = migrateV1ToV2(
        profile67 as unknown as Record<string, unknown>,
        statementWithClaimAge(claimAge) as unknown as Record<string, unknown>,
      )
      ws.baseline.assumptions.statutoryPension = {
        ...ws.baseline.assumptions.statutoryPension,
        manualMonthlyGross: 1600,
        manualMonthlyGrossBasis: 'rentenbeginn',
        manualMonthlyGrossClaimAge: claimAge as unknown as number,
      }
      const reloaded = parseWorkspaceJson(buildWorkspaceJson(ws))
      expect(reloaded).not.toBeNull()
      expect(reloaded!.baseline.assumptions.statutoryPension.manualMonthlyGross).toBeNull()
      const bundle = runCombineSimulation(reloaded!, de2026Rules)
      expect(bundle.statutoryPension.grossMonthlyPension).not.toBe(1600)
    }
    // A valid stored claim age is kept.
    const okWs = migrateV1ToV2(
      profile67 as unknown as Record<string, unknown>,
      statementWithClaimAge(65) as unknown as Record<string, unknown>,
    )
    const ok = parseWorkspaceJson(buildWorkspaceJson(okWs))!.baseline.assumptions.statutoryPension
    expect(ok.manualMonthlyGross).toBe(1600)
    expect(ok.manualMonthlyGrossClaimAge).toBe(65)
  })

  it('keeps an explicit unknown Entgeltpunkte answer, so the household total stays blocked (Sol-r7-2)', () => {
    const ws = migrateV1ToV2(
      profile67 as unknown as Record<string, unknown>,
      defaultAssumptions as unknown as Record<string, unknown>,
    )
    ws.baseline.assumptions.statutoryPension = {
      ...ws.baseline.assumptions.statutoryPension,
      manualMonthlyGross: 160_000,
    }
    ws.baseline.assumptions.inputStatus = {
      ...ws.baseline.assumptions.inputStatus,
      'statutoryPension.currentEntgeltpunkte': 'unknown',
    }
    const reloaded = parseWorkspaceJson(buildWorkspaceJson(ws))!
    expect(reloaded.baseline.assumptions.statutoryPension.manualMonthlyGross).toBeNull()
    expect(reloaded.baseline.assumptions.inputStatus?.['statutoryPension.currentEntgeltpunkte']).toBe('unknown')
    const readiness = selectResultReadiness(reloaded, runCombineSimulation(reloaded, de2026Rules))
    expect(readiness.canShowHouseholdTotal).toBe(false)
  })
})
