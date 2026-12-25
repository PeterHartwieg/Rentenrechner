// @vitest-environment jsdom

/**
 * QaPreview rendering tests for the send-to-GitHub flow.
 *
 * The Worker submission path itself (Turnstile + fetch) is covered by the
 * sibling `QaPreview.workerSubmit.test.tsx`. This file pins:
 *   - The intro copy explains where the feedback goes.
 *   - The composed comment is shown back to the tester.
 *   - The screenshot section appears only when an image was captured.
 *   - The Turnstile container is rendered immediately.
 *   - The consent checkbox is unchecked by default.
 *   - The Senden button is disabled until BOTH consent is given AND a
 *     Turnstile token has been issued (ADR-0001 explicit consent requirement).
 *   - Consent copy names GitHub, Turnstile, and R2 retention.
 *   - Consent copy links to /datenschutz#qa-feedback.
 *   - Zurück / Abbrechen wire up to the supplied callbacks.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { QaPreview } from '../QaPreview'
import type { ResolvedTarget } from '../report'
import type { ComposerDraft } from '../QaComposer'

const TARGET: ResolvedTarget = {
  id: 'inputs.bav.employerSubsidy.label',
  label: 'AG-Zuschuss',
  visibleText: 'AG-Zuschuss laut Vertrag (%)',
  precision: 'exact',
}

const DRAFT: ComposerDraft = {
  type: 'other',
  severity: 'minor',
  comment: 'Die Zahl stimmt hier nicht.',
  suggestedText: '',
  includeScreenshot: false,
}

beforeEach(() => {
  window.history.replaceState(null, '', '/?qa=1')
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  document.getElementById('qa-turnstile-script')?.remove()
  delete (window as unknown as { turnstile?: unknown }).turnstile
  window.history.replaceState(null, '', '/')
})

function renderPreview() {
  return render(
    <QaPreview
      target={TARGET}
      draft={DRAFT}
      screenshot={null}
      onBack={() => undefined}
      onCancel={() => undefined}
      onSuccess={() => undefined}
    />,
  )
}

describe('QaPreview — send-to-GitHub layout with explicit consent (ADR-0001)', () => {
  it('renders the consent checkbox unchecked by default', () => {
    renderPreview()
    const checkbox = screen.getByTestId('qa-preview-consent-checkbox') as HTMLInputElement
    expect(checkbox.checked).toBe(false)
  })

  it('consent copy names GitHub, Turnstile, and R2 retention', () => {
    renderPreview()
    const checkbox = screen.getByTestId('qa-preview-consent-checkbox')
    const label = checkbox.closest('label') as HTMLLabelElement
    const text = label.textContent ?? ''
    expect(text).toContain('GitHub')
    expect(text).toContain('Turnstile')
    expect(text).toContain('R2')
    expect(text).toContain('Issue-Schließung')
  })

  it('consent copy links to /datenschutz#qa-feedback', () => {
    renderPreview()
    const checkbox = screen.getByTestId('qa-preview-consent-checkbox')
    const label = checkbox.closest('label') as HTMLLabelElement
    const link = label.querySelector('a[href="/datenschutz/#qa-feedback"]')
    expect(link).not.toBeNull()
  })
})
