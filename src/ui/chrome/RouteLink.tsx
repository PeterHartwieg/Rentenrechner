import type { AnchorHTMLAttributes } from 'react'
import type { Route } from '../../app/useRoute'
import { routeToHref } from '../../app/useRoute'
import { preloadRoute } from '../../app/pages'
import { shouldUseSpaNavigation } from '../../app/spaNavigation'

export type Navigate = (target: Route, search?: string) => void

interface RouteLinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href' | 'onClick'> {
  to: Route
  /** Optional search string, including the leading `?`. */
  search?: string
  navigate: Navigate
  /** Runs after an in-app navigation was triggered (e.g. to close a menu). */
  onNavigate?: () => void
}

/**
 * The one anchor every chrome surface uses: a real `<a href>` (so it works
 * before hydration, in a new tab and for crawlers) that hands a plain primary
 * click to the in-app router.
 */
export function RouteLink({ to, search, navigate, onNavigate, ...anchorProps }: RouteLinkProps) {
  // Someone about to follow the link: fetch the page's code in the meantime.
  const preload = () => { void preloadRoute(to) }
  return (
    <a
      {...anchorProps}
      onPointerEnter={preload}
      onTouchStart={preload}
      onFocus={preload}
      href={routeToHref(to) + (search ?? '')}
      onClick={(event) => {
        if (!shouldUseSpaNavigation(event)) return
        event.preventDefault()
        if (search !== undefined) navigate(to, search)
        else navigate(to)
        onNavigate?.()
      }}
    />
  )
}
