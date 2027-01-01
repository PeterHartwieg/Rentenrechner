import { useState } from 'react'
import { Menu } from 'lucide-react'
import { useViewport } from './useViewport'
import { MobileSheet } from './MobileSheet'
import { RouteLink, type Navigate } from './RouteLink'
import { TopicMenu } from './TopicMenu'
import { HEADER_ITEMS, HOME_ITEM } from './navItems'
import { activeChromeNavId } from './chromeRoutes'
import type { AppView, Route } from '../../app/useRoute'

interface AppHeaderProps {
  /** Current route — drives which top-nav entry is highlighted. */
  route: Route
  /** Optional kicker above the H1. */
  kicker?: string
  /** Optional page H1. If omitted, no H1 is rendered (chrome only). */
  title?: string
  /** Marks landing and article routes. */
  editorial?: boolean
  /**
   * The resolved in-app view for route `/` (passed down from App.tsx's
   * `calculatorView` state). Distinguishes the plan from the landing page.
   * Optional so the component renders for tests / SSR that don't yet thread
   * it through — defaults to the landing page.
   */
  appView?: AppView | null
  navigate: Navigate
}

function BrandMark() {
  return (
    <svg
      className="rw-app-header__mark"
      viewBox="0 0 32 32"
      width="28"
      height="28"
      aria-hidden="true"
      focusable="false"
    >
      <rect width="32" height="32" rx="7" fill="currentColor" />
      <path
        fill="#fff"
        fillRule="evenodd"
        d="M9 7h8.5a5.5 5.5 0 0 1 0 11H13v7H9zm4 3.5v4h4.3a2 2 0 0 0 0-4z"
      />
      <path fill="#fff" d="M14.6 15.6h4.6L24 25h-4.6z" />
    </svg>
  )
}

/**
 * Site header: brand (the way home), main navigation, topic menu.
 *
 *   - desktop / tablet: brand + every destination + the topic menu.
 *   - phone: brand + menu button. The bottom tab bar (`MobileNav`) carries the
 *     three main destinations, `MobileSheet` carries all of them.
 */
export function AppHeader({ route, kicker, title, editorial, appView, navigate }: AppHeaderProps) {
  const viewport = useViewport()
  const [sheetOpen, setSheetOpen] = useState(false)
  // Read `window.location.search` synchronously on each render: App.tsx's
  // `handleLandingChoice` clears `?view=landing` through `replaceState`
  // without an event, and the parent re-render that follows is the only
  // signal (Codex P2 on PR #298).
  const search = typeof window !== 'undefined' ? window.location.search : ''
  const active = activeChromeNavId(route, search, appView)
  const isPhone = viewport === 'phone'

  return (
    <>
      <header
        className={`rw-app-header rw-app-header--${viewport}${editorial ? ' rw-app-header--editorial' : ''}`}
      >
        <div className="rw-app-header__bar">
          <RouteLink
            to={HOME_ITEM.route}
            search={HOME_ITEM.search}
            navigate={navigate}
            className="rw-app-header__brand"
            aria-label="RentenWiki.de – Startseite"
            aria-current={active === 'home' ? 'page' : undefined}
          >
            <BrandMark />
            <span>RentenWiki.de</span>
          </RouteLink>

          {isPhone ? (
            <button
              type="button"
              className="rw-app-header__menu-btn"
              aria-label="Menü öffnen"
              aria-haspopup="dialog"
              aria-expanded={sheetOpen}
              onClick={() => setSheetOpen(true)}
            >
              <Menu size={20} aria-hidden="true" />
              <span>Menü</span>
            </button>
          ) : (
            <nav className="rw-app-header__nav" aria-label="Hauptnavigation">
              {HEADER_ITEMS.map((item) => {
                const isActive = item.id === active
                const link = (
                  <RouteLink
                    key={item.id}
                    to={item.route}
                    navigate={navigate}
                    aria-current={isActive ? 'page' : undefined}
                    className={`rw-app-header__nav-item${isActive ? ' rw-app-header__nav-item--active' : ''}`}
                  >
                    {item.label}
                  </RouteLink>
                )
                if (item.id !== 'artikel') return link
                return (
                  <span key={item.id} className="rw-app-header__nav-group">
                    {link}
                    <TopicMenu route={route} navigate={navigate} />
                  </span>
                )
              })}
            </nav>
          )}
        </div>
      </header>

      {(kicker || title) && (
        <div className="rw-app-header-body">
          {kicker && <div className="rw-app-header__kicker">{kicker}</div>}
          {title && <h1 className="rw-app-header__title">{title}</h1>}
        </div>
      )}

      {isPhone && (
        <MobileSheet
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          navigate={navigate}
          route={route}
          appView={appView}
        />
      )}
    </>
  )
}
