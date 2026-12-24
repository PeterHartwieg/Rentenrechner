/**
 * Rule resolver — maps an optional requested year to a compiled GermanRules instance.
 *
 * Requests without a year use `activeRules`. Every year in `RETAINED_API_RULE_SETS`
 * stays explicitly requestable after the annual `activeRules` swap
 * (`ruleYearRetention: never_remove_supported_years`, #488). The manifest reads
 * `SUPPORTED_RULE_YEARS` from here, so resolver and manifest cannot drift.
 */

import type { GermanRules } from '../domain'
import type { ApiResult } from './contracts'
import { API_VERSION, success, error } from './contracts'
// eslint-disable-next-line no-restricted-imports -- retained years stay requestable by name
import { activeRules, de2026Rules } from '../rules'

/**
 * Rule years that must remain requestable once they stop being active.
 * Append a year here when it is retired from `activeRules`; never remove one.
 */
export const RETAINED_API_RULE_SETS: readonly GermanRules[] = [de2026Rules]

export type RuleYearResolver = (
  requestedYear?: number,
) => ApiResult<{ rules: GermanRules; ruleYear: number }>

/** Supported rule sets keyed by year: the active year plus every retained year. */
export function buildSupportedRuleSets(
  active: GermanRules,
  retained: readonly GermanRules[],
): ReadonlyMap<number, GermanRules> {
  const sets = new Map<number, GermanRules>()
  for (const rules of retained) sets.set(rules.year, rules)
  sets.set(active.year, active)
  return sets
}

export function createRuleYearResolver(
  active: GermanRules,
  retained: readonly GermanRules[],
): RuleYearResolver {
  const sets = buildSupportedRuleSets(active, retained)
  const supported = [...sets.keys()].sort((a, b) => a - b)
  return (requestedYear) => {
    const meta = { apiVersion: API_VERSION, ruleYear: active.year }
    if (requestedYear === undefined) {
      return success({ rules: active, ruleYear: active.year }, meta)
    }
    const rules = sets.get(requestedYear)
    if (rules) {
      return success({ rules, ruleYear: rules.year }, { apiVersion: API_VERSION, ruleYear: rules.year })
    }
    return error(
      [
        {
          path: 'ruleYear',
          code: 'UNSUPPORTED_RULE_YEAR',
          severity: 'error',
          message: `Rule year ${requestedYear} is not supported. Supported: [${supported.join(', ')}].`,
        },
      ],
      meta,
    )
  }
}

/** Ascending list of every rule year the API accepts. */
export const SUPPORTED_RULE_YEARS: readonly number[] = [
  ...buildSupportedRuleSets(activeRules, RETAINED_API_RULE_SETS).keys(),
].sort((a, b) => a - b)

export const resolveRuleYear: RuleYearResolver = createRuleYearResolver(activeRules, RETAINED_API_RULE_SETS)
