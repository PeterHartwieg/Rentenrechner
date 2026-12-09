// Agent-facing text stays small, classified and true (#510).
// Recurring failure modes this replaces with checks instead of more prose:
// root instructions growing past what an agent reads, a second root file
// drifting from the first, new docs nobody classified, and docs pointing at
// files that no longer exist.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { loadInventory, ruleFor, trackedAgentText } from './agent-text-inventory.mjs'

const ROOT_BUDGET_BYTES = 6_000
const inventory = loadInventory()
const files = trackedAgentText()

describe('agent-facing text', () => {
  it('every tracked markdown/skill file is classified in docs/agent-text-audit/inventory.json', () => {
    expect(files.filter((file) => !ruleFor(inventory, file))).toEqual([])
  })

  it('inventory rules all still match something', () => {
    expect(inventory.rules.filter((rule) => !files.some((file) => ruleFor(inventory, file) === rule)).map((r) => r.match)).toEqual([])
  })

  it(`AGENTS.md is the single root and stays under ${ROOT_BUDGET_BYTES} bytes`, () => {
    expect(statSync('AGENTS.md').size).toBeLessThanOrEqual(ROOT_BUDGET_BYTES)
    // Claude Code reads CLAUDE.md, Codex reads AGENTS.md: one imports the other so they cannot drift.
    expect(readFileSync('CLAUDE.md', 'utf8').trim()).toBe('@AGENTS.md')
  })

  it('repo paths named in instruction files exist', () => {
    const instructionFiles = files.filter((file) => /^(root instructions|domain doc)/.test(ruleFor(inventory, file)?.class ?? ''))
    const missing = []
    for (const file of instructionFiles) {
      for (const [, path] of readFileSync(file, 'utf8').matchAll(/`((?:src|docs|scripts|workers|public)\/[^`\s:*{}<>]+?)(?::\d+(?:[–-]\d+)?)?`/g)) {
        if (!existsSync(path.replace(/\/$/, ''))) missing.push(`${file}: ${path}`)
      }
    }
    expect(missing).toEqual([])
  })
})
