// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { activeRules } from '../../rules'
import { publicRouteRegistry, SITE_ORIGIN, type PublicRoute } from '../../seo/publicRouteRegistry'
import { PRERENDER_COMPONENTS } from '../../seo/prerenderRoutes'
import { generateSitemap } from '../../seo/sitemap'
import { HUB_CLUSTERS } from '../landing/hubClusters'
import { AltersvorsorgedepotAnbieterPage } from './AltersvorsorgedepotAnbieterPage'
import { AltersvorsorgedepotGesetzPage } from './AltersvorsorgedepotGesetzPage'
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
  it('renders all 104 rows from .rows in the default order', () => {
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    const rows = container.querySelectorAll('.anbieter-table tbody tr')
    expect(rows).toHaveLength(104)
    expect(container.querySelectorAll('.anbieter-card')).toHaveLength(104)
    expect(rows[0].id).toBe('apobank')
    expect(container.textContent).not.toMatch(/Entwurf, nicht veröffentlicht|· Entwurf/)
  })

  it('exposes the anchors the copy and ArticleLayout rely on', () => {
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    for (const id of ['anbietertabelle', 'methode', 'changelog', 'fuer-wen', 'fuer-wen-riester', 'fuer-wen-auszahlung']) {
      expect(container.querySelector(`#${id}`), id).not.toBeNull()
    }
  })

  it('uses plain /go/ links with nofollow and no Werbelink', () => {
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    const links = Array.from(container.querySelectorAll<HTMLAnchorElement>('.anbieter-table a[href^="/go/"]'))
    expect(links).toHaveLength(81)
    for (const a of links) {
      expect(a.getAttribute('rel')).toBe('nofollow noopener')
      expect(a.getAttribute('aria-label')).toMatch(/^Zur Anbieterseite von .+ \(externe Seite\)$/)
    }
    expect(container.querySelector('.anbieter-legend')).toBeNull()
    expect(container.querySelectorAll('.anbieter-werbelink')).toHaveLength(0)
  })

  it('shows the cost type in every cost cell that has a number, k. A. otherwise', () => {
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    const costCells = Array.from(container.querySelectorAll('.anbieter-table tbody tr'), (tr) => tr.children[7])
    const withNumber = costCells.filter((td) => td.querySelector('.anbieter-num'))
    expect(withNumber).toHaveLength(15)
    for (const td of withNumber) expect(td.querySelector('.anbieter-cost-art')?.textContent).toBeTruthy()
    for (const td of costCells.filter((c) => !c.querySelector('.anbieter-num'))) {
      expect(td.textContent).toBe('k. A.')
    }
    expect(container.textContent).toContain('Grundlagen unterschiedlich, nicht direkt vergleichbar')
  })

  it('shows a stated minimum that is no yearly amount instead of k. A.', () => {
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    const cell = (slug: string) => container.querySelector(`#${slug}`)?.children[9].textContent ?? ''
    expect(cell('flatex')).toMatch(/^Sparrate ab 1\s€Für Zulagen gesetzlich/)
    expect(cell('lv1871')).toMatch(/^25\s€ im Monat \(× 12 = 300\s€ im Jahr\)/)
    expect(cell('quirion')).toMatch(/^k\. A\./)
    for (const row of anbieterTable.rows.filter((r) => r.mindestbeitrag !== null)) {
      expect(cell(row.slug), row.slug).not.toContain('k. A.')
    }
  })

  it('states the 120 € statutory Mindesteigenbeitrag, not that it entfällt', () => {
    expect(activeRules.altersvorsorgedepot.minimumOwnContributionAnnual).toBe(120)
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    const text = container.textContent ?? ''
    expect(text).toMatch(/Mindesteigenbeitrag von 120 Euro im Jahr/)
    expect(text).toMatch(/Für Zulagen gesetzlich: 120\s€ im Jahr/)
    expect(text).not.toMatch(/Mindesteigenbeitrag[^.]{0,120}entfällt/i)
  })

  it('sorts and filters on the client, with nulls last and a reset', () => {
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    const table = container.querySelector('.anbieter-table') as HTMLElement
    fireEvent.click(within(table).getByRole('button', { name: /Laufende Kosten/ }))
    const first = container.querySelector('.anbieter-table tbody tr') as HTMLElement
    expect(first.id).toBe('quirion')
    expect(screen.getByText(/Sortiert nach Laufende Kosten, aufsteigend\. Einträge ohne Angabe stehen am Ende\./)).toBeTruthy()

    fireEvent.click(screen.getByLabelText(/^Versicherer \(46\)/))
    expect(container.querySelectorAll('.anbieter-table tbody tr')).toHaveLength(46)
    expect(screen.getByText(/46 von 104 Anbietern/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Alle anzeigen' }))
    expect(container.querySelectorAll('.anbieter-table tbody tr')).toHaveLength(104)
  })

  it('finds a provider by certified product name and resets the search', () => {
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    const slugs = () => Array.from(container.querySelectorAll('.anbieter-table tbody tr'), (tr) => tr.id)
    const input = screen.getByRole('searchbox', { name: /Anbieter oder Produkt suchen/ })
    fireEvent.change(input, { target: { value: 'metallrente' } })
    expect(slugs()).toEqual(['allianz', 'deutsche-bank-dws'])
    expect(screen.getByText(/2 von 104 Anbietern/)).toBeTruthy()
    fireEvent.change(input, { target: { value: 'gibt es nicht' } })
    expect(screen.getByText(/Keine Einträge für diese Auswahl/)).toBeTruthy()
    fireEvent.click(screen.getAllByRole('button', { name: 'Alle anzeigen' })[0])
    expect(slugs()).toHaveLength(104)
    expect((input as HTMLInputElement).value).toBe('')
  })

  it('collapses long certificate lists and leaves short ones open', () => {
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    const long = container.querySelector('#baader-bank details') as HTMLDetailsElement
    const count = anbieterTable.rows.find((r) => r.slug === 'baader-bank')?.zertifikat_nr.length
    expect(long.open).toBe(false)
    expect(long.querySelector('summary')?.textContent).toBe(`${count} Zertifikate anzeigen`)
    expect(long.querySelectorAll('li')).toHaveLength(count ?? 0)
    expect(container.querySelector('#comdirect details')).toBeNull()
    expect(container.querySelectorAll('#comdirect .anbieter-zert-list li')).toHaveLength(2)
  })

  it('renders a neutral, unsortable Zertifizierung column and card row', () => {
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    const headers = Array.from(container.querySelectorAll('.anbieter-table thead th'))
    const zertHeader = headers.find((th) => th.textContent === 'Zertifizierung')
    expect(zertHeader).toBeTruthy()
    expect(zertHeader?.querySelector('button')).toBeNull()
    expect(zertHeader?.getAttribute('aria-sort')).toBeNull()
    expect(screen.queryByRole('option', { name: /Zertifizierung/ })).toBeNull()
    expect(container.querySelectorAll('.anbieter-filter legend')).toHaveLength(2)

    const col = headers.indexOf(zertHeader as Element)
    const tr = container.querySelector('#trade-republic') as HTMLElement
    const cell = tr.children[col]
    expect(cell.textContent).toContain('zertifiziert (BZSt, Stand 23.12.2026)')
    expect(cell.textContent).toContain('Nr. 006622: TRB_AVD_SE_2701')
    expect(cell.querySelector('.anbieter-small')?.textContent).toMatch(/interne Kürzel/)
    expect(cell.querySelector('img, svg')).toBeNull()
    const unklar = (container.querySelector('#hdi') as HTMLElement).children[col]
    expect(unklar.textContent).toContain('Zuordnung unklar (BZSt, Stand 23.12.2026)')
    expect(unklar.querySelector('ul')).toBeNull()

    const card = Array.from(container.querySelectorAll('.anbieter-card'))
      .find((c) => c.querySelector('h3')?.textContent === 'Trade Republic') as HTMLElement
    const cardRow = Array.from(card.querySelectorAll('.anbieter-card-row'))
      .find((r) => r.querySelector('dt')?.textContent === 'Zertifizierung')
    expect(cardRow?.querySelector('dd')?.textContent).toContain('Nr. 006622: TRB_AVD_SE_2701')
  })

  it('server-renders the default order without sort or filter controls', () => {
    const html = renderToString(<AltersvorsorgedepotAnbieterPage />)
    expect(html).not.toContain('Sortieren nach')
    expect(html).not.toContain('type="checkbox"')
    expect(html).not.toContain('type="search"')
    expect(html.indexOf('id="apobank"')).toBeLessThan(html.indexOf('id="zurich"'))
  })

  it('states the same status counts as the table rows (summary and FAQ)', () => {
    const count = (status: string) => anbieterTable.rows.filter((r) => r.status === status).length
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    const text = container.textContent ?? ''
    expect(text).toContain(`Warteliste oder Vormerkung: ${count('waitlist')} Anbieter`)
    expect(text).toContain(`Angekündigt: ${count('announced')} Anbieter`)
    expect(text).toContain(`Unbestätigt: ${count('rumoured')} Einträge`)
    const faqAnswer = anbieterFaq.find((f) => f.q === 'Welche Anbieter haben ein Altersvorsorgedepot angekündigt?')?.a ?? ''
    expect(faqAnswer).toContain(
      `${anbieterTable.rows.length} Anbieter: ${count('waitlist')} mit Warteliste oder Vormerkung, ` +
      `${count('announced')} mit angekündigtem Angebot oder Zertifikat und ${count('rumoured')} unbestätigte Einträge`,
    )
  })

  it('renders the visible FAQ from faq-anbieter.json', () => {
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    const questions = Array.from(container.querySelectorAll('.faq-item h3'), (h) => h.textContent)
    expect(questions).toEqual(anbieterFaq.map((f) => f.q))
  })

  it('has no ranking words in the table section', () => {
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    const text = container.querySelector('.anbieter-tabelle')?.textContent ?? ''
    expect(text).not.toMatch(/Testsieger|Empfehlung|für dich geeignet|passt zu dir|\bTop\b|bester/i)
  })

  it('lists provider statements on children’s contracts and says the list is incomplete', () => {
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    expect(container.querySelector('#kindervertraege')).not.toBeNull()
    expect(container.querySelectorAll('.kindervertraege tbody tr').length).toBeGreaterThan(0)
    expect(container.textContent).toContain('Das heißt nicht, dass er keine Kinderverträge anbietet')
  })

  it('links to the Frühstart anchor on the law page', () => {
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    const hrefs = Array.from(container.querySelectorAll('a'), (a) => a.getAttribute('href'))
    expect(hrefs).toContain('/altersvorsorgedepot-gesetz/#fruehstart-rente')
    expect(hrefs).toContain('/altersvorsorgedepot-rechner/')
  })

  it('unfolds every card for print and folds only those the reader had closed', () => {
    const { container } = render(<AltersvorsorgedepotAnbieterPage />)
    const cards = container.querySelectorAll<HTMLDetailsElement>('.anbieter-card-details')
    expect(cards).toHaveLength(106)
    cards[1].open = true
    fireEvent(window, new Event('beforeprint'))
    fireEvent(window, new Event('beforeprint'))
    expect(container.querySelectorAll('.anbieter-tabelle details:not([open])')).toHaveLength(0)
    fireEvent(window, new Event('afterprint'))
    expect(Array.from(cards).filter((card) => card.open)).toEqual([cards[1]])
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
