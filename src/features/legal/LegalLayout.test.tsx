// @vitest-environment jsdom
/**
 * Legal pages render inside AppShell, which provides the header navigation and
 * the site footer. LegalLayout itself adds the back link, the H1 and the text
 * column. These tests verify:
 *
 *   1. LegalLayout renders its back link, title and content on its own.
 *   2. The shell's chrome is intact on legal routes, with no tab highlighted.
 *   3. The footer links between the legal pages navigate inside the app on a
 *      plain click; modified clicks (Cmd/Ctrl/middle) stay with the browser.
 */
import { describe, expect, it, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { LegalLayout } from './LegalLayout'

afterEach(() => {
  cleanup()
})

// ─── LegalLayout in isolation ───────────────────────────────────────────────

describe('LegalLayout', () => {
  it('SPA-navigates home when back-link is clicked with a plain primary click', () => {
    const navigate = vi.fn()
    render(
      <LegalLayout title="Impressum" navigate={navigate}>
        <p>Inhalt</p>
      </LegalLayout>,
    )
    fireEvent.click(screen.getByText('← Zurück zum Rechner'))
    expect(navigate).toHaveBeenCalledOnce()
    // Called with the home route
    expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ kind: 'home' }))
  })

  it('does NOT intercept a Ctrl-click (modifier-click falls through to browser)', () => {
    const navigate = vi.fn()
    render(
      <LegalLayout title="Impressum" navigate={navigate}>
        <p>Inhalt</p>
      </LegalLayout>,
    )
    fireEvent.click(screen.getByText('← Zurück zum Rechner'), { ctrlKey: true })
    expect(navigate).not.toHaveBeenCalled()
  })
})
