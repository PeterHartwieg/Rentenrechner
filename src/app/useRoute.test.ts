/**
 * Tests for `appViewFromUrl`, `appViewFromMode`, and `detectSavedMode` --
 * the three pure helpers that together implement the
 * `rederiveFromUrl` callback in `App.tsx`.
 *
 * The back-button regression (Codex R2 P1, PR 296 R3) is exercised by
 * the "back-button scenario" test: prior to the R3 fix the `rederiveFromUrl`
 * listener only called `setCalculatorView` when the override was non-null,
 * so navigating back from `/?view=landing` to `/` left `calculatorView`
 * stuck at `'landing'`. The fix adds an `else` branch that calls
 * `appViewFromMode(detectSavedMode())`. This file pins that contract so
 * a future regression makes the test fail.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { STORAGE_KEY_V1, STORAGE_KEY_V2 } from '../storageKeys'
import { defaultWorkspace } from '../storage'
import { INVENTORY_PRODUCT_REGISTRY } from '../features/inventory/inventoryProductRegistry'
import { hasStartedPlan, withoutPlanInstances } from './portfolioState'
import {
  appViewFromUrl,
  appViewFromMode,
  detectSavedMode,
  hasSavedPlan,
  pathToRoute,
  routeToPath,
  routeToHref,
  ROUTES,
  useRoute,
  type UseRouteResult,
} from './useRoute'

// ---------------------------------------------------------------------------
// appViewFromUrl
// ---------------------------------------------------------------------------

describe('appViewFromUrl', () => {
  it('returns landing for ?view=landing', () => {
    expect(appViewFromUrl('?view=landing')).toBe('landing')
  })

  it('returns landing for view=landing (no leading ?)', () => {
    expect(appViewFromUrl('view=landing')).toBe('landing')
  })

  it('returns null for empty search', () => {
    expect(appViewFromUrl('')).toBeNull()
  })

  it('returns null for unknown view values', () => {
    expect(appViewFromUrl('?view=compare')).toBeNull()
    expect(appViewFromUrl('?view=combine')).toBeNull()
    expect(appViewFromUrl('?view=unknown')).toBeNull()
  })

  it('returns null when view param is absent', () => {
    expect(appViewFromUrl('?foo=bar')).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// appViewFromMode
// ---------------------------------------------------------------------------

describe('appViewFromMode', () => {
  it('returns landing for null (no saved state)', () => {
    expect(appViewFromMode(null)).toBe('landing')
  })

  it('returns combine for combine mode', () => {
    expect(appViewFromMode('combine')).toBe('combine')
  })

  it('returns compare for compare mode', () => {
    expect(appViewFromMode('compare')).toBe('compare')
  })
})

// ---------------------------------------------------------------------------
// detectSavedMode + back-button regression scenario
// ---------------------------------------------------------------------------

describe('detectSavedMode', () => {
  // Use a manual store to avoid dependency on jsdom localStorage availability.
  const store: Record<string, string> = {}

  beforeEach(() => {
    Object.keys(store).forEach((k) => { delete store[k] })
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store[k] ?? null,
      setItem: (k: string, v: string) => { store[k] = v },
      removeItem: (k: string) => { delete store[k] },
    })
    // Ensure no share-URL state bleeds in (hasShareStateInUrl reads window.location.search).
    vi.stubGlobal('window', {
      ...globalThis.window,
      location: { search: '' },
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns null when no saved state exists (first-time user)', () => {
    expect(detectSavedMode()).toBeNull()
  })

  it('returns compare when only the v1 key is present', () => {
    store[STORAGE_KEY_V1] = JSON.stringify({ returnScenarios: [] })
    expect(detectSavedMode()).toBe('compare')
  })

  it('returns combine when the v2 key carries mode=combine', () => {
    store[STORAGE_KEY_V2] = JSON.stringify({ mode: 'combine' })
    expect(detectSavedMode()).toBe('combine')
  })

  it('returns compare when the v2 key carries mode=compare', () => {
    store[STORAGE_KEY_V2] = JSON.stringify({ mode: 'compare' })
    expect(detectSavedMode()).toBe('compare')
  })

  it('returns compare when the v2 key is present but has no valid mode field', () => {
    store[STORAGE_KEY_V2] = JSON.stringify({ schemaVersion: 2 })
    expect(detectSavedMode()).toBe('compare')
  })

  it('recognizes share URLs before inspecting saved mode', () => {
    window.location.search = '?s=shared-state'
    store[STORAGE_KEY_V2] = JSON.stringify({ mode: 'combine' })
    expect(detectSavedMode()).toBe('compare')
  })

  it.each(['{broken', 'null', '[]', 'false', '42', '"text"'])(
    'falls back to v1 for unusable v2 data: %s', (raw) => {
      store[STORAGE_KEY_V2] = raw
      expect(detectSavedMode()).toBeNull()
      store[STORAGE_KEY_V1] = '{}'
      expect(detectSavedMode()).toBe('compare')
    },
  )

  it('handles absent storage and storage access errors', () => {
    vi.stubGlobal('localStorage', undefined)
    expect(detectSavedMode()).toBeNull()
    vi.stubGlobal('localStorage', { getItem() { throw new Error('blocked') } })
    expect(detectSavedMode()).toBeNull()
  })

  // -------------------------------------------------------------------------
  // Back-button regression (PR 296 R3 - Codex R2 P1)
  //
  // Scenario: returning combine-mode user clicks the "Vergleich" chrome tab
  // which navigates to /?view=landing. App mounts with view='landing'.
  // User presses back -- URL returns to / (no ?view param). The
  // rederiveFromUrl listener fires. With the R3 fix the else branch calls
  // appViewFromMode(detectSavedMode()) and view becomes 'combine'.
  //
  // This test pins that the two pure helpers, composed exactly as the else
  // branch does, produce 'combine' -- i.e. when the override disappears
  // the saved mode wins.
  // -------------------------------------------------------------------------

  it('back-button scenario: override absent => appViewFromMode(detectSavedMode()) returns saved mode', () => {
    // Saved state: combine mode.
    store[STORAGE_KEY_V2] = JSON.stringify({ mode: 'combine' })

    // Simulate arrival at /?view=landing: override is present.
    const withOverride = appViewFromUrl('?view=landing')
    expect(withOverride).toBe('landing')

    // Simulate browser back to /: override disappears.
    const afterBack = appViewFromUrl('')
    expect(afterBack).toBeNull()

    // The R3 else branch: appViewFromMode(detectSavedMode()) must restore 'combine'.
    const restored = appViewFromMode(detectSavedMode())
    expect(restored).toBe('combine')
  })

  it('first-time user scenario: no saved state => appViewFromMode(detectSavedMode()) returns landing', () => {
    // Empty store -- first-time user.
    const afterBack = appViewFromUrl('')
    expect(afterBack).toBeNull()

    // Else branch must not crash and must return 'landing'.
    const restored = appViewFromMode(detectSavedMode())
    expect(restored).toBe('landing')
  })

  it('back-button scenario: compare-mode user returns to compare dashboard', () => {
    store[STORAGE_KEY_V2] = JSON.stringify({ mode: 'compare' })

    const afterBack = appViewFromUrl('')
    expect(afterBack).toBeNull()

    const restored = appViewFromMode(detectSavedMode())
    expect(restored).toBe('compare')
  })
})

describe('hasSavedPlan', () => {
  let saved: string | null = null
  beforeEach(() => {
    saved = null
    vi.stubGlobal('localStorage', { getItem: (key: string) => (key === STORAGE_KEY_V2 ? saved : null) })
    vi.stubGlobal('window', { location: { search: '' } })
  })
  afterEach(() => vi.unstubAllGlobals())

  it.each([
    ['nothing saved', null, false],
    ['a compare-mode save', { mode: 'compare', baseline: { lastEditedAt: 1 } }, false],
    ['an opened but unfilled form', { mode: 'combine', baseline: { assumptions: { etf: [], inflationRate: 0.02 } } }, false],
    ['a save without a baseline', { mode: 'combine' }, false],
    ['a list of something other than contracts', { mode: 'combine', baseline: { assumptions: { visibleProducts: ['etf', null] } } }, false],
    ['edited personal data', { mode: 'combine', baseline: { lastEditedAt: 1, assumptions: { etf: [] } } }, true],
    ['one contract', { mode: 'combine', baseline: { assumptions: { etf: [{ instanceId: 'etf-1' }] } } }, true],
  ])('%s', (_name, workspace, expected) => {
    saved = workspace && JSON.stringify(workspace)
    expect(hasSavedPlan()).toBe(expected)
  })

  it('treats an unreadable save as no plan', () => {
    saved = '{"mode":"combine"'
    expect(hasSavedPlan()).toBe(false)
  })

  it('agrees with the full plan check on real workspaces', () => {
    const empty = { ...structuredClone(defaultWorkspace), mode: 'combine' as const }
    const filled = structuredClone(empty)
    filled.baseline.assumptions.etf = [INVENTORY_PRODUCT_REGISTRY.etf.createDefault(2026, 1, () => 'etf-1')]
    for (const workspace of [withoutPlanInstances(empty), filled]) {
      saved = JSON.stringify(workspace)
      expect(hasSavedPlan()).toBe(hasStartedPlan(workspace))
    }
    expect(hasStartedPlan(filled)).toBe(true)
  })
})

describe('pathToRoute edge cases', () => {
  it.each([
    ['/methode/', ROUTES.methode],
    ['/vertrag/', ROUTES.notFound],
    ['/vertrag', ROUTES.notFound],
    ['/unknown', ROUTES.notFound],
    ['', ROUTES.notFound],
    ['/vertrag/x/bearbeiten/', ROUTES.vertragBearbeiten('x')],
    ['/vertrag/bav%3A1%2F%C3%A4%20x/', ROUTES.vertrag('bav:1/ä x')],
    ['/vertrag/bav%3A1%2F%C3%A4%20x/bearbeiten/', ROUTES.vertragBearbeiten('bav:1/ä x')],
    ['/vertrag/%E0%A4%A', ROUTES.notFound],
  ])('parses %s', (path, expected) => {
    expect(pathToRoute(path)).toEqual(expected)
  })

  it('encodes and round-trips arbitrary instance IDs in both dynamic routes', () => {
    for (const makeRoute of [ROUTES.vertrag, ROUTES.vertragBearbeiten]) {
      const route = makeRoute('bav:1/ä x%?#')
      expect(pathToRoute(routeToPath(route))).toEqual(route)
    }
  })

  it('round-trips the non-public capital route', () => {
    expect(pathToRoute(routeToPath(ROUTES.kapital))).toEqual(ROUTES.kapital)
  })
})

it('initializes to home and safely ignores navigation during SSR', () => {
  let captured: UseRouteResult | undefined
  function Probe() {
    captured = useRoute()
    return null
  }
  renderToString(createElement(Probe))
  expect(captured?.route).toEqual(ROUTES.home)
  expect(() => captured?.navigate(ROUTES.methode)).not.toThrow()
})

// ---------------------------------------------------------------------------
// PR 2 — /eingaben/produkte route round-trip. Splits the single-page
// /eingaben surface into Schritt 1 + Schritt 2; the new route is added to
// the tagged-union + both switches.
// ---------------------------------------------------------------------------

describe('pathToRoute / routeToPath — /eingaben/produkte (PR 2)', () => {
  it('pathToRoute("/eingaben/produkte") returns the eingaben-produkte variant', () => {
    const route = pathToRoute('/eingaben/produkte')
    expect(route.kind).toBe('eingaben-produkte')
    expect(route).toBe(ROUTES.eingabenProdukte)
  })

  it('routeToPath round-trips /eingaben/produkte', () => {
    expect(routeToPath(pathToRoute('/eingaben/produkte'))).toBe(
      '/eingaben/produkte',
    )
  })

  it('preserves the existing /eingaben route (not shadowed by /eingaben/produkte)', () => {
    // Regression guard — adding the deeper route must not change how
    // pathToRoute resolves the parent.
    expect(pathToRoute('/eingaben').kind).toBe('eingaben')
    expect(routeToPath(ROUTES.eingaben)).toBe('/eingaben')
  })
})


// ---------------------------------------------------------------------------
// Simplification 2C/2D — `/vergleich`, `/vorsorge/neu`,
// `/vertrag/:instanceId/bearbeiten`.
// ---------------------------------------------------------------------------

describe('pathToRoute / routeToPath — simplification routes', () => {
  it('round-trips /vergleich without shadowing /vergleich/details', () => {
    expect(pathToRoute('/vergleich')).toEqual({ kind: 'vergleich' })
    expect(pathToRoute('/vergleich/details')).toEqual({ kind: 'vergleich-detail' })
    expect(routeToPath(ROUTES.vergleich)).toBe('/vergleich')
    expect(routeToPath(ROUTES.vergleichDetail)).toBe('/vergleich/details')
  })

  it('round-trips /vorsorge/neu', () => {
    expect(pathToRoute('/vorsorge/neu')).toEqual({ kind: 'vorsorge-neu' })
    expect(routeToPath(ROUTES.vorsorgeNeu)).toBe('/vorsorge/neu')
  })

  it('round-trips /alternativen', () => {
    expect(pathToRoute('/alternativen')).toEqual({ kind: 'alternativen' })
    expect(routeToPath(ROUTES.alternativen)).toBe('/alternativen')
    // `?id=<whatIfId>` is the container's business — it never enters the path.
    expect(routeToPath(ROUTES.alternativen)).not.toContain('?')
  })

  it('matches /vertrag/:id/bearbeiten before the bare /vertrag/:id prefix', () => {
    // The bare pattern's `(.+)` is greedy: without ordering, the instance id
    // would come back as `etf-1/bearbeiten`.
    expect(pathToRoute('/vertrag/etf-1/bearbeiten')).toEqual({
      kind: 'vertrag-bearbeiten',
      instanceId: 'etf-1',
    })
    expect(pathToRoute('/vertrag/etf-1')).toEqual({ kind: 'vertrag', instanceId: 'etf-1' })
  })

  it('round-trips a colon-bearing instance id through the editor route', () => {
    const id = 'bav-2026:1f3a'
    const path = routeToPath(ROUTES.vertragBearbeiten(id))
    expect(path).toBe('/vertrag/bav-2026%3A1f3a/bearbeiten')
    expect(pathToRoute(path)).toEqual({ kind: 'vertrag-bearbeiten', instanceId: id })
  })

  it('keeps the decodeURIComponent guard on the editor route', () => {
    // A malformed percent-escape must fall through to 404, not throw out of
    // the router and take the initial render with it.
    expect(pathToRoute('/vertrag/%E0%A4%A/bearbeiten')).toEqual(ROUTES.notFound)
  })

  it('tolerates a trailing slash on the new static routes', () => {
    expect(pathToRoute('/vergleich/')).toEqual({ kind: 'vergleich' })
    expect(pathToRoute('/vorsorge/neu/')).toEqual({ kind: 'vorsorge-neu' })
    expect(pathToRoute('/alternativen/')).toEqual({ kind: 'alternativen' })
  })
})

describe('routeToHref — trailing-slash link form (Search Console "Seite mit Weiterleitung")', () => {
  it('appends a trailing slash to prerendered directory routes so links skip the 307 hop', () => {
    expect(routeToHref(ROUTES.methode)).toBe('/methode/')
    expect(routeToHref(ROUTES.vergleichDetail)).toBe('/vergleich/details/')
    expect(routeToHref(ROUTES.eingabenProdukte)).toBe('/eingaben/produkte/')
  })

  it('leaves /, /404 and the rewritten /vertrag/... routes unchanged', () => {
    expect(routeToHref(ROUTES.home)).toBe('/')
    expect(routeToHref(ROUTES.notFound)).toBe('/404')
    expect(routeToHref(ROUTES.vertrag('bav:1'))).toBe('/vertrag/bav%3A1')
    expect(routeToHref(ROUTES.vertragBearbeiten('bav:1'))).toBe('/vertrag/bav%3A1/bearbeiten')
  })

  it('round-trips through pathToRoute', () => {
    for (const route of [ROUTES.methode, ROUTES.kapital, ROUTES.vergleichDetail, ROUTES.datenschutz]) {
      expect(pathToRoute(routeToHref(route))).toEqual(route)
    }
  })
})
