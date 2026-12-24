import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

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
    // The annual rule swap is one line in `src/rules/active.ts`. A module that
    // names a year file keeps calculating with last year's values after it.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/rules/**', 'src/domain/**', 'src/test/**', '**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          {
            regex: '/rules/de\\d{4}$',
            message: 'Import `activeRules` from `src/rules` instead of a year file.',
          },
          {
            regex: '/rules(/index)?$',
            importNamePattern: '^de\\d{4}Rules',
            message: 'Use `activeRules`; named years are only for retained API years and historical migrations.',
          },
        ],
      }],
    },
  },
])
