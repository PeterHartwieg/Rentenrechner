// Public brand guardrail (was CLAUDE.md prose): user-visible titles, meta and
// share surfaces say "RentenWiki", never the internal name "Rentenrechner".
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PUBLIC_ROUTE_ENTRIES } from './publicRouteRegistry'

describe('public brand surfaces', () => {
  it('index.html shell carries no internal name', () => {
    expect(readFileSync('index.html', 'utf8')).not.toMatch(/Rentenrechner/)
  })

  it.each(PUBLIC_ROUTE_ENTRIES.map((route) => [route.path, route]))('%s head copy carries no internal name', (_path, route) => {
    const visible = JSON.stringify(route, (key, value) => (key === 'path' || key === 'id' ? undefined : value))
    expect(visible).not.toMatch(/Rentenrechner/)
  })
})
