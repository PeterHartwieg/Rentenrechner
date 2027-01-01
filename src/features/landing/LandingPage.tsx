import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { CSSProperties } from 'react'
import { ArrowRight, Check, ChevronDown, ChevronRight } from 'lucide-react'
import './LandingPage.css'
import { ProductIcon } from '../../ui/ProductIcon'
import type { ProductId } from '../../domain'
import { detectSavedMode, hasSavedPlan } from '../../app/useRoute'
import { JsonLd } from '../../seo/JsonLd'
import {
  buildHomeOrganizationJsonLd,
  buildHomeWebApplicationJsonLd,
  buildHomeWebSiteJsonLd,
} from '../../seo/organization'
import {
  buildCanonicalUrl,
  publicRouteRegistry,
  resolveTopicPreselection,
} from '../../seo/publicRouteRegistry'
import { HUB_CLUSTERS } from './hubClusters'
import type { HubCluster } from './hubClusters'
import { RULES_YEAR } from '../../rules'
import { germanDate } from '../../utils/format'
import { copy, resolveLang, DEFAULT_LANG } from '../../content/copy'
import type { CopyLang } from '../../content/copy'
import { QuickStartForm } from '../inventory/QuickStartForm'
import type { QuickStartAnswers } from '../../app/quickStart'
import { preloadRoute } from '../../app/pages'
import { ROUTES } from '../../app/useRoute'

const loadCalculator = () => void preloadRoute(ROUTES.home, 'combine')

/**
 * LandingChoice — payload fired by the form and the comparison link (and by the
 * `?topic=<slug>` auto-fire on first-time landing).
 *
 * `visibleProducts` (issue #13) is optional preselection metadata that the
 * caller may forward into the workspace (compare-mode) or the new plan
 * (combine-mode). It is `undefined` for plain clicks; only the
 * topic-preselection auto-fire path populates it.
 */
export type LandingChoice =
  | { kind: 'combine'; visibleProducts?: readonly ProductId[]; quickStart?: QuickStartAnswers }
  | { kind: 'compare'; visibleProducts?: readonly ProductId[] }

interface Props {
  onChoice: (choice: LandingChoice) => void
}

// Runtime language pilot (Slice 6): the UI language is derived from the URL
// `?lang` param read as an *external store*. Using useSyncExternalStore (rather
// than setState-in-effect) keeps SSR + the German SSG prerender in German and
// lets the client switch after hydration with no hydration mismatch.
const LANG_CHANGE_EVENT = 'rw:langchange'

function subscribeLang(onChange: () => void): () => void {
  window.addEventListener('popstate', onChange)
  window.addEventListener(LANG_CHANGE_EVENT, onChange)
  return () => {
    window.removeEventListener('popstate', onChange)
    window.removeEventListener(LANG_CHANGE_EVENT, onChange)
  }
}

const getLangSnapshot = (): CopyLang => resolveLang(window.location.search)
const getServerLangSnapshot = (): CopyLang => DEFAULT_LANG

function subscribeSavedMode(onChange: () => void): () => void {
  window.addEventListener('storage', onChange)
  return () => window.removeEventListener('storage', onChange)
}

const getServerSavedSnapshot = () => false

/** Clusters a phone shows before "Mehr Themen"; wider screens show them all. */
const PHONE_CLUSTERS = 2

/** The made-up example, top layer first. Each layer is drawn to scale. */
const EXAMPLE_LAYERS = [
  { id: 'bav', kind: 'bav', amount: 200 },
  { id: 'etf', kind: 'etf', amount: 350 },
  { id: 'pension', kind: 'grv', amount: 1900 },
] as const

const TRUST_KEYS = ['landing.trust.free', 'landing.trust.signup', 'landing.trust.ads'] as const

function HubClusterCard({ cluster, phoneExtra }: { cluster: HubCluster; phoneExtra: boolean }) {
  return (
    <section className={`landing-hub-cluster${phoneExtra ? ' landing-hub-cluster--extra' : ''}`}>
      <h3 className="landing-hub-cluster-heading">{cluster.heading}</h3>
      <ul className="landing-hub-links">
        {cluster.links.map((link) => (
          <li key={link.href}>
            <a href={link.href} className="landing-hub-link">
              {link.label}
              <ChevronRight size={16} aria-hidden="true" />
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * One question, answered from two fields, next to a static example of the
 * result, drawn as a stack of income sources. Whoever has a plan gets one button
 * to it instead of the form. Below: the topic hub and who runs the site. The example never consumes
 * or modifies personal state.
 *
 * Topic preselection (issue #13): on mount the page reads `?topic=<slug>`
 * from `window.location.search`. If the slug matches a registered route's
 * `preselection` AND `detectSavedMode()` returns `null` (first-time visitor,
 * no saved workspace), the matching `LandingChoice` is auto-fired. Returning
 * users are never overridden — saved state always wins (PRD US-18).
 *
 * Inline JSON-LD (issue #03): `WebSite` + `Organization` + `WebApplication`.
 * All three blocks are emitted via the typed `<JsonLd>` component into the
 * page body so the SSG prerender output already carries them.
 */
export function LandingPage({ onChoice }: Props) {
  const route = publicRouteRegistry['/']
  const canonical = buildCanonicalUrl('/')

  // Runtime language pilot (Slice 6): `?lang` read as an external store (see the
  // module-level helpers). `t` reads the catalog with an explicit German
  // fallback for untranslated keys.
  const lang = useSyncExternalStore(subscribeLang, getLangSnapshot, getServerLangSnapshot)
  const t = (key: string) => copy.text(key, lang)
  const [allTopics, setAllTopics] = useState(false)
  const planSaved = useSyncExternalStore(subscribeSavedMode, hasSavedPlan, getServerSavedSnapshot)
  const exampleCurrency = new Intl.NumberFormat(lang === 'en' ? 'en-GB' : 'de-DE', {
    style: 'currency', currency: 'EUR', maximumFractionDigits: 0,
  })

  function switchLang(next: CopyLang) {
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    if (next === DEFAULT_LANG) url.searchParams.delete('lang')
    else url.searchParams.set('lang', next)
    window.history.replaceState(null, '', url.toString())
    window.dispatchEvent(new Event(LANG_CHANGE_EVENT))
  }


  // Auto-fire-once guard (issue #13): useEffect deps are stable (`onChoice` is
  // the only referenced value) but React 19 strict-mode runs effects twice in
  // dev. The ref ensures we never double-fire `onChoice` if the component
  // re-renders.
  const autoFiredRef = useRef(false)

  useEffect(() => {
    if (autoFiredRef.current) return
    if (typeof window === 'undefined') return
    // Returning users: saved state always wins. Never override on `?topic=`.
    if (detectSavedMode() !== null) return
    const preselection = resolveTopicPreselection(window.location.search)
    if (!preselection) return
    autoFiredRef.current = true
    if (preselection.mode === 'compare') {
      onChoice({ kind: 'compare', visibleProducts: preselection.visibleProducts })
    } else {
      onChoice({ kind: 'combine', visibleProducts: preselection.visibleProducts })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="landing-shell landing-shell--editorial">
      {/* Hero and a clearly labelled, static result example. */}
      <section className="landing-band landing-band--tint landing-top">
        <div className="landing-hero">
          <h1 className="landing-headline">{t('landing.hero.heading')}</h1>
          <p className="landing-subline">{t('landing.hero.lead')}</p>

          <div className="landing-start">
            {planSaved ? (
              <button type="button" className="landing-btn" onClick={() => onChoice({ kind: 'combine' })}>
                <span>{t('landing.cta.resume')}</span>
                <ArrowRight size={20} aria-hidden="true" />
              </button>
            ) : (
              <QuickStartForm lang={lang} onStart={loadCalculator} onSubmit={(quickStart) => onChoice({ kind: 'combine', quickStart })} />
            )}
          </div>

          <ul className="landing-trust">
            {TRUST_KEYS.map((key) => (
              <li key={key}><Check size={16} aria-hidden="true" />{t(key)}</li>
            ))}
          </ul>
          <button type="button" className="landing-compare" onClick={() => onChoice({ kind: 'compare' })}>
            {t('landing.cta.compare')}
          </button>
        </div>

        <aside className="landing-example" aria-label={t('landing.example.aria')}>
          <h2 className="landing-example-heading">{t('landing.example.heading')}</h2>
          <p className="landing-example-total">{t('landing.example.total')}</p>
          <p className="landing-example-label">
            {t('landing.example.label')}<br />
            <span>{t('landing.example.basis')}</span>
          </p>
          <dl className="landing-example-stack">
            {EXAMPLE_LAYERS.map(({ id, kind, amount }) => (
              <div key={id} className={`landing-example-layer landing-example-layer--${id}`} style={{ '--share': amount } as CSSProperties}>
                <dt><ProductIcon kind={kind} size="sm" />{t(`landing.example.${id}`)}</dt>
                <dd>{exampleCurrency.format(amount)}</dd>
              </div>
            ))}
          </dl>
          <p className="landing-example-note">{t('landing.example.note')}</p>
        </aside>
      </section>

      {/* Topic-page hub — issue #03. Five clusters, 12 anchors. */}
      <section className="landing-band">
        <div className="landing-heading-row">
          <h2 id="landing-hub-heading" className="landing-heading">{t('landing.hub.heading')}</h2>
          <a href="/artikel/" className="landing-all-link">{t('landing.hub.all')}</a>
        </div>
        <nav
          className={`landing-hub${allTopics ? ' landing-hub--all' : ''}`}
          aria-labelledby="landing-hub-heading"
        >
          {HUB_CLUSTERS.slice(0, PHONE_CLUSTERS).map((cluster) => <HubClusterCard key={cluster.heading} cluster={cluster} phoneExtra={false} />)}
          <button
            type="button"
            className="landing-hub-more"
            aria-expanded={allTopics}
            onClick={() => setAllTopics((open) => !open)}
          >
            {t('landing.hub.more')}
            <ChevronDown size={18} aria-hidden="true" />
          </button>
          {HUB_CLUSTERS.slice(PHONE_CLUSTERS).map((cluster) => <HubClusterCard key={cluster.heading} cluster={cluster} phoneExtra />)}
        </nav>
      </section>

      <section className="landing-band landing-band--tint landing-about" aria-labelledby="landing-about-heading">
        <h2 id="landing-about-heading" className="landing-heading">{t('landing.about.kicker')}</h2>
        <p>
          Ein Einzelprojekt von Peter Hartwieg. Keine Werbung, keine Provisionen.
          {' '}<a href="#unterstuetzen">Projekt unterstützen</a>
        </p>
        <p>
          Der Quellcode steht unter PolyForm Noncommercial 1.0.0 offen.
          Versicherungs­makler, Anlageberater und Arbeitgeber
          brauchen eine separate kommerzielle Lizenz.
        </p>
        <div className="landing-meta">
          {/* Visible "Stand" line for JSON-LD `dateModified` (Google structured-data
              guideline: every JSON-LD field must have a visible counterpart). */}
          <p className="landing-stand">
            Stand: {germanDate(route.dateModified)} · Werte für Deutschland {RULES_YEAR}
          </p>
          {/* Runtime language pilot (Slice 6): display-only DE/EN switch. Exports
              and legal text stay German; this only re-renders catalog strings. */}
          <div className="landing-lang-switch" role="group" aria-label="Sprache / Language">
            {([['de', 'Deutsch'], ['en', 'English']] as const).map(([code, label]) => (
              <button key={code} type="button" aria-pressed={lang === code} onClick={() => switchLang(code)}>
                {label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Inline JSON-LD (issue #03): WebSite + Organization + WebApplication. */}
      <JsonLd data={buildHomeWebSiteJsonLd(canonical)} />
      <JsonLd data={buildHomeOrganizationJsonLd(canonical)} />
      <JsonLd
        data={buildHomeWebApplicationJsonLd({
          canonical,
          title: route.title,
          summary: route.summary,
          dateModified: route.dateModified,
        })}
      />
    </div>
  )
}
