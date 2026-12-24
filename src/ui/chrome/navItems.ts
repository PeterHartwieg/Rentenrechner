import type { Route } from '../../app/useRoute'
import { pathToRoute, ROUTES } from '../../app/useRoute'
import { HUB_CLUSTERS } from '../../features/landing/hubClusters'
import type { ChromeNavId } from './chromeRoutes'

/**
 * Single source of the site's navigation. Header, phone tab bar, phone menu
 * and footer all read from here, so a destination has one label everywhere.
 *
 * Labels are fixed: "Mein Ergebnis" is always `/` and "Vergleich" is always
 * `/vergleich`, whatever the saved mode. A label that means two different
 * things cannot promise where a click lands.
 */
export interface NavItem {
  readonly id: ChromeNavId
  readonly label: string
  readonly route: Route
  /** Search override, including the leading `?`. */
  readonly search?: string
}

/**
 * `?view=landing` always opens the landing page, even for returning users
 * whose bare `/` shows their saved plan.
 */
export const HOME_ITEM: NavItem = {
  id: 'home',
  label: 'Startseite',
  route: ROUTES.home,
  search: '?view=landing',
}

export const PLAN_ITEM: NavItem = { id: 'plan', label: 'Mein Ergebnis', route: ROUTES.home }
export const COMPARE_ITEM: NavItem = { id: 'compare', label: 'Vergleich', route: ROUTES.vergleich }
export const INPUTS_ITEM: NavItem = { id: 'angaben', label: 'Angaben', route: ROUTES.eingaben }
export const ARTICLES_ITEM: NavItem = { id: 'artikel', label: 'Artikel', route: ROUTES.artikel }
export const METHOD_ITEM: NavItem = { id: 'method', label: 'Methode', route: ROUTES.methode }

/**
 * Header and phone tab bar: the result, the comparison, the reading. The
 * inputs belong to the result and sit in its section row; the method is in
 * the footer and the phone menu.
 */
export const HEADER_ITEMS: readonly NavItem[] = [PLAN_ITEM, COMPARE_ITEM, ARTICLES_ITEM]

export interface TopicGroup {
  readonly heading: string
  readonly links: readonly { readonly label: string; readonly route: Route }[]
}

/** Every topic page, grouped as on `/artikel` and the landing page. */
export const TOPIC_GROUPS: readonly TopicGroup[] = HUB_CLUSTERS.map((cluster) => ({
  heading: cluster.heading,
  links: cluster.links.map((link) => ({ label: link.label, route: pathToRoute(link.href) })),
}))
