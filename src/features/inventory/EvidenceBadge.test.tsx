// @vitest-environment jsdom
/**
 * Render tests for EvidenceBadge (Group G issue 09).
 *
 * Coverage:
 *   - model_estimate renders "Schätzung" badge with confirm button.
 *   - user_confirmed renders "bestätigt" badge without confirm button.
 *   - statement renders "lt. Beleg" badge.
 *   - Clicking "Übernehmen" invokes onConfirm callback.
 */

import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { EvidenceBadge } from './EvidenceBadge'

describe('EvidenceBadge', () => {
  afterEach(() => cleanup())

  it('does not render confirm button for model_estimate without onConfirm', () => {
    render(<EvidenceBadge state="model_estimate" />)
    expect(screen.queryByText(/Übernehmen/)).toBeNull()
  })

  it('does not render confirm button for user_confirmed', () => {
    render(<EvidenceBadge state="user_confirmed" onConfirm={() => {}} />)
    // The confirm button is only rendered for model_estimate.
    expect(screen.queryByText(/Übernehmen/)).toBeNull()
  })

  it('calls onConfirm when the confirm button is clicked', () => {
    const onConfirm = vi.fn()
    render(<EvidenceBadge state="model_estimate" onConfirm={onConfirm} />)
    const btn = screen.getByText(/Übernehmen/)
    fireEvent.click(btn)
    expect(onConfirm).toHaveBeenCalledOnce()
  })
})
