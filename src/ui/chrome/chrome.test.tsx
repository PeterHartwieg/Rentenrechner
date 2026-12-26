// @vitest-environment jsdom
import { renderToString } from 'react-dom/server'
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react'
import { eachViewport, mockViewport } from '../../test/viewport'
import { StatusBar } from './StatusBar'
import { AppHeader } from './AppHeader'
import { MobileNav } from './MobileNav'
import { MobileSheet } from './MobileSheet'
import { TopicMenu } from './TopicMenu'
import { SectionNav } from './SectionNav'
import { RightRailAccordion } from './RightRailAccordion'
import { AppShell } from './AppShell'
import { pathToRoute as R, ROUTES } from '../../app/useRoute'
import { HUB_CLUSTERS } from '../../features/landing/hubClusters'
import { activeChromeNavId, routeToNavId } from './chromeRoutes'

/**
 * jsdom's `window.location` properties are read-only; redefine the whole
 * `location` object to swap `.search`. Mirrors the helper in
 * `LandingPage.test.tsx`. The PR 2.1 active-tab tests rely on this to
 * pin the R1.1 `?view=landing` URL override behaviour.
 */
function stubLocationSearch(search: string) {
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...window.location, search },
  })
}

/** The brand is the site's home link; there is no separate Startseite tab. */
function homeLink() {
  return screen.getByRole('link', { name: 'RentenWiki.de – Startseite' })
}

afterEach(() => {
  cleanup()
  mockViewport('desktop')
  stubLocationSearch('')
})

describe('StatusBar', () => {
  it('names the site, the project status and the build date at every viewport', () => {
    eachViewport(() => {
      const { container, unmount } = render(<StatusBar />)
      const bar = container.querySelector('.rw-status-bar')
      expect(bar?.textContent).toContain('rentenwiki.de')
      expect(bar?.textContent).toContain('Unabhängiges Projekt')
      expect(bar?.textContent).toContain('Quellcode offen')
      expect(bar?.textContent).toMatch(/Stand \S+/)
      expect(bar?.textContent).not.toContain('v0.0.0')
      // P0 guardrail: the internal working name must not appear in public chrome.
      expect(bar?.textContent).not.toContain('Rentenrechner')
      unmount()
    })
  })
})

describe('activeChromeNavId (URL override + appView resolver)', () => {
  it('maps / + empty search to "home" when appView is absent (back-compat default)', () => {
    expect(activeChromeNavId(ROUTES.home, '')).toBe('home')
    // The underlying URL-only resolver still returns "home" for /.
    expect(routeToNavId(ROUTES.home)).toBe('home')
  })

  it('maps / + ?view=landing to "home" (the brand link owns the landing page)', () => {
    // Startseite routes to /?view=landing so its label keeps its promise
    // (always opens the landing/mode-picker). The landing URL therefore
    // lights up Startseite, even when appView is compare/combine — the
    // URL override always wins.
    expect(activeChromeNavId(ROUTES.home, '?view=landing')).toBe('home')
    expect(activeChromeNavId(ROUTES.home, '?view=landing', 'compare')).toBe('home')
    expect(activeChromeNavId(ROUTES.home, '?view=landing', 'combine')).toBe('home')
  })

  it('maps / + appView=compare to "plan" (2D: `/` is the plan for every saved mode)', () => {
    // A saved-compare user landing on `/` now gets the plan's not-started
    // state, not the comparison — so the plan tab is the active surface.
    expect(activeChromeNavId(ROUTES.home, '', 'compare')).toBe('plan')
  })

  it('maps / + appView=combine to "plan"', () => {
    expect(activeChromeNavId(ROUTES.home, '', 'combine')).toBe('plan')
  })

  it('keeps /vergleich on the compare tab regardless of appView', () => {
    // The comparison is its own destination now; a combine-mode user who
    // opens it must still see the Vergleich tab lit.
    expect(activeChromeNavId(ROUTES.vergleich, '')).toBe('compare')
    expect(activeChromeNavId(ROUTES.vergleich, '', 'combine')).toBe('compare')
  })

  it('maps / + appView=landing to "home" (fresh user → Startseite)', () => {
    expect(activeChromeNavId(ROUTES.home, '', 'landing')).toBe('home')
  })

  it('ignores ?view=landing on non-home routes (override is home-only)', () => {
    expect(activeChromeNavId(ROUTES.methode, '?view=landing')).toBe('method')
    expect(activeChromeNavId(ROUTES.eingaben, '?view=landing')).toBe('angaben')
    expect(activeChromeNavId(ROUTES.artikel, '?view=landing')).toBe('artikel')
  })

  it('returns null for legal routes regardless of search or appView', () => {
    expect(activeChromeNavId(ROUTES.impressum, '')).toBeNull()
    expect(activeChromeNavId(ROUTES.datenschutz, '?view=landing')).toBeNull()
    expect(activeChromeNavId(ROUTES.impressum, '', 'compare')).toBeNull()
  })

  it('ignores unsupported ?view= values (only "landing" is honoured)', () => {
    // Defensive: appViewFromUrl rejects compare/combine/unknown. With no
    // appView the home route falls back to Startseite.
    expect(activeChromeNavId(ROUTES.home, '?view=compare')).toBe('home')
    expect(activeChromeNavId(ROUTES.home, '?view=combine')).toBe('home')
    expect(activeChromeNavId(ROUTES.home, '?view=garbage')).toBe('home')
  })
})

describe('AppHeader', () => {
  it('drops top nav and shows brand + menu button on phone', () => {
    mockViewport('phone')
    render(<AppHeader route={R('/')} title="Hallo" navigate={() => {}} />)
    expect(homeLink()).toHaveTextContent('RentenWiki.de')
    expect(screen.getByRole('button', { name: /Menü öffnen/ })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: /Hauptnavigation/ })).not.toBeInTheDocument()
  })

  it('opens the site menu from the menu button', () => {
    mockViewport('phone')
    render(<AppHeader route={R('/')} title="Hallo" appView="combine" navigate={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /Menü öffnen/ }))
    expect(screen.getByRole('dialog', { name: 'Menü' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Startseite' })).not.toHaveAttribute('aria-current')
  })

  it('opens the landing page through ?view=landing when the brand is clicked', () => {
    mockViewport('desktop')
    const navigate = vi.fn()
    render(<AppHeader route={R('/impressum')} title="" navigate={navigate} />)
    fireEvent.click(homeLink())
    // Without the override a returning user (saved compare/combine state)
    // would land on their plan and never see the landing page again.
    expect(navigate).toHaveBeenCalledWith(R('/'), '?view=landing')
  })

  it('renders Vergleich as a real anchor with href=/vergleich on desktop', () => {
    // 2D: the Vergleich tab points at its own route. `/` is Mein Ergebnis.
    mockViewport('desktop')
    render(<AppHeader route={R('/')} title="" navigate={() => {}} />)
    const tab = screen.getByText('Vergleich')
    expect(tab.tagName).toBe('A')
    expect(tab.getAttribute('href')).toBe('/vergleich/')
  })

  it('SPA-navigates to ROUTES.vergleich when Vergleich is clicked on desktop', () => {
    mockViewport('desktop')
    const navigate = vi.fn()
    render(<AppHeader route={R('/impressum')} title="" navigate={navigate} />)
    fireEvent.click(screen.getByText('Vergleich'))
    expect(navigate).toHaveBeenCalledWith(R('/vergleich'))
  })

  it('SPA-navigates to ROUTES.home when Mein Ergebnis is clicked on desktop', () => {
    mockViewport('desktop')
    const navigate = vi.fn()
    render(<AppHeader route={R('/impressum')} title="" navigate={navigate} />)
    fireEvent.click(screen.getByText('Mein Ergebnis'))
    expect(navigate).toHaveBeenCalledWith(R('/'))
  })

  it('lights up Mein Ergebnis on bare / for both saved modes', () => {
    mockViewport('desktop')
    for (const appView of ['compare', 'combine'] as const) {
      cleanup()
      stubLocationSearch('')
      render(<AppHeader route={R('/')} title="" appView={appView} navigate={() => {}} />)
      const active = document.querySelector('.rw-app-header__nav-item--active')
      expect(active?.textContent).toBe('Mein Ergebnis')
    }
  })

  // ---------------------------------------------------------------------------
  // R2.1 / C1b — active-tab visual treatment + R1.1 `?view=landing` override.
  //
  // The R1.1 commit (PR #296) added the URL-search override so the Vergleich
  // tab routes to /?view=landing (the mode picker) regardless of saved mode.
  // PR 2.1 extends the chrome's active-state resolver to honour the override
  // so the tab the user just clicked is the one that lights up.
  // ---------------------------------------------------------------------------

  it('marks only the brand link as current when URL is /?view=landing', () => {
    mockViewport('desktop')
    stubLocationSearch('?view=landing')
    render(<AppHeader route={R('/')} title="" appView="combine" navigate={() => {}} />)
    expect(homeLink()).toHaveAttribute('aria-current', 'page')
    expect(document.querySelectorAll('[aria-current="page"]')).toHaveLength(1)
  })

  it('applies aria-current="page" to the active desktop top-nav tab', () => {
    mockViewport('desktop')
    render(<AppHeader route={R('/vergleich')} title="" navigate={() => {}} />)
    const current = document.querySelector('[aria-current="page"]')
    expect(current?.textContent).toBe('Vergleich')
  })
})

describe('TopicMenu', () => {
  beforeEach(() => mockViewport('desktop'))
  const topics = HUB_CLUSTERS.flatMap((cluster) => cluster.links)
  const button = () => screen.getByRole('button', { name: 'Alle Themen anzeigen' })

  it('is closed at first and lists every topic page once opened', () => {
    render(<TopicMenu route={R('/')} navigate={() => {}} />)
    expect(button()).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryAllByRole('link')).toHaveLength(0)
    fireEvent.click(button())
    expect(button()).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual(topics.map((topic) => topic.label))
  })

  it('marks the open topic, navigates and closes', () => {
    const navigate = vi.fn()
    render(<TopicMenu route={R('/bav-rechner')} navigate={navigate} />)
    fireEvent.click(button())
    expect(document.querySelectorAll('[aria-current="page"]')).toHaveLength(1)
    expect(document.querySelector('[aria-current="page"]')).toHaveAttribute('href', '/bav-rechner/')
    fireEvent.click(screen.getAllByRole('link')[0])
    expect(navigate).toHaveBeenCalledWith(R(topics[0].href))
    expect(screen.queryAllByRole('link')).toHaveLength(0)
  })

  it('closes on Escape and returns focus to its button', () => {
    render(<TopicMenu route={R('/')} navigate={() => {}} />)
    fireEvent.click(button())
    screen.getAllByRole('link')[0].focus()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryAllByRole('link')).toHaveLength(0)
    expect(document.activeElement).toBe(button())
  })

  it('closes on a press outside', () => {
    render(<TopicMenu route={R('/')} navigate={() => {}} />)
    fireEvent.click(button())
    fireEvent.pointerDown(document.body)
    expect(screen.queryAllByRole('link')).toHaveLength(0)
  })
})

describe('SectionNav', () => {
  const nav = () => screen.queryByRole('navigation', { name: 'Bereiche in Mein Ergebnis' })

  it('names every result page and marks the open one', () => {
    render(<SectionNav route={R('/kapital')} appView="combine" navigate={() => {}} />)
    const links = within(nav()!).getAllByRole('link')
    expect(links.map((link) => link.textContent)).toEqual(['Ergebnis', 'Angaben', 'Verträge', 'Verlauf'])
    expect(within(nav()!).getByRole('link', { name: 'Verlauf' })).toHaveAttribute('aria-current', 'page')
  })

  it('keeps Ergebnis marked on the saved alternatives', () => {
    render(<SectionNav route={R('/alternativen')} appView="combine" navigate={() => {}} />)
    expect(within(nav()!).getByRole('link', { name: 'Ergebnis' })).toHaveAttribute('aria-current', 'true')
  })

  it('keeps Verträge marked on a contract page without calling it that page', () => {
    render(<SectionNav route={R('/vertrag/etf:abcd')} appView="combine" navigate={() => {}} />)
    expect(within(nav()!).getByRole('link', { name: 'Verträge' })).toHaveAttribute('aria-current', 'true')
  })

  it.each([
    ['/eingaben', 'compare'],
    ['/eingaben', 'landing'],
    ['/vergleich', 'combine'],
    ['/artikel', 'combine'],
    ['/impressum', 'combine'],
  ] as const)('stays away on %s with appView=%s', (path, appView) => {
    render(<SectionNav route={R(path)} appView={appView} navigate={() => {}} />)
    expect(nav()).toBeNull()
  })

  it('renders nothing on the server, so prerendered markup hydrates cleanly', () => {
    expect(renderToString(<SectionNav route={R('/eingaben')} appView="combine" navigate={() => {}} />)).toBe('')
  })
})

describe('MobileNav', () => {
  beforeEach(() => mockViewport('phone'))

  it('renders exactly the three primary destinations', () => {
    render(<MobileNav route={R('/')} navigate={() => {}} />)
    const nav = screen.getByRole('navigation', { name: /Mobile Hauptnavigation/ })
    expect(within(nav).getAllByRole('link').map((link) => link.textContent)).toEqual(['Mein Ergebnis', 'Vergleich', 'Artikel'])
    expect(within(nav).getByRole('link', { name: 'Mein Ergebnis' })).toHaveAttribute('href', '/')
    expect(within(nav).getByRole('link', { name: 'Vergleich' })).toHaveAttribute('href', '/vergleich/')
    expect(within(nav).getByRole('link', { name: 'Artikel' })).toHaveAttribute('href', '/artikel/')
  })

  it.each([
    ['Mein Ergebnis', '/'],
    ['Vergleich', '/vergleich'],
    ['Artikel', '/artikel'],
  ])('navigates from %s to %s', (label, path) => {
    const navigate = vi.fn()
    render(<MobileNav route={R('/impressum')} navigate={navigate} />)
    fireEvent.click(screen.getByRole('link', { name: label }))
    expect(navigate).toHaveBeenCalledWith(R(path))
  })

  it.each(['/', '/eingaben', '/eingaben/produkte', '/methode', '/impressum'])(
    'leaves every tab inactive on secondary route %s', (path) => {
      render(<MobileNav route={R(path)} navigate={() => {}} />)
      expect(document.querySelector('[aria-current="page"]')).toBeNull()
    },
  )

  it('leaves every tab inactive when the landing override is present', () => {
    stubLocationSearch('?view=landing')
    render(<MobileNav route={R('/')} appView="combine" navigate={() => {}} />)
    expect(document.querySelector('[aria-current="page"]')).toBeNull()
  })

  it('lights up Mein Ergebnis on bare / for both saved modes', () => {
    for (const appView of ['compare', 'combine'] as const) {
      cleanup()
      render(<MobileNav route={R('/')} navigate={() => {}} appView={appView} />)
      expect(screen.getByRole('link', { name: 'Mein Ergebnis' })).toHaveAttribute('aria-current', 'page')
      expect(screen.getByRole('link', { name: 'Vergleich' })).not.toHaveAttribute('aria-current')
    }
  })

  it.each([
    ['/vergleich', 'Vergleich'],
    ['/vergleich/details', 'Vergleich'],
    ['/vertrag/etf:abcd', 'Mein Ergebnis'],
    ['/kapital', 'Mein Ergebnis'],
    ['/artikel', 'Artikel'],
    ['/bav-rechner', 'Artikel'],
  ])('marks the primary destination on %s', (path, label) => {
    render(<MobileNav route={R(path)} navigate={() => {}} />)
    expect(screen.getByRole('link', { name: label })).toHaveAttribute('aria-current', 'page')
    expect(document.querySelectorAll('[aria-current="page"]')).toHaveLength(1)
  })

  it('re-reads search synchronously when the parent changes landing to plan', () => {
    stubLocationSearch('?view=landing')
    const { rerender } = render(<MobileNav route={R('/')} appView="combine" navigate={() => {}} />)
    expect(document.querySelector('[aria-current="page"]')).toBeNull()
    stubLocationSearch('')
    rerender(<MobileNav route={R('/')} appView="combine" navigate={() => {}} />)
    expect(screen.getByRole('link', { name: 'Mein Ergebnis' })).toHaveAttribute('aria-current', 'page')
  })
})

describe('MobileSheet', () => {
  it('routes Startseite to the landing page even with a saved plan', () => {
    const navigate = vi.fn()
    const onClose = vi.fn()
    render(<MobileSheet open onClose={onClose} navigate={navigate} route={R('/')} appView="combine" />)
    expect(screen.getByRole('link', { name: 'Startseite' })).not.toHaveAttribute('aria-current')
    fireEvent.click(screen.getByRole('link', { name: 'Startseite' }))
    expect(navigate).toHaveBeenCalledWith(ROUTES.home, '?view=landing')
    expect(onClose).toHaveBeenCalledOnce()
  })

  it.each([
    ['/eingaben/produkte', 'Angaben'],
    ['/artikel', 'Artikel'],
  ])('highlights the parent menu item on %s', (path, label) => {
    render(<MobileSheet open onClose={() => {}} navigate={() => {}} route={R(path)} />)
    expect(screen.getByRole('link', { name: label })).toHaveAttribute('aria-current', 'page')
    expect(document.querySelectorAll('[aria-current="page"]')).toHaveLength(1)
  })

  it('highlights the topic itself, not the hub, on a topic page', () => {
    render(<MobileSheet open onClose={() => {}} navigate={() => {}} route={R('/bav-rechner')} />)
    const current = document.querySelectorAll('[aria-current="page"]')
    expect(current).toHaveLength(1)
    expect(current[0]).toHaveAttribute('href', '/bav-rechner/')
  })

  it('highlights Startseite when the landing override is present', () => {
    stubLocationSearch('?view=landing')
    render(<MobileSheet open onClose={() => {}} navigate={() => {}} route={R('/')} appView="combine" />)
    expect(screen.getByRole('link', { name: 'Startseite' })).toHaveAttribute('aria-current', 'page')
  })

  it('closes on Escape and removes its key listener when closed', () => {
    const onClose = vi.fn()
    const { rerender } = render(<MobileSheet open onClose={onClose} navigate={() => {}} />)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledOnce()
    rerender(<MobileSheet open={false} onClose={onClose} navigate={() => {}} />)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('closes from the close button and from the backdrop', () => {
    const onClose = vi.fn()
    render(<MobileSheet open onClose={onClose} navigate={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Menü schließen' }))
    expect(onClose).toHaveBeenCalledOnce()
    fireEvent.click(document.querySelector('.rw-mobile-sheet__backdrop')!)
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('renders nothing when closed', () => {
    const { container } = render(<MobileSheet open={false} onClose={() => {}} navigate={() => {}} />)
    expect(container.firstChild).toBeNull()
  })

  it('applies aria-current="page" to the active sheet item', () => {
    render(<MobileSheet open onClose={() => {}} navigate={() => {}} route={R('/datenschutz')} />)
    const current = document.querySelector('[aria-current="page"]')
    expect(current?.textContent).toBe('Datenschutz')
  })

  it('marks no item active when the current route has no sheet item', () => {
    render(<MobileSheet open onClose={() => {}} navigate={() => {}} route={R('/unbekannt')} />)
    expect(document.querySelector('.rw-mobile-sheet__item--active')).toBeNull()
  })
})

describe('RightRailAccordion', () => {
  it('narrows to ~240px aside on tablet', () => {
    mockViewport('tablet')
    const { container } = render(
      <RightRailAccordion label="Deine Angaben" desktopWidth={320}>
        <span>inner</span>
      </RightRailAccordion>,
    )
    const aside = container.querySelector('aside.rw-right-rail--tablet') as HTMLElement | null
    expect(aside).toBeInTheDocument()
    // Inline style should be capped at 240 even though desktopWidth=320.
    expect(aside?.style.width).toBe('240px')
  })

  it('collapses to a strip on phone and opens a drawer on tap', () => {
    mockViewport('phone')
    render(
      <RightRailAccordion label="Deine Angaben" count={12}>
        <span>inner</span>
      </RightRailAccordion>,
    )
    // No aside on phone.
    expect(document.querySelector('aside.rw-right-rail--desktop')).not.toBeInTheDocument()
    // Strip is rendered as a button with the label + count.
    const strip = document.querySelector('.rw-right-rail__strip') as HTMLElement | null
    expect(strip).toBeInTheDocument()
    expect(strip?.textContent).toContain('Deine Angaben')
    expect(strip?.textContent).toContain('(12 Werte)')
    // Drawer not open yet.
    expect(document.querySelector('.rw-right-rail__drawer')).not.toBeInTheDocument()
    // Tap to open.
    fireEvent.click(strip!)
    expect(document.querySelector('.rw-right-rail__drawer')).toBeInTheDocument()
    expect(screen.getByText('inner')).toBeInTheDocument()
  })

  it('renders the drawer as a labelled region (not a fake non-modal dialog)', () => {
    mockViewport('phone')
    render(
      <RightRailAccordion label="Deine Angaben">
        <span>inner</span>
      </RightRailAccordion>,
    )
    fireEvent.click(document.querySelector('.rw-right-rail__strip')!)
    const drawer = document.querySelector('.rw-right-rail__drawer') as HTMLElement | null
    expect(drawer).toBeInTheDocument()
    expect(drawer?.getAttribute('role')).toBe('region')
    expect(drawer?.getAttribute('aria-label')).toBe('Deine Angaben')
    expect(drawer?.getAttribute('aria-modal')).toBeNull()
  })

  it('focuses the close button when the drawer opens and Esc dismisses it', () => {
    mockViewport('phone')
    render(
      <RightRailAccordion label="Deine Angaben">
        <span>inner</span>
      </RightRailAccordion>,
    )
    const strip = document.querySelector('.rw-right-rail__strip') as HTMLElement | null
    fireEvent.click(strip!)
    const closeBtn = document.querySelector('.rw-right-rail__drawer-close') as HTMLElement | null
    expect(closeBtn).toBeInTheDocument()
    expect(document.activeElement).toBe(closeBtn)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(document.querySelector('.rw-right-rail__drawer')).not.toBeInTheDocument()
    // After dismissal, keyboard focus should land back on the strip trigger
    // that opened the drawer (continuous focus path — CodeRabbit nit).
    expect(document.activeElement).toBe(strip)
  })
})

describe('AppShell composition', () => {
  it('renders disclaimer, status bar, header, body on desktop', () => {
    mockViewport('desktop')
    render(
      <AppShell route={R('/')} navigate={() => {}} title="Demo">
        <div data-testid="body">page body</div>
      </AppShell>,
    )
    // Disclaimer first child of shell (P0 invariant for live-shell parity with PrintReport).
    const shell = document.querySelector('.rw-app-shell')
    expect(shell?.firstElementChild?.classList.contains('disclaimer-wrap')).toBe(true)
    expect(document.querySelector('.rw-status-bar')).toBeInTheDocument()
    expect(document.querySelector('.rw-app-header')).toBeInTheDocument()
    expect(screen.getByTestId('body')).toBeInTheDocument()
    // Mobile nav NOT mounted on desktop.
    expect(document.querySelector('.rw-mobile-nav')).not.toBeInTheDocument()
  })

  // P0: legal links and the not-advice line on every route, exactly once.
  it.each(['/', '/vergleich', '/eingaben', '/artikel', '/bav-rechner', '/methode', '/impressum', '/unbekannt'])(
    'renders the site footer once on %s',
    (path) => {
      render(
        <AppShell route={R(path)} navigate={() => {}}>
          <div>body</div>
        </AppShell>,
      )
      const footers = document.querySelectorAll('footer.app-footer')
      expect(footers).toHaveLength(1)
      expect(footers[0].textContent).toContain('Keine Anlage-, Steuer- oder Rechtsberatung')
      expect(footers[0].querySelector('a[href="/impressum/"]')).toBeInTheDocument()
      expect(footers[0].querySelector('a[href="/datenschutz/"]')).toBeInTheDocument()
    },
  )

  it('mounts MobileNav on phone', () => {
    mockViewport('phone')
    render(
      <AppShell route={R('/')} navigate={() => {}} title="Demo">
        <div>body</div>
      </AppShell>,
    )
    expect(document.querySelector('.rw-mobile-nav')).toBeInTheDocument()
    expect(document.querySelector('.rw-app-shell--phone')).toBeInTheDocument()
  })

  it('lights up Mein Ergebnis tab end-to-end when appView=combine flows through AppShell', () => {
    mockViewport('desktop')
    stubLocationSearch('')
    render(
      <AppShell route={R('/')} navigate={() => {}} title="Demo" appView="combine">
        <div>body</div>
      </AppShell>,
    )
    const active = document.querySelector('.rw-app-header__nav-item--active')
    expect(active?.textContent).toBe('Mein Ergebnis')
  })
})

describe('phone tab bar and form fields', () => {
  it('hides the tab bar on the contract forms and reserves room for it elsewhere', () => {
    mockViewport('phone')
    for (const [path, shown] of [
      ['/', true], ['/eingaben/', true], ['/kapital', true],
      ['/vorsorge/neu', false], ['/vertrag/etf-1/bearbeiten', false],
    ] as const) {
      const { container, unmount } = render(<AppShell route={R(path)} navigate={vi.fn()}><p>Inhalt</p></AppShell>)
      expect(container.querySelector('.rw-mobile-nav') !== null, path).toBe(shown)
      expect(container.querySelector('.rw-app-shell--tab-bar') !== null, path).toBe(shown)
      unmount()
    }
  })

  it('scrolls a focused field out from under the tab bar, and leaves a visible one alone', () => {
    mockViewport('phone')
    render(<AppShell route={R('/eingaben/')} navigate={vi.fn()}><input aria-label="Aktueller Wert" /></AppShell>)
    const field = screen.getByLabelText('Aktueller Wert')
    const scrollIntoView = vi.fn()
    field.scrollIntoView = scrollIntoView
    const at = (top: number) => { field.getBoundingClientRect = () => ({ top, bottom: top + 44 }) as DOMRect }
    at(300)
    field.focus()
    expect(scrollIntoView).not.toHaveBeenCalled()
    field.blur()
    at(window.innerHeight - 60)
    field.focus()
    expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: 'center' })
  })
})
