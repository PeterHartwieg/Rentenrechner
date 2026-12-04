// Public brand guardrail (was CLAUDE.md prose): user-visible titles, meta and
// share surfaces say "RentenWiki", never the internal name "Rentenrechner".
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PUBLIC_ROUTE_ENTRIES } from './publicRouteRegistry'

describe('public brand surfaces', () => {
  it('index.html shell carries no internal name', () => {
    expect(readFileSync('index.html', 'utf8')).not.toMatch(/Rentenrechner/)
  })

  it.each(PUBLIC_ROUTE_ENTRIES.map((route) => [route.canonical, route] as const))('%s head copy carries no internal name', (_canonical, route) => {
    const { title, metaDescription, summary, faq, calculatorCta } = route
    expect(JSON.stringify({ title, metaDescription, summary, faq, calculatorCta })).not.toMatch(/Rentenrechner/)
  })
})
