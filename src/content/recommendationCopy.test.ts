/**
 * Tests for the copy-rendering layer (recommendationCopy.ts).
 *
 * These tests are intentionally separate from recommendations.test.ts, which
 * tests rule evaluation (runRules, atom output, AtomId presence/priority).
 *
 * Separation principle:
 *   - Rule behavior tests (in recommendations.test.ts): assert on atom ids,
 *     priority, and context values — NOT on German text.
 *   - Copy rendering tests (here): assert on text output of renderAtom —
 *     NOT on which atoms rules emit.
 */

import { describe, expect, it } from 'vitest'
import { renderAtom } from './recommendationCopy'
import type { Atom, AtomId } from '../app/recommendations'

// ---------------------------------------------------------------------------
// Helper factories
// ---------------------------------------------------------------------------

function makeAtom(id: AtomId, context: Record<string, unknown> = {}): Atom {
  return { id, priority: 'medium', context }
}

// ---------------------------------------------------------------------------
// renderAtom — public contract
// ---------------------------------------------------------------------------

describe('renderAtom', () => {
  it('returns empty-string fallback for an unknown id — never throws', () => {
    const atom = makeAtom('completely_unknown_atom_id' as AtomId)
    expect(() => renderAtom(atom)).not.toThrow()
    const result = renderAtom(atom)
    expect(result.headline).toBe('')
    expect(result.body).toBe('')
    expect(result.cta).toBeUndefined()
  })

  it('funding_cap_hit explains an aggregate-only breach without blaming other contracts', () => {
    const result = renderAtom(makeAtom('funding_cap_hit', {
      capAnnualEUR: 8_112,
      proposedAnnualEUR: 4_200,
      householdRequestedAnnualEUR: 8_600,
    }))

    expect(result.body).toContain('für sich innerhalb des Förderrahmens')
    expect(result.body).toContain('übrigen auf diesen Förderrahmen angerechneten Beträgen')
    expect(result.body).toContain('Zulagen, Arbeitgeberanteil, gesetzliche Rentenbeiträge oder weitere Verträge')
    expect(result.body).toContain('8.600 €/Jahr')
    expect(result.body).not.toContain('deinen anderen Verträgen')
    expect(result.body).not.toContain('Der vorgeschlagene Beitrag (4.200 €/Jahr) übersteigt')
  })

  it('funding_cap_hit keeps a sub-euro breach visible after display rounding', () => {
    const result = renderAtom(makeAtom('funding_cap_hit', {
      capAnnualEUR: 8_112,
      proposedAnnualEUR: 4_200,
      householdRequestedAnnualEUR: 8_112.004,
    }))

    expect(result.body).toContain('8.112,01 €/Jahr')
    expect(result.body).toContain('Förderrahmen von 8.112,00 €/Jahr überschreiten')
  })

  it('halbeinkuenfte copy uses the contract-year-specific minimum payout age', () => {
    expect(renderAtom(makeAtom('halbeinkuenfte_pav_eligible', { minPayoutAge: 60 })).body).toContain('Alter 60')
    expect(renderAtom(makeAtom('halbeinkuenfte_pav_eligible', { minPayoutAge: 62 })).body).toContain('Alter 62')
    expect(renderAtom(makeAtom('halbeinkuenfte_pav_eligible')).body).toContain('60 (Verträge bis 2011) bzw. 62')
  })
})
