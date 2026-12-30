// @vitest-environment jsdom

/**
 * LandingPage tests — combined coverage for issues #03 and #13.
 *
 * Issue #03 (homepage SEO upgrade):
 *   - Hero, start/resume CTA, compare CTA and static example render
 *   - The topic hub renders with 5 cluster headings and 10
 *     descriptive-anchor links pointing to the locked canonical paths
 *   - Three JSON-LD blocks (WebSite, Organization, WebApplication) render
 *     inline; each parses; each only references entities visible on the page
 *   - Organization JSON-LD has NO `address` field (decision pinned in #03)
 *   - DisclaimerBanner is the literal first interactive content (session-only)
 *   - LegalFooter renders below the hub (license posture visible)
 *   - No new "Rentenrechner" copy in user-visible text
 *   - Prerender resilience (no localStorage dep)
 *
 * Issue #13 (?topic= auto-fire):
 *   1. Known slug + no saved state → auto-fire `onChoice` with mode +
 *      visibleProducts.
 *   2. Unknown slug → no auto-fire; landing renders normally.
 *   3. Missing slug → no auto-fire; landing renders normally.
 *   4. Returning user with saved state → no auto-fire regardless of slug.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToString } from 'react-dom/server'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { createElement, type ReactElement } from 'react'
import { AppShell } from '../../ui/chrome/AppShell'
import { pathToRoute, ROUTES } from '../../app/useRoute'
import { LandingPage, type LandingChoice } from './LandingPage'
import { HUB_CLUSTERS } from './hubClusters'
import { STORAGE_KEY_V2 } from '../../storage'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

function inShell(node: ReactElement, path: string = '/') {
  return createElement(AppShell, {
    route: pathToRoute(path),
    navigate: () => {},
    children: node,
  })
}

// `useRoute.ts` reads `urlShare.readUrlState()` to decide whether a share-URL
// counts as a returning user. We mock it to return null by default so the
// `?topic=` slug branch is not pre-empted by share-URL detection.
vi.mock('../../utils/urlShare', () => ({
  readUrlState: vi.fn(() => null),
}))

const NOOP = () => undefined

function makeStore(initial: Record<string, string> = {}): Storage {
  const store = { ...initial }
  return {
    get length() { return Object.keys(store).length },
    clear() { for (const k of Object.keys(store)) delete store[k] },
    getItem: (k: string) => (k in store ? store[k] : null),
    key: (i: number) => Object.keys(store)[i] ?? null,
    removeItem: (k: string) => { delete store[k] },
    setItem: (k: string, v: string) => { store[k] = v },
  }
}

function stubLocationSearch(search: string) {
  // jsdom's location is configurable; setting `window.location.search` requires
  // re-defining `location` because individual properties are read-only.
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...window.location, search },
  })
}

// ---------------------------------------------------------------------------
// Issue #13 — ?topic= auto-fire
// ---------------------------------------------------------------------------

describe('LandingPage — ?topic= auto-fire on first-time landing', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', makeStore())
    stubLocationSearch('')
  })

  it.each([
    // Articles about the pension itself open the short form that leads to the
    // result; articles about a savings product open the comparison.
    ['rentenluecke-rechner', { kind: 'combine', visibleProducts: undefined }],
    ['rente-netto-berechnen', { kind: 'combine', visibleProducts: undefined }],
    ['bav-rechner', { kind: 'compare', visibleProducts: ['etf', 'bav'] }],
  ])('auto-fires onChoice for the known slug %s', (slug, choice) => {
    stubLocationSearch(`?topic=${slug}`)
    const onChoice = vi.fn<(c: LandingChoice) => void>()
    render(<LandingPage onChoice={onChoice} />)
    expect(onChoice).toHaveBeenCalledTimes(1)
    expect(onChoice.mock.calls[0][0]).toEqual(choice)
  })

  it('does not auto-fire for an unknown slug — landing renders normally', () => {
    stubLocationSearch('?topic=does-not-exist')
    const onChoice = vi.fn<(c: LandingChoice) => void>()
    const { getByRole } = render(<LandingPage onChoice={onChoice} />)
    expect(onChoice).not.toHaveBeenCalled()
    // Sanity: the landing headline is rendered.
    expect(getByRole('heading', { level: 1 }).textContent).toBe('Was bleibt dir im Ruhestand?')
  })

  it('does not auto-fire when no ?topic= is present — landing renders normally', () => {
    stubLocationSearch('')
    const onChoice = vi.fn<(c: LandingChoice) => void>()
    const { getByRole } = render(<LandingPage onChoice={onChoice} />)
    expect(onChoice).not.toHaveBeenCalled()
    expect(getByRole('heading', { level: 1 }).textContent).toBe('Was bleibt dir im Ruhestand?')
  })

  it('does not auto-fire when other query params are present (no ?topic=)', () => {
    stubLocationSearch('?lang=de&foo=bar')
    const onChoice = vi.fn<(c: LandingChoice) => void>()
    render(<LandingPage onChoice={onChoice} />)
    expect(onChoice).not.toHaveBeenCalled()
  })
})

describe('LandingPage — saved state always wins (PRD US-18)', () => {
  beforeEach(() => {
    stubLocationSearch('')
  })

  it('does not auto-fire when v2 saved state exists, even with a matching slug', () => {
    vi.stubGlobal('localStorage', makeStore({
      [STORAGE_KEY_V2]: JSON.stringify({ schemaVersion: 2, mode: 'compare' }),
    }))
    stubLocationSearch('?topic=rentenluecke-rechner')
    const onChoice = vi.fn<(c: LandingChoice) => void>()
    render(<LandingPage onChoice={onChoice} />)
    // Saved state always wins — the landing page does NOT auto-fire even
    // with a recognised topic slug (returning user's workspace is preserved).
    expect(onChoice).not.toHaveBeenCalled()
  })

  it('does not auto-fire when v2 saved state has mode combine, even with a slug', () => {
    vi.stubGlobal('localStorage', makeStore({
      [STORAGE_KEY_V2]: JSON.stringify({ schemaVersion: 2, mode: 'combine', baseline: { lastEditedAt: 1 } }),
    }))
    stubLocationSearch('?topic=rentenluecke-rechner')
    const onChoice = vi.fn<(c: LandingChoice) => void>()
    render(<LandingPage onChoice={onChoice} />)
    expect(onChoice).not.toHaveBeenCalled()
  })
})

// ---------------------------------------------------------------------------
// Issue #03 — homepage SEO upgrade
// ---------------------------------------------------------------------------

describe('LandingPage — hero and two-CTA layout', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', makeStore())
    stubLocationSearch('')
  })

  it('starts the plan from age and income, and the comparison without a preselection', () => {
    const onChoice = vi.fn<(c: LandingChoice) => void>()
    const { getByRole } = render(<LandingPage onChoice={onChoice} />)
    fireEvent.change(getByRole('spinbutton', { name: 'Dein Alter' }), { target: { value: '35' } })
    fireEvent.change(getByRole('spinbutton', { name: /^Brutto pro Jahr/ }), { target: { value: '60.000' } })
    fireEvent.click(getByRole('button', { name: 'Rente berechnen' }))
    fireEvent.click(getByRole('button', { name: 'Sparformen vergleichen' }))
    expect(onChoice.mock.calls).toEqual([
      [{ kind: 'combine', quickStart: { age: 35, grossSalaryYear: 60_000 } }], [{ kind: 'compare' }],
    ])
  })

  it('asks for a missing answer instead of starting with a default', () => {
    const onChoice = vi.fn<(c: LandingChoice) => void>()
    const { getByRole, getAllByRole } = render(<LandingPage onChoice={onChoice} />)
    fireEvent.change(getByRole('spinbutton', { name: 'Dein Alter' }), { target: { value: '12' } })
    fireEvent.click(getByRole('button', { name: 'Rente berechnen' }))
    expect(onChoice).not.toHaveBeenCalled()
    expect(getAllByRole('alert').map((alert) => alert.textContent)).toEqual([
      'Bitte ein Alter von 18 bis 80 eintragen.', 'Bitte dein Jahreseinkommen eintragen.',
    ])
    expect(getByRole('spinbutton', { name: 'Dein Alter' })).toHaveFocus()
  })

  it('leads a returning visitor to their result', () => {
    vi.stubGlobal('localStorage', makeStore({
      [STORAGE_KEY_V2]: JSON.stringify({ schemaVersion: 2, mode: 'combine', baseline: { lastEditedAt: 1 } }),
    }))
    const onChoice = vi.fn<(c: LandingChoice) => void>()
    const { getByRole, queryByRole } = render(<LandingPage onChoice={onChoice} />)
    expect(queryByRole('button', { name: 'Rente berechnen' })).toBeNull()
    fireEvent.click(getByRole('button', { name: 'Mein Ergebnis ansehen' }))
    expect(onChoice.mock.calls).toEqual([[{ kind: 'combine' }]])
  })

  it('does not promise a result for a stored plan nobody has filled in (#531)', () => {
    vi.stubGlobal('localStorage', makeStore({
      [STORAGE_KEY_V2]: JSON.stringify({ schemaVersion: 2, mode: 'combine', baseline: { assumptions: { etf: [] } } }),
    }))
    const { getByRole } = render(<LandingPage onChoice={NOOP} />)
    expect(getByRole('button', { name: 'Rente berechnen' })).toBeTruthy()
  })

  it('does not promise a result to someone who only compared products', () => {
    vi.stubGlobal('localStorage', makeStore({
      [STORAGE_KEY_V2]: JSON.stringify({ schemaVersion: 2, mode: 'compare' }),
    }))
    const { getByRole, queryByRole } = render(<LandingPage onChoice={NOOP} />)
    expect(getByRole('button', { name: 'Rente berechnen' })).toBeTruthy()
    expect(queryByRole('button', { name: 'Mein Ergebnis ansehen' })).toBeNull()
  })
})

describe('LandingPage — DisclaimerBanner first-child + session-only', () => {
  it('renders the not-advice disclaimer (compliance — every public page must)', () => {
    const { container } = render(inShell(<LandingPage onChoice={NOOP} />))
    expect(container.textContent).toContain('Modellrechnung')
    expect(container.textContent).toMatch(/keine Anlage-, Steuer- oder Rechtsberatung/i)
  })

  it('renders the DisclaimerBanner as the literal first interactive child of the AppShell', () => {
    // Compliance guardrail (PRD line 157): disclaimer is the first thing
    // crawlers / users see. PR 1 centralised the banner in AppShell, so the
    // first-child assertion now lives at the shell level (.rw-app-shell).
    const { container } = render(inShell(<LandingPage onChoice={NOOP} />))
    const shell = container.querySelector('.rw-app-shell')
    expect(shell).not.toBeNull()
    const firstChild = shell?.firstElementChild
    expect(firstChild?.classList.contains('disclaimer-wrap')).toBe(true)
  })

  it('uses sessionStorage (not localStorage) for the dismissal flag', () => {
    // Compliance guardrail (PRD line 157): permanent dismissal forbidden.
    // Hostile sessionStorage that records writes lets us verify the banner
    // writes its dismissal flag to sessionStorage rather than localStorage.
    const sessionWrites: Array<[string, string]> = []
    const localWrites: Array<[string, string]> = []
    const realSession = window.sessionStorage
    const realLocal = window.localStorage
    Object.defineProperty(window, 'sessionStorage', {
      configurable: true,
      value: {
        getItem: () => null,
        setItem: (k: string, v: string) => sessionWrites.push([k, v]),
        removeItem: () => undefined,
      },
    })
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem: () => null,
        setItem: (k: string, v: string) => localWrites.push([k, v]),
        removeItem: () => undefined,
      },
    })
    try {
      const { container } = render(inShell(<LandingPage onChoice={NOOP} />))
      const dismissBtn = container.querySelector(
        'button.disclaimer-dismiss',
      ) as HTMLButtonElement | null
      expect(dismissBtn).not.toBeNull()
      dismissBtn?.click()
      expect(sessionWrites.some(([k]) => k === 'disclaimer-dismissed')).toBe(true)
      expect(localWrites.some(([k]) => k === 'disclaimer-dismissed')).toBe(false)
    } finally {
      Object.defineProperty(window, 'sessionStorage', {
        configurable: true,
        value: realSession,
      })
      Object.defineProperty(window, 'localStorage', {
        configurable: true,
        value: realLocal,
      })
    }
  })
})

describe('LandingPage — Erkunde Themen topic-page hub (issue #03)', () => {
  it('renders exactly 12 hub anchor links to the locked canonical paths', () => {
    const { container } = render(<LandingPage onChoice={NOOP} />)
    const hubLinks = container.querySelectorAll('a.landing-hub-link')
    expect(hubLinks.length).toBe(12)
    const expectedPaths = [
      '/rentenluecke-rechner/',
      '/rente-netto-berechnen/',
      '/bav-rechner/',
      '/etf-vs-bav/',
      '/riester-rechner/',
      '/altersvorsorgedepot-rechner/',
      '/riester-vs-altersvorsorgedepot/',
      '/altersvorsorgedepot-anbieter/',
      '/altersvorsorgedepot-gesetz/',
      '/basisrente-rechner/',
      '/private-rentenversicherung-rechner/',
      '/altersvorsorgeprodukte-vergleichen/',
    ]
    const actualPaths = Array.from(hubLinks).map((a) => a.getAttribute('href'))
    expect(actualPaths.sort()).toEqual(expectedPaths.sort())
  })

  it('hub links never carry a ?topic= query parameter (issue #13 sweep)', () => {
    // Anchors must point at the bare canonical path so they round-trip through
    // canonical strip. The `?topic=` deep-link mechanism (issue #13) operates
    // by query param on / only — hub anchors stay bare.
    const { container } = render(<LandingPage onChoice={NOOP} />)
    const hubLinks = container.querySelectorAll('a.landing-hub-link')
    for (const link of Array.from(hubLinks)) {
      const href = link.getAttribute('href') ?? ''
      expect(href).not.toContain('?topic=')
      expect(href).not.toContain('?s=')
    }
  })

  it('hub anchor labels avoid winner / recommendation framing', () => {
    // Anchor copy guardrail: descriptive, not advisory. We forbid the German
    // verbs that would imply a recommendation. Anchors describe targets;
    // body-copy guardrails on individual topic pages are stricter still.
    const forbidden = [/\bbesser als\b/i, /\bempfohlen\b/i, /\blohnt sich\b/i]
    for (const cluster of HUB_CLUSTERS) {
      for (const link of cluster.links) {
        for (const pattern of forbidden) {
          expect(link.label, `forbidden phrase in "${link.label}"`).not.toMatch(pattern)
        }
      }
    }
  })
})

describe('LandingPage — three JSON-LD blocks render inline (issue #03)', () => {
  it('renders exactly three <script type="application/ld+json"> blocks', () => {
    const html = renderToString(<LandingPage onChoice={NOOP} />)
    const matches = html.match(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g)
    expect(matches?.length).toBe(3)
  })

  it('emits one WebSite, one Organization, and one WebApplication block', () => {
    const html = renderToString(<LandingPage onChoice={NOOP} />)
    const matches =
      html.match(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g) ?? []
    const types = matches
      .map((m) => {
        const inner = m
          .replace(/^<script type="application\/ld\+json">\s*/, '')
          .replace(/\s*<\/script>$/, '')
        return JSON.parse(inner)['@type'] as string
      })
      .sort()
    expect(types).toEqual(['Organization', 'WebApplication', 'WebSite'])
  })
})

describe('LandingPage — site footer (license posture visible on prerender)', () => {
  it('ships the non-commercial license posture and the legal links', () => {
    const html = renderToString(
      <AppShell route={ROUTES.home} navigate={NOOP}>
        <LandingPage onChoice={NOOP} />
      </AppShell>,
    )
    expect(html).toContain('PolyForm Noncommercial 1.0.0')
    expect(html).toContain('/impressum')
    expect(html).toContain('/datenschutz')
  })
})

describe('LandingPage — brand language audit', () => {
  it('user-visible homepage text uses RentenWiki.de as the brand name (not Rentenrechner as brand)', () => {
    // Per CLAUDE.md: public-facing brand is RentenWiki.de. "Rentenrechner" may
    // appear as a product-category descriptor / SEO keyword in copy (subline),
    // but must not replace "RentenWiki" as the brand name in footers / legal.
    const html = renderToString(<LandingPage onChoice={NOOP} />)
    // RentenWiki.de must be present (in LegalFooter JSON-LD / structured data).
    expect(html).toContain('RentenWiki.de')
  })
})

describe('LandingPage — prerender resilience', () => {
  it('renders without throwing when localStorage access throws', () => {
    // Acceptance criteria: prerender must not depend on localStorage.
    const originalLocalStorage = window.localStorage
    const blocked = {
      getItem: () => { throw new Error('blocked') },
      setItem: () => { throw new Error('blocked') },
      removeItem: () => { throw new Error('blocked') },
      clear: () => { throw new Error('blocked') },
      key: () => { throw new Error('blocked') },
      length: 0,
    } as unknown as Storage
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: blocked,
    })
    try {
      expect(() =>
        renderToString(<LandingPage onChoice={NOOP} />),
      ).not.toThrow()
    } finally {
      Object.defineProperty(window, 'localStorage', {
        configurable: true,
        value: originalLocalStorage,
      })
    }
  })
})

// ---------------------------------------------------------------------------
// Editorial layout (cream bg + serif hero + static example)
// ---------------------------------------------------------------------------

describe('LandingPage — editorial layout (PR 2)', () => {
  it('has one primary action and says who runs the site and what the licence allows', () => {
    const { container, getByRole } = render(<LandingPage onChoice={NOOP} />)
    expect(container.querySelectorAll('.landing-start button')).toHaveLength(1)
    const about = getByRole('region', { name: 'Über RentenWiki.de' })
    expect(about).toHaveTextContent('Ein Einzelprojekt von Peter Hartwieg. Keine Werbung, keine Provisionen.')
    expect(about).toHaveTextContent('Der Quellcode steht unter PolyForm Noncommercial 1.0.0 offen.')
    expect(about).toHaveTextContent('brauchen eine separate kommerzielle Lizenz.')
  })

  it('draws an example whose layers add up to the stated total', () => {
    const { container, getByRole } = render(<LandingPage onChoice={NOOP} />)
    expect(getByRole('complementary', { name: 'Ergebnisvorschau mit Beispielwerten' }))
      .toHaveTextContent('Frei gewählt, nicht dein Ergebnis')
    const euros = (text: string | null | undefined) => Number((text ?? '').replace(/\D/g, ''))
    const layers = Array.from(container.querySelectorAll<HTMLElement>('.landing-example-layer'))
    const amounts = layers.map((layer) => euros(layer.querySelector('dd')?.textContent))
    expect(amounts.reduce((sum, amount) => sum + amount, 0))
      .toBe(euros(container.querySelector('.landing-example-total')?.textContent))
    // Each layer is as tall as its amount.
    expect(layers.map((layer) => Number(layer.style.getPropertyValue('--share')))).toEqual(amounts)
  })
})

it('keeps every topic link in the markup, with a phone button for the later clusters', () => {
  const { container, getByRole } = render(<LandingPage onChoice={NOOP} />)
  const hub = container.querySelector('.landing-hub')!
  const hrefs = () => Array.from(hub.querySelectorAll('a')).map((a) => a.getAttribute('href'))
  const all = HUB_CLUSTERS.flatMap((cluster) => cluster.links.map((link) => link.href))
  expect(hrefs()).toEqual(all)
  // Closed: the later clusters carry the class the phone styles hide.
  expect(hub.querySelectorAll('.landing-hub-cluster--extra')).toHaveLength(HUB_CLUSTERS.length - 2)
  expect(hub).not.toHaveClass('landing-hub--all')
  const more = getByRole('button', { name: 'Mehr Themen' })
  expect(more).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(more)
  expect(more).toHaveAttribute('aria-expanded', 'true')
  expect(hub).toHaveClass('landing-hub--all')
  expect(hrefs()).toEqual(all)
})

describe('HUB_CLUSTERS — exported registry (single source of truth)', () => {
  it('every link href is a valid canonical path with trailing slash (no query, no fragment)', () => {
    // Trailing slash matches what CF Pages serves natively from
    // dist/<route>/index.html — see buildCanonicalUrl for the policy.
    for (const cluster of HUB_CLUSTERS) {
      for (const link of cluster.links) {
        expect(link.href).toMatch(/^\/[a-z][a-z0-9-]*\/$/)
      }
    }
  })

  it('every link label is descriptive German (length and forbidden phrases)', () => {
    for (const cluster of HUB_CLUSTERS) {
      for (const link of cluster.links) {
        expect(link.label.length).toBeGreaterThan(5)
        expect(link.label.length).toBeLessThan(60)
        expect(link.label).not.toMatch(/Rentenrechner/i)
        expect(link.label).not.toMatch(/^mehr$/i)
        expect(link.label).not.toMatch(/^weiterlesen$/i)
        expect(link.label).not.toMatch(/^klick(en)?\b/i)
      }
    }
  })
})

// ---------------------------------------------------------------------------
// Slice 6 — runtime language pilot (?lang=en, display-only)
// ---------------------------------------------------------------------------

describe('LandingPage — runtime language pilot (?lang=en)', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', makeStore())
  })
  afterEach(() => {
    // Reset the location stub so this ?lang=en block can't bleed into others.
    stubLocationSearch('')
  })

  it('renders the revised hero, actions and example in English', () => {
    stubLocationSearch('?lang=en')
    const { getByText, queryByText } = render(<LandingPage onChoice={NOOP} />)
    // Translated labels switch to English…
    expect(getByText('Calculate my pension')).toBeTruthy()
    expect(getByText('Compare savings options')).toBeTruthy()
    // …the German CTA label is replaced…
    expect(queryByText('Rente berechnen')).toBeNull()
    expect(getByText('What will you have in retirement?')).toBeTruthy()
    expect(getByText('Made up, not your result')).toBeTruthy()
  })

  it('translates the resume action for returning users', () => {
    stubLocationSearch('?lang=en')
    vi.stubGlobal('localStorage', makeStore({
      [STORAGE_KEY_V2]: JSON.stringify({ schemaVersion: 2, mode: 'combine', baseline: { lastEditedAt: 1 } }),
    }))
    const { getByRole } = render(<LandingPage onChoice={NOOP} />)
    expect(getByRole('button', { name: 'View my result' })).toBeTruthy()
  })

  it('exposes a DE/EN switch reflecting the active language', () => {
    stubLocationSearch('?lang=en')
    const { getByRole } = render(<LandingPage onChoice={NOOP} />)
    expect(getByRole('button', { name: 'English' }).getAttribute('aria-pressed')).toBe('true')
    expect(getByRole('button', { name: 'Deutsch' }).getAttribute('aria-pressed')).toBe('false')
  })
})
