import { describe, expect, it } from 'vitest'
import { parseCLI } from 'vitest/node'
import { planChecks } from './ci-focused.mjs'

const plan = (files, options = {}) => planChecks(files, { exists: () => true, ...options })

describe('focused CI selection', () => {
  it.each([[], ['docs/diagram.png'], ['docs/redesign/mockup.html']].map((files) => [files]))('skips non-markdown documentation or empty diffs: %j', (files) => {
    expect(plan(files).commands).toEqual([])
  })

  it.each([['README.md'], ['docs/design.md', 'AGENTS.md', '.github/pull_request_template.md']].map((files) => [files]))('runs only the agent-text checks for markdown-only diffs: %j', (files) => {
    expect(plan(files).commands).toEqual([['vitest', ['run', 'scripts/agent-text.test.mjs']]])
  })

  it('lints and typechecks a single engine change and runs its related tests', () => {
    expect(plan(['src/engine/altersvorsorgedepot.ts']).commands).toEqual([
      ['eslint', ['--max-warnings=0', '--', 'src/engine/altersvorsorgedepot.ts']],
      ['tsc', ['-b']],
      ['vitest', ['related', '--run', '--passWithNoTests', 'src/engine/altersvorsorgedepot.ts']],
    ])
  })

  it('runs changed tests directly, including when no source changed', () => {
    expect(plan(['src/engine/tax.test.ts']).commands).toContainEqual(['vitest', ['run', 'src/engine/tax.test.ts']])
  })

  it.each([
    'src/content/copy/entries/landing.copy.json',
    'src/features/publicPages/altersvorsorgedepot-rechner.faq.json',
  ])('runs related tests for a source JSON-only change: %s', (file) => {
    expect(plan([file]).commands).toEqual([
      ['tsc', ['-b']],
      ['vitest', ['related', '--run', '--passWithNoTests', file]],
    ])
  })

  it.each([
    ['src/engine/__snapshots__/simulate.integration.test.ts.snap', 'src/engine/simulate.integration.test.ts'],
    ['src/features/results/__snapshots__/Results.test.tsx.snap', 'src/features/results/Results.test.tsx'],
  ])('runs the owning test for a snapshot-only change: %s', (snapshot, owner) => {
    // A removed snapshot must also run its surviving test.
    expect(plan([snapshot], { exists: (file) => file === owner }).commands).toEqual([
      ['tsc', ['-b']],
      ['vitest', ['run', owner]],
    ])
  })

  it('deduplicates a changed snapshot and its changed owning test', () => {
    expect(plan([
      'src/engine/__snapshots__/simulate.integration.test.ts.snap',
      'src/engine/simulate.integration.test.ts',
    ]).commands).toContainEqual(['vitest', ['run', 'src/engine/simulate.integration.test.ts']])
  })

  it('passes filenames to the Vitest 5 parser instead of its ignored double-dash bucket', () => {
    const sources = plan(['src/engine/altersvorsorgedepot.ts']).commands.find(([command]) => command === 'vitest')
    expect(parseCLI(`vitest ${sources[1].join(' ')}`).options.related).toEqual(['src/engine/altersvorsorgedepot.ts'])
    const tests = plan(['src/engine/tax.test.ts']).commands.find(([command]) => command === 'vitest')
    expect(parseCLI(`vitest ${tests[1].join(' ')}`).filter).toEqual(['src/engine/tax.test.ts'])
  })

  it('keeps removed source paths for related tests but never lints deleted files', () => {
    const commands = plan(['src/engine/removed.ts'], { exists: () => false }).commands
    expect(commands.map(([command]) => command)).toEqual(['tsc', 'vitest'])
    expect(commands[1][1]).toContain('src/engine/removed.ts')
  })

  it.each(['package.json', 'package-lock.json', 'workers/simulate/package-lock.json', 'tsconfig.app.json',
    'workers/qa-submit/tsconfig.json', 'vite.config.ts', 'vitest.stryker.config.ts', 'workers/simulate/vitest.config.ts', 'eslint.config.js',
    'src/vitest.setup.ts', 'src/test/fixture.ts', 'src/rules/de2026.ts', 'src/domain/index.ts', '.github/workflows/pr-verify.yml'])('escalates high-risk input %s', (file) => {
    expect(plan([file])).toMatchObject({ mode: 'full', commands: [['npm', ['run', 'verify']]] })
    expect(plan([file]).reasons.join()).toContain(file)
  })

  it('escalates broad diffs, explicit full requests, and full-ci labels', () => {
    expect(plan(Array.from({ length: 41 }, (_, i) => `docs/${i}.md`)).mode).toBe('full')
    expect(plan(['README.md'], { labels: ['full-ci'] }).mode).toBe('full')
    expect(plan([], { full: true }).mode).toBe('full')
    expect(plan(['README.md'], { labels: ['other'] }).mode).toBe('focused')
  })

  it.each(['src/app/useRoute.ts', 'src/app/useRoute.test.ts', 'src/seo/publicRouteRegistry.ts', 'scripts/prerender.mjs'])('covers routes only for route inputs: %s', (file) => {
    expect(plan([file]).commands).toContainEqual(['npm', ['run', 'test:route-coverage']])
  })

  it.each(['public/robots.txt', 'src/seo/routes.ts', 'index.html', 'wrangler.jsonc', 'scripts/check-dist.mjs', 'scripts/generate-og-images.mjs'])('builds only for build inputs: %s', (file) => {
    expect(plan([file]).commands.slice(-2)).toEqual([['npm', ['run', 'build']], ['npm', ['run', 'check:dist']]])
  })

  it('selects only the changed worker or the simulate API consumer', () => {
    for (const file of ['workers/simulate/src/index.ts', 'src/api/simulate.ts']) {
      const commands = plan([file]).commands
      expect(commands).toContainEqual(['npm', ['--prefix', 'workers/simulate', 'run', 'typecheck']])
      expect(commands).toContainEqual(['npm', ['--prefix', 'workers/simulate', 'run', 'test']])
      expect(JSON.stringify(commands)).not.toContain('qa-submit')
    }
    const commands = plan(['workers/qa-submit/src/index.ts']).commands
    expect(commands).toContainEqual(['npm', ['--prefix', 'workers/qa-submit', 'run', 'test']])
    expect(commands.some(([command]) => command === 'vitest')).toBe(false)
  })
})
