import { useEffect } from 'react'
import { X } from 'lucide-react'
import type { AppView, Route } from '../../app/useRoute'
import { ROUTES } from '../../app/useRoute'
import { SUPPORT_PAGE_URL } from '../../content/support'
import { FocusTrap } from '../FocusTrap'
import { RouteLink, type Navigate } from './RouteLink'
import { activeChromeNavId } from './chromeRoutes'
import {
  ARTICLES_ITEM,
  COMPARE_ITEM,
  HOME_ITEM,
  INPUTS_ITEM,
  METHOD_ITEM,
  PLAN_ITEM,
  TOPIC_GROUPS,
  type NavItem,
} from './navItems'

interface MobileSheetProps {
  open: boolean
  onClose: () => void
  navigate: Navigate
  appView?: AppView | null
  /**
   * Current route. Marks the matching entry as "you are here". Optional so
   * tests that don't care about the active state can omit it.
   */
  route?: Route
}

interface SheetLink {
  readonly label: string
  readonly route: Route
  readonly search?: string
  readonly current: boolean
}

/**
 * Full site menu on phone: every destination, including all topic pages,
 * grouped the way the header and footer group them.
 */
export function MobileSheet({ open, onClose, navigate, route, appView }: MobileSheetProps) {
  useEffect(() => {
    if (!open) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [open])

  if (!open) return null

  const search = typeof window !== 'undefined' ? window.location.search : ''
  const activeId = route ? activeChromeNavId(route, search, appView) : null
  const byNavId = (item: NavItem): SheetLink => ({
    label: item.label,
    route: item.route,
    search: item.search,
    // Topic pages have their own entry below, so the hub link is only current
    // on the hub itself.
    current: item.id === 'artikel' ? route?.kind === 'artikel' : item.id === activeId,
  })
  const byRoute = (label: string, target: Route): SheetLink => ({
    label,
    route: target,
    current: target.kind === route?.kind,
  })

  const groups: readonly { heading: string; links: readonly SheetLink[] }[] = [
    { heading: 'Rechner', links: [HOME_ITEM, PLAN_ITEM, COMPARE_ITEM, INPUTS_ITEM].map(byNavId) },
    {
      heading: 'Themen',
      links: [
        byNavId(ARTICLES_ITEM),
        ...TOPIC_GROUPS.flatMap((group) => group.links.map((link) => byRoute(link.label, link.route))),
      ],
    },
    {
      heading: 'Über RentenWiki.de',
      links: [
        byNavId(METHOD_ITEM),
        byRoute('Datenschutz', ROUTES.datenschutz),
        byRoute('Impressum', ROUTES.impressum),
      ],
    },
  ]

  return (
    <FocusTrap onEscape={onClose}>
      <div className="rw-mobile-sheet" role="dialog" aria-modal="true" aria-label="Menü">
        <div className="rw-mobile-sheet__backdrop" aria-hidden="true" onClick={onClose} />
        <div className="rw-mobile-sheet__panel">
          <div className="rw-mobile-sheet__head">
            <span className="rw-mobile-sheet__title">Menü</span>
            <button
              type="button"
              className="rw-mobile-sheet__close"
              aria-label="Menü schließen"
              onClick={onClose}
            >
              <X size={22} aria-hidden="true" />
            </button>
          </div>
          {groups.map((group) => (
            <section key={group.heading} className="rw-mobile-sheet__group">
              <h2 className="rw-mobile-sheet__heading">{group.heading}</h2>
              <ul className="rw-mobile-sheet__list">
                {group.links.map((link) => (
                  <li key={link.label}>
                    <RouteLink
                      to={link.route}
                      search={link.search}
                      navigate={navigate}
                      onNavigate={onClose}
                      className={`rw-mobile-sheet__item${link.current ? ' rw-mobile-sheet__item--active' : ''}`}
                      aria-current={link.current ? 'page' : undefined}
                    >
                      {link.label}
                    </RouteLink>
                  </li>
                ))}
                {group.heading === 'Über RentenWiki.de' && (
                  <>
                    <li>
                      <a
                        className="rw-mobile-sheet__item"
                        href="https://github.com/PeterHartwieg/Rentenrechner"
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={onClose}
                      >
                        GitHub
                      </a>
                    </li>
                    <li>
                      <a
                        className="rw-mobile-sheet__item"
                        href={SUPPORT_PAGE_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={onClose}
                      >
                        Projekt unterstützen
                      </a>
                    </li>
                  </>
                )}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </FocusTrap>
  )
}
