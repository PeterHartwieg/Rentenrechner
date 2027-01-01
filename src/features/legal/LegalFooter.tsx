import { useEffect, useRef } from 'react'
import type { Route } from '../../app/useRoute'
import { ROUTES } from '../../app/useRoute'
import './legal.css'
import { useFeedbackTarget } from '../qa-feedback/useFeedbackTarget'
import { RouteLink } from '../../ui/chrome/RouteLink'
import { StatusBar } from '../../ui/chrome/StatusBar'
import {
  ARTICLES_ITEM,
  COMPARE_ITEM,
  INPUTS_ITEM,
  PLAN_ITEM,
  TOPIC_GROUPS,
} from '../../ui/chrome/navItems'
import { ProjectSupport } from './ProjectSupport'

interface Props {
  navigate: (target: Route) => void
}

/**
 * The site footer, rendered once by AppShell on every route: the not-advice
 * line, the calculators and legal links, and every topic page folded away.
 * The topic links stay in the markup, so crawlers see them on every page.
 */
export function LegalFooter({ navigate }: Props) {
  const supportRef = useRef<HTMLDetailsElement>(null)

  // Links to `#unterstuetzen` point into the folded support block. Not every
  // browser unfolds a <details> for a fragment, so do it here.
  useEffect(() => {
    function revealSupport() {
      const support = supportRef.current
      if (!support || window.location.hash !== '#unterstuetzen') return
      support.open = true
      support.scrollIntoView?.()
    }
    revealSupport()
    window.addEventListener('hashchange', revealSupport)
    return () => window.removeEventListener('hashchange', revealSupport)
  }, [])

  const { targetProps: containerTargetProps } = useFeedbackTarget({
    id: 'legal.footer.container',
    label: 'Rechtlicher Footer',
    precision: 'section',
  })
  const { targetProps: impressumLinkProps } = useFeedbackTarget({
    id: 'legal.footer.impressum',
    label: 'Footer-Link Impressum',
  })
  const { targetProps: datenschutzLinkProps } = useFeedbackTarget({
    id: 'legal.footer.datenschutz',
    label: 'Footer-Link Datenschutzerklärung',
  })
  const { targetProps: lizenzProps } = useFeedbackTarget({
    id: 'legal.footer.license',
    label: 'Footer Lizenzhinweis',
  })

  return (
    <footer className="app-footer" {...containerTargetProps}>
      <p className="app-footer-copy">
        Modellrechnung. Keine Anlage-, Steuer- oder Rechtsberatung.
      </p>

      <nav className="app-footer-directory" aria-label="Alle Seiten">
        <div className="app-footer-column">
          <p className="app-footer-heading">Rechner</p>
          <ul>
            {[PLAN_ITEM, COMPARE_ITEM, INPUTS_ITEM].map((item) => (
              <li key={item.id}>
                <RouteLink to={item.route} navigate={navigate}>{item.label}</RouteLink>
              </li>
            ))}
          </ul>
        </div>
        <div className="app-footer-column">
          <p className="app-footer-heading">Über RentenWiki.de</p>
          <ul>
            <li>
              <RouteLink to={ROUTES.methode} navigate={navigate}>Methode &amp; Quellen</RouteLink>
            </li>
            <li>
              <RouteLink to={ROUTES.impressum} navigate={navigate} {...impressumLinkProps}>
                Impressum
              </RouteLink>
            </li>
            <li>
              <RouteLink to={ROUTES.datenschutz} navigate={navigate} {...datenschutzLinkProps}>
                Datenschutz
              </RouteLink>
            </li>
            <li>
              <a
                href="/impressum/#lizenz"
                title="PolyForm Noncommercial 1.0.0 — kommerzielle Nutzung lizenzpflichtig"
                {...lizenzProps}
              >
                Lizenz
              </a>
            </li>
          </ul>
        </div>
        <details className="app-footer-topics">
          <summary>Alle Themen</summary>
          <ul>
            {TOPIC_GROUPS.flatMap((group) => group.links).map((link) => (
              <li key={link.label}>
                <RouteLink to={link.route} navigate={navigate}>{link.label}</RouteLink>
              </li>
            ))}
            <li>
              <RouteLink to={ARTICLES_ITEM.route} navigate={navigate}>Alle Artikel</RouteLink>
            </li>
          </ul>
        </details>
      </nav>

      <details ref={supportRef} className="app-footer-support">
        <summary>Projekt unterstützen</summary>
        <ProjectSupport />
      </details>

      <StatusBar />
    </footer>
  )
}
