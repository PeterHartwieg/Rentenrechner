/**
 * Client-only app routes that are NOT public SEO pages (not in
 * `PUBLIC_ROUTE_IDS`, no sitemap entry). Without a file on disk, a direct load
 * or refresh of these URLs gets the Workers asset binding's `404-page`
 * fallback: HTTP 404 plus the prerendered "Seite nicht gefunden" markup, which
 * `main.tsx` then hydrates against a different page (React error #418, QA-12).
 *
 * `scripts/prerender.mjs` writes one AppShell-only page (chrome + disclaimer,
 * empty body, `noindex`, no hydration marker) per entry, so the request returns
 * 200 and the client mounts the real page with `createRoot`.
 *
 * `/vertrag/:instanceId` is dynamic, so it gets one shared shell at
 * `/app-shell/` and `public/_redirects` rewrites `/vertrag/*` onto it. The
 * shell lives outside `/vertrag/` so the rewrite target cannot match its own
 * pattern (the loop described in `_redirects`).
 *
 * Kept dependency-free: `scripts/check-dist.mjs` loads it with a bare Vite
 * server (no React / MDX plugins).
 */
export interface AppShellRoute {
  /** Path handed to `pathToRoute` for the shell's chrome (active nav tab). */
  routePath: string
  /** Output file under `dist/`. */
  file: string
  /** `<title>` content, already HTML-escaped. */
  title: string
}

export const APP_SHELL_ROUTES: readonly AppShellRoute[] = [
  { routePath: '/kapital', file: 'kapital/index.html', title: 'Kapital &amp; Auszahlungen | RentenWiki.de' },
  // QA-12: the "Vorsorge ergänzen" chooser and its `?produkt=` add forms.
  { routePath: '/vorsorge/neu', file: 'vorsorge/neu/index.html', title: 'Vorsorge ergänzen | RentenWiki.de' },
  // QA-12: saved alternatives, including `?id=<whatIfId>`.
  { routePath: '/alternativen', file: 'alternativen/index.html', title: 'Alternativen | RentenWiki.de' },
  { routePath: '/vertrag/shell', file: 'app-shell/index.html', title: 'RentenWiki.de' },
]

/** Every noindex fallback page the build must emit (404 page + app shells). */
export const NOINDEX_SHELL_FILES: readonly string[] = ['404.html', ...APP_SHELL_ROUTES.map((route) => route.file)]
