// @vitest-environment jsdom
/**
 * Unit tests for NumberField — issue #04: Backspace cannot delete a lone "0".
 *
 * Coverage:
 *   - Pressing Backspace on a lone "0" clears the field (draft="") and does NOT
 *     reinject "0" via onCommit, so the field stays empty until the user types
 *     a replacement or blurs (which reverts to the prior engine value without
 *     calling onCommit).
 *   - Blurring an empty draft does not call onCommit (engine value is preserved).
 *   - Blurring a valid draft does call onCommit with that value.
 *   - onChange emits numbers; clearing emits null only with allowEmpty.
 */

import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { NumberField } from './NumberField'

describe('NumberField — Backspace / lone-zero clearing (#04)', () => {
  afterEach(() => cleanup())

  it('does not call onCommit when blurring an empty draft (Backspace on lone 0)', () => {
    const onCommit = vi.fn()
    render(
      <NumberField label="Test" value={0} onCommit={onCommit} />,
    )
    const input = screen.getByRole('spinbutton')

    // Simulate the user pressing Backspace on "0": browser fires change with ""
    fireEvent.change(input, { target: { value: '' } })
    // Blur without typing a replacement
    fireEvent.blur(input)

    // onCommit must NOT be called — the engine value stays at 0, field just
    // reverts its display to "0" (draft cleared to null).
    expect(onCommit).not.toHaveBeenCalled()
  })

  it('calls onCommit with the new value when a valid replacement is typed after clearing', () => {
    const onCommit = vi.fn()
    render(
      <NumberField label="Test" value={0} onCommit={onCommit} />,
    )
    const input = screen.getByRole('spinbutton')

    // Clear then type "500"
    fireEvent.change(input, { target: { value: '' } })
    fireEvent.change(input, { target: { value: '500' } })
    fireEvent.blur(input)

    expect(onCommit).toHaveBeenCalledOnce()
    expect(onCommit).toHaveBeenCalledWith('500')
  })

  it('calls onCommit when blurring a valid non-zero draft', () => {
    const onCommit = vi.fn()
    render(
      <NumberField label="Test" value={100} onCommit={onCommit} />,
    )
    const input = screen.getByRole('spinbutton')

    fireEvent.change(input, { target: { value: '200' } })
    fireEvent.blur(input)

    expect(onCommit).toHaveBeenCalledWith('200')
  })

  it('does not call onChange when the field is cleared by default', () => {
    const onChange = vi.fn()
    render(
      <NumberField label="Test" value={0} onChange={onChange} />,
    )
    const input = screen.getByRole('spinbutton')

    fireEvent.change(input, { target: { value: '' } })

    expect(onChange).not.toHaveBeenCalled()
  })

  it('does not call onCommit when blurring a non-numeric draft', () => {
    const onCommit = vi.fn()
    render(
      <NumberField label="Test" value={42} onCommit={onCommit} />,
    )
    const input = screen.getByRole('spinbutton')

    // type="number" inputs prevent non-numeric input in real browsers, but
    // jsdom allows arbitrary values — guard the commit path anyway.
    fireEvent.change(input, { target: { value: 'abc' } })
    fireEvent.blur(input)

    expect(onCommit).not.toHaveBeenCalled()
  })
})

describe('NumberField — nullable values', () => {
  afterEach(() => cleanup())

  it('renders null as empty and forwards required and placeholder', () => {
    render(<NumberField label="Beitrag" value={null} required placeholder="Beitrag eingeben" />)
    const input = screen.getByRole('spinbutton', { name: 'Beitrag' })
    expect(input).toHaveValue('')
    expect(input).toBeRequired()
    expect(input).toHaveAttribute('placeholder', 'Beitrag eingeben')
    expect(input).toBeInvalid()
  })

  it('emits numbers, including zero, without allowEmpty', () => {
    const onChange = vi.fn()
    render(<NumberField label="Beitrag" value={100} onChange={onChange} />)
    const input = screen.getByRole('spinbutton')
    fireEvent.change(input, { target: { value: '12.5' } })
    expect(onChange).toHaveBeenLastCalledWith(12.5)
    fireEvent.change(input, { target: { value: '0' } })
    expect(onChange).toHaveBeenLastCalledWith(0)
  })

  it('emits null only with allowEmpty and keeps the controlled empty value on blur', () => {
    const onChange = vi.fn()
    const onCommit = vi.fn()
    const { rerender } = render(<NumberField label="Beitrag" value={100} min={1} allowEmpty onChange={onChange} onCommit={onCommit} />)
    const input = screen.getByRole('spinbutton')
    fireEvent.change(input, { target: { value: '' } })
    expect(onChange).toHaveBeenCalledExactlyOnceWith(null)
    expect(screen.queryByText(/Minimum/)).not.toBeInTheDocument()
    rerender(<NumberField label="Beitrag" value={null} min={1} allowEmpty onChange={onChange} onCommit={onCommit} />)
    fireEvent.blur(input)
    expect(input).toHaveValue('')
    expect(onCommit).not.toHaveBeenCalled()
    fireEvent.change(input, { target: { value: '0' } })
    expect(onChange).toHaveBeenLastCalledWith(0)
  })
})

describe('NumberField — feedbackSensitive prop (issue 03 / Lane B)', () => {
  afterEach(() => cleanup())

  it('emits data-qa-sensitive="true" by default (privacy-on default)', () => {
    const { container } = render(<NumberField label="Salary" value={5000} />)
    const label = container.querySelector('label.field')
    expect(label).not.toBeNull()
    expect(label?.getAttribute('data-qa-sensitive')).toBe('true')
  })

  it('emits data-qa-sensitive="true" when the prop is explicitly true', () => {
    const { container } = render(
      <NumberField label="Salary" value={5000} feedbackSensitive={true} />,
    )
    const label = container.querySelector('label.field')
    expect(label?.getAttribute('data-qa-sensitive')).toBe('true')
  })

  it('omits data-qa-sensitive only when the prop is explicitly false', () => {
    const { container } = render(
      <NumberField label="Salary" value={5000} feedbackSensitive={false} />,
    )
    const label = container.querySelector('label.field')
    expect(label?.getAttribute('data-qa-sensitive')).toBeNull()
  })

  it('toggling the prop adds and removes the attribute exactly', () => {
    const { container, rerender } = render(
      <NumberField label="Salary" value={5000} feedbackSensitive={false} />,
    )
    const label = container.querySelector('label.field') as HTMLElement
    expect(label.getAttribute('data-qa-sensitive')).toBeNull()

    rerender(<NumberField label="Salary" value={5000} feedbackSensitive={true} />)
    expect(label.getAttribute('data-qa-sensitive')).toBe('true')

    rerender(<NumberField label="Salary" value={5000} feedbackSensitive={false} />)
    expect(label.getAttribute('data-qa-sensitive')).toBeNull()
  })

  it('does not interfere with other rendered output (input still works)', () => {
    const onCommit = vi.fn()
    render(
      <NumberField label="Salary" value={5000} feedbackSensitive={true} onCommit={onCommit} />,
    )
    const input = screen.getByRole('spinbutton')
    fireEvent.change(input, { target: { value: '6000' } })
    fireEvent.blur(input)
    expect(onCommit).toHaveBeenCalledWith('6000')
  })
})

describe('NumberField — disabled prop', () => {
  afterEach(() => cleanup())

  it('renders a disabled input when disabled is set', () => {
    render(<NumberField label="Beitrag" value={100} disabled />)
    const input = screen.getByRole('spinbutton') as HTMLInputElement
    expect(input.disabled).toBe(true)
  })

  it('renders an enabled input when disabled is omitted', () => {
    render(<NumberField label="Beitrag" value={100} />)
    const input = screen.getByRole('spinbutton') as HTMLInputElement
    expect(input.disabled).toBe(false)
  })
})

describe('NumberField — German notation (QA-03, #506)', () => {
  afterEach(() => cleanup())

  it.each([
    ['50.000,50', 50_000.5],
    ['50.000', 50_000],
    ['50000,50', 50_000.5],
    ['50000.50', 50_000.5],
    ['50000', 50_000],
  ])('emits %s as %d and commits the parsed number', (typed, expected) => {
    const onChange = vi.fn()
    const onCommit = vi.fn()
    render(<NumberField label="Bruttogehalt" value={60_000} groupingDot onChange={onChange} onCommit={onCommit} />)
    const input = screen.getByRole('spinbutton', { name: 'Bruttogehalt' })
    fireEvent.change(input, { target: { value: typed } })
    expect(onChange).toHaveBeenLastCalledWith(expected)
    fireEvent.blur(input)
    expect(onCommit).toHaveBeenCalledWith(String(expected))
  })

  it('reads an age typed with a decimal comma like one typed with a point', () => {
    const onChange = vi.fn()
    render(<NumberField label="Alter" value={40} min={18} max={80} onChange={onChange} />)
    const input = screen.getByRole('spinbutton', { name: 'Alter' })
    fireEvent.change(input, { target: { value: '45,5' } })
    expect(onChange).toHaveBeenLastCalledWith(45.5)
    expect(input).not.toHaveAttribute('aria-invalid')
  })

  it('rejects unreadable notation with the German instruction and keeps the text', () => {
    const onChange = vi.fn()
    const onCommit = vi.fn()
    render(<NumberField label="Bruttogehalt" value={60_000} onChange={onChange} onCommit={onCommit} />)
    const input = screen.getByRole('spinbutton', { name: /^Bruttogehalt/ })
    fireEvent.change(input, { target: { value: '50,000,50' } })
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.getByText('Bitte gib eine Zahl ein, z. B. 50000 oder 50.000,50.')).toBeVisible()
    expect(input).toBeInvalid()
    fireEvent.blur(input)
    expect(onCommit).not.toHaveBeenCalled()
    expect(input).toHaveValue('50,000,50')
  })

  it('shows a stored dot-decimal value unchanged and parses it back to the same number', () => {
    const onCommit = vi.fn()
    render(<NumberField label="Rate" value={1.234} step={0.001} onCommit={onCommit} />)
    const input = screen.getByRole('spinbutton', { name: 'Rate' })
    expect(input).toHaveValue('1.234')
    // A three-decimal field reads a lone dot as its own decimal point.
    fireEvent.change(input, { target: { value: '1.235' } })
    fireEvent.blur(input)
    expect(onCommit).toHaveBeenCalledWith('1.235')
  })

  it('keeps a lone dot as a decimal point unless the field opts in to grouping', () => {
    const onChange = vi.fn()
    render(<NumberField label="GKV-Zusatzbeitrag" value={2.5} min={0} max={5} step={0.1} decimals={1} onChange={onChange} />)
    fireEvent.change(screen.getByRole('spinbutton', { name: 'GKV-Zusatzbeitrag' }), { target: { value: '2.950' } })
    expect(onChange).toHaveBeenLastCalledWith(2.95)
  })

  it('steps with the arrow keys within the bounds', () => {
    const onChange = vi.fn()
    render(<NumberField label="Alter" value={79} min={18} max={80} onChange={onChange} />)
    const input = screen.getByRole('spinbutton', { name: 'Alter' })
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    expect(onChange).toHaveBeenLastCalledWith(80)
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    expect(onChange).toHaveBeenLastCalledWith(80)
  })
})
