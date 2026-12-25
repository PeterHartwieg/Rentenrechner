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
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react'
import { mockViewport, eachViewport } from '../../test/viewport'
import { AppShell } from '../../ui/chrome/AppShell'
import { AppHeader } from '../../ui/chrome/AppHeader'
import { LegalLayout } from './LegalLayout'
import { pathToRoute as R } from '../../app/useRoute'

afterEach(() => {
  cleanup()
  mockViewport('desktop')
})

// ─── LegalLayout in isolation ───────────────────────────────────────────────

describe('LegalLayout', () => {
  it('renders back-link, H1 and children', () => {
    render(
      <LegalLayout title="Impressum" navigate={() => {}}>
        <p>Inhalt</p>
      </LegalLayout>,
    )
    expect(screen.getByText('← Zurück zum Rechner')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Impressum' })).toBeInTheDocument()
    expect(screen.getByText('Inhalt')).toBeInTheDocument()
  })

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

  it('renders without the editorial cream class', () => {
    const { container } = render(
      <LegalLayout title="Impressum" navigate={() => {}}>
        <p>Inhalt</p>
      </LegalLayout>,
    )
    // No editorial-cream modifier on any element inside LegalLayout.
    expect(container.querySelector('.rw-app-shell--editorial')).toBeNull()
    expect(container.querySelector('[class*="editorial"]')).toBeNull()
  })
})

// ─── Nav-tab behaviour on legal routes ──────────────────────────────────────

describe('AppHeader on legal routes', () => {
  it('highlights NO nav-tab when route is /impressum', () => {
    mockViewport('desktop')
    render(<AppHeader route={R('/impressum')} title="" navigate={() => {}} />)
    const active = document.querySelector('.rw-app-header__nav-item--active')
    // Legal routes return null from routeToNavId — no tab should be active.
    expect(active).toBeNull()
  })

  it('highlights NO nav-tab when route is /datenschutz', () => {
    mockViewport('desktop')
    render(<AppHeader route={R('/datenschutz')} title="" navigate={() => {}} />)
    const active = document.querySelector('.rw-app-header__nav-item--active')
    expect(active).toBeNull()
  })

  it('all nav-tab links are still rendered on legal routes (chrome intact)', () => {
    mockViewport('desktop')
    render(<AppHeader route={R('/impressum')} title="" navigate={() => {}} />)
    const nav = screen.getByRole('navigation', { name: /Hauptnavigation/ })
    for (const label of ['Mein Plan', 'Vergleich', 'Angaben', 'Artikel', 'Methode']) {
      expect(nav.textContent).toContain(label)
    }
  })
})

// ─── AppShell wrapping a legal page ─────────────────────────────────────────

describe('AppShell on legal routes', () => {
  it('renders header, content and one site footer on desktop', () => {
    mockViewport('desktop')
    render(
      <AppShell route={R('/impressum')} navigate={() => {}}>
        <LegalLayout title="Impressum" navigate={() => {}}>
          <p>Inhalt</p>
        </LegalLayout>
      </AppShell>,
    )
    expect(document.querySelector('.rw-status-bar')).toBeInTheDocument()
    expect(document.querySelector('.rw-app-header')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Impressum' })).toBeInTheDocument()
    expect(document.querySelectorAll('footer')).toHaveLength(1)
  })

  it.each([
    ['Impressum', '/datenschutz', 'impressum'],
    ['Datenschutz', '/impressum', 'datenschutz'],
  ])('navigates to %s from the footer on %s', (name, path, kind) => {
    const navigate = vi.fn()
    render(
      <AppShell route={R(path)} navigate={navigate}>
        <LegalLayout title="Titel" navigate={navigate}>
          <p>Inhalt</p>
        </LegalLayout>
      </AppShell>,
    )
    const link = within(document.querySelector('footer')!).getByRole('link', { name })
    fireEvent.click(link, { ctrlKey: true })
    expect(navigate).not.toHaveBeenCalled()
    fireEvent.click(link)
    expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ kind }))
  })

  it('does NOT apply editorial mode to the legal shell', () => {
    mockViewport('desktop')
    render(
      <AppShell route={R('/impressum')} navigate={() => {}}>
        <LegalLayout title="Impressum" navigate={() => {}}>
          <p>Inhalt</p>
        </LegalLayout>
      </AppShell>,
    )
    // App.tsx never passes editorial=true for legal routes (see App.tsx
    // isEditorial logic). Confirm the chrome class is absent.
    expect(document.querySelector('.rw-app-shell--editorial')).toBeNull()
  })

  it('StatusBar is present at every viewport on /impressum', () => {
    eachViewport(() => {
      render(
        <AppShell route={R('/impressum')} navigate={() => {}}>
          <LegalLayout title="Impressum" navigate={() => {}}>
            <p>Inhalt</p>
          </LegalLayout>
        </AppShell>,
      )
      expect(document.querySelector('.rw-status-bar')).toBeInTheDocument()
      cleanup()
    })
  })

  it('StatusBar copy does not contain the internal working name on legal routes', () => {
    mockViewport('desktop')
    render(
      <AppShell route={R('/impressum')} navigate={() => {}}>
        <LegalLayout title="Impressum" navigate={() => {}}>
          <p>Inhalt</p>
        </LegalLayout>
      </AppShell>,
    )
    const bar = document.querySelector('.rw-status-bar')
    // P0 brand guardrail: internal "Rentenrechner" must not appear in chrome.
    expect(bar?.textContent).not.toContain('Rentenrechner')
    expect(bar?.textContent).toContain('rentenwiki.de')
  })
})
