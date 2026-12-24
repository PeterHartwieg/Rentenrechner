/**
 * Rehearse the annual rule-year swap (docs/rules-versioning.md → "Rehearse the
 * swap"). Runs the unit tests twice without changing a source file:
 *   1. clock:  next year's calendar, current rules (what main sees on 1 January
 *              before the swap is merged);
 *   2. rules:  next year's calendar and next year's rules (the swap itself).
 * Usage: npm run test:rollover [-- clock|rules] [vitest file filters]
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const activeYear = Number(readFileSync(`${root}src/rules/active.ts`, 'utf8').match(/from '\.\/de(\d{4})'/)?.[1])
if (!activeYear) throw new Error('No active rule year found in src/rules/active.ts')
const nextYear = activeYear + 1
if (!existsSync(`${root}src/rules/de${nextYear}.ts`)) {
  console.log(`src/rules/de${nextYear}.ts does not exist yet: nothing to rehearse.`)
  process.exit(0)
}

const args = process.argv.slice(2)
const only = ['clock', 'rules'].includes(args[0]) ? args.shift() : undefined
const failed = []
for (const pass of ['clock', 'rules']) {
  if (only && only !== pass) continue
  const env = { ...process.env, ROLLOVER_DATE: `${nextYear}-01-02T09:00:00` }
  delete env.ROLLOVER_RULES
  if (pass === 'rules') env.ROLLOVER_RULES = String(nextYear)
  console.log(`\nRollover rehearsal "${pass}": ${env.ROLLOVER_DATE}, rules ${env.ROLLOVER_RULES ?? activeYear}`)
  const { status } = spawnSync(process.execPath,
    [`${root}node_modules/vitest/vitest.mjs`, 'run', '--config', 'vitest.rollover.config.ts', ...args],
    { cwd: root, env, stdio: 'inherit' })
  if (status !== 0) failed.push(pass)
}
if (failed.length > 0) {
  console.error(`\nRollover rehearsal failed: ${failed.join(', ')}`)
  process.exit(1)
}
