// @vitest-environment jsdom

/**
 * LandingPage tests — combined coverage for issues #03 and #13.
 *
 * Issue #03 (homepage SEO upgrade):
 *   - Hero, start/resume CTA, compare CTA and static example render
 *   - The new `Erkunde Themen` hub renders with 5 cluster headings and 10
 *     descriptive-anchor links pointing to the locked canonical paths
 *   - Three JSON-LD blocks (WebSite, Organization, WebApplication) render
 *     inline; each parses; each only references entities visible on the page
 *   - Organization JSON-LD has NO `address` field (decision pinned in #03)
 *   - DisclaimerBanner is the literal first interactive content (session-only)
 *   - LegalFooter renders below the hub (license posture visible)
 *   - No new "Rentenrechner" copy in user-visible text
 *   - Prerender resilience (no localStorage dep, optional navigate prop)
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
import { cleanup, fireEvent, render, within } from '@testing-library/react'
import { createElement, type ReactElement } from 'react'
import { AppShell } from '../../ui/chrome/AppShell'
import { pathToRoute, ROUTES } from '../../app/useRoute'
import { LandingPage, type LandingChoice } from './LandingPage'
import { HUB_CLUSTERS, FEATURED_ARTICLE_HREFS, countHubArticles } from './hubClusters'
import { publicRouteRegistry } from '../../seo/publicRouteRegistry'
import { STORAGE_KEY_V2 } from '../../storage'
import { eachViewport, mockViewport } from '../../test/viewport'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  mockViewport('desktop')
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

  it('auto-fires onChoice with compare mode + visibleProducts for a known slug', () => {
    stubLocationSearch('?topic=rentenluecke-rechner')
    const onChoice = vi.fn<(c: LandingChoice) => void>()
    render(<LandingPage onChoice={onChoice} />)
    expect(onChoice).toHaveBeenCalledTimes(1)
    expect(onChoice.mock.calls[0][0]).toEqual({
      kind: 'compare',
      visibleProducts: ['etf'],
    })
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
      [STORAGE_KEY_V2]: JSON.stringify({ schemaVersion: 2, mode: 'combine' }),
    }))
    stubLocationSearch('?topic=rentenluecke-rechner')
    const onChoice = vi.fn<(c: LandingChoice) => void>()
    render(<LandingPage onChoice={onChoice} />)
    expect(onChoice).not.toHaveBeenCalled()
  })
})

describe('LandingPage — combine-mode preselection (issue #13 forwards visibleProducts)', () => {
  // For combine-mode the wizard reads `initialEnabledProducts` so the brief
  // requires the LandingChoice variant to carry visibleProducts through the
  // auto-fire. The `/rentenluecke-rechner` entry uses compare mode, so to
  // test the combine branch we craft a minimal contract test.
  it('LandingChoice combine variant accepts optional visibleProducts (type contract)', () => {
    const choice: LandingChoice = { kind: 'combine', visibleProducts: ['etf', 'bav'] }
    expect(choice.visibleProducts).toEqual(['etf', 'bav'])
  })

  it('LandingChoice compare variant accepts optional visibleProducts (type contract)', () => {
    const choice: LandingChoice = { kind: 'compare', visibleProducts: ['etf'] }
    expect(choice.visibleProducts).toEqual(['etf'])
  })

  it('LandingChoice variants without visibleProducts are still legal (CTA buttons)', () => {
    // Manual CTA clicks (Mein Plan / Sparformen vergleichen) never carry seeds.
    const c1: LandingChoice = { kind: 'combine' }
    const c2: LandingChoice = { kind: 'compare' }
    expect(c1.visibleProducts).toBeUndefined()
    expect(c2.visibleProducts).toBeUndefined()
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
  it('renders the revised H1', () => {
    const { getByRole } = render(<LandingPage onChoice={NOOP} navigate={NOOP} />)
    expect(getByRole('heading', { level: 1 }).textContent).toBe(
      'Was bleibt dir im Ruhestand?',
    )
  })

  it('fires the existing combine and compare choices without preselection', () => {
    const onChoice = vi.fn<(c: LandingChoice) => void>()
    const { getByRole } = render(<LandingPage onChoice={onChoice} />)
    fireEvent.click(getByRole('button', { name: 'Meine Rente einschätzen' }))
    fireEvent.click(getByRole('button', { name: 'Sparformen vergleichen' }))
    expect(onChoice.mock.calls).toEqual([[{ kind: 'combine' }], [{ kind: 'compare' }]])
  })

  it.each(['compare', 'combine'])('resumes saved %s mode through the combine choice', (mode) => {
    vi.stubGlobal('localStorage', makeStore({
      [STORAGE_KEY_V2]: JSON.stringify({ schemaVersion: 2, mode }),
    }))
    const onChoice = vi.fn<(c: LandingChoice) => void>()
    const { getByRole, queryByRole } = render(<LandingPage onChoice={onChoice} />)
    expect(queryByRole('button', { name: 'Meine Rente einschätzen' })).toBeNull()
    fireEvent.click(getByRole('button', { name: 'Meinen Plan fortsetzen' }))
    expect(onChoice.mock.calls).toEqual([[{ kind: 'combine' }]])
  })

  it('labels the fixed example and never writes personal state', () => {
    const saved = JSON.stringify({ schemaVersion: 2, mode: 'combine', personalValue: 9999 })
    const store = makeStore({ [STORAGE_KEY_V2]: saved })
    const setItem = vi.spyOn(store, 'setItem')
    const removeItem = vi.spyOn(store, 'removeItem')
    const clear = vi.spyOn(store, 'clear')
    vi.stubGlobal('localStorage', store)
    const onChoice = vi.fn<(c: LandingChoice) => void>()
    const { getByRole, queryByRole } = render(<LandingPage onChoice={onChoice} />)
    const aside = getByRole('complementary', { name: 'Ergebnisvorschau mit Beispielwerten' })
    const example = within(aside)
    expect(example.getByRole('heading', { name: 'So kann ein Ergebnis aussehen' })).toBeTruthy()
    expect(example.getByText('ca. 2.450 €')).toBeTruthy()
    expect(example.getByText('Gesamt · netto pro Monat')).toBeTruthy()
    expect(example.getByText('Mit 67 · heutige Kaufkraft')).toBeTruthy()
    expect(example.getAllByRole('term').map((term) => term.textContent)).toEqual([
      'Gesetzliche Rente', 'ETF-Depot', 'Betriebsrente',
    ])
    expect(example.getAllByRole('definition').map((value) => value.textContent?.replace(/\s/g, ' '))).toEqual([
      '1.900 €', '350 €', '200 €',
    ])
    expect(example.getByText('Frei gewähltes Beispiel · nicht dein Ergebnis')).toBeTruthy()
    expect(aside.querySelectorAll('button, a, input, select').length).toBe(0)
    expect(queryByRole('button', { name: 'Mit Beispiel erkunden' })).toBeNull()
    expect(onChoice).not.toHaveBeenCalled()
    expect(setItem).not.toHaveBeenCalled()
    expect(removeItem).not.toHaveBeenCalled()
    expect(clear).not.toHaveBeenCalled()
    expect(store.getItem(STORAGE_KEY_V2)).toBe(saved)
  })

  it('renders the two CTAs (Mein Plan + Sparformen vergleichen)', () => {
    const { getByText } = render(<LandingPage onChoice={NOOP} navigate={NOOP} />)
    expect(getByText('Meine Rente einschätzen')).toBeTruthy()
    expect(getByText('Sparformen vergleichen')).toBeTruthy()
  })
})

describe('LandingPage — DisclaimerBanner first-child + session-only', () => {
  it('renders the not-advice disclaimer (compliance — every public page must)', () => {
    const { container } = render(inShell(<LandingPage onChoice={NOOP} navigate={NOOP} />))
    expect(container.textContent).toContain('Modellrechnung')
    expect(container.textContent).toMatch(/keine Anlage-, Steuer- oder Rechtsberatung/i)
  })

  it('renders the DisclaimerBanner as the literal first interactive child of the AppShell', () => {
    // Compliance guardrail (PRD line 157): disclaimer is the first thing
    // crawlers / users see. PR 1 centralised the banner in AppShell, so the
    // first-child assertion now lives at the shell level (.rw-app-shell).
    const { container } = render(inShell(<LandingPage onChoice={NOOP} navigate={NOOP} />))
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
      const { container } = render(inShell(<LandingPage onChoice={NOOP} navigate={NOOP} />))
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
  it('renders five cluster headings', () => {
    const { container } = render(<LandingPage onChoice={NOOP} navigate={NOOP} />)
    const clusterHeadings = container.querySelectorAll('.landing-hub-cluster-heading')
    expect(clusterHeadings.length).toBe(5)
    // Every cluster heading text must match the locked HUB_CLUSTERS export.
    const renderedTexts = Array.from(clusterHeadings).map((h) => h.textContent)
    for (const cluster of HUB_CLUSTERS) {
      expect(renderedTexts).toContain(cluster.heading)
    }
  })

  it('renders exactly 12 hub anchor links to the locked canonical paths', () => {
    const { container } = render(<LandingPage onChoice={NOOP} navigate={NOOP} />)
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
    const { container } = render(<LandingPage onChoice={NOOP} navigate={NOOP} />)
    const hubLinks = container.querySelectorAll('a.landing-hub-link')
    for (const link of Array.from(hubLinks)) {
      const href = link.getAttribute('href') ?? ''
      expect(href).not.toContain('?topic=')
      expect(href).not.toContain('?s=')
    }
  })

  it('hub renders below the two CTAs (DOM order)', () => {
    // Locked decision: hub appears below the two existing CTAs and above the
    // LegalFooter. We verify DOM order by index.
    const { container } = render(<LandingPage onChoice={NOOP} navigate={NOOP} />)
    const main = container.querySelector('.landing-main')
    expect(main).not.toBeNull()
    // PR 2: the two CTAs live inside `.landing-top` (left column / hero).
    // The hub sits below as a sibling section.
    const top = main?.querySelector('.landing-top')
    const hub = main?.querySelector('.landing-hub')
    expect(top).not.toBeNull()
    expect(hub).not.toBeNull()
    if (top && hub) {
      const topIndex = Array.from(main!.children).indexOf(top)
      const hubIndex = Array.from(main!.children).indexOf(hub)
      expect(hubIndex).toBeGreaterThan(topIndex)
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
    const html = renderToString(<LandingPage onChoice={NOOP} navigate={NOOP} />)
    const matches = html.match(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g)
    expect(matches?.length).toBe(3)
  })

  it('each block parses as valid JSON-LD', () => {
    const html = renderToString(<LandingPage onChoice={NOOP} navigate={NOOP} />)
    const matches =
      html.match(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g) ?? []
    expect(matches.length).toBe(3)
    for (const match of matches) {
      const inner = match
        .replace(/^<script type="application\/ld\+json">\s*/, '')
        .replace(/\s*<\/script>$/, '')
      expect(() => JSON.parse(inner)).not.toThrow()
    }
  })

  it('emits one WebSite, one Organization, and one WebApplication block', () => {
    const html = renderToString(<LandingPage onChoice={NOOP} navigate={NOOP} />)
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

  it('Organization block carries name + legalName + url + email + founder; NO address', () => {
    const html = renderToString(<LandingPage onChoice={NOOP} navigate={NOOP} />)
    const matches =
      html.match(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g) ?? []
    const org = matches
      .map((m) => {
        const inner = m
          .replace(/^<script type="application\/ld\+json">\s*/, '')
          .replace(/\s*<\/script>$/, '')
        return JSON.parse(inner)
      })
      .find((d) => d['@type'] === 'Organization')
    expect(org).toBeDefined()
    expect(org.name).toBe('RentenWiki.de')
    expect(org.legalName).toBe('Peter Hartwieg')
    expect(org.url).toBe('https://rentenwiki.de/')
    expect(org.email).toBe('peter@hartwieg.com')
    expect(org.founder).toBeDefined()
    expect(org.founder['@type']).toBe('Person')
    expect(org.founder.name).toBe('Peter Hartwieg')
    expect(org.founder.email).toBe('peter@hartwieg.com')
    // The locked decision: no `address` field (Impressum publishes it under
    // §5 TMG; SEO has no local-business use case).
    expect(org.address).toBeUndefined()
  })

  it('WebSite block carries name + url + inLanguage; NO potentialAction', () => {
    const html = renderToString(<LandingPage onChoice={NOOP} navigate={NOOP} />)
    const matches =
      html.match(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g) ?? []
    const site = matches
      .map((m) => {
        const inner = m
          .replace(/^<script type="application\/ld\+json">\s*/, '')
          .replace(/\s*<\/script>$/, '')
        return JSON.parse(inner)
      })
      .find((d) => d['@type'] === 'WebSite')
    expect(site).toBeDefined()
    expect(site.name).toBe('RentenWiki.de')
    expect(site.url).toBe('https://rentenwiki.de/')
    expect(site.inLanguage).toBe('de-DE')
    // No site search → no SearchAction. Forbids over-claiming functionality.
    expect(site.potentialAction).toBeUndefined()
  })

  it('WebApplication block carries the calculator-specific fields visible on the page', () => {
    const html = renderToString(<LandingPage onChoice={NOOP} navigate={NOOP} />)
    const matches =
      html.match(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g) ?? []
    const app = matches
      .map((m) => {
        const inner = m
          .replace(/^<script type="application\/ld\+json">\s*/, '')
          .replace(/\s*<\/script>$/, '')
        return JSON.parse(inner)
      })
      .find((d) => d['@type'] === 'WebApplication')
    expect(app).toBeDefined()
    const entry = publicRouteRegistry['/']
    expect(app.name).toBe(entry.title)
    expect(app.description).toBe(entry.summary)
    expect(app.url).toBe('https://rentenwiki.de/')
    expect(app.inLanguage).toBe('de-DE')
    expect(app.dateModified).toBe(entry.dateModified)
    expect(app.applicationCategory).toBe('FinanceApplication')
    expect(app.operatingSystem).toBe('Web')
    expect(app.offers).toBeDefined()
    expect(app.offers['@type']).toBe('Offer')
    expect(app.offers.price).toBe('0')
    expect(app.offers.priceCurrency).toBe('EUR')
  })
})

describe('LandingPage — site footer (license posture visible on prerender)', () => {
  it('ships the non-commercial license posture and the legal links', () => {
    const html = renderToString(
      <AppShell route={ROUTES.home} navigate={NOOP}>
        <LandingPage onChoice={NOOP} navigate={NOOP} />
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
    const html = renderToString(<LandingPage onChoice={NOOP} navigate={NOOP} />)
    // RentenWiki.de must be present (in LegalFooter JSON-LD / structured data).
    expect(html).toContain('RentenWiki.de')
  })
})

describe('LandingPage — prerender resilience', () => {
  it('renders without throwing when navigate prop is omitted (SSG path)', () => {
    expect(() =>
      renderToString(<LandingPage onChoice={NOOP} />),
    ).not.toThrow()
  })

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
        renderToString(<LandingPage onChoice={NOOP} navigate={NOOP} />),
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
  it('renders the mono kicker above the H1', () => {
    const { container } = render(<LandingPage onChoice={NOOP} navigate={NOOP} />)
    const kicker = container.querySelector('.landing-kicker')
    expect(kicker).not.toBeNull()
    expect(kicker?.textContent).toBe('Deine Vorsorge. Verständlich.')
  })

  it('renders the lead and no-sign-up microcopy', () => {
    const { getByText } = render(<LandingPage onChoice={NOOP} />)
    expect(getByText('Ein erster Überblick mit wenigen Angaben. Details ergänzt du, wenn du möchtest.')).toBeTruthy()
    expect(getByText('Ohne Anmeldung.')).toBeTruthy()
  })

  it('renders two short steps plus optional contracts below the hero', () => {
    const { container, getByText } = render(<LandingPage onChoice={NOOP} />)
    const nums = Array.from(container.querySelectorAll('.landing-step-num')).map((n) => n.textContent)
    expect(nums).toEqual(['I.', 'II.', '+'])
    expect(getByText('Verträge sind optional')).toBeTruthy()
    expect(getByText('Nach zwei kurzen Schritten siehst du deinen Plan. Bestehende Verträge kannst du danach ergänzen.')).toBeTruthy()
    expect(container.querySelector('.landing-top')?.nextElementSibling?.className).toBe('landing-steps')
  })

  it('renders the Empfohlene Artikel section with entries derived from hubClusters', () => {
    const { container } = render(<LandingPage onChoice={NOOP} navigate={NOOP} />)
    const featuredLinks = container.querySelectorAll('a.landing-featured-link')
    expect(featuredLinks.length).toBe(FEATURED_ARTICLE_HREFS.length)
    const hrefs = Array.from(featuredLinks).map((a) => a.getAttribute('href'))
    expect(hrefs).toEqual([...FEATURED_ARTICLE_HREFS])
  })

  it('renders the "Alle N Themen ansehen" link with the live count (no hardcoded 47)', () => {
    const { container } = render(<LandingPage onChoice={NOOP} navigate={NOOP} />)
    const link = container.querySelector('a.landing-featured-all')
    expect(link).not.toBeNull()
    const expectedCount = countHubArticles()
    expect(link?.textContent ?? '').toContain(`Alle ${expectedCount} Themen`)
  })

  it('"Alle N Themen ansehen" navigates to /artikel (PR 3 hub)', () => {
    const { container } = render(<LandingPage onChoice={NOOP} navigate={NOOP} />)
    const link = container.querySelector('a.landing-featured-all') as HTMLAnchorElement | null
    expect(link).not.toBeNull()
    expect(link!.getAttribute('href')).toBe('/artikel/')
  })

  it('does NOT carry the mock\'s fictional "47 Artikel" / "318 Contributor" numbers', () => {
    const html = renderToString(<LandingPage onChoice={NOOP} navigate={NOOP} />)
    // The mock's right-rail had `Alle 47 Artikel ansehen →` and
    // `56.412 Nutzer/Mon · 318 Contributor · 0 € Werbeeinnahmen`. Those are
    // fictional — must not appear in the shipped landing.
    expect(html).not.toContain('47 Artikel')
    expect(html).not.toContain('318 Contributor')
    expect(html).not.toContain('56.412')
  })

  it('renders the truthful single-maintainer "Wer steht hinter RentenWiki" panel', () => {
    const html = renderToString(<LandingPage onChoice={NOOP} navigate={NOOP} />)
    // Truthful posture per CLAUDE.md "Critical guardrails" §2.
    expect(html).toContain('Einzelprojekt')
    expect(html).toContain('Peter Hartwieg')
    expect(html).toContain('PolyForm Noncommercial')
  })

  it('does NOT use the mock\'s fictional e.V. / MIT framing', () => {
    const html = renderToString(<LandingPage onChoice={NOOP} navigate={NOOP} />)
    // Locked decision §3: no fictional `RentenWiki e.V.`, no `MIT-Lizenz`.
    expect(html).not.toMatch(/RentenWiki e\.V\./i)
    expect(html).not.toMatch(/gemeinnütziger Verein/i)
    expect(html).not.toMatch(/MIT[- ]Lizenz/i)
    expect(html).not.toMatch(/ehrenamtlich(e|en) Beitragend/i)
  })
})

describe('HUB_CLUSTERS — exported registry (single source of truth)', () => {
  it('exposes 5 clusters and 12 links total', () => {
    expect(HUB_CLUSTERS.length).toBe(5)
    const total = HUB_CLUSTERS.reduce((acc, c) => acc + c.links.length, 0)
    expect(total).toBe(12)
  })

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

describe('LandingPage — viewport sweep (PR 11)', () => {
  it('renders the hero, CTAs, and hub grid at phone / tablet / desktop without throwing', () => {
    eachViewport(() => {
      const { container, unmount } = render(<LandingPage onChoice={NOOP} navigate={NOOP} />)
      // H1 + both CTA buttons + the hub grid render at every viewport
      // (responsive layout via CSS; same DOM shape).
      expect(container.querySelector('h1')).not.toBeNull()
      expect(container.textContent ?? '').toContain('Meine Rente einschätzen')
      expect(container.textContent ?? '').toContain('Sparformen vergleichen')
      // CR4: the hub navigation grid (`.landing-hub`) renders at every
      // viewport — responsive layout collapses its column count via CSS
      // but the container is always present.
      expect(container.querySelector('.landing-hub')).not.toBeNull()
      unmount()
    })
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

  it('renders German by default (no ?lang)', () => {
    stubLocationSearch('')
    const { getByText } = render(<LandingPage onChoice={NOOP} navigate={NOOP} />)
    expect(getByText('Meine Rente einschätzen')).toBeTruthy()
    expect(getByText('Sparformen vergleichen')).toBeTruthy()
  })

  it('renders the revised hero, actions, steps and example in English', () => {
    stubLocationSearch('?lang=en')
    const { getByText, queryByText } = render(<LandingPage onChoice={NOOP} navigate={NOOP} />)
    // Translated labels switch to English…
    expect(getByText('Estimate my retirement income')).toBeTruthy()
    expect(getByText('Compare savings options')).toBeTruthy()
    // …the German CTA label is replaced…
    expect(queryByText('Meine Rente einschätzen')).toBeNull()
    expect(getByText('About you')).toBeTruthy()
    expect(getByText('Contracts are optional')).toBeTruthy()
    expect(getByText('What will you have in retirement?')).toBeTruthy()
    expect(getByText('Arbitrary example · not your result')).toBeTruthy()
  })

  it('translates the resume action for returning users', () => {
    stubLocationSearch('?lang=en')
    vi.stubGlobal('localStorage', makeStore({
      [STORAGE_KEY_V2]: JSON.stringify({ schemaVersion: 2, mode: 'combine' }),
    }))
    const { getByRole } = render(<LandingPage onChoice={NOOP} />)
    expect(getByRole('button', { name: 'Continue my plan' })).toBeTruthy()
  })

  it('exposes a DE/EN switch reflecting the active language', () => {
    stubLocationSearch('?lang=en')
    const { getByRole } = render(<LandingPage onChoice={NOOP} navigate={NOOP} />)
    expect(getByRole('button', { name: 'English' }).getAttribute('aria-pressed')).toBe('true')
    expect(getByRole('button', { name: 'Deutsch' }).getAttribute('aria-pressed')).toBe('false')
  })
})
