import type { ReactNode } from 'react'
import type { Route } from '../../app/useRoute'
import { ROUTES } from '../../app/useRoute'
import { RouteLink } from '../../ui/chrome/RouteLink'
import './legal.css'

interface Props {
  title: string
  navigate: (target: Route) => void
  children: ReactNode
}

/**
 * Content wrapper for legal pages (Impressum, Datenschutz): a back-link and
 * the article. AppShell supplies the header, the `<main>` landmark and the
 * site footer with the Impressum / Datenschutz cross-links.
 */
export function LegalLayout({ title, navigate, children }: Props) {
  return (
    <div className="legal-page">
      <RouteLink to={ROUTES.home} navigate={navigate} className="legal-back-link">
        ← Zurück zum Rechner
      </RouteLink>
      <article className="legal-article">
        <h1>{title}</h1>
        {children}
      </article>
    </div>
  )
}
