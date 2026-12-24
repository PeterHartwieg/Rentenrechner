/**
 * THE swap point for the annual rule-year change. Nothing else has to move:
 * every production module reads `activeRules` (ESLint rejects importing a year
 * file outside `src/rules/`), and `src/rules/index.ts` derives the identity,
 * metadata and `RULES_YEAR` from this one line.
 *
 * TODO(2027-01-01, #488): change `de2026` to `de2027` in all three places below.
 * Never earlier: next year's BBG / caps would be applied to current-year
 * calculations. Rehearse the change at any time with `npm run test:rollover`
 * (docs/rules-versioning.md → "Rehearse the swap").
 */
export { de2026Rules as activeRules, de2026RulesMetadata as activeRulesMetadata } from './de2026'
