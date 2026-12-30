/**
 * Active rule set for the calculator.
 *
 * Year-specific rates (BBG, GKV Zusatzbeitrag, Rentenwert, Basiszins, cohort
 * tables, …) live in a year-named file like `de2027.ts`. To switch rule years:
 *
 *   1. Add `de2028.ts` with officially verified statutory values AND the
 *      co-located provenance metadata block at the bottom of the file; any
 *      same-year amendment bumps `revision` and re-points the affected
 *      `source` in the same commit.
 *   2. Change the `activeRules` / `activeMetadata` import below to the new year —
 *      only on/after January 1 of that year, never earlier: switching early
 *      would apply next year's BBG / caps to still-current calculations.
 *   3. Run tests; goldens that depend on annual rates may need updates — and
 *      every new value set needs its own external captures before it may ship
 *      (see docs/rules-versioning.md).
 *
 * Cross-year statutory constants (1/120 spreading, Fünftelregelung divisor,
 * 12-year contract minimum, Soli rate / Milderungszone, etc.) live in
 * `legalConstants.ts` and are year-independent — they change only when the
 * underlying law changes.
 */
// This is the only place that selects the active year: production code imports
// `activeRules` from here, never a year file (enforced by activeYearEntryPoint.test.ts).
// 2027 is active since #563, released on/after 2027-01-01. Past years stay requestable
// through the API via `RETAINED_API_RULE_SETS` (src/api/rules.ts).
import { de2027Rules as activeRules, de2027RulesMetadata as activeMetadata } from './de2027'
import { de2026Rules } from './de2026'
import { de2027Rules } from './de2027'
import { legalRuleData } from './legalConstants'
import type { GermanRules } from '../domain'
import { ruleSetFingerprint, ruleSetIdentity } from './ruleMetadata'
import type { RuleSetIdentity, RuleSetMetadata } from './ruleMetadata'

export { activeRules }
// Every compiled year file stays importable (#171: past rule years remain
// queryable). Only `activeRules` feeds calculations; the calendar never
// selects a year file (see currentYear.ts).
export { de2026Rules, de2026RulesMetadata } from './de2026'
export { de2027Rules, de2027RulesMetadata } from './de2027'
export { legalConstants, legalRuleData } from './legalConstants'
export type { LegalConstants, LegalRuleData } from './legalConstants'
export {
  canonicalRuleSetSnapshot,
  PROJECTION_ASSUMPTION,
  REPLAY_LIMITATIONS,
  ruleSetFingerprint,
  ruleSetIdentity,
  TAX_CALCULATION_MODEL,
} from './ruleMetadata'
export type {
  CalculationModelVersion,
  RuleAreaProvenance,
  RulePinKind,
  RuleSetIdentity,
  RuleSetMetadata,
} from './ruleMetadata'
export const RULES_YEAR: number = activeRules.year

/**
 * Year a provenance area's values were issued for. Differs from `RULES_YEAR`
 * when the active set carries a value forward (e.g. the 2027 set with the 2026
 * tariff and the 2026 Basiszins), so copy can name the year the value belongs to.
 */
export function ruleAreaValueYear(area: string): number {
  const effectiveFrom = activeMetadata.areas.find((a) => a.area === area)?.effectiveFrom
  if (!effectiveFrom) throw new Error(`No effectiveFrom recorded for rule area "${area}"`)
  return Number(effectiveFrom.slice(0, 4))
}

/**
 * Every compiled rule year, ascending. Only `activeRules` feeds calculations;
 * projections may read officially announced values of later years from here
 * (e.g. the 2027 SV-Rechengrößen for the Entgeltpunkte path, #496).
 */
export const COMPILED_RULE_SETS: readonly GermanRules[] = [de2026Rules, de2027Rules]

/**
 * Provenance for the active rule set. Scenario runner and UI stamp this onto
 * every result (`ruleSetId`, `ruleYear`, `revision`, `calculationModel`)
 * instead of inventing their own versioning. See docs/rules-versioning.md:
 * an ID identifies what produced a result, it does not reproduce it — replay
 * needs the exact engine revision plus a complete rule snapshot.
 */
export const activeRulesMetadata: RuleSetMetadata = activeMetadata

/**
 * Compact identity stamp for results produced by the currently compiled rule
 * content: year ID + same-year revision + content fingerprint over the year
 * rules AND the `legalRuleData` catalog (every exported cross-year rule
 * datum). Re-derive via
 * `ruleSetIdentity(activeRules, legalRuleData, activeRulesMetadata)`; a
 * stored stamp whose fingerprint differs from the current one was produced
 * under different rule content (same-year amendment, or a cross-year
 * amendment without a revision bump).
 */
export const activeRuleSetIdentity: RuleSetIdentity = ruleSetIdentity(
  activeRules,
  legalRuleData,
  activeMetadata,
)

/**
 * Judge a stored result's identity stamp against what this build compiles.
 * Every field must match: `ruleSetId` AND `ruleYear` AND `revision` AND
 * `contentFingerprint` (recomputed from the active rules + legalRuleData).
 * Any mismatch — including a stamp from the right year and revision but a
 * different fingerprint, which is what an unannounced value amendment
 * produces — returns null. Callers must surface null as "produced under
 * different rules", never as a silent pass-through.
 */
export function rulesMetadataById(identity: RuleSetIdentity): RuleSetMetadata | null {
  if (identity.ruleSetId !== activeMetadata.ruleSetId) return null
  if (identity.ruleYear !== activeMetadata.ruleYear) return null
  if (identity.revision !== activeMetadata.revision) return null
  if (identity.contentFingerprint !== ruleSetFingerprint(activeRules, legalRuleData)) return null
  return activeMetadata
}
