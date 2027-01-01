import { lazy, useState, type ComponentType, type ReactNode } from 'react'

type PropsOf<C> = C extends (props: infer P) => ReactNode ? P extends object ? P : object : never

export interface LazyPage<C> {
  (props: PropsOf<C>): ReactNode
  /** Fetch the page's code ahead of its first render. Safe to call repeatedly. */
  preload: () => Promise<unknown>
}

const RELOAD_KEY = 'rw-chunk-reload'
const RELOAD_PAUSE_MS = 10_000

/**
 * A new deploy removes the old, hashed files. Someone with the site still open
 * would then navigate into an empty page, so load the address again, once.
 */
function reloadForNewVersion(): boolean {
  try {
    if (navigator.onLine === false) return false
    const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0)
    if (Date.now() - last < RELOAD_PAUSE_MS) return false
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()))
    window.location.reload()
    return true
  } catch {
    return false
  }
}

/**
 * `React.lazy` with two additions: the code can be fetched before it is needed,
 * and a page whose code is already there renders at once, without passing
 * through the loading state.
 */
export function lazyPage<C>(load: () => Promise<C>): LazyPage<C> {
  type Loaded = ComponentType<PropsOf<C>>
  let loaded: Loaded | undefined
  let request: Promise<Loaded> | undefined
  const preload = () => request ??= load().then((component) => (loaded = component as unknown as Loaded), (error) => {
    request = undefined
    throw error
  })
  const Pending = lazy(() => preload().then((component) => ({ default: component }), (error) => {
    // Keep the loading state on screen until the browser has reloaded.
    if (reloadForNewVersion()) return new Promise<never>(() => {})
    throw error
  }))
  function Page(props: PropsOf<C>) {
    // Fixed per mount: swapping the component type later would remount the page.
    const [Component] = useState<Loaded>(() => loaded ?? (Pending as unknown as Loaded))
    return <Component {...props} />
  }
  return Object.assign(Page, { preload })
}
