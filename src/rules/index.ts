/**
 * Active rule set for the calculator.
 *
 * Year-specific rates (BBG, GKV Zusatzbeitrag, Rentenwert, Basiszins, cohort
 * tables, …) live in a year-named file like `de2026.ts`. To switch rule years:
 *
 *   1. Add `de2027.ts` with officially verified statutory values AND the
 *      co-located provenance metadata block at the bottom of the file; any
 *      same-year amendment bumps `revision` and re-points the affected
 *      `source` in the same commit. (Done for 2027 in #488: `de2027.ts`
 *      exists and is exported below, but is NOT active yet.)
 *   2. Change the `activeRules` re-export below to point at the new year —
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
// TODO(2027-01-01, #488): swap to `import { de2027Rules as activeRules, de2027RulesMetadata } from './de2027'`
// and point activeRulesMetadata / activeRuleSetIdentity / rulesMetadataById at de2027RulesMetadata.
// The same change must re-point the production modules that import `de2026Rules` directly
// instead of `activeRules` (`grep -rl "rules/de2026'" src --include=*.ts --include=*.tsx`).
// API: `src/api/rules.ts` keeps 2026 requestable via `RETAINED_API_RULE_SETS` (resolver and
// manifest share `SUPPORTED_RULE_YEARS`); after the swap verify explicit `ruleYear: 2026`
// still resolves to de2026Rules and an omitted year resolves to 2027.
// Displays reading `healthAndCareCapMonth` as a combined KV/PV ceiling must show the separate
// PV ceiling (`careCapMonth`) once they differ: `KvPvLastPanel` (`monthlyKvPvBbg` prop).
import { de2026Rules as activeRules, de2026RulesMetadata } from './de2026'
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
export const activeRulesMetadata: RuleSetMetadata = de2026RulesMetadata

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
  de2026RulesMetadata,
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
  if (identity.ruleSetId !== de2026RulesMetadata.ruleSetId) return null
  if (identity.ruleYear !== de2026RulesMetadata.ruleYear) return null
  if (identity.revision !== de2026RulesMetadata.revision) return null
  if (identity.contentFingerprint !== ruleSetFingerprint(activeRules, legalRuleData)) return null
  return de2026RulesMetadata
}
