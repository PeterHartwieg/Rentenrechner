import { afterEach, describe, expect, it, vi } from 'vitest'
import { RULES_YEAR } from './index'
import { getCurrentYear, getRuleYearFreshness } from './currentYear'

// Inspect actual compiled rule exports, not the API's active-year-only manifest.
const ruleModules = import.meta.glob<Record<string, { year?: number }>>('./de????.ts', { eager: true })
const availableRuleYears = Object.values(ruleModules).flatMap((module) =>
  Object.entries(module).flatMap(([name, value]) =>
    name.endsWith('Rules') && typeof value.year === 'number' ? [value.year] : [],
  ),
)

// Boundary dates are derived from the ACTIVE rule year so these cases stay
// accurate after the next `activeRules` swap instead of pinning a calendar year.
const Y = RULES_YEAR
const NEXT = RULES_YEAR + 1

it('has a rule set for the real calendar year before rollover becomes overdue', () => {
  const status = getRuleYearFreshness(availableRuleYears)
  const { calendarYear } = getCurrentYear()
  if (status === 'warning') {
    console.warn(`Rules rollover: add officially verified rules for ${RULES_YEAR + 1} before January 1 (follow-up to #171).`)
  }
  expect(status, `Missing rules for ${calendarYear}; active rules are ${RULES_YEAR}. See the swap TODO in src/rules/active.ts.`)
    .not.toBe('overdue')
})

describe('compiled year files (#488)', () => {
  afterEach(() => vi.useRealTimers())

  it('keeps every compiled year importable, including the active year and 2026', () => {
    expect(availableRuleYears).toContain(RULES_YEAR)
    expect(availableRuleYears).toContain(2026)
    expect(availableRuleYears).toContain(2027)
    expect(new Set(availableRuleYears).size).toBe(availableRuleYears.length)
  })

  it.each(['01-01T00:00:00', '01-02', '06-30', '12-31T23:59:59'])(
    'is not overdue on %s of any compiled year at or after the active year',
    (monthDay) => {
      vi.useFakeTimers()
      for (const year of availableRuleYears.filter((y) => y >= RULES_YEAR)) {
        vi.setSystemTime(new Date(`${year}-${monthDay}`))
        expect(getRuleYearFreshness(availableRuleYears), `${year}-${monthDay}`).not.toBe('overdue')
      }
    },
  )
})

describe('rule-year freshness boundaries', () => {
  afterEach(() => vi.useRealTimers())

  it.each([
    [`${Y}-11-30T23:59:59`, 'current'],
    [`${Y}-12-01T00:00:00`, 'warning'],
    [`${Y}-12-31T23:59:59`, 'warning'],
    [`${NEXT}-01-01T00:00:00`, 'overdue'],
    [`${NEXT}-01-02`, 'overdue'],
    [`${NEXT + 1}-01-02`, 'overdue'],
  ] as const)('reports %s as %s without next-year rules', (date, expected) => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(date))
    expect(getRuleYearFreshness([RULES_YEAR])).toBe(expected)
  })

  it('keeps calendar year and rules year separate after January 1', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(`${Y}-12-31T23:59:59`))
    expect(getCurrentYear()).toEqual({ calendarYear: Y, rulesYear: RULES_YEAR })
    vi.setSystemTime(new Date(`${NEXT}-01-02`))
    expect(getCurrentYear()).toEqual({ calendarYear: NEXT, rulesYear: RULES_YEAR })
    expect(getRuleYearFreshness()).toBe('overdue')
  })

  it.each([`${Y}-12-01`, `${NEXT}-01-02`])('accepts an available next-year rule set on %s', (date) => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(date))
    // Availability only: this does not create or copy any statutory values.
    expect(getRuleYearFreshness([RULES_YEAR, RULES_YEAR + 1])).toBe('current')
  })
})
