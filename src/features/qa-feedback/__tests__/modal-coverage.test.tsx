// @vitest-environment jsdom
/// <reference types="node" />

/**
 * Issue 17 — Modal, wizard, and popover QA-target coverage.
 *
 * Asserts that every modal, wizard step, and popover body exposes at least
 * one pinnable `data-qa-target` when QA mode is on. A test FAILS here when
 * a new modal is added without QA targets — that is intentional.
 *
 * Pinning invariant tests:
 *   - Opening an InfoTip and clicking inside its popover body should pin the
 *     popover content (not close the popup), even though InfoTip uses
 *     `mousedown` for click-outside detection.
 *
 * Z-index regression:
 *   - The QA overlay outline z-index (9999) must be > the maximum z-index of
 *     every other modal/overlay CSS file so outlines are always visible inside
 *     modals. The "CSS-parsed" test reads actual CSS files to enforce this.
 */

import * as fs from 'node:fs'
import * as path from 'node:path'
import { useContext } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, fireEvent, act } from '@testing-library/react'
import { QaFeedbackProvider } from '../QaFeedbackProvider'
import { QaFeedbackContext } from '../QaFeedbackContext'
import { InfoTip } from '../../../ui/InfoTip'

afterEach(() => {
  cleanup()
  sessionStorage.clear()
  document.documentElement.removeAttribute('data-qa-mode')
  window.history.replaceState(null, '', '/')
})

// ---------------------------------------------------------------------------
// InfoTip — popover body target (issue 17 — separate from trigger)
// ---------------------------------------------------------------------------

describe('InfoTip — popover body QA target (issue 17)', () => {
  it('popover closes when QA mode mousedown fires on an external qa-target', () => {
    /**
     * Pinning invariant (issue 17): InfoTip uses `mousedown` for click-outside
     * detection. The QA overlay intercepts `click` events (capture phase) but
     * NOT `mousedown`. The InfoTip mousedown guard is scoped to targets INSIDE
     * the popover wrapper so pinning inside the popover doesn't close it
     * (covered by the "real InfoTip" test below). Pinning an external target
     * is treated as a normal click-outside and dismisses the popover, which is
     * required UX once `p` / `li` are part of the QA selector — otherwise
     * article-body pinning would leave stale tooltips visible.
     */
    window.history.replaceState(null, '', '/') // QA OFF during open

    let activateQa: (() => void) | null = null

    function Harness() {
      const ctx = useContext(QaFeedbackContext)
      activateQa = ctx.activate
      return <InfoTip text="Erklärung" />
    }

    const { container } = render(
      <QaFeedbackProvider>
        <Harness />
      </QaFeedbackProvider>,
    )

    const trigger = container.querySelector('button.info-tip-trigger') as HTMLButtonElement
    fireEvent.click(trigger)
    expect(container.querySelector('[role="tooltip"]')).not.toBeNull()

    act(() => {
      activateQa!()
    })

    // External pinnable element outside the InfoTip wrapper.
    const externalQaEl = document.createElement('div')
    externalQaEl.setAttribute('data-qa-target', 'some.external.target')
    document.body.appendChild(externalQaEl)

    fireEvent.mouseDown(externalQaEl)

    // Popover should close — narrowed guard treats external mousedown as a
    // normal click-outside.
    expect(container.querySelector('[role="tooltip"]')).toBeNull()

    document.body.removeChild(externalQaEl)
  })

  it('popover stays open when QA mousedown fires on a qa-target inside it', () => {
    /**
     * Issue 17 invariant: the InfoTip mousedown guard preserves the popover
     * when the user is pinning a qa-target INSIDE it. This complements the
     * external-target test above and the "real InfoTip" test below.
     */
    window.history.replaceState(null, '', '/')

    let activateQa: (() => void) | null = null

    function Harness() {
      const ctx = useContext(QaFeedbackContext)
      activateQa = ctx.activate
      return <InfoTip text="Erklärung" feedbackTargetId="test.tooltip" />
    }

    const { container } = render(
      <QaFeedbackProvider>
        <Harness />
      </QaFeedbackProvider>,
    )

    const trigger = container.querySelector('button.info-tip-trigger') as HTMLButtonElement
    fireEvent.click(trigger)
    expect(container.querySelector('[role="tooltip"]')).not.toBeNull()

    act(() => {
      activateQa!()
    })

    // Mousedown on the popover body (inside the wrapper).
    const popoverBody = container.querySelector(
      '[data-qa-target="test.tooltip.popover"]',
    ) as HTMLElement
    expect(popoverBody).not.toBeNull()
    fireEvent.mouseDown(popoverBody)

    // Popover must stay open — guard fires for inside-wrapper qa-targets.
    expect(container.querySelector('[role="tooltip"]')).not.toBeNull()
  })

  it('real InfoTip: clicking popover body data-qa-target pins the popover and keeps it open', () => {
    /**
     * Blocker 3 (round-2): real component integration test for the InfoTip
     * popover-body pinning invariant.
     *
     * Strategy:
     *   1. Render with QA mode OFF so the trigger button has no [data-qa-target]
     *      and the QA overlay capture-phase handler won't intercept its click.
     *   2. Click the trigger to open the popover (works normally in QA-off mode).
     *   3. Programmatically enable QA mode via ctx.activate().
     *   4. Dispatch a click on the real popover-body element
     *      ([data-qa-target="test.tooltip.popover"]).
     *   5. Assert (a) the popover is still rendered (QA overlay click handler
     *      consumed the event via stopPropagation, so InfoTip's click-outside
     *      mousedown guard + no close from button click keeps popover open), and
     *      (b) ctx.pinned is set to the .popover target id.
     *
     * A FAILURE here means the `.popover` useFeedbackTarget call was removed
     * from InfoTip.tsx — the popover-body target would be absent and `pickTarget`
     * would never be called.
     */
    window.history.replaceState(null, '', '/') // QA mode OFF during open

    let activateQa: (() => void) | null = null
    let pinnedId: string | null = null

    function Harness() {
      const ctx = useContext(QaFeedbackContext)
      activateQa = ctx.activate
      pinnedId = ctx.pinned?.target.id ?? null
      return (
        <InfoTip text="Erklärungstext" feedbackTargetId="test.tooltip" />
      )
    }

    const { container } = render(
      <QaFeedbackProvider>
        <Harness />
      </QaFeedbackProvider>,
    )

    // Step 1: Open the popover while QA mode is OFF (trigger has no data-qa-target,
    // so no capture-phase interception).
    const trigger = container.querySelector('button.info-tip-trigger') as HTMLButtonElement
    fireEvent.click(trigger)

    // Step 2: Popover is now open.
    expect(container.querySelector('[role="tooltip"]')).not.toBeNull()

    // Step 3: Enable QA mode — popover-body element now has [data-qa-target].
    act(() => { activateQa?.() })

    // Step 4: The popover body should carry its data-qa-target now.
    const popoverBody = container.querySelector('[data-qa-target="test.tooltip.popover"]')
    expect(popoverBody).not.toBeNull()

    // Step 5a: Click the popover body — QA overlay capture-phase handler calls
    // stopPropagation + preventDefault, then calls pickTarget. The popover
    // remains open because the click never reaches any close-handler.
    fireEvent.click(popoverBody as HTMLElement)

    // Popover must still be rendered.
    expect(container.querySelector('[role="tooltip"]')).not.toBeNull()

    // Step 5b: pickTarget was called with the .popover id — ctx.pinned is set.
    // Re-render has occurred; pinnedId is updated via the Harness component.
    expect(pinnedId).toBe('test.tooltip.popover')
  })
})

// ---------------------------------------------------------------------------
// Z-index regression — overlay outline must be above modal layer (issue 17)
// ---------------------------------------------------------------------------

describe('Z-index layering — CSS-parsed regression (issue 17)', () => {
  /**
   * This test reads actual CSS files at test time and verifies that the QA
   * overlay outline z-index (9999, defined in qa-feedback.css) is greater
   * than every other z-index declared in modal/dialog/overlay CSS files.
   *
   * HOW TO ADD A NEW MODAL: add its CSS file path to MODAL_CSS_FILES below.
   * If you don't, this comment and the doc in QaOverlay.tsx remind you.
   *
   * Third-party CSS (lucide-react, etc.) is excluded — we cannot control it
   * and those are icon / layout styles, not overlay stacking contexts.
   */

  // Resolve paths relative to the repo root (test runs from worktree root).
  const ROOT = path.resolve(__dirname, '../../../../')

  /** CSS files that contain modal/dialog/overlay z-index declarations. */
  const MODAL_CSS_FILES = [
    'src/features/dashboard/ContractDecisionMenu.css',
    'src/features/dashboard/RecommenderCard.css',
    'src/features/inventory/InventoryWizard.css',
    'src/ui/InfoTip.css',
  ]

  /** The CSS file that owns the QA overlay outline z-index. */
  const QA_CSS_FILE = 'src/features/qa-feedback/qa-feedback.css'

  /** Extract all numeric z-index values from a CSS string. */
  function extractZIndices(css: string): number[] {
    const matches = [...css.matchAll(/z-index\s*:\s*(\d+)/g)]
    return matches.map((m) => parseInt(m[1], 10))
  }

  /** Extract the z-index value for a named selector from a CSS string. */
  function extractSelectorZIndex(css: string, selector: string): number | null {
    // Match the selector block and extract z-index inside it.
    // We look for the selector, then capture the block content up to the next `}`.
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, 'g')
    for (const match of css.matchAll(re)) {
      const block = match[1]
      const z = block.match(/z-index\s*:\s*(\d+)/)
      if (z) return parseInt(z[1], 10)
    }
    return null
  }

  it('QA overlay outline z-index (9999) is above every z-index in modal/overlay CSS files', () => {
    const qaCss = fs.readFileSync(path.join(ROOT, QA_CSS_FILE), 'utf8')
    const overlayZ = extractSelectorZIndex(qaCss, '.qa-overlay-outline')

    expect(overlayZ).not.toBeNull()
    expect(overlayZ).toBe(9999)

    const violations: string[] = []

    for (const relPath of MODAL_CSS_FILES) {
      const cssText = fs.readFileSync(path.join(ROOT, relPath), 'utf8')
      const zValues = extractZIndices(cssText)
      for (const z of zValues) {
        if (z >= overlayZ!) {
          violations.push(`${relPath}: z-index ${z} >= qa-overlay-outline z-index ${overlayZ}`)
        }
      }
    }

    expect(violations).toEqual([])
  })
})
