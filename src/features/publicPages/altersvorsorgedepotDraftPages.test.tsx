// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { activeRules } from '../../rules'
import { publicRouteRegistry, SITE_ORIGIN, type PublicRoute } from '../../seo/publicRouteRegistry'
import { PRERENDER_COMPONENTS } from '../../seo/prerenderRoutes'
import { generateSitemap } from '../../seo/sitemap'
import { HUB_CLUSTERS } from '../landing/hubClusters'
import { AltersvorsorgedepotAnbieterPage } from './AltersvorsorgedepotAnbieterPage'
import { AltersvorsorgedepotGesetzPage } from './AltersvorsorgedepotGesetzPage'
import anbieterTexte from '../avdAnbieter/anbieterTexte.json'
import anbieterFaq from './altersvorsorgedepot-anbieter.faq.json'
import anbieterTable from './altersvorsorgedepot-anbieter.table.json'
import gesetzFaq from './altersvorsorgedepot-gesetz.faq.json'

// ArticleLayout de-duplicates heading ids across the whole document.
afterEach(cleanup)

const PAGES = ['/altersvorsorgedepot-anbieter', '/altersvorsorgedepot-gesetz'] as const

describe('AV-Depot pages — publication gate', () => {
  it.each(PAGES)('%s is published: indexable, in sitemap, hub and prerender', (id) => {
    const route: PublicRoute = publicRouteRegistry[id]
    expect(route.robots).toBe('index,follow')
    expect(route.inSitemap).toBe(true)
    expect(route.datePublished).toBe('2026-11-07')
    expect(generateSitemap()).toContain(`${SITE_ORIGIN}${id}/`)
    expect(HUB_CLUSTERS.flatMap((c) => c.links.map((l) => l.href))).toContain(`${id}/`)
    expect(PRERENDER_COMPONENTS).toHaveProperty(id)
  })

  it('the live AV-Depot pages link to both pages', () => {
    expect(publicRouteRegistry['/altersvorsorgedepot-rechner'].relatedRoutes).toEqual(
      expect.arrayContaining([...PAGES]),
    )
    expect(publicRouteRegistry['/riester-vs-altersvorsorgedepot'].relatedRoutes).toContain(
      '/altersvorsorgedepot-gesetz',
    )
  })

  it('keeps every provider row non-affiliate', () => {
    for (const row of anbieterTable.rows) expect(row.affiliate).toBe(false)
  })

  it.each(PAGES)('%s carries FAQPage data from its .faq.json', (id) => {
    const faq = id === '/altersvorsorgedepot-anbieter' ? anbieterFaq : gesetzFaq
    const route: PublicRoute = publicRouteRegistry[id]
    expect(route.faq).toEqual(faq.map(({ q, a }) => ({ question: q, answer: a })))
  })
})

describe('/altersvorsorgedepot-anbieter', () => {
  type Container = HTMLElement
  const slugsOf = (container: Container) =>
    Array.from(container.querySelectorAll('.avd-anbieter > .avd-details'), (el) => el.id)
  /** By id: an attribute selector scans the whole page, too slow when repeated for every provider. */
  const detailsOf = (container: Container, slug: string) => {
    const el = document.getElementById(slug)
    return el && container.contains(el) ? el : null
  }
  const provider = (container: Container, slug: string) =>
    detailsOf(container, slug)?.closest('details') as HTMLDetailsElement
  const summaryOf = (container: Container, slug: string) =>
    provider(container, slug).querySelector('summary') as HTMLElement
  /** Value of one fact in a provider's details; undefined when it is listed as "k. A.". */
  const fact = (container: Container, slug: string, name: string) =>
    Array.from(detailsOf(container, slug)?.querySelectorAll('dl > div') ?? [])
      .find((div) => div.querySelector('dt')?.textContent === name)?.querySelector('dd') ?? undefined

  it('renders all 104 providers in the default order, closed, under status headings', () => {
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    const slugs = slugsOf(container)
    expect([...slugs].sort()).toEqual(anbieterTable.rows.map((r) => r.slug).sort())
    expect(slugs).toHaveLength(104)
    expect(slugs[0]).toBe('apobank')
    expect(container.querySelectorAll('.avd-anbieter[open]')).toHaveLength(0)
    expect(Array.from(container.querySelectorAll('.avd-gruppe h3'), (h) => h.textContent)).toEqual([
      'Warteliste / Vormerkung 35', 'Angekündigt 64', 'Unbestätigt (nur allgemeine Info oder Medienbericht) 5',
    ])
    expect(container.textContent).not.toMatch(/Entwurf, nicht veröffentlicht|· Entwurf/)
  })

  it('exposes the anchors that other pages, search engines and the copy rely on, each once', () => {
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    for (const id of [
      'anbietertabelle', 'methode', 'changelog', 'kindervertraege', 'fuer-wen', 'fuer-wen-riester', 'fuer-wen-auszahlung',
      'kurzantwort', 'so-liest-du-die-tabelle', 'anbieter-im-detail', 'kosten-worauf-es-beim-vergleich-ankommt',
      ...anbieterTable.rows.map((r) => r.slug),
    ]) {
      expect(container.querySelectorAll(`[id="${id}"]`), id).toHaveLength(1)
    }
  })

  it('has a target for every in-page link', () => {
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    const targets = Array.from(container.querySelectorAll('a[href^="#"]'), (a) => a.getAttribute('href')?.slice(1) ?? '')
    expect(targets).toEqual(expect.arrayContaining(['typ-versicherer', 'status-warteliste', 'methode']))
    for (const id of targets) expect(document.getElementById(id), id).not.toBeNull()
  })

  it('uses plain /go/ links with nofollow and no Werbelink', () => {
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    const links = Array.from(container.querySelectorAll<HTMLAnchorElement>('a[href^="/go/"]'))
    expect(links).toHaveLength(81)
    for (const a of links) {
      expect(a.getAttribute('rel')).toBe('nofollow noopener')
      expect(a.getAttribute('aria-label')).toMatch(/^Zur Anbieterseite von .+ \(externe Seite\)$/)
    }
    expect(container.querySelector('.avd-legende')).toBeNull()
    expect(container.querySelectorAll('.avd-werbelink')).toHaveLength(0)
  })

  it('shows source and Stand for every provider', () => {
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    for (const row of anbieterTable.rows) {
      const links = detailsOf(container, row.slug)?.querySelector('.avd-links') as HTMLElement
      expect(within(links).getByRole('link', { name: /^Quelle zu/, hidden: true }).getAttribute('href')).toBe(row.source_url)
      expect(links.textContent, row.slug).toContain(`Stand ${row.stand.split('-').reverse().join('.')}`)
    }
  })

  it('shows every known value of the table and names the unknown ones', () => {
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    for (const row of anbieterTable.rows) {
      const missing = detailsOf(container, row.slug)?.querySelector('.avd-fehlend')?.textContent ?? ''
      expect(fact(container, row.slug, 'Kosten laut Anbieter')?.textContent, row.slug).toBe(row.kosten_laut_anbieter)
      expect(fact(container, row.slug, 'Zertifizierung')?.textContent, row.slug).toContain(row.zertifizierung_status)
      for (const [name, known] of [
        ['Produktarten', row.produktarten.length > 0],
        ['Laufende Kosten p. a.', row.kosten_pct_jahr !== null],
        ['Depotgebühr', row.depotgebuehr_eur_jahr !== null],
        ['Mindestbeitrag', row.mindestbeitrag !== null],
        ['Anlageauswahl', row.anlageauswahl !== null],
      ] as const) {
        expect(fact(container, row.slug, name) !== undefined, `${row.slug} ${name}`).toBe(known)
        expect(missing.includes(name), `${row.slug} ${name}`).toBe(!known)
      }
    }
  })

  it('shows the cost type next to every percentage, k. A. or a pointer to the details otherwise', () => {
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    let priced = 0
    for (const row of anbieterTable.rows) {
      const cost = summaryOf(container, row.slug).querySelector('.avd-kurz-kosten') as HTMLElement
      if (row.kosten_pct_jahr === null) {
        expect(cost.textContent, row.slug).toMatch(/^Laufende Kosten p\. a\.: (k\. A\.|siehe Details)$/)
      } else {
        priced += 1
        expect(cost.querySelector('.avd-kostenart')?.textContent, row.slug).toBe(row.kosten_pct_art)
      }
    }
    expect(priced).toBe(15)
    // Published figures that are no single percentage are not hidden behind "k. A.".
    expect(summaryOf(container, 'consorsbank').textContent).toContain('siehe Details')
    expect(summaryOf(container, 'debeka').textContent).toContain('Laufende Kosten p. a.: k. A.')
    expect(container.textContent).toContain('Grundlagen unterschiedlich, nicht direkt vergleichbar')
  })

  it('shows a stated minimum that is no yearly amount instead of k. A.', () => {
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    expect(summaryOf(container, 'flatex').textContent).toMatch(/Mindestbeitrag: Sparrate ab 1\s€$/)
    expect(fact(container, 'lv1871', 'Mindestbeitrag')?.textContent).toMatch(/^25\s€ im Monat \(× 12 = 300\s€ im Jahr\)$/)
    expect(summaryOf(container, 'quirion').textContent).toMatch(/Mindestbeitrag: k\. A\.$/)
  })

  it('states the 120 € statutory Mindesteigenbeitrag, not that it entfällt', () => {
    expect(activeRules.altersvorsorgedepot.minimumOwnContributionAnnual).toBe(120)
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    const text = container.textContent ?? ''
    expect(text).toMatch(/Mindesteigenbeitrag von 120 Euro im Jahr/)
    expect(text).toMatch(/Für die Zulagen musst du mindestens 120\s€ im Jahr selbst\s+einzahlen/)
    expect(text).not.toMatch(/Mindesteigenbeitrag[^.]{0,120}entfällt/i)
  })

  it('sorts costs per cost type, filters by type and resets', () => {
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    fireEvent.change(screen.getByRole('combobox', { name: 'Sortieren nach' }), { target: { value: 'kosten_pct_jahr' } })
    const ter = Array.from(container.querySelectorAll<HTMLElement>('.avd-gruppe'))
      .find((g) => g.querySelector('h3')?.textContent === 'Kostenart: TER 4') as HTMLElement
    expect(slugsOf(ter)).toEqual(['finanzen-net-zero', 'dkb', 'ing', 'evergreen'])
    expect(screen.getByText(/sortiert nach Laufende Kosten, aufsteigend innerhalb jeder bekannten Kostenart\. Einträge ohne Angabe stehen am Ende\./)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Absteigend sortieren' }))
    expect(slugsOf(container).indexOf('evergreen')).toBeLessThan(slugsOf(container).indexOf('dkb'))
    fireEvent.click(screen.getByRole('button', { name: 'Standardreihenfolge' }))

    fireEvent.change(screen.getByRole('combobox', { name: 'Typ' }), { target: { value: 'Versicherer' } })
    expect(slugsOf(container)).toHaveLength(46)
    expect(container.querySelector('.avd-ergebnis')?.textContent).toContain('46 von 104 Anbietern (Versicherer)')
    fireEvent.click(screen.getByRole('button', { name: 'Alle anzeigen' }))
    expect(slugsOf(container)).toHaveLength(104)
    expect(slugsOf(container)[0]).toBe('apobank')
  })

  it('finds a provider by certified product name and resets the search', () => {
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    const input = screen.getByRole('searchbox', { name: /Anbieter oder Produkt suchen/ })
    fireEvent.change(input, { target: { value: 'metallrente' } })
    expect(slugsOf(container)).toEqual(['allianz', 'deutsche-bank-dws'])
    expect(screen.getByText(/2 von 104 Anbietern/)).toBeTruthy()
    fireEvent.change(input, { target: { value: 'gibt es nicht' } })
    expect(screen.getByText(/Keine Einträge für diese Auswahl/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Alle anzeigen' }))
    expect(slugsOf(container)).toHaveLength(104)
    expect((input as HTMLInputElement).value).toBe('')
  })

  describe('anchors', () => {
    const scrollIntoView = vi.fn()
    beforeEach(() => { Element.prototype.scrollIntoView = scrollIntoView })
    afterEach(() => {
      window.history.replaceState(null, '', '/')
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
    })
    const goTo = (hash: string) => {
      window.history.replaceState(null, '', `/altersvorsorgedepot-anbieter/${hash}`)
      act(() => { window.dispatchEvent(new HashChangeEvent('hashchange')) })
    }

    it('opens the provider named in the URL on load', async () => {
      window.history.replaceState(null, '', '/altersvorsorgedepot-anbieter/#trade-republic')
      const { container } = render(<AltersvorsorgedepotAnbieterPage />)
      await waitFor(() => expect(provider(container, 'trade-republic').open).toBe(true))
      expect(container.querySelectorAll('.avd-anbieter[open]')).toHaveLength(1)
    })

    it('opens a provider that the current filter hides', () => {
      const { container } = render(<AltersvorsorgedepotAnbieterPage />)
      goTo('#typ-versicherer')
      expect(slugsOf(container)).toHaveLength(46)
      expect(document.activeElement).toBe(container.querySelector('.avd-ergebnis'))
      expect(container.querySelector('#dkb')).toBeNull()
      goTo('#dkb')
      expect(provider(container, 'dkb').open).toBe(true)
      expect(slugsOf(container)).toHaveLength(104)
    })

    it('filters by status, also when the same link is used again', () => {
      const { container } = render(<AltersvorsorgedepotAnbieterPage />)
      goTo('#status-warteliste')
      expect(slugsOf(container)).toHaveLength(35)
      fireEvent.click(screen.getByRole('button', { name: 'Alle anzeigen' }))
      fireEvent.click(screen.getByRole('link', { name: 'Warteliste' }))
      expect(slugsOf(container)).toHaveLength(35)
    })

    it('opens the collapsed changelog and glossary', () => {
      const { container } = render(<AltersvorsorgedepotAnbieterPage />)
      goTo('#changelog')
      expect((container.querySelector('#changelog + details') as HTMLDetailsElement).open).toBe(true)
      goTo('#so-liest-du-die-tabelle')
      expect((container.querySelector('#so-liest-du-die-tabelle') as HTMLDetailsElement).open).toBe(true)
    })
  })

  it('collapses long certificate lists and leaves short ones open', () => {
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    const long = container.querySelector('#baader-bank details') as HTMLDetailsElement
    const count = anbieterTable.rows.find((r) => r.slug === 'baader-bank')?.zertifikat_nr.length
    expect(long.open).toBe(false)
    expect(long.querySelector('summary')?.textContent).toBe(`${count} Zertifikate anzeigen`)
    expect(long.querySelectorAll('li')).toHaveLength(count ?? 0)
    expect(container.querySelector('#comdirect details')).toBeNull()
    expect(container.querySelectorAll('#comdirect .avd-zertifikate li')).toHaveLength(2)
  })

  it('shows the certificate match as neutral text that cannot be sorted by', () => {
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    expect(screen.queryByRole('option', { name: /Zertifizierung/ })).toBeNull()
    const cell = fact(container, 'trade-republic', 'Zertifizierung') as HTMLElement
    expect(cell.textContent).toContain('zertifiziert (BZSt, Stand 23.12.2026)')
    expect(cell.textContent).toContain('Nr. 006622: TRB_AVD_SE_2701')
    expect(cell.querySelector('.avd-notiz')?.textContent).toMatch(/interne Kürzel/)
    expect(cell.querySelector('img, svg')).toBeNull()
    const unklar = fact(container, 'hdi', 'Zertifizierung') as HTMLElement
    expect(unklar.textContent).toContain('Zuordnung unklar (BZSt, Stand 23.12.2026)')
    expect(unklar.querySelector('ul')).toBeNull()
  })

  it('server-renders every provider with its details, without search or filter controls', () => {
    const html = renderToString(<AltersvorsorgedepotAnbieterPage />)
    expect(html).not.toContain('Sortieren nach')
    expect(html).not.toContain('<select')
    expect(html).not.toContain('type="search"')
    expect(html.match(/<details class="avd-anbieter">/g)).toHaveLength(104)
    expect(html.indexOf('id="apobank"')).toBeLessThan(html.indexOf('id="zurich"'))
    expect(html).toContain('id="ing"')
  })

  it('states the same counts in the overview, the list and the FAQ', () => {
    const count = (status: string) => anbieterTable.rows.filter((r) => r.status === status).length
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    expect(Array.from(container.querySelectorAll('.avd-status dt'), (dt) => dt.textContent)).toEqual([
      '0 Abschließbar', `${count('waitlist')} Warteliste`, `${count('announced')} Angekündigt`, `${count('rumoured')} Unbestätigt`,
    ])
    const types = Array.from(container.querySelectorAll('.avd-typen li'), (li) => li.textContent ?? '')
    expect(types).toHaveLength(anbieterTable.typGruppen.length)
    anbieterTable.typGruppen.forEach((name, i) => {
      const rows = anbieterTable.rows.filter((r) => r.typ_gruppe === name)
      expect(types[i]).toContain(`${name} ${rows.length} Anbieter`)
      expect(types[i]).toContain(`${rows.filter((r) => r.status === 'waitlist').length} mit Warteliste`)
    })
    const faqAnswer = anbieterFaq.find((f) => f.q === 'Welche Anbieter haben ein Altersvorsorgedepot angekündigt?')?.a ?? ''
    expect(faqAnswer).toContain(
      `${anbieterTable.rows.length} Anbieter: ${count('waitlist')} mit Warteliste oder Vormerkung, ` +
      `${count('announced')} mit angekündigtem Angebot oder Zertifikat und ${count('rumoured')} unbestätigte Einträge`,
    )
  })

  it('attaches each longer provider text to an existing provider', () => {
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    for (const [slug, text] of Object.entries(anbieterTexte)) {
      expect(fact(container, slug, 'Zusammenfassung')?.textContent, slug).toBe(text)
    }
  })

  it('renders the visible FAQ from faq-anbieter.json', () => {
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    const questions = Array.from(container.querySelectorAll('.faq-item h3'), (h) => h.textContent)
    expect(questions).toEqual(anbieterFaq.map((f) => f.q))
  })

  it('has no ranking words in the overview and the list', () => {
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    for (const selector of ['.avd-status', '.avd-typen', '.avd-punkte', '.avd-liste']) {
      const text = container.querySelector(selector)?.textContent ?? ''
      expect(text, selector).not.toBe('')
      expect(text, selector).not.toMatch(/Testsieger|Empfehlung|für dich geeignet|passt zu dir|\bTop\b|\bbeste/i)
    }
  })

  it('lists provider statements on children’s contracts and says the list is incomplete', () => {
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    expect(container.querySelector('#kindervertraege')).not.toBeNull()
    expect(container.querySelectorAll('.avd-kinder dt').length).toBeGreaterThan(0)
    expect(container.textContent).toContain('Das heißt nicht, dass er keine Kinderverträge anbietet')
  })

  it('links to the Frühstart anchor on the law page', () => {
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    const hrefs = Array.from(container.querySelectorAll('a'), (a) => a.getAttribute('href'))
    expect(hrefs).toContain('/altersvorsorgedepot-gesetz/#fruehstart-rente')
    expect(hrefs).toContain('/altersvorsorgedepot-rechner/')
  })
})

describe('certificate count', () => {
  it.each([
    ['provider page', AltersvorsorgedepotAnbieterPage],
    ['law page', AltersvorsorgedepotGesetzPage],
  ])('%s does not date all certificates to 01.01.2027', (_, Page) => {
    const text = render(<Page />).container.textContent ?? ''
    expect(text).toContain('zertifiziert, davon 261 ab dem 01.01.2027 und eines (Upvest, 006843) bereits seit dem 10.12.2026 wirksam')
    expect(text).not.toMatch(/262[^.]*, die ab dem 01\.01\.2027/)
  })
})

describe('/altersvorsorgedepot-gesetz', () => {
  it('exposes #fruehstart-rente and links to the provider page and calculator', () => {
    const { container } = render(<AltersvorsorgedepotGesetzPage />)
    expect(container.querySelector('#fruehstart-rente')).not.toBeNull()
    const hrefs = Array.from(container.querySelectorAll('a'), (a) => a.getAttribute('href'))
    expect(hrefs).toContain('/altersvorsorgedepot-anbieter/')
    expect(hrefs).toContain('/altersvorsorgedepot-anbieter/#kindervertraege')
    expect(hrefs).toContain('/altersvorsorgedepot-rechner/')
  })

  it('covers the death case and the promulgated Frühstart-Rente', () => {
    const { container } = render(<AltersvorsorgedepotGesetzPage />)
    expect(container.querySelector('#todesfall')).not.toBeNull()
    const text = container.textContent ?? ''
    expect(text).toContain('BGBl. 2026 I Nr. 371')
    expect(text).not.toMatch(/Verkündung[^.]*steht noch aus/)
    expect(text).not.toMatch(/bereiten wir noch auf/)
    expect(text).toContain('Für Januar 2026 sind es 20 Euro, wenn das Kind am 31.12.2025 selbst sein 6. Lebensjahr vollendet hat, also am 01.01.2020 geboren ist')
    expect(text).toContain('Stirbt das Kind vor Vollendung des 18. Lebensjahres, muss die Frühstart-Rente nicht')
    expect(text).toContain('Wird vor dem 35. Geburtstag ein Vertrag abgeschlossen')
    expect(text).not.toContain('bis zum 35. Geburtstag')
    // § 9 Abs. 2: the contract alone is not enough, the application data must arrive in time too.
    expect(text).toContain('spätestens bis zum Ende des Kalendermonats, in dem das 35. Lebensjahr vollendet wird')
  })

  it('shows no draft markers', () => {
    const { container } = render(<AltersvorsorgedepotGesetzPage />)
    expect(container.textContent).not.toMatch(/Entwurf/)
  })

  it('renders the visible FAQ from faq-gesetz.json', () => {
    const { container } = render(<AltersvorsorgedepotGesetzPage />)
    const questions = Array.from(container.querySelectorAll('.faq-item h3'), (h) => h.textContent)
    expect(questions).toEqual(gesetzFaq.map((f) => f.q))
  })

  it('keeps the 120 € Mindesteigenbeitrag; only the old income-based calculation entfällt', () => {
    const { container } = render(<AltersvorsorgedepotGesetzPage />)
    const text = container.textContent ?? ''
    expect(text).toMatch(/mindestens 120 Euro im Jahr selbst einzahlst/)
    expect(text).toMatch(/Mindesteigenbeitrag 120 Euro: § 86 EStG/)
    expect(text).toMatch(/frühere Berechnung über einen Prozentsatz des Einkommens entfällt/)
    expect(text).not.toMatch(/Mindesteigenbeitrag[^.]{0,120}entfällt/i)
  })
})
