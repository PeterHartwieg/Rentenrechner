// @vitest-environment jsdom
/**
 * Tests for shared inventory field primitives (issue 10).
 *
 * Coverage:
 *   toNumber  — safe string-to-number with fallback
 *   InvField  — labelled wrapper rendering
 *   InvNumber — numeric input with commit-on-blur/Enter semantics
 *   InvSelect — select wrapped in shell div
 *   InvText   — text input wrapped in shell div
 *   Shared option tables — DFW_OPTIONS, PAYOUT_OPTIONS_FULL, PAYOUT_OPTIONS_NO_KAPITAL
 */

import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { InvField, InvNumber, InvSelect, InvText } from './fields'

afterEach(() => cleanup())

// ---------------------------------------------------------------------------
// Programmatic label association (issue #69)
// ---------------------------------------------------------------------------

describe('InvField — programmatic label association', () => {
  it('getByLabelText finds the InvNumber input by its label', () => {
    render(
      <InvField label="Vertragsbeginn">
        <InvNumber value={2020} onChange={() => {}} />
      </InvField>,
    )
    const input = screen.getByLabelText('Vertragsbeginn') as HTMLInputElement
    expect(input.tagName).toBe('INPUT')
    expect(input.type).toBe('number')
    expect(input.value).toBe('2020')
  })

  it('getByLabelText finds the InvSelect control by its label', () => {
    const OPTIONS = [
      { value: 'leibrente', label: 'Leibrente' },
      { value: 'zeitrente', label: 'Zeitrente' },
    ] as const
    render(
      <InvField label="Auszahlungsform">
        <InvSelect value="leibrente" options={OPTIONS} onChange={() => {}} />
      </InvField>,
    )
    const select = screen.getByLabelText('Auszahlungsform') as HTMLSelectElement
    expect(select.tagName).toBe('SELECT')
    expect(select.value).toBe('leibrente')
  })

  it('getByLabelText finds the InvText input by its label', () => {
    render(
      <InvField label="Anbieter">
        <InvText value="Allianz" onChange={() => {}} />
      </InvField>,
    )
    const input = screen.getByLabelText('Anbieter') as HTMLInputElement
    expect(input.tagName).toBe('INPUT')
    expect(input.type).toBe('text')
    expect(input.value).toBe('Allianz')
  })

  it('hint is wired via aria-describedby on the input control', () => {
    render(
      <InvField label="Monatsbeitrag" hint="Bruttobetrag eingeben">
        <InvNumber value={200} onChange={() => {}} />
      </InvField>,
    )
    const input = screen.getByLabelText('Monatsbeitrag')
    // the input itself should carry aria-describedby pointing to the hint paragraph
    const hintId = input.getAttribute('aria-describedby')
    expect(hintId).toBeTruthy()
    const hintEl = input.ownerDocument.getElementById(hintId!)
    expect(hintEl?.textContent).toBe('Bruttobetrag eingeben')
  })
})

// ---------------------------------------------------------------------------
// InvNumber
// ---------------------------------------------------------------------------

describe('InvNumber', () => {
  it('calls onChange during typing when value is valid', () => {
    const onChange = vi.fn()
    const { container } = render(<InvNumber value={0} onChange={onChange} />)
    const input = container.querySelector('input') as HTMLInputElement
    fireEvent.change(input, { target: { value: '100' } })
    expect(onChange).toHaveBeenCalledWith(100)
  })

  it('does not call onChange for empty input during typing', () => {
    const onChange = vi.fn()
    const { container } = render(<InvNumber value={5} onChange={onChange} />)
    const input = container.querySelector('input') as HTMLInputElement
    fireEvent.change(input, { target: { value: '' } })
    expect(onChange).not.toHaveBeenCalled()
  })

  it('commits value on blur', () => {
    const onChange = vi.fn()
    const { container } = render(<InvNumber value={0} onChange={onChange} />)
    const input = container.querySelector('input') as HTMLInputElement
    fireEvent.change(input, { target: { value: '77' } })
    onChange.mockClear()
    fireEvent.blur(input)
    // The draft '77' is committed — onChange fired again on blur
    expect(onChange).toHaveBeenCalledWith(77)
  })

  it('commits value on Enter key', () => {
    const onChange = vi.fn()
    const { container } = render(<InvNumber value={0} onChange={onChange} />)
    const input = container.querySelector('input') as HTMLInputElement
    fireEvent.change(input, { target: { value: '55' } })
    onChange.mockClear()
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onChange).toHaveBeenCalledWith(55)
  })
})
