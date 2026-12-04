// Proves the architecture guardrails in eslint.config.js fire. Each case was
// prose in CLAUDE.md / AGENTS.md before the agent-text audit (#510).
import { describe, expect, it } from 'vitest'
import { ESLint } from 'eslint'

const eslint = new ESLint()

async function messages(filePath, code) {
  const [result] = await eslint.lintText(code, { filePath })
  return result.messages.map((m) => `${m.ruleId}: ${m.message}`)
}

const cases = [
  ['positional basis scenario', 'src/app/x.ts', 'export const f = (a: { returnScenarios: { id: string }[] }) => a.returnScenarios[0]', /no-restricted-syntax: returnScenarios\[0\]/],
  ['positional scenarios alias', 'src/features/x.ts', 'export const f = (scenarios: { id: string }[]) => scenarios[0]', /no-restricted-syntax: returnScenarios\[0\]/],
  ['direct saved-state read', 'src/features/x.ts', "export const f = () => localStorage.getItem('k')", /no-restricted-syntax: Read\/write saved state/],
  ['window.localStorage read', 'src/app/x.ts', "export const f = () => window.localStorage.setItem('k', 'v')", /no-restricted-syntax: Read\/write saved state/],
  ['fetch outside sanctioned backends', 'src/features/x.ts', "export const f = () => fetch('https://example.com')", /no-restricted-globals: .*sanctioned backends/],
  ['tracking pixel', 'src/app/x.ts', "export const f = () => { const i = new Image(); i.src = 'https://t' }", /no-restricted-syntax: .*sanctioned backends/],
  ['sendBeacon', 'src/app/x.ts', "export const f = () => navigator.sendBeacon('https://t')", /no-restricted-syntax: .*sanctioned backends/],
  ['cookie', 'src/app/x.ts', "export const f = () => document.cookie", /no-restricted-syntax: No cookies/],
  ['persistent disclaimer dismissal', 'src/features/workspace/DisclaimerBanner.tsx', "export const f = () => localStorage.setItem('disclaimer-dismissed', '1')", /no-restricted-globals: .*sessionStorage/],
  ['persistent disclaimer dismissal via window', 'src/features/workspace/DisclaimerBanner.tsx', "export const f = () => window.localStorage.setItem('disclaimer-dismissed', '1')", /no-restricted-syntax: .*sessionStorage/],
  ['persistent disclaimer dismissal via globalThis', 'src/features/workspace/DisclaimerBanner.tsx', "export const f = () => globalThis.localStorage.setItem('disclaimer-dismissed', '1')", /no-restricted-syntax: .*sessionStorage/],
  ['engine money rounding', 'src/engine/x.ts', 'export const f = (v: number) => Math.round(v * 100) / 100', /no-restricted-syntax: The engine returns full-precision/],
  ['engine toFixed', 'src/engine/x.ts', 'export const f = (v: number) => Number(v.toFixed(2))', /no-restricted-syntax: The engine returns full-precision/],
  ['engine imports React', 'src/engine/x.ts', "import { useMemo } from 'react'\nexport const f = useMemo", /no-restricted-imports: .*React-free/],
  ['engine imports app layer', 'src/engine/x.ts', "import { ROUTES } from '../app/useRoute'\nexport const f = ROUTES", /no-restricted-imports: .*must not import from src\/app/],
  ['product simulator calls funding helper', 'src/engine/products/x.ts', "import { calculateBasisrenteFunding } from '../basisrente'\nexport const f = calculateBasisrenteFunding", /no-restricted-imports: .*consume ctx from buildContext/],
]

describe('eslint architecture guardrails', () => {
  it.each(cases)('%s is rejected', async (_name, filePath, code, expected) => {
    expect((await messages(filePath, code)).some((m) => expected.test(m))).toBe(true)
  })

  it('allows the sanctioned owners', async () => {
    expect(await messages('src/storage.ts', "export const f = () => localStorage.getItem('k')")).toEqual([])
    expect(await messages('src/features/qa-feedback/export/workerSubmit.ts', "export const f = () => fetch('https://qa.rentenwiki.de')")).toEqual([])
    expect(await messages('src/engine/x.test.ts', 'export const f = (v: number) => Math.round(v)')).toEqual([])
    expect(await messages('src/features/workspace/DisclaimerBanner.tsx', "export const f = () => window.sessionStorage.getItem('disclaimer-dismissed')")).toEqual([])
  })
})
