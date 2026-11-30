import { describe, expect, it } from 'vitest'
import { grvClaimInfo } from '../../engine/grvZugangsfaktor'
import { formatAgeMonths, grvClaimHint } from './grvClaimHint'

const hint = (age: number, retirementAge: number) =>
  grvClaimHint(grvClaimInfo({ rulesYear: 2026, age, retirementAge }), retirementAge)

describe('grvClaimHint', () => {
  it('formats ages in years and months', () => {
    expect(formatAgeMonths(804)).toBe('67 Jahre')
    expect(formatAgeMonths(802)).toBe('66 Jahre und 10 Monate')
    expect(formatAgeMonths(793)).toBe('66 Jahre und 1 Monat')
  })

  it('below 63: warns that no GRV is included', () => {
    const h = hint(40, 60)
    expect(h.warning).toBe(true)
    expect(h.text).toContain('frühestens mit 63')
  })

  it('at 63: 14.4 % Abschlag, no 45-year hint (that route starts at 65)', () => {
    const h = hint(40, 63)
    expect(h.warning).toBe(true)
    expect(h.text).toContain('48 Monate vor der Regelaltersgrenze (67 Jahre)')
    expect(h.text).toContain('14,4')
    expect(h.text).toContain('0,856')
    expect(h.text).not.toContain('45 Beitragsjahren')
  })

  it('at 65: mentions the unreduced 45-year route without applying it', () => {
    const h = hint(40, 65)
    expect(h.text).toContain('7,2')
    expect(h.text).toContain('45 Beitragsjahren')
    expect(h.text).toContain('nicht eingerechnet')
  })

  it('at 67: no Abschlag; at 70: 18 % Zuschlag', () => {
    expect(hint(40, 67)).toEqual({ warning: false, text: expect.stringContaining('kein Abschlag') })
    expect(hint(40, 70).text).toContain('18')
    expect(hint(40, 70).text).toContain('Zuschlag')
  })
})
