/**
 * Every page as its own chunk, in one place, so a link can fetch the page it
 * leads to before it is followed.
 *
 * `Calculator` (plan, engine, charts, inventory) is the heaviest chunk by far;
 * a visitor of a topic page only gets that page and the small app shell. The
 * prerender step writes the page content into the HTML, so first paint does not
 * wait for any of these.
 */
import { lazyPage } from './lazyPage'
import { appViewFromMode, appViewFromUrl, detectSavedMode, pathToRoute, type AppView, type Route } from './useRoute'

export const Calculator = lazyPage(() => import('../Calculator').then((m) => m.default))
export const LandingPage = lazyPage(() => import('../features/landing/LandingPage').then((m) => m.LandingPage))
export const ImpressumPage = lazyPage(() => import('../features/legal/ImpressumPage').then((m) => m.ImpressumPage))
export const DatenschutzPage = lazyPage(() => import('../features/legal/DatenschutzPage').then((m) => m.DatenschutzPage))
export const ArticleHubPage = lazyPage(() => import('../features/articles/ArticleHubPage').then((m) => m.ArticleHubPage))
export const MethodePage = lazyPage(() => import('../features/methode/MethodePage').then((m) => m.MethodePage))
export const AngabenPage = lazyPage(() => import('../features/inputs/AngabenPage').then((m) => m.AngabenPage))
export const AngabenProduktePage = lazyPage(() => import('../features/inputs/AngabenProduktePage').then((m) => m.AngabenProduktePage))
export const RentenluckeRechnerPage = lazyPage(() => import('../features/publicPages/RentenluckeRechnerPage').then((m) => m.RentenluckeRechnerPage))
export const BavRechnerPage = lazyPage(() => import('../features/publicPages/BavRechnerPage').then((m) => m.BavRechnerPage))
export const EtfVsBavPage = lazyPage(() => import('../features/publicPages/EtfVsBavPage').then((m) => m.EtfVsBavPage))
export const RiesterRechnerPage = lazyPage(() => import('../features/publicPages/RiesterRechnerPage').then((m) => m.RiesterRechnerPage))
export const AltersvorsorgedepotRechnerPage = lazyPage(() => import('../features/publicPages/AltersvorsorgedepotRechnerPage').then((m) => m.AltersvorsorgedepotRechnerPage))
export const RiesterVsAltersvorsorgedepotPage = lazyPage(() => import('../features/publicPages/RiesterVsAltersvorsorgedepotPage').then((m) => m.RiesterVsAltersvorsorgedepotPage))
export const AltersvorsorgedepotAnbieterPage = lazyPage(() => import('../features/publicPages/AltersvorsorgedepotAnbieterPage').then((m) => m.AltersvorsorgedepotAnbieterPage))
export const AltersvorsorgedepotGesetzPage = lazyPage(() => import('../features/publicPages/AltersvorsorgedepotGesetzPage').then((m) => m.AltersvorsorgedepotGesetzPage))
export const BasisrenteRechnerPage = lazyPage(() => import('../features/publicPages/BasisrenteRechnerPage').then((m) => m.BasisrenteRechnerPage))
export const PrivateRentenversicherungRechnerPage = lazyPage(() => import('../features/publicPages/PrivateRentenversicherungRechnerPage').then((m) => m.PrivateRentenversicherungRechnerPage))
export const RenteNettoBerechnePage = lazyPage(() => import('../features/publicPages/RenteNettoBerechnePage').then((m) => m.RenteNettoBerechnePage))
export const AltersvorsorgeproduktePage = lazyPage(() => import('../features/publicPages/AltersvorsorgeproduktePage').then((m) => m.AltersvorsorgeproduktePage))
export const PageNotFound = lazyPage(() => import('../features/publicPages/PageNotFound').then((m) => m.PageNotFound))
export const VertragDetailPage = lazyPage(() => import('../features/vertrag-detail/VertragDetailPage').then((m) => m.VertragDetailPage))
export const KapitalPage = lazyPage(() => import('../features/kapital/KapitalPage').then((m) => m.KapitalPage))
export const VergleichDetailPage = lazyPage(() => import('../features/vergleich-detail/VergleichDetailPage').then((m) => m.VergleichDetailPage))
export const VergleichJourneyPage = lazyPage(() => import('../features/vergleich/VergleichJourneyPage').then((m) => m.VergleichJourneyPage))
export const VertragBearbeitenPage = lazyPage(() => import('../features/vertrag-detail/VertragBearbeitenPage').then((m) => m.VertragBearbeitenPage))
export const AlternativenPage = lazyPage(() => import('../features/alternativen/AlternativenPage').then((m) => m.AlternativenPage))

type StaticRouteKind = Exclude<Route['kind'], 'home' | 'vorsorge-neu'>

const PAGE_BY_ROUTE: Record<StaticRouteKind, { preload: () => Promise<unknown> }> = {
  'impressum': ImpressumPage,
  'datenschutz': DatenschutzPage,
  'artikel': ArticleHubPage,
  'methode': MethodePage,
  'eingaben': AngabenPage,
  'eingaben-produkte': AngabenProduktePage,
  'rentenluecke-rechner': RentenluckeRechnerPage,
  'bav-rechner': BavRechnerPage,
  'etf-vs-bav': EtfVsBavPage,
  'riester-rechner': RiesterRechnerPage,
  'altersvorsorgedepot-rechner': AltersvorsorgedepotRechnerPage,
  'riester-vs-altersvorsorgedepot': RiesterVsAltersvorsorgedepotPage,
  'altersvorsorgedepot-anbieter': AltersvorsorgedepotAnbieterPage,
  'altersvorsorgedepot-gesetz': AltersvorsorgedepotGesetzPage,
  'basisrente-rechner': BasisrenteRechnerPage,
  'private-rentenversicherung-rechner': PrivateRentenversicherungRechnerPage,
  'rente-netto-berechnen': RenteNettoBerechnePage,
  'altersvorsorgeprodukte-vergleichen': AltersvorsorgeproduktePage,
  'not-found': PageNotFound,
  'vertrag': VertragDetailPage,
  'vertrag-bearbeiten': VertragBearbeitenPage,
  'alternativen': AlternativenPage,
  'vergleich': VergleichJourneyPage,
  'kapital': KapitalPage,
  'vergleich-detail': VergleichDetailPage,
}

/** Fetch the code of the page behind a route. A failed attempt is retried when the page is opened. */
export function preloadRoute(route: Route, homeView?: AppView): Promise<unknown> {
  const page = route.kind === 'home' || route.kind === 'vorsorge-neu'
    ? (homeView ?? appViewFromMode(detectSavedMode())) === 'landing' ? LandingPage : Calculator
    : PAGE_BY_ROUTE[route.kind]
  return page.preload().catch(() => undefined)
}

/** The page the browser was opened on. */
export function preloadCurrentPage(): Promise<unknown> {
  return preloadRoute(pathToRoute(window.location.pathname), appViewFromUrl(window.location.search) ?? undefined)
}

/** Fetch pages while the browser has nothing else to do, unless the visitor saves data. */
export function preloadWhenIdle(routes: readonly Route[]): () => void {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } }
  if (connection?.saveData || typeof window.requestIdleCallback !== 'function') return () => {}
  const handle = window.requestIdleCallback(() => { for (const route of routes) void preloadRoute(route) }, { timeout: 5000 })
  return () => window.cancelIdleCallback(handle)
}
