/**
 * The active rule year is switched in one place: `src/rules/index.ts` (#563).
 *
 * Production code that imports a year file directly would silently stay on the
 * old year after a swap, so every such import outside the two files that
 * deliberately need a past year fails here.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolveRuleYear } from '../api/rules'
import { simulateDefault } from '../test/factories'
import {
  activeRules,
  activeRulesMetadata,
  de2026Rules,
  de2027Rules,
  de2027RulesMetadata,
  RULES_YEAR,
} from './index'

const root = process.cwd()

/** Files that need a named past year, with the reason. */
const PAST_YEAR_USERS: Record<string, string> = {
  'src/api/rules.ts': 'keeps retired years requestable through the API',
  'src/storage.ts': 'recognises a legacy default derived from the 2026 → 2027 wage growth',
}

function productionSources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return productionSources(path)
    return /\.(tsx?|mdx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : []
  })
}

function yearFileUsers(): string[] {
  return productionSources(join(root, 'src'))
    .map((path) => ({ path: relative(root, path).split(sep).join('/'), source: readFileSync(path, 'utf8') }))
    .filter(({ path }) => !path.startsWith('src/rules/'))
    .filter(({ source }) =>
      /(?:from|import)\s*\(?\s*['"][^'"]*\/de20\d\d['"]/.test(source) ||
      /\bimport\s*(?:type\s*)?\{[^}]*\bde20\d\dRules(?:Metadata)?\b[^}]*\}/.test(source))
    .map(({ path }) => path)
    .sort()
}

describe('active rule year entry point (#563)', () => {
  it('uses 2027 as the active rule year', () => {
    expect(activeRules).toBe(de2027Rules)
    expect(activeRulesMetadata).toBe(de2027RulesMetadata)
    expect(RULES_YEAR).toBe(2027)
  })

  it('lets no production module bypass activeRules by importing a year file', () => {
    expect(yearFileUsers()).toEqual(Object.keys(PAST_YEAR_USERS).sort())
  })

  it('keeps 2026 requestable and unchanged as a past year', () => {
    const past = resolveRuleYear(2026)
    expect(past.ok && past.data.rules).toBe(de2026Rules)
    const current = resolveRuleYear()
    expect(current.ok && current.data.rules).toBe(de2027Rules)
    expect(de2026Rules.socialSecurity).toMatchObject({
      pensionCapYear: 101_400,
      healthCareCapYear: 69_750,
      careCapYear: 69_750,
      healthAndCareCapMonth: 5_812.5,
      careCapMonth: 5_812.5,
      careEmployeeChildlessRate: 0.024,
      careRetirementChildlessRate: 0.042,
      bezugsgroesseMonthly: 3_955,
      kvFreibetragVersorgungMonthly: 197.75,
      durchschnittsentgelt: 51_944,
    })
    expect(de2026Rules.basisrente.schicht1CapSingle).toBe(30_826)
  })

  it('feeds the default simulation from the active year, distinct from 2026', () => {
    const active = simulateDefault()
    expect(active.bavFunding).toEqual(simulateDefault({ rules: de2027Rules }).bavFunding)
    expect(active.bavFunding).not.toEqual(simulateDefault({ rules: de2026Rules }).bavFunding)
  })
})
