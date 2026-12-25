// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { createElement, type ReactElement } from 'react'
import { AppShell } from '../../ui/chrome/AppShell'
import { pathToRoute } from '../../app/useRoute'
import { RentenluckeRechnerPage } from './RentenluckeRechnerPage'
import { RiesterRechnerPage } from './RiesterRechnerPage'
import { AltersvorsorgedepotRechnerPage } from './AltersvorsorgedepotRechnerPage'
import { RiesterVsAltersvorsorgedepotPage } from './RiesterVsAltersvorsorgedepotPage'
import { BasisrenteRechnerPage } from './BasisrenteRechnerPage'
import { PrivateRentenversicherungRechnerPage } from './PrivateRentenversicherungRechnerPage'
import { RenteNettoBerechnePage } from './RenteNettoBerechnePage'
import { AltersvorsorgeproduktePage } from './AltersvorsorgeproduktePage'
import { BavRechnerPage } from './BavRechnerPage'
import { EtfVsBavPage } from './EtfVsBavPage'
import { PageNotFound } from './PageNotFound'
import { publicRouteRegistry } from '../../seo/publicRouteRegistry'

afterEach(() => {
  cleanup()
})

/**
 * Wrap a page in the AppShell chrome so disclaimer-presence and other
 * chrome-level invariants can be asserted on the page. PR 1 centralised
 * DisclaimerBanner rendering in AppShell; in-isolation render(<Page />)
 * no longer surfaces the disclaimer text, but the production pipeline
 * (App.tsx and the SSG prerender script) always wraps pages in AppShell.
 *
 * Pass the actual route the page is mounted at so AppHeader's active-tab
 * computation reflects the real chrome state; route-conditional regressions
 * (e.g. an article page that incorrectly lights the Startseite tab) stay
 * detectable.
 */
function inShell(node: ReactElement, path: string = '/') {
  return createElement(AppShell, {
    route: pathToRoute(path),
    navigate: () => {},
    children: node,
  })
}

describe('RentenluckeRechnerPage — visible content for prerender', () => {
  it('renders a calculator CTA deep-link with topic preselection (issue #13)', () => {
    const { container } = render(<RentenluckeRechnerPage />)
    const cta = container.querySelector('.article-cta')
    expect(cta).not.toBeNull()
    // Issue #13: topic-page CTAs use `/?topic=<slug>` so first-time visitors
    // land in the calculator with the right comparison preselected. The
    // canonical URL of the page itself (sitemap, link rel=canonical, JSON-LD)
    // remains the bare `/rentenluecke-rechner` — covered by the registry
    // and stripShareStateFromUrl tests.
    expect(cta?.getAttribute('href')).toBe('/?topic=rentenluecke-rechner')
  })

  it('cites at least one statutory source (BMF / DRV / §-ref) inline (PRD line 168)', () => {
    const { container } = render(<RentenluckeRechnerPage />)
    const text = container.textContent ?? ''
    // Acceptable sources from the brief: BMF, DRV, §SGB VI, §SGB V, §SGB XI,
    // §EStG, BaFin, Statistisches Bundesamt.
    expect(text).toMatch(/§\s?\d+\s?(SGB\s?VI|SGB\s?V|SGB\s?XI|EStG)/i)
    expect(text).toMatch(/(BMF|Deutsche Rentenversicherung|GKV-Spitzenverband|Statistisches Bundesamt)/i)
  })
})

describe('PageNotFound — visible content for prerender', () => {
  it('renders the H1 from the registry', () => {
    const { getByRole } = render(inShell(<PageNotFound />, '/404'))
    expect(getByRole('heading', { level: 1 }).textContent).toBe(
      publicRouteRegistry['/404'].h1,
    )
  })

  it('renders a link back to the homepage', () => {
    const { container } = render(<PageNotFound />)
    const links = Array.from(container.querySelectorAll('a')).map((a) =>
      a.getAttribute('href'),
    )
    expect(links).toContain('/')
  })
})

// ---------------------------------------------------------------------------
// Issue #06: BasisrenteRechnerPage — visible content for prerender
// ---------------------------------------------------------------------------

describe('BasisrenteRechnerPage — visible content for prerender', () => {
  it('renders a calculator CTA deep-link with topic preselection (issue #13)', () => {
    const { container } = render(<BasisrenteRechnerPage />)
    const cta = container.querySelector('.article-cta')
    expect(cta).not.toBeNull()
    expect(cta?.getAttribute('href')).toBe('/?topic=basisrente-rechner')
  })

  it('cites §10 Abs. 3 EStG (Sonderausgabenabzug) inline (YMYL guardrail)', () => {
    const { container } = render(<BasisrenteRechnerPage />)
    const text = container.textContent ?? ''
    // Must cite the primary statutory source for Basisrente tax deduction
    expect(text).toMatch(/§\s?10\s*Abs\.?\s*3\s*EStG/i)
  })

  it('cites §22 Nr. 1 EStG (Besteuerungsanteil) inline (YMYL guardrail)', () => {
    const { container } = render(<BasisrenteRechnerPage />)
    const text = container.textContent ?? ''
    expect(text).toMatch(/§\s?22\s*Nr\.?\s*1/i)
  })

  it('makes the no-Kapitalauszahlung constraint explicitly visible (YMYL guardrail)', () => {
    const { container } = render(<BasisrenteRechnerPage />)
    const text = container.textContent ?? ''
    // Users frequently discover this constraint only after sign-up — make it prominent
    expect(text).toMatch(/Kapitalauszahlung.*verboten|keine.*Kapitalauszahlung|Kapitalauszahlung.*nicht.*möglich/i)
  })

  it('cites AltZertG or authoritative publication (YMYL guardrail)', () => {
    const { container } = render(<BasisrenteRechnerPage />)
    const text = container.textContent ?? ''
    expect(text).toMatch(/(AltZertG|Altersvorsorgeverträge-Zertifizierungsgesetz|BMF|Deutsche Rentenversicherung)/i)
  })
})

// ---------------------------------------------------------------------------
// Issue #06: PrivateRentenversicherungRechnerPage — visible content for prerender
// ---------------------------------------------------------------------------

describe('PrivateRentenversicherungRechnerPage — visible content for prerender', () => {
  it('renders a calculator CTA deep-link with topic preselection (issue #13)', () => {
    const { container } = render(<PrivateRentenversicherungRechnerPage />)
    const cta = container.querySelector('.article-cta')
    expect(cta).not.toBeNull()
    expect(cta?.getAttribute('href')).toBe('/?topic=private-rentenversicherung-rechner')
  })

  it('cites §20 Abs. 1 Nr. 6 EStG (capital-gains tax on insurance) inline (YMYL guardrail)', () => {
    const { container } = render(<PrivateRentenversicherungRechnerPage />)
    const text = container.textContent ?? ''
    expect(text).toMatch(/§\s?20\s*Abs\.?\s*1\s*Nr\.?\s*6\s*EStG/i)
  })

  it('cites §22 Nr. 1 Satz 3 Buchst. a Doppelbuchst. bb EStG (Ertragsanteil Leibrente) inline (YMYL guardrail)', () => {
    const { container } = render(<PrivateRentenversicherungRechnerPage />)
    const text = container.textContent ?? ''
    expect(text).toMatch(/§\s?22\s*Nr\.?\s*1\s*Satz\s*3\s*Buchst\.\s*a\s*Doppelbuchst\.\s*bb\s*EStG/i)
  })

  it('explains all three contract-era tax modes (pre2005, Halbeinkünfte, Abgeltungsteuer)', () => {
    const { container } = render(<PrivateRentenversicherungRechnerPage />)
    const text = container.textContent ?? ''
    // All three eras must be visibly explained per the YMYL brief requirement
    expect(text).toMatch(/vor.*2005|pre.?2005|vor dem.*Januar 2005/i)
    expect(text).toMatch(/Halbeinkünfte/i)
    expect(text).toMatch(/Abgeltungsteuer/i)
  })

  it('cites BMF or BaFin authoritative publication (YMYL guardrail)', () => {
    const { container } = render(<PrivateRentenversicherungRechnerPage />)
    const text = container.textContent ?? ''
    expect(text).toMatch(/(BMF|BaFin|Bundesministerium der Finanzen)/i)
  })
})

// ---------------------------------------------------------------------------
// Issue #05: RiesterRechnerPage — visible content for prerender
// ---------------------------------------------------------------------------

describe('RiesterRechnerPage — visible content for prerender', () => {
  it('renders a calculator CTA deep-link with topic preselection (issue #13)', () => {
    const { container } = render(<RiesterRechnerPage />)
    const cta = container.querySelector('.article-cta')
    expect(cta).not.toBeNull()
    expect(cta?.getAttribute('href')).toBe('/?topic=riester-rechner')
  })

  it('cites § 84 EStG (Grundzulage) inline (YMYL guardrail)', () => {
    const { container } = render(<RiesterRechnerPage />)
    const text = container.textContent ?? ''
    expect(text).toMatch(/§\s?84\s*EStG/i)
  })

  it('cites § 85 EStG (Kinderzulage) inline (YMYL guardrail)', () => {
    const { container } = render(<RiesterRechnerPage />)
    const text = container.textContent ?? ''
    expect(text).toMatch(/§\s?85\s*EStG/i)
  })

  it('cites § 10a EStG (Sonderausgabenabzug) inline (YMYL guardrail)', () => {
    const { container } = render(<RiesterRechnerPage />)
    const text = container.textContent ?? ''
    expect(text).toMatch(/§\s?10a\s*EStG/i)
  })

  it('cites § 22 Nr. 5 EStG (Auszahlungsbesteuerung) inline (YMYL guardrail)', () => {
    const { container } = render(<RiesterRechnerPage />)
    const text = container.textContent ?? ''
    expect(text).toMatch(/§\s?22\s*Nr\.?\s*5\s*EStG/i)
  })

  it('mentions ZfA (Zentrale Zulagenstelle) (YMYL guardrail)', () => {
    const { container } = render(<RiesterRechnerPage />)
    const text = container.textContent ?? ''
    expect(text).toMatch(/(ZfA|Zentrale Zulagenstelle)/i)
  })

  it('cites AltZertG (certification basis) inline (YMYL guardrail)', () => {
    const { container } = render(<RiesterRechnerPage />)
    const text = container.textContent ?? ''
    expect(text).toMatch(/(AltZertG|Altersvorsorgeverträge-Zertifizierungsgesetz)/i)
  })
})

// ---------------------------------------------------------------------------
// Issue #05: AltersvorsorgedepotRechnerPage — visible content for prerender
// ---------------------------------------------------------------------------

describe('AltersvorsorgedepotRechnerPage — visible content for prerender', () => {
  it('renders a calculator CTA deep-link with topic preselection (issue #13)', () => {
    const { container } = render(<AltersvorsorgedepotRechnerPage />)
    const cta = container.querySelector('.article-cta')
    expect(cta).not.toBeNull()
    expect(cta?.getAttribute('href')).toBe('/?topic=altersvorsorgedepot-rechner')
  })

  it('cites the Altersvorsorgereformgesetz (legal basis of AVD) inline (YMYL guardrail)', () => {
    // AVD's legal basis is the Altersvorsorgereformgesetz passed by the
    // Bundestag on 2026-03-27 (Bundesrats-Drucksache 206/26), with
    // Bundesrat consent expected 2026-05-08 and entry into force planned
    // for 2027-01-01 — see ALTERSVORSORGEDEPOT_2027_RESEARCH.md and
    // src/rules/de2026.ts. Earlier drafts of this test cited
    // "Jahressteuergesetz 2024" and "AltvVerbG"; both were research-brief
    // hallucinations and are NOT the legal basis of the new product.
    const { container } = render(<AltersvorsorgedepotRechnerPage />)
    const text = container.textContent ?? ''
    expect(text).toMatch(/Altersvorsorgereformgesetz/i)
  })

  it('cites § 22 Nr. 5 EStG (Auszahlungsbesteuerung) inline (YMYL guardrail)', () => {
    const { container } = render(<AltersvorsorgedepotRechnerPage />)
    const text = container.textContent ?? ''
    expect(text).toMatch(/§\s?22\s*Nr\.?\s*5\s*EStG/i)
  })

  it('cites the Bundestag-Beschluss / Bundesrats-Drucksache (legislative anchor) inline (YMYL guardrail)', () => {
    // The AVD page must anchor its 2027 constants to the actual bill
    // (Altersvorsorgereformgesetz, Bundestag-Beschluss 2026-03-27,
    // Bundesrats-Drucksache 206/26). Asserting at least one of these
    // anchors is present prevents future copy from drifting back to the
    // hallucinated "AltvVerbG" / "Jahressteuergesetz 2024" provenance.
    const { container } = render(<AltersvorsorgedepotRechnerPage />)
    const text = container.textContent ?? ''
    expect(text).toMatch(/(Bundestag-Beschluss\s*2026-03-27|Bundestag.*am\s*27\.\s*M(ä|a)rz\s*2026|Bundesrats?-?Drucksache\s*206\/26|Drucksache\s*206\/26)/i)
  })

  it('cites § 10a EStG (Sonderausgabenabzug) inline (YMYL guardrail)', () => {
    const { container } = render(<AltersvorsorgedepotRechnerPage />)
    const text = container.textContent ?? ''
    expect(text).toMatch(/§\s?10a\s*EStG/i)
  })
})

// ---------------------------------------------------------------------------
// Issue #05: RiesterVsAltersvorsorgedepotPage — visible content for prerender
// ---------------------------------------------------------------------------

describe('RiesterVsAltersvorsorgedepotPage — visible content for prerender', () => {
  it('renders a calculator CTA deep-link with topic preselection (issue #13)', () => {
    const { container } = render(<RiesterVsAltersvorsorgedepotPage />)
    const cta = container.querySelector('.article-cta')
    expect(cta).not.toBeNull()
    expect(cta?.getAttribute('href')).toBe('/?topic=riester-vs-altersvorsorgedepot')
  })

  it('does NOT contain winner copy (YMYL guardrail — no besser/lohnt/empfohlen)', () => {
    const { container } = render(<RiesterVsAltersvorsorgedepotPage />)
    const text = container.textContent ?? ''
    // The comparison page must not declare a winner
    expect(text).not.toMatch(/\bist besser\b/i)
    expect(text).not.toMatch(/\bempfohlen\b/i)
  })

  it('cites § 22 Nr. 5 EStG (Auszahlungsbesteuerung) inline (YMYL guardrail)', () => {
    const { container } = render(<RiesterVsAltersvorsorgedepotPage />)
    const text = container.textContent ?? ''
    expect(text).toMatch(/§\s?22\s*Nr\.?\s*5\s*EStG/i)
  })

  it('cites § 84 and § 85 EStG (Zulagen) inline (YMYL guardrail)', () => {
    const { container } = render(<RiesterVsAltersvorsorgedepotPage />)
    const text = container.textContent ?? ''
    expect(text).toMatch(/§\s?84\s*EStG/i)
    expect(text).toMatch(/§\s?85\s*EStG/i)
  })

  it('describes the Riester→AVD transfer as schädlichkeitsfrei (legal-technical term)', () => {
    // The Altersvorsorgereformgesetz makes the Riester→AVD transfer NOT a
    // "schädliche Verwendung" under § 93 EStG. The correct legal-technical
    // term for that is "schädlichkeitsfrei" (or
    // "schädlichkeitsfreie Übertragung"). Earlier drafts of this test
    // alternatively accepted "Jahressteuergesetz 2024", which was a
    // research-brief hallucination — the AVD provenance is the
    // Altersvorsorgereformgesetz, not the JStG 2024.
    const { container } = render(<RiesterVsAltersvorsorgedepotPage />)
    const text = container.textContent ?? ''
    expect(text).toMatch(/(schädlichkeitsfreie Übertragung|schädlichkeitsfrei)/i)
  })

  it('cites ZfA (Zentrale Zulagenstelle) inline (YMYL guardrail)', () => {
    const { container } = render(<RiesterVsAltersvorsorgedepotPage />)
    const text = container.textContent ?? ''
    expect(text).toMatch(/(ZfA|Zentrale Zulagenstelle)/i)
  })
})

// ---------------------------------------------------------------------------
// RenteNettoBerechnePage — issue #07
// ---------------------------------------------------------------------------

describe('RenteNettoBerechnePage — visible content for prerender', () => {
  it('renders a calculator CTA deep-link with topic preselection (issue #13)', () => {
    const { container } = render(<RenteNettoBerechnePage />)
    const cta = container.querySelector('.article-cta')
    expect(cta).not.toBeNull()
    expect(cta?.getAttribute('href')).toBe('/?topic=rente-netto-berechnen')
  })

  it('cites statutory sources inline (§-refs EStG / SGB V / SGB XI)', () => {
    const { container } = render(<RenteNettoBerechnePage />)
    const text = container.textContent ?? ''
    expect(text).toMatch(/§\s?\d+\s?(EStG|SGB\s?V|SGB\s?XI)/i)
    expect(text).toMatch(/(BMF|Deutsche Rentenversicherung|GKV-Spitzenverband|Statistisches Bundesamt)/i)
  })
})

// ---------------------------------------------------------------------------
// AltersvorsorgeproduktePage — issue #07
// ---------------------------------------------------------------------------

describe('AltersvorsorgeproduktePage — visible content for prerender', () => {
  it('renders a combine-mode CTA with topic preselection (issue #13)', () => {
    const { container } = render(<AltersvorsorgeproduktePage />)
    const cta = container.querySelector('.article-cta')
    expect(cta).not.toBeNull()
    expect(cta?.getAttribute('href')).toBe('/?topic=altersvorsorgeprodukte-vergleichen')
  })

  it('explicitly frames the tool as a free model calculator (no broker framing)', () => {
    const { container } = render(<AltersvorsorgeproduktePage />)
    const text = container.textContent ?? ''
    expect(text).toMatch(/kostenlos/i)
    expect(text).not.toMatch(/\bwir empfehlen\b|\bich empfehle\b/i)
    expect(text).toMatch(/kein.*Broker|Broker.*nicht|kein.*Vermittler|Vermittler.*nicht/i)
  })

  it('cites statutory sources inline (§-refs EStG / SGB V / BetrAVG)', () => {
    const { container } = render(<AltersvorsorgeproduktePage />)
    const text = container.textContent ?? ''
    expect(text).toMatch(/§\s?\d+\s?(EStG|SGB\s?V|BetrAVG)/i)
    expect(text).toMatch(/(BMF|Deutsche Rentenversicherung|GKV-Spitzenverband)/i)
  })
})

// ---------------------------------------------------------------------------
// BavRechnerPage — issue #04
// ---------------------------------------------------------------------------

describe('BavRechnerPage — visible content for prerender', () => {
  it('renders a calculator CTA deep-link with topic preselection (issue #13)', () => {
    const { container } = render(<BavRechnerPage />)
    const cta = container.querySelector('.article-cta')
    expect(cta).not.toBeNull()
    expect(cta?.getAttribute('href')).toBe('/?topic=bav-rechner')
  })

  it('cites §-references and public sources inline (YMYL guardrail)', () => {
    const { container } = render(<BavRechnerPage />)
    const text = container.textContent ?? ''
    expect(text).toMatch(/§\s?\d+\s?(SGB\s?V|SGB\s?IV|EStG|BetrAVG|SvEV)/i)
    expect(text).toMatch(/(Bundesregierung|Deutsche Rentenversicherung|BMAS|Verbraucherzentrale|GDV)/i)
  })

  it('does not contain empfohlen winner copy', () => {
    const { container } = render(<BavRechnerPage />)
    const text = container.textContent ?? ''
    expect(text).not.toMatch(/\bempfohlen\b/i)
  })
})

describe('BavRechnerPage — registry entry (issue #04)', () => {
  it('/bav-rechner is registered with full metadata', () => {
    const entry = publicRouteRegistry['/bav-rechner']
    expect(entry.canonical).toBe('/bav-rechner')
    expect(entry.title).toContain('RentenWiki.de')
    expect(entry.metaDescription.length).toBeGreaterThan(40)
    expect(entry.metaDescription.length).toBeLessThanOrEqual(220)
    expect(entry.h1.length).toBeGreaterThan(5)
    expect(entry.robots).toBe('index,follow')
    expect(entry.inSitemap).toBe(true)
    expect(entry.jsonLdType).toBe('WebApplication')
  })

  it('/bav-rechner declares preselection with compare mode + etf + bav', () => {
    const entry = publicRouteRegistry['/bav-rechner']
    expect(entry.preselection).toEqual({
      mode: 'compare',
      visibleProducts: ['etf', 'bav'],
    })
  })

  it('/bav-rechner has at least 2 related routes including etf-vs-bav', () => {
    const entry = publicRouteRegistry['/bav-rechner']
    expect(entry.relatedRoutes.length).toBeGreaterThanOrEqual(2)
    expect(entry.relatedRoutes).toContain('/etf-vs-bav')
  })
})

// ---------------------------------------------------------------------------
// EtfVsBavPage — issue #04
// ---------------------------------------------------------------------------

describe('EtfVsBavPage — visible content for prerender', () => {
  it('renders a calculator CTA deep-link with topic preselection (issue #13)', () => {
    const { container } = render(<EtfVsBavPage />)
    const cta = container.querySelector('.article-cta')
    expect(cta).not.toBeNull()
    expect(cta?.getAttribute('href')).toBe('/?topic=etf-vs-bav')
  })

  it('contains plain-language caveats about conditions (no winner framing)', () => {
    const { container } = render(<EtfVsBavPage />)
    const text = container.textContent ?? ''
    expect(text).not.toMatch(/\bbessere?\b/i)
    expect(text).not.toMatch(/\bempfohlen\b/i)
    expect(text).toMatch(/(hängt.*ab|abhängig|Annahmen|Einflussgrößen|Einflussgröße)/i)
  })

  it('cites §-references and public sources inline (YMYL guardrail)', () => {
    const { container } = render(<EtfVsBavPage />)
    const text = container.textContent ?? ''
    expect(text).toMatch(/§\s?\d+\s?(SGB\s?V|SGB\s?IV|EStG|BetrAVG|SvEV)/i)
    expect(text).toMatch(/(Bundesregierung|Deutsche Rentenversicherung|Verbraucherzentrale|GDV)/i)
  })
})

describe('EtfVsBavPage — registry entry (issue #04)', () => {
  it('/etf-vs-bav is registered with full metadata', () => {
    const entry = publicRouteRegistry['/etf-vs-bav']
    expect(entry.canonical).toBe('/etf-vs-bav')
    expect(entry.title).toContain('RentenWiki.de')
    expect(entry.metaDescription.length).toBeGreaterThan(40)
    expect(entry.metaDescription.length).toBeLessThanOrEqual(220)
    expect(entry.h1.length).toBeGreaterThan(5)
    expect(entry.robots).toBe('index,follow')
    expect(entry.inSitemap).toBe(true)
    // Comparison page → Article JSON-LD per locked decision in issue #04 brief
    expect(entry.jsonLdType).toBe('Article')
  })

  it('/etf-vs-bav declares preselection with compare mode + etf + bav', () => {
    const entry = publicRouteRegistry['/etf-vs-bav']
    expect(entry.preselection).toEqual({
      mode: 'compare',
      visibleProducts: ['etf', 'bav'],
    })
  })

  it('/etf-vs-bav has at least 2 related routes including /bav-rechner', () => {
    const entry = publicRouteRegistry['/etf-vs-bav']
    expect(entry.relatedRoutes.length).toBeGreaterThanOrEqual(2)
    expect(entry.relatedRoutes).toContain('/bav-rechner')
  })
})
