import { flushSync } from 'react-dom'

/** Reads the setting at the moment of the change; it can be switched any time. */
export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Scroll smoothly, or at once for people who asked for less motion. */
export function scrollToElement(element: Element | null | undefined, block: ScrollLogicalPosition = 'start'): void {
  element?.scrollIntoView?.({ block, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
}

/** Parts of a page that move on their own: `data-motion="<unique name>"`. */
const PART_SELECTOR = '[data-motion]'

/** Name the parts only while a change animates, so page changes treat them as one page. */
function nameParts(named: Set<HTMLElement>): void {
  for (const element of document.querySelectorAll<HTMLElement>(PART_SELECTOR)) {
    element.style.viewTransitionName = `part-${element.dataset.motion!.replace(/[^\w-]/g, '_')}`
    named.add(element)
  }
}

/**
 * Apply a change of the page (a contract added, removed or brought back) as one
 * short animation: what stays slides to its new place, what is new fades in.
 * The change itself is never delayed or skipped: without browser support, in a
 * hidden tab or with reduced motion it is applied directly.
 */
export function withViewTransition(update: () => void): void {
  if (typeof document === 'undefined' || typeof document.startViewTransition !== 'function'
    || document.visibilityState === 'hidden' || prefersReducedMotion()) {
    update()
    return
  }
  const named = new Set<HTMLElement>()
  const clear = () => { for (const element of named) element.style.viewTransitionName = '' }
  nameParts(named)
  const transition = document.startViewTransition(() => {
    flushSync(update)
    nameParts(named)
  })
  // `ready` rejects when the browser skips the animation; the change is in.
  transition.ready.catch(() => {})
  transition.finished.then(clear, clear)
}
