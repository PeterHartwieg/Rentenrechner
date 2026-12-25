import { useEffect, useId, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import type { Route } from '../../app/useRoute'
import { RouteLink, type Navigate } from './RouteLink'
import { TOPIC_GROUPS } from './navItems'

interface TopicMenuProps {
  route: Route
  navigate: Navigate
}

/**
 * Disclosure next to the "Artikel" link that lists every topic page, so a
 * reader can move from one calculator page to another without a detour over
 * the hub. A plain disclosure (button + links), not an ARIA menu: Tab moves
 * through the links, Escape closes and returns focus to the button.
 */
export function TopicMenu({ route, navigate }: TopicMenuProps) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLSpanElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelId = useId()

  useEffect(() => {
    if (!open) return
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      setOpen(false)
      buttonRef.current?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <span
      ref={rootRef}
      className="rw-topic-menu"
      onBlur={(event) => {
        const next = event.relatedTarget
        if (next instanceof Node && !event.currentTarget.contains(next)) setOpen(false)
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        className="rw-topic-menu__button"
        aria-label="Alle Themen anzeigen"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <ChevronDown size={18} aria-hidden="true" />
      </button>
      {open && (
        <div id={panelId} className="rw-topic-menu__panel">
          {TOPIC_GROUPS.map((group) => (
            <div key={group.heading} className="rw-topic-menu__group">
              <p className="rw-topic-menu__heading">{group.heading}</p>
              <ul>
                {group.links.map((link) => (
                  <li key={link.label}>
                    <RouteLink
                      to={link.route}
                      navigate={navigate}
                      onNavigate={() => setOpen(false)}
                      aria-current={link.route.kind === route.kind ? 'page' : undefined}
                    >
                      {link.label}
                    </RouteLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </span>
  )
}
