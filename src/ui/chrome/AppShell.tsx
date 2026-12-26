import type { ReactNode } from 'react'
import './chrome.css'
import { DisclaimerBanner } from '../../features/workspace/DisclaimerBanner'
import { LegalFooter } from '../../features/legal/LegalFooter'
import { AppHeader } from './AppHeader'
import { SectionNav } from './SectionNav'
import { MobileNav } from './MobileNav'
import type { Navigate } from './RouteLink'
import { useKeepFieldVisible } from './useKeepFieldVisible'
import { useViewport } from './useViewport'
import type { AppView, Route } from '../../app/useRoute'

interface AppShellProps {
  route: Route
  navigate: Navigate
  kicker?: string
  title?: string
  editorial?: boolean
  /**
   * Resolved in-app view for route `/`. Threaded down to the navigation so it
   * can tell the plan from the landing page and show the plan's section row.
   * Optional for tests / SSR.
   */
  appView?: AppView | null
  children: ReactNode
}

/**
 * Top-level page frame, in reading order:
 *   - DisclaimerBanner (P0: session-only dismissal; first child of the live
 *     shell, mirroring its place as first child of #print-report).
 *   - AppHeader (brand + main navigation) and, inside a saved plan, SectionNav.
 *   - `<main>`: the route's page.
 *   - LegalFooter: the only footer on the site. The shell owns it, so no route
 *     can ship without legal links and the not-advice line.
 *   - MobileNav (phone only; not on the contract forms, where it would sit on
 *     top of the fields and lead away from unsaved input).
 */
export function AppShell({
  route,
  navigate,
  kicker,
  title,
  editorial,
  appView,
  children,
}: AppShellProps) {
  const viewport = useViewport()
  const isPhone = viewport === 'phone'
  const hasTabBar = isPhone && route.kind !== 'vorsorge-neu' && route.kind !== 'vertrag-bearbeiten'
  useKeepFieldVisible(isPhone)

  return (
    <div
      className={`rw-app-shell${editorial ? ' rw-app-shell--editorial' : ''}${isPhone ? ' rw-app-shell--phone' : ''}${hasTabBar ? ' rw-app-shell--tab-bar' : ''}`}
    >
      <DisclaimerBanner />
      <AppHeader
        route={route}
        kicker={kicker}
        title={title}
        editorial={editorial}
        appView={appView}
        navigate={navigate}
      />
      <SectionNav route={route} appView={appView} navigate={navigate} />
      <main className="rw-app-shell__body">{children}</main>
      <LegalFooter navigate={navigate} />
      {hasTabBar && <MobileNav route={route} navigate={navigate} appView={appView} />}
    </div>
  )
}
