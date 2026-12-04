import { describe, expect, it } from 'vitest'
import { parseNumberInput } from './parseNumberInput'

/** QA-03 (#506): German notation is read as meant or rejected, never scaled. */
describe('parseNumberInput', () => {
  const salary = (raw: string) => parseNumberInput(raw, { groupingDot: true })

  it.each([
    ['50.000,50', 50_000.5],
    ['50.000', 50_000],
    ['50000,50', 50_000.5],
    ['50000.50', 50_000.5],
    ['50000', 50_000],
    ['1.000.000', 1_000_000],
    ['50,000.50', 50_000.5],
    ['50 000', 50_000],
    ['50\u00a0000,5', 50_000.5],
    ['  60000  ', 60_000],
    ['0', 0],
    ['-3,5', -3.5],
    [',5', 0.5],
    ['50000,', 50_000],
  ])('salary %s → %d', (raw, expected) => {
    expect(salary(raw)).toBe(expected)
  })

  it.each([
    ['45,5', 45.5],
    ['45.5', 45.5],
    ['67,5', 67.5],
    ['67.5', 67.5],
    ['45', 45],
  ])('age %s → %d', (raw, expected) => {
    expect(salary(raw)).toBe(expected)
  })

  it.each(['', '   ', 'abc', '50,000,00', '5.0.0', '50.00,5', '1,5.000', '50.0000,5', '1e5', '--5', '.', ','])(
    'rejects %j',
    (raw) => {
      expect(salary(raw)).toBeNull()
    },
  )

  it('reads a lone dot as a decimal where the field shows three decimals itself', () => {
    expect(parseNumberInput('1.250')).toBe(1.25)
    expect(parseNumberInput('0.125', { groupingDot: true })).toBe(0.125)
    expect(parseNumberInput('1.250', { groupingDot: true })).toBe(1250)
  })

  it('never reads a typed salary as about a thousandth of itself', () => {
    for (const raw of ['50.000,50', '50.000', '50000,50', '50000.50', '50000']) {
      const value = salary(raw)
      expect(value).not.toBeNull()
      expect(value!).toBeGreaterThanOrEqual(50_000)
      expect(value!).toBeLessThan(50_001)
    }
  })
})
