import { useSyncExternalStore } from 'react'
import { ArrowLeft } from 'lucide-react'
import type { AppView, Route, RouteKind } from '../../app/useRoute'
import { ROUTES } from '../../app/useRoute'
import { RouteLink, type Navigate } from './RouteLink'

/** Pages behind the result. The contract editor brings its own way back. */
const PLAN_PAGES: readonly RouteKind[] = ['eingaben', 'eingaben-produkte', 'kapital', 'alternativen', 'vertrag']

const subscribeNever = () => () => {}

/**
 * The way back to the result. The result is the one place where a plan is read
 * and changed; everything else is a detail of it, so it needs a way back and no
 * second navigation row.
 *
 * Whether a plan exists is only known on the client, while `/eingaben` is
 * prerendered. The server snapshot therefore renders nothing.
 */
export function PlanBackLink({ route, appView, navigate }: { route: Route; appView?: AppView | null; navigate: Navigate }) {
  const hydrated = useSyncExternalStore(subscribeNever, () => true, () => false)
  if (!hydrated || appView !== 'combine' || !PLAN_PAGES.includes(route.kind)) return null
  return (
    <p className="rw-plan-back">
      <RouteLink to={ROUTES.home} navigate={navigate}><ArrowLeft size={18} aria-hidden="true" />Mein Ergebnis</RouteLink>
    </p>
  )
}
