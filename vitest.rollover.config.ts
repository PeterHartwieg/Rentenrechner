import { readFileSync } from 'node:fs'
import { mergeConfig, type Plugin } from 'vite'
import baseConfig from './vite.config'

const nextYear = process.env.ROLLOVER_RULES

/** Applies the documented year swap (`src/rules/active.ts`) in memory only. */
function rolloverRules(): Plugin {
  return {
    name: 'rollover-rules',
    enforce: 'pre',
    load(id) {
      if (!nextYear || !id.replaceAll('\\', '/').endsWith('/src/rules/active.ts')) return
      return readFileSync(id, 'utf8').replace(/\bde\d{4}(?=Rules|')/g, `de${nextYear}`)
    },
  }
}

export default mergeConfig(baseConfig, {
  plugins: [rolloverRules()],
  test: {
    setupFiles: ['./src/test/rolloverClock.ts'],
    // Vitest's on-disk transform cache does not see ROLLOVER_RULES: it would
    // serve the un-swapped module and the rehearsal would pass without testing
    // anything. The setup file also asserts the swap took effect.
    fsModuleCache: false,
    // Scenario baselines are captured per rule year and re-captured on swap day
    // (`npm run scenario:update`), so they cannot match next year's rules.
    exclude: nextYear ? ['src/test/scenarioReports/**'] : [],
  },
})
