// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { InventoryWizard } from './InventoryWizard'
import { createFreshOnboardingScenario } from './onboardingDraft'
import { ONBOARDING_LAUNCHER_PROPS } from './onboardingLauncher'

afterEach(cleanup)
describe('onboarding dialog keyboard behavior', () => {
  it.each(['profile', 'pension'] as const)('uses ModalSlot for %s and Escape restores focus to the opener', (initialStep) => {
    const opener = document.createElement('button')
    document.body.append(opener)
    opener.focus()
    const onDismiss = vi.fn()
    const { unmount } = render(<InventoryWizard scenario={createFreshOnboardingScenario()} mode="onboarding" initialStep={initialStep} onComplete={vi.fn()} onDismiss={onDismiss} />)
    const dialog = screen.getByRole('dialog')
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(dialog.classList.contains('rw-modal-slot__panel')).toBe(true)
    expect(document.body.style.overflow).toBe('hidden')
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(onDismiss).toHaveBeenCalledOnce()
    unmount()
    expect(document.activeElement).toBe(opener)
    expect(document.body.style.overflow).not.toBe('hidden')
    opener.remove()
  })

  it('wraps Tab and Shift+Tab; closed disclosures do not contain hidden inputs', () => {
    const { container } = render(<InventoryWizard scenario={createFreshOnboardingScenario()} mode="onboarding" onComplete={vi.fn()} onDismiss={vi.fn()} />)
    expect(screen.queryByLabelText('Rentenbeginn mit')).toBeNull()
    const last = screen.getByRole('button', { name: 'Weiter' })
    const first = screen.getByRole('button', { name: 'Angaben schließen' })
    expect(container.querySelector('.rw-modal-slot__backdrop')?.tagName).toBe('DIV')
    last.focus()
    fireEvent.keyDown(last, { key: 'Tab' })
    expect(document.activeElement).toBe(first)
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(last)
  })

  describe('QA-05: focus stays with the dialog', () => {
    const wizard = (onDismiss = vi.fn()) => <InventoryWizard scenario={createFreshOnboardingScenario()} mode="onboarding" onComplete={vi.fn()} onDismiss={onDismiss} />

    it('focuses the first field on open and after "Weiter"', () => {
      render(wizard())
      expect(document.activeElement).toBe(screen.getByLabelText('Dein Alter'))
      fireEvent.change(screen.getByLabelText('Dein Alter'), { target: { value: '45' } })
      fireEvent.change(screen.getByLabelText('Jahreseinkommen brutto (€)'), { target: { value: '50000' } })
      fireEvent.click(screen.getByRole('button', { name: 'Weiter' }))
      const active = document.activeElement as HTMLElement
      expect(screen.getByRole('dialog').contains(active)).toBe(true)
      expect(active.tagName).toMatch(/INPUT|SELECT/)
    })

    it('moves Tab from the page behind (or <body>) into the dialog', () => {
      const background = document.createElement('button')
      background.textContent = 'Hinweis'
      document.body.prepend(background)
      render(wizard())
      const dialog = screen.getByRole('dialog')
      const focused = document.activeElement as HTMLElement
      focused.blur()
      expect(document.activeElement).toBe(document.body)
      fireEvent.keyDown(document.body, { key: 'Tab' })
      expect(dialog.contains(document.activeElement)).toBe(true)
      background.focus()
      fireEvent.keyDown(background, { key: 'Tab', shiftKey: true })
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Weiter' }))
      background.remove()
    })

    it('returns focus to a launcher on screen when the opener was unmounted', async () => {
      vi.useFakeTimers()
      try {
        const opener = document.createElement('button')
        document.body.append(opener)
        opener.focus()
        const { unmount } = render(wizard())
        // The landing view (and its launch button) is replaced while the dialog is open.
        opener.remove()
        const launcher = document.createElement('button')
        Object.entries(ONBOARDING_LAUNCHER_PROPS).forEach(([key, value]) => launcher.setAttribute(key, value))
        document.body.append(launcher)
        fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
        unmount()
        await act(async () => { vi.runAllTimers() })
        expect(document.activeElement).toBe(launcher)
        launcher.remove()
      } finally {
        vi.useRealTimers()
      }
    })
  })
})
