import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

// Architecture guardrails that used to live only as prose in CLAUDE.md /
// AGENTS.md. Each rule's message names the invariant so an agent that trips
// it gets the reason without reading the docs. Flat config replaces (not
// merges) a rule per matching block, so selectors are composed per file group
// below instead of being spread over several blocks.

const TESTS = ['**/*.test.{ts,tsx}', '**/__tests__/**', 'src/test/**', '**/testHelpers.ts']

// --- Return scenarios -------------------------------------------------------
const NO_POSITIONAL_SCENARIO = [
  {
    selector:
      "MemberExpression[computed=true][property.value=0][object.name=/^(returnScenarios|scenarios)$/]",
    message:
      "returnScenarios[0] is 'konservativ', not 'basis'. Use pickReturnScenario() from src/engine/returnScenarioPick.ts.",
  },
  {
    selector:
      "MemberExpression[computed=true][property.value=0][object.property.name=/^(returnScenarios|scenarios)$/]",
    message:
      "returnScenarios[0] is 'konservativ', not 'basis'. Use pickReturnScenario() from src/engine/returnScenarioPick.ts.",
  },
]

// --- Storage: one migrate+validate pipeline (src/storage.ts) ----------------
const STORAGE_MESSAGE =
  'Read/write saved state only through src/storage.ts (migrateAndValidateState) or src/utils/safeStorage.ts.'
const NO_DIRECT_STORAGE = [
  {
    selector:
      "MemberExpression[property.name=/^(getItem|setItem|removeItem|clear)$/][object.name=/^(localStorage|sessionStorage)$/]",
    message: STORAGE_MESSAGE,
  },
  {
    selector:
      "MemberExpression[property.name=/^(getItem|setItem|removeItem|clear)$/][object.property.name=/^(localStorage|sessionStorage)$/]",
    message: STORAGE_MESSAGE,
  },
]
// Files that own a storage key of their own. Adding to this list is a review
// decision, not a lint fix.
const STORAGE_OWNERS = [
  'src/storage.ts',
  'src/utils/safeStorage.ts',
  'src/data/scenarioLibrary.ts',
  'src/app/useRoute.ts',
  'src/features/qa-feedback/QaFeedbackProvider.tsx',
  'src/features/qa-feedback/devCode.ts',
  'src/features/workspace/DisclaimerBanner.tsx',
]

// --- Backend boundary: no network or tracking from the frontend -------------
const NETWORK_MESSAGE =
  'Frontend network calls are limited to the sanctioned backends (ADR-0001 QA Worker, ADR-0002 Simulate API). A new endpoint needs an ADR.'
const NO_NETWORK_SYNTAX = [
  { selector: "NewExpression[callee.name='Image']", message: NETWORK_MESSAGE },
  { selector: "MemberExpression[object.name='navigator'][property.name='sendBeacon']", message: NETWORK_MESSAGE },
  { selector: "MemberExpression[object.name='document'][property.name='cookie']", message: 'No cookies (CLAUDE.md guardrail 3, GDPR).' },
  { selector: "MemberExpression[object.name='window'][property.name=/^(fetch|XMLHttpRequest|WebSocket|EventSource)$/]", message: NETWORK_MESSAGE },
]
const NO_NETWORK_GLOBALS = ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource'].map((name) => ({
  name,
  message: NETWORK_MESSAGE,
}))
const NETWORK_OWNERS = ['src/features/qa-feedback/export/workerSubmit.ts']

// --- Engine: full-precision, React-free, context-fed ------------------------
const ROUNDING_MESSAGE =
  'The engine returns full-precision floats; round at the display boundary (src/utils/format.ts). Statutory rounding needs an eslint-disable with the legal basis.'
const NO_ENGINE_ROUNDING = [
  { selector: "CallExpression[callee.object.name='Math'][callee.property.name='round']", message: ROUNDING_MESSAGE },
  { selector: "CallExpression[callee.property.name='toFixed']", message: ROUNDING_MESSAGE },
  { selector: "NewExpression[callee.object.name='Intl']", message: ROUNDING_MESSAGE },
]
const ENGINE_IMPORT_PATTERNS = [
  { regex: '^react(-dom)?(/|$)', message: 'src/engine stays React-free; UI siblings live in src/features.' },
  { regex: '(^|/)(app|features|ui)(/|$)', message: 'src/engine must not import from src/app, src/features or src/ui.' },
]
const FUNDING_MESSAGE =
  'Product simulators consume ctx from buildContext (src/engine/simulationContext.ts); they must not call funding helpers directly.'
const PRODUCT_FUNDING_PATHS = [
  ['../salary', ['calculateBavFunding']],
  ['../basisrente', ['calculateBasisrenteFunding']],
  ['../altersvorsorgedepot', ['calculateAvdFunding']],
  ['../avdSaverFunding', ['calculateAvdSaverFunding']],
  ['../riester', ['calculateRiesterFunding', 'calculateRiesterIndividualFunding']],
  ['../riesterHousehold', ['calculateRiesterHouseholdFunding']],
].map(([name, importNames]) => ({ name, importNames, message: FUNDING_MESSAGE }))

const syntax = (...groups) => ['error', ...groups.flat()]

export default defineConfig([
  globalIgnores(['dist', '.claude']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: TESTS,
    rules: {
      'no-restricted-syntax': syntax(NO_POSITIONAL_SCENARIO, NO_DIRECT_STORAGE, NO_NETWORK_SYNTAX),
      'no-restricted-globals': ['error', ...NO_NETWORK_GLOBALS],
    },
  },
  {
    files: STORAGE_OWNERS,
    rules: { 'no-restricted-syntax': syntax(NO_POSITIONAL_SCENARIO, NO_NETWORK_SYNTAX) },
  },
  {
    files: ['src/features/workspace/DisclaimerBanner.tsx'],
    rules: {
      // Browser-qualified access (window./globalThis./self.localStorage) is not a
      // bare global, so no-restricted-globals alone would miss it.
      'no-restricted-syntax': syntax(NO_POSITIONAL_SCENARIO, NO_NETWORK_SYNTAX, [
        {
          selector: "MemberExpression[object.name=/^(window|globalThis|self)$/][property.name='localStorage']",
          message: 'The disclaimer may be collapsed per session only: use sessionStorage (CLAUDE.md guardrail 1).',
        },
      ]),
      'no-restricted-globals': [
        'error',
        ...NO_NETWORK_GLOBALS,
        { name: 'localStorage', message: 'The disclaimer may be collapsed per session only: use sessionStorage (CLAUDE.md guardrail 1).' },
      ],
    },
  },
  {
    files: NETWORK_OWNERS,
    rules: { 'no-restricted-globals': 'off' },
  },
  {
    files: ['src/engine/**/*.ts'],
    ignores: TESTS,
    rules: {
      'no-restricted-syntax': syntax(NO_POSITIONAL_SCENARIO, NO_DIRECT_STORAGE, NO_NETWORK_SYNTAX, NO_ENGINE_ROUNDING),
      'no-restricted-imports': ['error', { patterns: ENGINE_IMPORT_PATTERNS }],
    },
  },
  {
    files: ['src/engine/products/**/*.ts'],
    ignores: TESTS,
    rules: {
      'no-restricted-imports': ['error', { patterns: ENGINE_IMPORT_PATTERNS, paths: PRODUCT_FUNDING_PATHS }],
    },
  },
])
