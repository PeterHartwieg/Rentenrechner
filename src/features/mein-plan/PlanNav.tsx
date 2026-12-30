import { useEffect, useRef, useState, type RefObject } from 'react'
import type { IncomeByAge } from '../../app/incomeByAge'
import { scrollToElement } from '../../app/viewTransition'
import { formatCurrency } from '../../utils/format'
import { sourceColor } from './planColors'

/** The parts of the result page, in reading order. The ids are anchors in the markup. */
const SECTIONS = [
  { id: 'ergebnis', label: 'Ergebnis' },
  { id: 'vorsorge', label: 'Vorsorge' },
  { id: 'angaben', label: 'Angaben' },
  { id: 'erweitert', label: 'Mehr' },
] as const

/** The last section that has reached the upper part of the window. */
function sectionInView(): string {
  if (window.scrollY < 80) return SECTIONS[0].id
  const line = window.innerHeight * 0.3
  return SECTIONS.findLast(({ id }) => {
    const section = document.getElementById(id)
    return section !== null && section.getBoundingClientRect().top <= line
  })?.id ?? SECTIONS[0].id
}

export interface PlanNavProps {
  /** The figures at the top; while they are out of view the bar repeats them. */
  watch: RefObject<HTMLDivElement | null>
  /** "Mehr" leads to a closed section; open it on the way. */
  onOpenAdvanced: () => void
  /** Absent while the result is open. */
  figures?: {
    total: number
    gap: number | null
    sources: IncomeByAge['sources']
    amounts: Record<string, number>
  }
}

/**
 * Stays at the top of the page: jumps to a section, and keeps the answer in
 * view while a contract or a personal detail further down is being changed.
 */
export function PlanNav({ watch, onOpenAdvanced, figures }: PlanNavProps) {
  const [pinned, setPinned] = useState(false)
  const [current, setCurrent] = useState<string>('ergebnis')
  const hasFigures = figures !== undefined

  useEffect(() => {
    const element = watch.current
    if (!element || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) =>
      setPinned(!entry.isIntersecting && entry.boundingClientRect.top < 0))
    observer.observe(element)
    return () => observer.disconnect()
  }, [watch, hasFigures])

  // Someone who picked a section stays on it until they scroll on their own: next
  // to each other, or at the end of the page, its position alone would not tell.
  const picked = useRef(false)
  useEffect(() => {
    const update = () => { if (!picked.current) setCurrent(sectionInView()) }
    const release = () => { picked.current = false }
    const own = ['wheel', 'touchmove', 'keydown', 'pointerdown'] as const
    window.addEventListener('scroll', update, { passive: true })
    for (const type of own) window.addEventListener(type, release, { passive: true })
    return () => {
      window.removeEventListener('scroll', update)
      for (const type of own) window.removeEventListener(type, release)
    }
  }, [])

  const missing = figures?.gap && figures.gap > 0.5 ? figures.gap : 0
  const scale = Math.max(1, (figures?.total ?? 0) + missing)
  return (
    <nav className="plan-nav" aria-label="Auf dieser Seite" data-pinned={pinned && figures ? '' : undefined}>
      <ul>
        {SECTIONS.map(({ id, label }) => <li key={id}>
          <a href={`#${id}`} aria-current={current === id ? 'location' : undefined} onClick={(event) => {
            event.preventDefault()
            picked.current = true
            setCurrent(id)
            if (id === 'erweitert') onOpenAdvanced()
            const section = document.getElementById(id)
            // The section takes the focus, so the keyboard continues there.
            const target = section?.querySelector<HTMLElement>(':scope > summary') ?? section
            target?.focus({ preventScroll: true })
            scrollToElement(id === 'ergebnis' ? document.querySelector('.plan-page') : section)
          }}>{label}</a>
        </li>)}
      </ul>
      {/* A repetition of figures already on the page, so it stays out of the
          accessibility tree. */}
      {figures && <p className="plan-nav__figures" aria-hidden="true">
        <strong>{formatCurrency(figures.total)}</strong>
        {figures.gap !== null && <span>{missing > 0 ? 'Lücke' : 'Über Wunsch'} {formatCurrency(Math.abs(figures.gap))}</span>}
      </p>}
      {figures && <div className="plan-nav__mix" aria-hidden="true">
        {figures.sources.map((source) => <i key={source.key} style={{
          width: `${(Math.max(0, figures.amounts[source.key] ?? 0) / scale) * 100}%`, background: sourceColor(source),
        }} />)}
      </div>}
    </nav>
  )
}
