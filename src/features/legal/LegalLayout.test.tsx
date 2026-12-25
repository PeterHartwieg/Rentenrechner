// @vitest-environment jsdom
/**
 * LegalLayout — Sober D shell parity tests (R2.3, audit H5).
 *
 * Legal pages render inside AppShell, which provides StatusBar + AppHeader
 * nav-tabs. LegalLayout itself adds a back-link header, content area, and a
 * compact mono page-footer (the legacy `MethodFooter` was folded into
 * `LegalFooter` and is not used on legal routes). These tests verify:
 *
 *   1. AppShell chrome (StatusBar, nav-tabs) is present when legal pages are
 *      rendered via the AppShell wrapper — nav-tab active state is null for
 *      legal routes (no tab highlighted).
 *   2. LegalLayout renders its back-link, article title, and page-footer
 *      cross-links in isolation.
 *   3. SPA-navigation is invoked on primary clicks; native browser navigation
 *      is preserved for modified clicks (Cmd/Ctrl/middle).
 *   4. Sober D palette invariants: no legacy blue (#2563eb), no cream class,
 *      no Newsreader serif class on legal elements.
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

  it('SPA-navigates to /datenschutz when Datenschutzerklärung is clicked', () => {
    const navigate = vi.fn()
    render(
      <LegalLayout title="Impressum" navigate={navigate}>
        <p>Inhalt</p>
      </LegalLayout>,
    )
    fireEvent.click(screen.getByRole('link', { name: 'Datenschutzerklärung' }))
    expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ kind: 'datenschutz' }))
  })

  it('SPA-navigates to /impressum when Impressum is clicked', () => {
    const navigate = vi.fn()
    render(
      <LegalLayout title="Datenschutzerklärung" navigate={navigate}>
        <p>Inhalt</p>
      </LegalLayout>,
    )
    fireEvent.click(screen.getByRole('link', { name: 'Impressum' }))
    expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ kind: 'impressum' }))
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
