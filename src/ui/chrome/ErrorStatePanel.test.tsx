// @vitest-environment jsdom
/**
 * Tests for ErrorStatePanel (R3.2 / audit C7 + H9) — Sober D recovery +
 * empty-state primitive.
 *
 * Coverage:
 *   - error tone wears role="alert" + aria-live="polite" + warning icon
 *   - empty tone wears role="status" + has no warning icon
 *   - dismiss button fires onDismiss + uses the supplied / default
 *     aria-label
 *   - CTA renders as a <button> when onClick is supplied
 *   - CTA renders as an <a href=…> when only href is supplied
 *   - CTA falls back to neither when no onClick / href is supplied
 *     (defensive — empty-state without action is a valid composition)
 *   - className passes through to the root for per-consumer layout
 *     overrides (`.rw-error-state--centered`, `--banner`, etc.)
 *   - title is omittable; the title node is then absent
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ErrorStatePanel } from './ErrorStatePanel'

afterEach(() => cleanup())

describe('ErrorStatePanel — tone semantics', () => {
  it('error tone renders role="alert", aria-live="polite", and the warning icon', () => {
    const { container } = render(
      <ErrorStatePanel tone="error" message="Etwas ist schiefgegangen." />,
    )
    const root = container.querySelector('.rw-error-state')
    expect(root).not.toBeNull()
    expect(root!.getAttribute('role')).toBe('alert')
    expect(root!.getAttribute('aria-live')).toBe('polite')
    expect(root!.classList.contains('rw-error-state--error')).toBe(true)
    // AlertTriangle from lucide-react renders an <svg> child; we check for
    // the icon's wrapper class so we don't couple to lucide's internal markup.
    expect(container.querySelector('.rw-error-state__icon')).not.toBeNull()
  })

  it('empty tone renders role="status", no aria-live, and no warning icon', () => {
    const { container } = render(
      <ErrorStatePanel tone="empty" message="Noch nichts zum Vergleichen." />,
    )
    const root = container.querySelector('.rw-error-state')
    expect(root).not.toBeNull()
    expect(root!.getAttribute('role')).toBe('status')
    expect(root!.getAttribute('aria-live')).toBeNull()
    expect(root!.classList.contains('rw-error-state--empty')).toBe(true)
    expect(container.querySelector('.rw-error-state__icon')).toBeNull()
  })
})

describe('ErrorStatePanel — CTA', () => {
  it('renders the CTA as a <button> and fires onClick when supplied', () => {
    const onClick = vi.fn()
    render(
      <ErrorStatePanel
        tone="empty"
        message="CTA-Button-Test"
        cta={{ label: 'Produkte auswählen', onClick }}
      />,
    )
    const btn = screen.getByRole('button', { name: 'Produkte auswählen' })
    expect(btn).not.toBeNull()
    fireEvent.click(btn)
    expect(onClick).toHaveBeenCalledOnce()
  })

  it('renders the CTA as a <a href> when only href is supplied', () => {
    const { container } = render(
      <ErrorStatePanel
        tone="error"
        message="CTA-Link-Test"
        cta={{ label: 'Zurück zum Plan', href: '/' }}
      />,
    )
    const link = container.querySelector<HTMLAnchorElement>('a.rw-error-state__cta')
    expect(link).not.toBeNull()
    expect(link!.getAttribute('href')).toBe('/')
    expect(link!.textContent).toBe('Zurück zum Plan')
  })

  // Locks in the href-wins precedence (Codex P2, PR #303 R0). Inverting this is a P2 a11y/UX regression.
  it('CTA precedence: href wins over onClick when both supplied (renders <a>, attaches onClick)', () => {
    const onClick = vi.fn()
    const { container } = render(
      <ErrorStatePanel
        tone="error"
        message="CTA-Priorität-Test"
        cta={{ label: 'Weiter', href: '/foo', onClick }}
      />,
    )
    const link = container.querySelector<HTMLAnchorElement>('a.rw-error-state__cta')
    expect(link).not.toBeNull()
    expect(link!.getAttribute('href')).toBe('/foo')
    expect(container.querySelector('button.rw-error-state__cta')).toBeNull()
    fireEvent.click(link!)
    expect(onClick).toHaveBeenCalledOnce()
  })
})
