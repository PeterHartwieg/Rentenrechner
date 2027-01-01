import { BookOpen, ClipboardList, Scale, type LucideIcon } from 'lucide-react'
import { activeChromeNavId, type ChromeNavId } from './chromeRoutes'
import { RouteLink, type Navigate } from './RouteLink'
import { ARTICLES_ITEM, COMPARE_ITEM, PLAN_ITEM, type NavItem } from './navItems'
import type { AppView, Route } from '../../app/useRoute'

interface MobileNavProps {
  route: Route
  navigate: Navigate
  /**
   * Resolved in-app view for route `/`. Distinguishes the plan from landing;
   * landing and secondary routes leave every tab inactive.
   */
  appView?: AppView | null
}

// The three places people come for: their result, the comparison, the reading.
// Everything else lives in MobileSheet.
const TABS: readonly (NavItem & { icon: LucideIcon })[] = [
  { ...PLAN_ITEM, icon: ClipboardList },
  { ...COMPARE_ITEM, icon: Scale },
  { ...ARTICLES_ITEM, icon: BookOpen },
]

/**
 * Bottom tab bar shown only on phone. Fixed to the bottom edge and padded for
 * the iOS safe area; the shell reserves matching space through
 * `--rw-mobile-nav-height` so the bar never covers content.
 *
 * AppShell decides whether to mount it; this component does not query
 * matchMedia itself.
 */
export function MobileNav({ route, navigate, appView }: MobileNavProps) {
  // Synchronous read for the same reason as in AppHeader.
  const search = typeof window !== 'undefined' ? window.location.search : ''
  const active: ChromeNavId | null = activeChromeNavId(route, search, appView)
  return (
    <nav className="rw-mobile-nav" aria-label="Mobile Hauptnavigation">
      {TABS.map(({ id, label, route: target, icon: Icon }) => {
        const isActive = id === active
        return (
          <RouteLink
            key={id}
            to={target}
            navigate={navigate}
            aria-current={isActive ? 'page' : undefined}
            className={`rw-mobile-nav__tab${isActive ? ' rw-mobile-nav__tab--active' : ''}`}
          >
            <Icon size={20} aria-hidden="true" />
            {label}
          </RouteLink>
        )
      })}
    </nav>
  )
}
