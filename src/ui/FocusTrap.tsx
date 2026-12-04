/**
 * FocusTrap — keyboard focus trap for modal dialogs.
 *
 * On mount:
 *   - Saves the currently focused element so it can be restored on unmount.
 *   - Moves focus into the trap container (first focusable element, or the
 *     container itself if none are found).
 *
 * While mounted:
 *   - Tab and Shift+Tab cycle only among focusable elements inside the
 *     container.
 *   - Escape key fires the supplied `onEscape` callback (caller closes the
 *     dialog).
 *
 *   - Tab from outside the container (e.g. focus fell back to <body> while
 *     the dialog was loading) moves into the dialog instead of reaching the
 *     page behind it (QA-05).
 *
 * On unmount:
 *   - Returns focus to the element that was active when the trap mounted.
 *     When that element is gone (the launch button was unmounted while the
 *     dialog was open), focus goes to the first visible `returnFocusFallback`
 *     match once the page behind has re-rendered.
 *
 * Usage:
 *   <FocusTrap onEscape={onClose}>
 *     <div role="dialog" aria-modal="true" ...>...</div>
 *   </FocusTrap>
 */

import { useEffect, useRef, type ReactNode } from 'react'

/** CSS selector for elements that can receive keyboard focus. */
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), ' +
  'textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** Elements matching FOCUSABLE that are still not Tab stops. */
function isTabStop(element: HTMLElement): boolean {
  return element.tabIndex >= 0 && !element.closest('[aria-hidden="true"]')
}

interface FocusTrapProps {
  /** Called when the user presses Escape inside the trap. */
  onEscape: () => void
  /**
   * CSS selector for the element to focus on close when the original opener
   * is no longer in the document.
   */
  returnFocusFallback?: string
  children: ReactNode
}

export function FocusTrap({ onEscape, returnFocusFallback, children }: FocusTrapProps) {
  const trapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null

    // Move focus into the trap on mount.
    const container = trapRef.current
    if (container) {
      const first = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE)).find(isTabStop)
      if (first) {
        first.focus()
      } else {
        container.focus()
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (!trapRef.current) return

      if (event.key === 'Escape') {
        event.stopPropagation()
        onEscape()
        return
      }

      if (event.key === 'Tab') {
        const focusable = Array.from(
          trapRef.current.querySelectorAll<HTMLElement>(FOCUSABLE),
        ).filter(isTabStop)
        if (focusable.length === 0) {
          event.preventDefault()
          return
        }

        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        const active = document.activeElement

        if (!active || !trapRef.current.contains(active)) {
          // Focus is behind the dialog (or on <body>): bring it back in.
          event.preventDefault()
          if (event.shiftKey) last.focus()
          else first.focus()
          return
        }

        if (event.shiftKey) {
          // Shift+Tab: if focus is on the first element, wrap to last.
          if (active === first) {
            event.preventDefault()
            last.focus()
          }
        } else {
          // Tab: if focus is on the last element, wrap to first.
          if (active === last) {
            event.preventDefault()
            first.focus()
          }
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown)

    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      // Restore focus to the element that opened the dialog, but only if
      // it is still attached to the DOM (guards against test teardown races
      // where cleanup() removes the element before the effect runs).
      if (previouslyFocused && previouslyFocused !== document.body && document.contains(previouslyFocused)) {
        previouslyFocused.focus()
      } else if (returnFocusFallback) {
        // The page behind re-renders after the close; wait for it.
        window.setTimeout(() => {
          const active = document.activeElement
          if (active && active !== document.body) return
          const target = Array.from(document.querySelectorAll<HTMLElement>(returnFocusFallback))
            .find((element) => element.isConnected)
          target?.focus()
        }, 0)
      }
    }
  }, [onEscape, returnFocusFallback])

  return (
    <div ref={trapRef} style={{ display: 'contents' }}>
      {children}
    </div>
  )
}
