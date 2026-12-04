// Inventory of agent-facing text (#510). Every tracked markdown/skill file must
// match one rule in docs/agent-text-audit/inventory.json; scripts/agent-text.test.mjs
// enforces that, so new docs get classified on arrival.
//
//   node scripts/agent-text-inventory.mjs            # markdown table, grouped by rule
//   node scripts/agent-text-inventory.mjs --files    # one row per file
import { execFileSync } from 'node:child_process'
import { readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

export const AGENT_TEXT = /\.(?:md|mdc)$|^\.agents\/|^skills-lock\.json$/

export function loadInventory(root = '.') {
  return JSON.parse(readFileSync(resolve(root, 'docs/agent-text-audit/inventory.json'), 'utf8'))
}

export function trackedAgentText(root = '.') {
  return execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' })
    .split('\0')
    .filter((file) => file && AGENT_TEXT.test(file))
}

export function ruleFor(inventory, file) {
  return inventory.rules.find((rule) => (rule.match.endsWith('/') ? file.startsWith(rule.match) : file === rule.match))
}

function main() {
  const inventory = loadInventory()
  const files = trackedAgentText()
  const groups = new Map()
  for (const file of files) {
    const rule = ruleFor(inventory, file)
    const key = rule?.match ?? '(unclassified)'
    const entry = groups.get(key) ?? { rule, files: 0, bytes: 0, rows: [] }
    const bytes = statSync(file).size
    entry.files += 1
    entry.bytes += bytes
    entry.rows.push([file, bytes])
    groups.set(key, entry)
  }
  const perFile = process.argv.includes('--files')
  console.log(perFile ? '| File | Bytes | Class | Disposition |' : '| Path | Files | Bytes | Class | Disposition |')
  console.log(perFile ? '|---|---:|---|---|' : '|---|---:|---:|---|---|')
  let total = 0
  for (const [key, g] of groups) {
    total += g.bytes
    if (perFile) for (const [file, bytes] of g.rows) console.log(`| \`${file}\` | ${bytes} | ${g.rule?.class ?? '?'} | ${g.rule?.disposition ?? '?'} |`)
    else console.log(`| \`${key}\` | ${g.files} | ${g.bytes} | ${g.rule?.class ?? '?'} | ${g.rule?.disposition ?? '?'} |`)
  }
  console.log(`\nTotal: ${files.length} files, ${total} bytes`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
