import { useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import type { AppView, Route, RouteKind } from '../../app/useRoute'
import { ROUTES } from '../../app/useRoute'
import { RouteLink, type Navigate } from './RouteLink'
import { activeChromeNavId } from './chromeRoutes'

interface SectionNavProps {
  route: Route
  appView?: AppView | null
  navigate: Navigate
}

interface SectionItem {
  readonly label: string
  readonly route: Route
  /** Drill-ins that belong to this entry without being its own page. */
  readonly parentOf?: readonly RouteKind[]
}

const PLAN_SECTION: readonly SectionItem[] = [
  { label: 'Ergebnis', route: ROUTES.home, parentOf: ['alternativen'] },
  { label: 'Angaben', route: ROUTES.eingaben },
  {
    label: 'Verträge',
    route: ROUTES.eingabenProdukte,
    parentOf: ['vertrag', 'vertrag-bearbeiten', 'vorsorge-neu'],
  },
  { label: 'Verlauf', route: ROUTES.kapital },
]

const subscribeNever = () => () => {}

/**
 * Second navigation level for a saved plan: the result, what went into it,
 * and how the capital develops. Saved alternatives open from the result.
 *
 * Whether a plan exists is only known on the client (localStorage), while
 * `/eingaben` is prerendered. The server snapshot therefore renders nothing
 * and the row appears after hydration, which keeps the markup in step.
 */
export function SectionNav({ route, appView, navigate }: SectionNavProps) {
  const hydrated = useSyncExternalStore(subscribeNever, () => true, () => false)
  const listRef = useRef<HTMLUListElement>(null)

  // On a phone the row scrolls sideways; bring the current entry into view.
  // Sets scrollLeft rather than calling scrollIntoView, which would also move
  // the page.
  useLayoutEffect(() => {
    const list = listRef.current
    const current = list?.querySelector<HTMLElement>('[aria-current]')
    if (!list || !current) return
    const overshoot = current.getBoundingClientRect().right - list.getBoundingClientRect().right
    if (overshoot > 0) list.scrollLeft += overshoot + 16
  }, [hydrated, appView, route])

  if (!hydrated || appView !== 'combine') return null

  const active = activeChromeNavId(route, window.location.search, appView)
  if (active !== 'plan' && active !== 'angaben') return null

  return (
    <nav className="rw-section-nav" aria-label="Bereiche in Mein Ergebnis">
      <ul ref={listRef}>
        {PLAN_SECTION.map((item) => {
          const isPage = item.route.kind === route.kind
          const isParent = item.parentOf?.includes(route.kind) ?? false
          return (
            <li key={item.label}>
              <RouteLink
                to={item.route}
                navigate={navigate}
                aria-current={isPage ? 'page' : isParent ? 'true' : undefined}
              >
                {item.label}
              </RouteLink>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
