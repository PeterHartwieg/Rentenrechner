import { useEffect } from 'react'

/** Controls that open an on-screen keyboard or picker. */
const FIELD_SELECTOR = 'input:not([type="checkbox"]):not([type="radio"]):not([type="file"]), select, textarea'

/** Space above a field for its label and the sticky header. */
const TOP_CLEARANCE_PX = 110

/** Space below a field for its hint and the fixed tab bar. */
const BOTTOM_CLEARANCE_PX = 90

/**
 * Keeps the focused form field in view on a phone. Browsers scroll a field just
 * inside the window, which can still leave it under the sticky header, the tab
 * bar or the keyboard. Runs again when the keyboard changes the visible height.
 */
export function useKeepFieldVisible(active: boolean): void {
  useEffect(() => {
    if (!active) return
    const reveal = () => {
      const field = document.activeElement
      if (!(field instanceof HTMLElement) || !field.matches(FIELD_SELECTOR)) return
      const { top, bottom } = field.getBoundingClientRect()
      const viewportTop = window.visualViewport?.offsetTop ?? 0
      const viewportBottom = viewportTop + (window.visualViewport?.height ?? window.innerHeight)
      if (top >= viewportTop + TOP_CLEARANCE_PX && bottom <= viewportBottom - BOTTOM_CLEARANCE_PX) return
      field.scrollIntoView?.({ block: 'center' })
    }
    document.addEventListener('focusin', reveal)
    window.visualViewport?.addEventListener('resize', reveal)
    return () => {
      document.removeEventListener('focusin', reveal)
      window.visualViewport?.removeEventListener('resize', reveal)
    }
  }, [active])
}
