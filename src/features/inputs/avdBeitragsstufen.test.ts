import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { de2026Rules } from '../../rules/de2026'
import { defaultAssumptions } from '../../data/defaultScenario'
import { computeAvdAllowances } from '../../engine/altersvorsorgedepot'
import { buildAvdBeitragsstufen } from './avdBeitragsstufen'

const RULES = de2026Rules
const BASE = defaultAssumptions.altersvorsorgedepot.eligibility

describe('buildAvdBeitragsstufen — values derive from the rules', () => {
  it('keeps the four statutory levels pinned for directly eligible savers', () => {
    const stufen = buildAvdBeitragsstufen(RULES, BASE)
    const avd = RULES.altersvorsorgedepot
    expect(stufen.map((s) => s.value)).toEqual([
      avd.minimumOwnContributionAnnual / 12,
      avd.basicAllowanceTier1MaxContribution / 12,
      avd.basicAllowanceTier2MaxContribution / 12,
      // The AltZertG ceiling counts own payments only; Zulagen come on top.
      avd.contractContributionCapAnnual / 12,
    ])
    expect(stufen.map((s) => s.label)).toEqual([
      'Mindestbeitrag',
      'Ende der 50 %-Stufe',
      'Volle Grundzulage',
      'Vertragsrahmen',
    ])
    const fullBasic = computeAvdAllowances(stufen[2].value * 12, BASE, RULES)
    expect(fullBasic.basicAllowanceAnnual).toBe(RULES.altersvorsorgedepot.basicAllowanceMax)
  })

  it('offers only the applicable allowance level for an indirect saver', () => {
    const indirectOnly = {
      ...BASE,
      directlyEligible: false,
      indirectSpouseEligible: true,
    }

    const stufen = buildAvdBeitragsstufen(RULES, indirectOnly)

    expect(stufen.map((s) => s.value)).toEqual([
      RULES.altersvorsorgedepot.minimumOwnContributionAnnual / 12,
      RULES.altersvorsorgedepot.indirectSpouseBasicAllowanceMax
        / RULES.altersvorsorgedepot.basicAllowanceTier1Rate
        / 12,
      RULES.altersvorsorgedepot.contractContributionCapAnnual / 12,
    ])
    expect(stufen.map((s) => s.label)).toEqual([
      'Mindestbeitrag',
      'Volle mittelbare Zulage',
      'Vertragsrahmen',
    ])
    expect(stufen.some((s) => s.label.includes('Grundzulage'))).toBe(false)
    const fullIndirect = computeAvdAllowances(stufen[1].value * 12, indirectOnly, RULES)
    expect(fullIndirect.basicAllowanceAnnual).toBe(0)
    expect(fullIndirect.indirectSpouseAllowanceAnnual).toBe(
      RULES.altersvorsorgedepot.indirectSpouseBasicAllowanceMax,
    )
  })

  it('tracks the rules rather than hardcoded numbers', () => {
    // Double the statutory thresholds; every level must double with them. A
    // literal 10/30/150 in the module would survive this and fail here.
    const doubled = {
      ...RULES,
      altersvorsorgedepot: {
        ...RULES.altersvorsorgedepot,
        minimumOwnContributionAnnual: RULES.altersvorsorgedepot.minimumOwnContributionAnnual * 2,
        basicAllowanceTier1MaxContribution:
          RULES.altersvorsorgedepot.basicAllowanceTier1MaxContribution * 2,
        basicAllowanceTier2MaxContribution:
          RULES.altersvorsorgedepot.basicAllowanceTier2MaxContribution * 2,
      },
    }
    const stufen = buildAvdBeitragsstufen(doubled, BASE)
    // Expectations derive from the perturbed rules object, not 2026 literals,
    // so a statutory-value change never requires touching this test.
    const d = doubled.altersvorsorgedepot
    expect(stufen[0].value).toBe(d.minimumOwnContributionAnnual / 12)
    expect(stufen[1].value).toBe(d.basicAllowanceTier1MaxContribution / 12)
    expect(stufen[2].value).toBe(d.basicAllowanceTier2MaxContribution / 12)
  })

  it('derives the tier-1 percentage in the label instead of writing it out', () => {
    const halfRate = {
      ...RULES,
      altersvorsorgedepot: { ...RULES.altersvorsorgedepot, basicAllowanceTier1Rate: 0.25 },
    }
    const stufen = buildAvdBeitragsstufen(halfRate, BASE)
    expect(stufen[1].label).toContain('25')
    expect(stufen[1].label).not.toContain('50')
  })

  it('contains no statutory literals in the module source', () => {
    // Guards the P0 in CLAUDE.md ("statutory values hardcoded outside src/rules/").
    const source = readFileSync(new URL('./avdBeitragsstufen.ts', import.meta.url), 'utf8')
    const body = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    for (const forbidden of ['120', '360', '1800', '1_800', '540', '6840', '6_840']) {
      expect(body).not.toContain(forbidden)
    }
  })
})

describe('buildAvdBeitragsstufen — Vertragsrahmen is the own-payment ceiling', () => {
  // Art. 6, § 1 Abs. 1 Satz 1 Nr. 5 AltZertG (BGBl. 2026 I Nr. 156): the
  // 6 840 EUR ceiling counts own payments only, so Zulagen never lower it.
  const ceiling = RULES.altersvorsorgedepot.contractContributionCapAnnual / 12

  it.each([0, 1, 2, 20])('stays at the full ceiling with %s children', (eligibleChildren) => {
    const stufen = buildAvdBeitragsstufen(RULES, { ...BASE, eligibleChildren })
    expect(stufen.at(-1)?.label).toBe('Vertragsrahmen')
    expect(stufen.at(-1)?.value).toBe(ceiling)
  })

  it('is not reduced by an unused career-starter bonus', () => {
    const young = { ...BASE, ageAtContractStart: 22, careerStarterBonusUsed: false }
    expect(buildAvdBeitragsstufen(RULES, young).at(-1)?.value).toBe(ceiling)
  })

  it('is not reduced for indirect-only spouse eligibility', () => {
    const spouse = { ...BASE, directlyEligible: false, indirectSpouseEligible: true }
    expect(buildAvdBeitragsstufen(RULES, spouse).at(-1)?.value).toBe(ceiling)
  })

  it('lets own payments at the ceiling plus the full Zulage exceed 6 840 EUR', () => {
    const own = buildAvdBeitragsstufen(RULES, BASE).at(-1)!.value * 12
    const allowances = computeAvdAllowances(own, BASE, RULES)
    expect(own + allowances.totalAllowanceAnnual).toBe(
      RULES.altersvorsorgedepot.contractContributionCapAnnual
        + RULES.altersvorsorgedepot.basicAllowanceMax,
    )
  })

  it('preserves the Vertragsrahmen label when the ceiling matches another level', () => {
    const collidingRules = {
      ...RULES,
      altersvorsorgedepot: {
        ...RULES.altersvorsorgedepot,
        contractContributionCapAnnual: RULES.altersvorsorgedepot.basicAllowanceTier2MaxContribution,
      },
    }

    const stufen = buildAvdBeitragsstufen(collidingRules, BASE)

    expect(stufen.at(-1)?.value).toBe(
      RULES.altersvorsorgedepot.basicAllowanceTier2MaxContribution / 12,
    )
    expect(stufen.at(-1)?.label).toBe('Vertragsrahmen')
  })
})

describe('buildAvdBeitragsstufen — degenerate ceilings', () => {
  it('drops levels above the Vertragsrahmen instead of offering impossible cards', () => {
    // A ceiling below the full-allowance level.
    const lowCeiling = {
      ...RULES,
      altersvorsorgedepot: {
        ...RULES.altersvorsorgedepot,
        contractContributionCapAnnual: RULES.altersvorsorgedepot.basicAllowanceTier1MaxContribution,
      },
    }
    const stufen = buildAvdBeitragsstufen(lowCeiling, BASE)
    expect(stufen.length).toBeGreaterThan(0)
    const ceiling = stufen.at(-1)!.value
    for (const s of stufen) {
      expect(s.value).toBeLessThanOrEqual(ceiling)
    }
  })

  it('never returns duplicate values', () => {
    for (const eligibleChildren of [0, 1, 2, 3, 5, 10, 20]) {
      const values = buildAvdBeitragsstufen(RULES, { ...BASE, eligibleChildren }).map((s) => s.value)
      expect(new Set(values).size).toBe(values.length)
    }
  })

  it('returns ascending values', () => {
    const values = buildAvdBeitragsstufen(RULES, BASE).map((s) => s.value)
    expect([...values].sort((a, b) => a - b)).toEqual(values)
  })
})
