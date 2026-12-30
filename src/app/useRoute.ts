import { useEffect, useLayoutEffect, useState, useTransition } from 'react'
import { STORAGE_KEY_V1, STORAGE_KEY_V2 } from '../storageKeys'
import { hasShareStateInUrl } from '../utils/urlShareDetect'
import { publicRouteRegistry } from '../seo/publicRouteRegistry'

// Minimal in-app router. Static routes plus the dynamic `/vertrag/:instanceId`
// drill-in introduced in PR 7. We avoid pulling in react-router because the
// route count is small and we want full control over prerender / hydration
// behaviour.
//
// Static-host SPA fallback (Cloudflare Workers / Vercel / Netlify) is required
// for direct loads of any non-root URL. Workers serves prerendered HTML for
// every static route in `publicRouteRegistry`; `/vertrag/:instanceId` is
// dynamic (depends on workspace state) and is intentionally NOT prerendered.

// ---------------------------------------------------------------------------
// Route — tagged-union form (PR 7).
//
// Previously `Route` was a string union of literal pathnames. PR 7 promotes
// it to a discriminated union so the dynamic `/vertrag/:instanceId` route
// can carry its `instanceId` payload type-safely. Conversion between routes
// and URLs goes through `pathToRoute` / `routeToPath`; callers use `ROUTES`
// helpers for ergonomic construction instead of object literals.
// ---------------------------------------------------------------------------

export type Route =
  | { kind: 'home' }
  | { kind: 'artikel' }
  | { kind: 'methode' }
  | { kind: 'eingaben' }
  | { kind: 'eingaben-produkte' }
  | { kind: 'impressum' }
  | { kind: 'datenschutz' }
  | { kind: 'rentenluecke-rechner' }
  | { kind: 'bav-rechner' }
  | { kind: 'etf-vs-bav' }
  | { kind: 'riester-rechner' }
  | { kind: 'altersvorsorgedepot-rechner' }
  | { kind: 'riester-vs-altersvorsorgedepot' }
  | { kind: 'altersvorsorgedepot-anbieter' }
  | { kind: 'altersvorsorgedepot-gesetz' }
  | { kind: 'basisrente-rechner' }
  | { kind: 'private-rentenversicherung-rechner' }
  | { kind: 'rente-netto-berechnen' }
  | { kind: 'altersvorsorgeprodukte-vergleichen' }
  | { kind: 'vertrag'; instanceId: string }
  // Contract editor for an existing instance (`/vertrag/:instanceId/bearbeiten`).
  // Dynamic, not prerendered — same class as `vertrag`.
  | { kind: 'vertrag-bearbeiten'; instanceId: string }
  | { kind: 'kapital' }
  // Independent comparison journey (`/vergleich`). Public + prerendered.
  // Distinct destination from `/` (the personal plan) — neither surface
  // overwrites the other's data.
  | { kind: 'vergleich' }
  | { kind: 'vergleich-detail' }
  // Contract picker for a *new* instance (`/vorsorge/neu`). The optional
  // `?produkt=<ProductId>` query param is read by the page container, not
  // carried in the tagged variant (the URL stays the source of truth and the
  // union stays narrow — same convention as `?scenario=` on
  // `/vergleich/details`).
  | { kind: 'vorsorge-neu' }
  // Saved alternatives ("Was wäre wenn") for the plan (`/alternativen`). The
  // optional `?id=<whatIfId>` query param selects one saved what-if and is
  // read by the page container, not carried in the tagged variant — same
  // convention as `?produkt=` on `/vorsorge/neu`. Dynamic (depends on
  // workspace state), so it is NOT registered in `publicRouteRegistry` and
  // not prerendered.
  | { kind: 'alternativen' }
  | { kind: 'not-found' }

export type RouteKind = Route['kind']

/**
 * Ergonomic constructors. Static routes are pre-allocated singletons; the
 * `vertrag` factory builds a fresh variant per instance id. Use these in
 * `navigate(...)` call-sites and test fixtures rather than spelling out the
 * variant literals.
 */
export const ROUTES = {
  home: { kind: 'home' } as Route,
  artikel: { kind: 'artikel' } as Route,
  methode: { kind: 'methode' } as Route,
  eingaben: { kind: 'eingaben' } as Route,
  eingabenProdukte: { kind: 'eingaben-produkte' } as Route,
  impressum: { kind: 'impressum' } as Route,
  datenschutz: { kind: 'datenschutz' } as Route,
  rentenlueckeRechner: { kind: 'rentenluecke-rechner' } as Route,
  bavRechner: { kind: 'bav-rechner' } as Route,
  etfVsBav: { kind: 'etf-vs-bav' } as Route,
  riesterRechner: { kind: 'riester-rechner' } as Route,
  altersvorsorgedepotRechner: { kind: 'altersvorsorgedepot-rechner' } as Route,
  riesterVsAltersvorsorgedepot: { kind: 'riester-vs-altersvorsorgedepot' } as Route,
  altersvorsorgedepotAnbieter: { kind: 'altersvorsorgedepot-anbieter' } as Route,
  altersvorsorgedepotGesetz: { kind: 'altersvorsorgedepot-gesetz' } as Route,
  basisrenteRechner: { kind: 'basisrente-rechner' } as Route,
  privateRentenversicherungRechner: { kind: 'private-rentenversicherung-rechner' } as Route,
  renteNettoBerechnen: { kind: 'rente-netto-berechnen' } as Route,
  altersvorsorgeprodukteVergleichen: { kind: 'altersvorsorgeprodukte-vergleichen' } as Route,
  vertrag: (instanceId: string): Route => ({ kind: 'vertrag', instanceId }),
  vertragBearbeiten: (instanceId: string): Route => ({ kind: 'vertrag-bearbeiten', instanceId }),
  kapital: { kind: 'kapital' } as Route,
  vergleich: { kind: 'vergleich' } as Route,
  vergleichDetail: { kind: 'vergleich-detail' } as Route,
  vorsorgeNeu: { kind: 'vorsorge-neu' } as Route,
  alternativen: { kind: 'alternativen' } as Route,
  notFound: { kind: 'not-found' } as Route,
} as const

/**
 * Render a `Route` to its canonical URL pathname. The dynamic `vertrag`
 * route URL-encodes the instance id (instance ids contain colons like
 * `bav-...:1f3a` which would otherwise be ambiguous in path-segment parsing).
 */
export function routeToPath(route: Route): string {
  switch (route.kind) {
    case 'home': return '/'
    case 'artikel': return '/artikel'
    case 'methode': return '/methode'
    case 'eingaben': return '/eingaben'
    case 'eingaben-produkte': return '/eingaben/produkte'
    case 'impressum': return '/impressum'
    case 'datenschutz': return '/datenschutz'
    case 'rentenluecke-rechner': return '/rentenluecke-rechner'
    case 'bav-rechner': return '/bav-rechner'
    case 'etf-vs-bav': return '/etf-vs-bav'
    case 'riester-rechner': return '/riester-rechner'
    case 'altersvorsorgedepot-rechner': return '/altersvorsorgedepot-rechner'
    case 'riester-vs-altersvorsorgedepot': return '/riester-vs-altersvorsorgedepot'
    case 'altersvorsorgedepot-anbieter': return '/altersvorsorgedepot-anbieter'
    case 'altersvorsorgedepot-gesetz': return '/altersvorsorgedepot-gesetz'
    case 'basisrente-rechner': return '/basisrente-rechner'
    case 'private-rentenversicherung-rechner': return '/private-rentenversicherung-rechner'
    case 'rente-netto-berechnen': return '/rente-netto-berechnen'
    case 'altersvorsorgeprodukte-vergleichen': return '/altersvorsorgeprodukte-vergleichen'
    case 'vertrag': return `/vertrag/${encodeURIComponent(route.instanceId)}`
    case 'vertrag-bearbeiten': return `/vertrag/${encodeURIComponent(route.instanceId)}/bearbeiten`
    case 'kapital': return '/kapital'
    case 'vergleich': return '/vergleich'
    case 'vergleich-detail': return '/vergleich/details'
    case 'vorsorge-neu': return '/vorsorge/neu'
    case 'alternativen': return '/alternativen'
    case 'not-found': return '/404'
    default: {
      const _exhaustive: never = route
      return _exhaustive
    }
  }
}

/**
 * Render a `Route` to the URL used in links and history entries. Prerendered
 * routes are served as `<path>/index.html`, so the host 307-redirects the
 * slash-less form; emitting the trailing slash avoids that redirect hop (and
 * Search Console's "Seite mit Weiterleitung" report). `routeToPath` stays the
 * slash-less key used for registry lookups. `/`, `/404` and the dynamic
 * `/vertrag/...` routes (rewritten by `_redirects`, never redirected) are
 * returned unchanged.
 */
export function routeToHref(route: Route): string {
  const path = routeToPath(route)
  if (path === '/' || path === '/404' || path.startsWith('/vertrag/')) return path
  return `${path}/`
}

/**
 * Parse a `pathname` into a `Route`. Unknown paths fall through to
 * `{ kind: 'not-found' }` (NOT 'home' as before issue #02 — the legacy
 * `404.html = index.html` copy made every unknown URL look like the calculator).
 * The CDN's actual 404 response keeps the HTTP status correct; this just
 * renders the right body when the prerendered shell is served.
 *
 * The dynamic `/vertrag/:instanceId` segment is URL-decoded so colon-bearing
 * instance ids round-trip cleanly through `routeToPath` → `pathToRoute`.
 */
export function pathToRoute(pathname: string): Route {
  const trimmed = pathname.length > 1 && pathname.endsWith('/')
    ? pathname.slice(0, -1)
    : pathname

  // Dynamic match first — `/vertrag/<instanceId>` with any non-empty payload.
  // `decodeURIComponent` throws `URIError` on malformed percent-encoded
  // sequences (e.g. `/vertrag/%E0%A4%A`). Without the guard the throw would
  // bubble out of `pathToRoute`, crashing the initial render or `popstate`
  // listener before the 404 fallback could fire. The empty state is the
  // correct surface for an unparseable id, same as for a well-formed id
  // that simply does not exist in the workspace.
  // `/vertrag/:instanceId/bearbeiten` must be tested BEFORE the bare
  // `/vertrag/:instanceId` pattern — the latter's `(.+)` is greedy and would
  // otherwise swallow `<id>/bearbeiten` into the instance id.
  const vertragEditMatch = trimmed.match(/^\/vertrag\/(.+)\/bearbeiten$/)
  if (vertragEditMatch) {
    try {
      return { kind: 'vertrag-bearbeiten', instanceId: decodeURIComponent(vertragEditMatch[1]) }
    } catch {
      return ROUTES.notFound
    }
  }

  const vertragMatch = trimmed.match(/^\/vertrag\/(.+)$/)
  if (vertragMatch) {
    try {
      return { kind: 'vertrag', instanceId: decodeURIComponent(vertragMatch[1]) }
    } catch {
      return ROUTES.notFound
    }
  }

  switch (trimmed) {
    case '/': return ROUTES.home
    case '/artikel': return ROUTES.artikel
    case '/methode': return ROUTES.methode
    case '/eingaben': return ROUTES.eingaben
    case '/eingaben/produkte': return ROUTES.eingabenProdukte
    case '/impressum': return ROUTES.impressum
    case '/datenschutz': return ROUTES.datenschutz
    case '/rentenluecke-rechner': return ROUTES.rentenlueckeRechner
    case '/bav-rechner': return ROUTES.bavRechner
    case '/etf-vs-bav': return ROUTES.etfVsBav
    case '/riester-rechner': return ROUTES.riesterRechner
    case '/altersvorsorgedepot-rechner': return ROUTES.altersvorsorgedepotRechner
    case '/riester-vs-altersvorsorgedepot': return ROUTES.riesterVsAltersvorsorgedepot
    case '/altersvorsorgedepot-anbieter': return ROUTES.altersvorsorgedepotAnbieter
    case '/altersvorsorgedepot-gesetz': return ROUTES.altersvorsorgedepotGesetz
    case '/basisrente-rechner': return ROUTES.basisrenteRechner
    case '/private-rentenversicherung-rechner': return ROUTES.privateRentenversicherungRechner
    case '/rente-netto-berechnen': return ROUTES.renteNettoBerechnen
    case '/altersvorsorgeprodukte-vergleichen': return ROUTES.altersvorsorgeprodukteVergleichen
    case '/kapital': return ROUTES.kapital
    case '/vergleich': return ROUTES.vergleich
    case '/vergleich/details': return ROUTES.vergleichDetail
    case '/vorsorge/neu': return ROUTES.vorsorgeNeu
    case '/alternativen': return ROUTES.alternativen
    case '/404': return ROUTES.notFound
    default: return ROUTES.notFound
  }
}

/**
 * Whether the browser holds a plan with a result to go back to. Opening the
 * form already stores combine mode, so the mode alone does not say that. Light
 * mirror of `portfolioState.hasStartedPlan`, readable without that module.
 */
export function hasSavedPlan(): boolean {
  if (detectSavedMode() !== 'combine') return false
  try {
    const { baseline } = JSON.parse(localStorage.getItem(STORAGE_KEY_V2) ?? '{}') as {
      baseline?: { lastEditedAt?: number; assumptions?: Record<string, unknown> }
    }
    if (baseline?.lastEditedAt !== undefined) return true
    return Object.values(baseline?.assumptions ?? {}).some((value) =>
      Array.isArray(value) && value.some((entry) => typeof entry?.instanceId === 'string'))
  } catch {
    return false
  }
}

// ---------------------------------------------------------------------------
// Landing vs dashboard decision (Group G issue 04 — M2.1 + M2.2)
// ---------------------------------------------------------------------------

/**
 * The in-app "view" for route `/`. Distinct from the URL Route type — this
 * controls what the Calculator renders inside `/` based on saved state.
 *
 * - 'landing': no saved state exists → show the two-CTA landing page.
 * - 'compare': returning user with mode === 'compare' (or legacy v1 state) → compare dashboard.
 * - 'combine': returning user with mode === 'combine' → combine dashboard.
 */
export type AppView = 'landing' | 'compare' | 'combine'

/**
 * Read the workspace mode from localStorage (v2 key first, then v1 key).
 * Returns null when no state is found (new user → landing).
 *
 * This is a pure function so it can be called from tests and from the hook
 * without triggering React renders.
 *
 * Does NOT call loadSavedWorkspace() (which runs the full migration pipeline)
 * to keep the initial-render fast; we only need the `mode` field, not the full
 * validated workspace.
 */
export function detectSavedMode(): 'compare' | 'combine' | null {
  try {
    // Share-URL carries state: if present, treat as returning user in compare mode
    // (share-URLs today are always compare-mode singleton exports). We only
    // check for the presence of `?s=...` here — the full
    // parse/validate path lives in `urlShare.readUrlState` and stays inside
    // the lazy Calculator chunk.
    if (hasShareStateInUrl()) return 'compare'

    // V2 key: check mode field directly (fast path, no full migration).
    const rawV2 = typeof localStorage !== 'undefined'
      ? localStorage.getItem(STORAGE_KEY_V2)
      : null
    if (rawV2) {
      try {
        const parsed = JSON.parse(rawV2) as Record<string, unknown>
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const mode = parsed.mode
          if (mode === 'combine' || mode === 'compare') return mode
          // v2 key present but no valid mode: treat as returning compare user.
          return 'compare'
        }
      } catch {
        // corrupt JSON — fall through
      }
    }

    // V1 key: if present, it's a legacy singleton save → compare mode.
    const rawV1 = typeof localStorage !== 'undefined'
      ? localStorage.getItem(STORAGE_KEY_V1)
      : null
    if (rawV1) return 'compare'

    return null
  } catch {
    return null
  }
}

/**
 * Derive the AppView for route `/` from a saved mode (or absence of one).
 * Pure function — easy to unit-test without mocking hooks.
 */
export function appViewFromMode(mode: 'compare' | 'combine' | null): AppView {
  if (mode === null) return 'landing'
  if (mode === 'combine') return 'combine'
  return 'compare'
}

/**
 * Read an explicit `?view=` override from a URL search string. Returns
 * the requested `AppView` when the parameter is present and valid,
 * otherwise `null`. Used so that the Vergleich tab in the chrome can
 * deterministically open the landing/mode-picker view regardless of
 * any saved mode — addresses the "non-deterministic destination"
 * concern raised by the Codex review of PR #296.
 *
 * Today the only supported override is `?view=landing` (force the
 * picker). `?view=compare` / `?view=combine` are intentionally NOT
 * supported — the in-app dashboard surfaces own those transitions.
 */
export function appViewFromUrl(search: string): AppView | null {
  // Accept both raw query strings and full URL strings. `URLSearchParams`
  // treats a leading "?" as part of the first key on some platforms;
  // strip it defensively.
  const trimmed = search.startsWith('?') ? search.slice(1) : search
  const params = new URLSearchParams(trimmed)
  const view = params.get('view')
  if (view === 'landing') return 'landing'
  return null
}

export interface UseRouteResult {
  route: Route
  navigate: (target: Route, search?: string, hash?: string) => void
  /** The next page is still loading; the current one stays on screen. */
  isPending: boolean
}

export function useRoute(): UseRouteResult {
  const [route, setRoute] = useState<Route>(() => {
    if (typeof window === 'undefined') return ROUTES.home
    return pathToRoute(window.location.pathname)
  })
  const [isPending, startTransition] = useTransition()
  // Counts in-app navigations, so the page scrolls to its top in the same frame
  // it appears in. Scrolling when the link is clicked would move the old page.
  const [visit, setVisit] = useState(0)
  useLayoutEffect(() => {
    // The page a fragment belongs to scrolls to it; it knows when it is there.
    if (visit > 0 && window.location.hash === '') window.scrollTo(0, 0)
  }, [visit])

  useEffect(() => {
    function onPopState() {
      setRoute(pathToRoute(window.location.pathname))
      // Re-emit on the single-channel custom event so listeners that
      // derive React state from `window.location.search` (e.g. App.tsx's
      // `?view=landing` override) only need to subscribe to one event
      // type regardless of whether the navigation came from the browser
      // back/forward buttons or from an in-app `navigate()` call.
      window.dispatchEvent(new Event('rentenwiki:navigated'))
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  useEffect(() => {
    // `publicRouteRegistry` is keyed by canonical pathname; convert the
    // active tagged variant to its URL before lookup. Dynamic routes such
    // as `/vertrag/:instanceId` are not registered (no SEO surface) and
    // simply do not update the document title — the page itself sets a
    // sensible title once the instance is resolved.
    const path = routeToPath(route)
    const entry = (publicRouteRegistry as Record<string, { title?: string }>)[path]
    if (entry?.title) document.title = entry.title
  }, [route])

  /**
   * SPA navigation primitive. `target` is the destination route; the optional
   * `search` is a query string that begins with `?` (e.g. `?scenario=basis`)
   * — the caller composes it (typically via `URLSearchParams` or a template
   * literal) and this helper stays agnostic about which params are present.
   * The optional `hash` is a fragment that begins with `#` (e.g. `#produkt`)
   * and is appended after `search`; on direct loads the page's hash-scroll
   * effect (see `AngabenPage.tsx`) honours it to deep-link a section.
   *
   * PR 290 R4 Codex P2 fix: the previous signature ignored search params,
   * which dropped `?scenario=<id>` on SPA navigation from `VergleichPage` to
   * `/vergleich/details`. The drill-in `href` carries the scenario id but the
   * primary-click handler used to call `navigate(target)` without it, pushing
   * a URL with no query — so a reload/bookmark/share after SPA navigation
   * silently fell back to `basis` instead of the selected scenario. Accepting
   * the search arg keeps the URL the source of truth for shareable state in
   * every navigation path (hard reload, new tab, AND SPA navigate). The
   * later `hash` extension follows the same principle for `/eingaben#produkt`
   * deep links from the dashboard's "Angebot bearbeiten" CTAs.
   *
   * The comparison guard inspects `pathname + search + hash` so identical URLs
   * are not re-pushed (matches the prior intent and extends it to the fragment).
   *
   * After every navigation (even the no-push duplicate-URL case) this function
   * dispatches a `rentenwiki:navigated` custom event. Listeners that derive
   * React state from `window.location.search` (e.g. App.tsx's `?view=landing`
   * override) subscribe to this event so they re-read the URL after SPA
   * navigation — `pushState` does not fire `popstate`, so we need an explicit
   * signal. The `popstate` handler emits the same event so listeners subscribe
   * to a single channel regardless of navigation source.
   */
  function navigate(target: Route, search?: string, hash?: string): void {
    if (typeof window === 'undefined') return
    const path = routeToHref(target)
    const url = `${path}${search ?? ''}${hash ?? ''}`
    if (window.location.pathname + window.location.search + window.location.hash !== url) {
      window.history.pushState(null, '', url)
    }
    // One transition for the route and everything the event updates: React keeps
    // the current page until the next one is ready, then swaps both together.
    startTransition(() => {
      setRoute(target)
      setVisit((count) => count + 1)
      window.dispatchEvent(new Event('rentenwiki:navigated'))
    })
  }

  return { route, navigate, isPending }
}
