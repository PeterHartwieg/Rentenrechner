import { useEffect, useRef, type RefObject } from 'react'

/**
 * Move focus to a heading when a new step replaces the one the user clicked in.
 *
 * The clicked button is gone by then, so the browser drops focus to `<body>`
 * and keyboard and screen-reader users start over at the top of the page. Focus
 * that already sits somewhere is left alone. The element needs `tabIndex={-1}`.
 */
export function useFocusOnArrival<T extends HTMLElement>(): RefObject<T | null> {
  const ref = useRef<T>(null)
  useEffect(() => {
    if (document.activeElement === null || document.activeElement === document.body) {
      ref.current?.focus({ preventScroll: true })
    }
  }, [])
  return ref
}
