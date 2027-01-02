// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest'
import { renderToString } from 'react-dom/server'
import { cleanup, render } from '@testing-library/react'
import { ArticleHubPage } from './ArticleHubPage'
import { publicRouteRegistry } from '../../seo/publicRouteRegistry'
import { HUB_CLUSTERS } from '../landing/hubClusters'

afterEach(() => {
  cleanup()
})

describe('ArticleHubPage — /artikel route content', () => {
  it('renders the registry H1 "Artikel"', () => {
    const { getByRole } = render(<ArticleHubPage />)
    expect(getByRole('heading', { level: 1 }).textContent).toBe(
      publicRouteRegistry['/artikel'].h1,
    )
  })

  it('shows German dates in the header and on the cards', () => {
    const { container } = render(<ArticleHubPage />)
    expect(container.querySelector('.hub-kicker')!.textContent).toContain(
      'zuletzt aktualisiert 02.01.2027',
    )
    expect(container.querySelector('.hub-card')!.textContent).toContain('Stand 01.01.2027')
  })

  it('links to every clustered route in the registry', () => {
    const { container } = render(<ArticleHubPage />)
    const links = Array.from(container.querySelectorAll('.hub-card-link')).map(
      (a) => a.getAttribute('href'),
    )
    for (const cluster of HUB_CLUSTERS) {
      for (const link of cluster.links) {
        // HUB_CLUSTERS hrefs carry a trailing slash; the rendered article cards
        // emit the same form so direct loads hit the with-slash path the CDN
        // serves natively.
        expect(links).toContain(link.href)
      }
    }
  })

  it('emits no inline JSON-LD (head pipeline owns the /artikel WebPage block)', () => {
    // The hub's WebPage JSON-LD is emitted into <head> by
    // `renderRouteHeadHtml('/artikel')` via the SSG prerender path. Emitting
    // a second copy inline would duplicate the schema and trip the
    // "single JSON-LD per route" invariant (`/` is the only route that
    // deliberately moves emission to the body — see `buildJsonLd`).
    const html = renderToString(<ArticleHubPage />)
    expect(html).not.toMatch(/application\/ld\+json/)
  })
})
