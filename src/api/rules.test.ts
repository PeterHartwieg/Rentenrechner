// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { createRuleYearResolver, resolveRuleYear, RETAINED_API_RULE_SETS, SUPPORTED_RULE_YEARS } from './rules'
import { activeRules, de2026Rules, de2027Rules } from '../rules'
import { getManifest } from './manifest'

describe('resolveRuleYear', () => {
  it('omitted year resolves successfully with activeRules.year', () => {
    const result = resolveRuleYear()
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.data.ruleYear).toBe(activeRules.year)
      expect(result.data.rules).toBe(activeRules)
    }
  })

  it('explicit supported year (2026) succeeds', () => {
    const result = resolveRuleYear(2026)
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.data.ruleYear).toBe(2026)
      expect(result.data.rules.year).toBe(2026)
    }
  })

  it('explicit unsupported year (9999) returns ApiError with UNSUPPORTED_RULE_YEAR', () => {
    const result = resolveRuleYear(9999)
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.errors).toHaveLength(1)
      expect(result.errors[0].code).toBe('UNSUPPORTED_RULE_YEAR')
      expect(result.errors[0].path).toBe('ruleYear')
      expect(result.errors[0].severity).toBe('error')
    }
  })

  it('meta is always present even on error', () => {
    const result = resolveRuleYear(9999)
    expect(result.meta).toBeDefined()
    expect(result.meta!.apiVersion).toBe('v1')
  })

  it('manifest supportedRuleYears matches the resolver table and retains 2026', () => {
    expect(getManifest().data.supportedRuleYears).toEqual([...SUPPORTED_RULE_YEARS])
    expect(SUPPORTED_RULE_YEARS).toContain(2026)
  })

  it('after the 2027 swap, explicit 2026 still resolves and an omitted year defaults to 2027', () => {
    const resolve = createRuleYearResolver(de2027Rules, RETAINED_API_RULE_SETS)
    const omitted = resolve()
    expect(omitted.ok).toBe(true)
    if (omitted.ok) {
      expect(omitted.data.ruleYear).toBe(2027)
      expect(omitted.data.rules).toBe(de2027Rules)
    }
    const explicit2026 = resolve(2026)
    expect(explicit2026.ok).toBe(true)
    if (explicit2026.ok) {
      expect(explicit2026.data.ruleYear).toBe(2026)
      expect(explicit2026.data.rules).toBe(de2026Rules)
      expect(explicit2026.meta?.ruleYear).toBe(2026)
    }
    const unsupported = resolve(2025)
    expect(unsupported.ok).toBe(false)
    if (!unsupported.ok) expect(unsupported.errors[0].message).toContain('[2026, 2027]')
  })
})
