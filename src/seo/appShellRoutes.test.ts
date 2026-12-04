import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ROUTES, pathToRoute, routeToHref, routeToPath, type Route, type RouteKind } from '../app/useRoute'
import { PUBLIC_ROUTE_IDS } from './publicRouteRegistry'
import { APP_SHELL_ROUTES, NOINDEX_SHELL_FILES } from './appShellRoutes'

// QA-12: a normal refresh of an in-app URL must get a 200 page, not the
// Workers `404-page` fallback (HTTP 404 + "Seite nicht gefunden" markup that
// the client then hydrates against a different page: React #418).
//
// One sample URL per route kind. `Record<RouteKind, …>` makes a new route kind
// a type error here until someone decides how it is served on refresh.
const SAMPLE_ROUTES: Record<RouteKind, Route> = {
  'home': ROUTES.home,
  'artikel': ROUTES.artikel,
  'methode': ROUTES.methode,
  'eingaben': ROUTES.eingaben,
  'eingaben-produkte': ROUTES.eingabenProdukte,
  'impressum': ROUTES.impressum,
  'datenschutz': ROUTES.datenschutz,
  'rentenluecke-rechner': ROUTES.rentenlueckeRechner,
  'bav-rechner': ROUTES.bavRechner,
  'etf-vs-bav': ROUTES.etfVsBav,
  'riester-rechner': ROUTES.riesterRechner,
  'altersvorsorgedepot-rechner': ROUTES.altersvorsorgedepotRechner,
  'riester-vs-altersvorsorgedepot': ROUTES.riesterVsAltersvorsorgedepot,
  'altersvorsorgedepot-anbieter': ROUTES.altersvorsorgedepotAnbieter,
  'altersvorsorgedepot-gesetz': ROUTES.altersvorsorgedepotGesetz,
  'basisrente-rechner': ROUTES.basisrenteRechner,
  'private-rentenversicherung-rechner': ROUTES.privateRentenversicherungRechner,
  'rente-netto-berechnen': ROUTES.renteNettoBerechnen,
  'altersvorsorgeprodukte-vergleichen': ROUTES.altersvorsorgeprodukteVergleichen,
  'vertrag': ROUTES.vertrag('etf-1:ab12'),
  'vertrag-bearbeiten': ROUTES.vertragBearbeiten('etf-1:ab12'),
  'kapital': ROUTES.kapital,
  'vergleich': ROUTES.vergleich,
  'vergleich-detail': ROUTES.vergleichDetail,
  'vorsorge-neu': ROUTES.vorsorgeNeu,
  'alternativen': ROUTES.alternativen,
  'not-found': ROUTES.notFound,
}

/** `public/_redirects` 200-rewrites, e.g. `/vertrag/* /app-shell/ 200`. */
const REWRITES = readFileSync(new URL('../../public/_redirects', import.meta.url), 'utf8')
  .split('\n')
  .map((line) => line.trim().split(/\s+/))
  .filter((parts) => parts.length === 3 && parts[2] === '200' && !parts[0].startsWith('#'))
  .map(([from, to]) => ({ prefix: from.replace(/\*$/, ''), wildcard: from.endsWith('*'), to }))

/** The `dist/` file the asset binding serves with 200 for `pathname`, or null (404 page). */
function servedFile(pathname: string): string | null {
  const path = pathname.length > 1 ? pathname.replace(/\/$/, '') : pathname
  if (path === '/') return 'index.html'
  if ((PUBLIC_ROUTE_IDS as readonly string[]).includes(path) && path !== '/404') return `${path.slice(1)}/index.html`
  const shell = APP_SHELL_ROUTES.find((route) => route.routePath === path)
  if (shell) return shell.file
  const rewrite = REWRITES.find((rule) => rule.wildcard ? pathname.startsWith(rule.prefix) : pathname === rule.prefix)
  if (rewrite) return APP_SHELL_ROUTES.find((route) => `/${route.file.replace(/index\.html$/, '')}` === rewrite.to)?.file ?? null
  return null
}

describe('in-app URLs survive a refresh (QA-12)', () => {
  const served = Object.entries(SAMPLE_ROUTES).filter(([kind]) => kind !== 'not-found')

  it.each(served)('%s is served with a page of its own, not the 404 fallback', (_kind, route) => {
    for (const url of new Set([routeToPath(route), routeToHref(route)])) {
      expect(servedFile(url), url).not.toBeNull()
      expect(pathToRoute(url)).toEqual(route)
    }
  })

  it('covers the chooser, the add form and saved alternatives the QA session reloaded', () => {
    expect(servedFile('/vorsorge/neu/')).toBe('vorsorge/neu/index.html')
    expect(servedFile('/alternativen/')).toBe('alternativen/index.html')
    expect(servedFile('/vertrag/etf-1%3Aab12/bearbeiten')).toBe('app-shell/index.html')
  })

  it('keeps every app shell noindex-checked and off the public registry', () => {
    for (const shell of APP_SHELL_ROUTES) {
      expect(NOINDEX_SHELL_FILES).toContain(shell.file)
      expect(PUBLIC_ROUTE_IDS as readonly string[]).not.toContain(shell.routePath)
    }
  })
})
