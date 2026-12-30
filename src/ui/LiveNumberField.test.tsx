// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { LiveNumberField } from './LiveNumberField'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { cleanup(); vi.useRealTimers() })

const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })
function setup(props: Partial<Parameters<typeof LiveNumberField>[0]> = {}) {
  const onChange = vi.fn()
  const view = render(<LiveNumberField label="Rate" value={100} min={0} max={5000} sliderMax={1000} onChange={onChange} {...props} />)
  return { onChange, view, input: screen.getByRole('spinbutton'), slider: screen.queryByRole('slider') as HTMLInputElement }
}

describe('LiveNumberField', () => {
  it('follows a dragged slider with the last position, and shows it at once', () => {
    const { onChange, input, slider } = setup()
    fireEvent.change(slider, { target: { value: '200' } })
    fireEvent.change(slider, { target: { value: '300' } })
    expect(input).toHaveValue('300')
    wait(50)
    expect(onChange.mock.calls).toEqual([[300]])
  })

  it('waits for a typed number to be finished', () => {
    const { onChange, input } = setup()
    fireEvent.change(input, { target: { value: '2' } })
    wait(200)
    fireEvent.change(input, { target: { value: '25' } })
    wait(200)
    expect(onChange).not.toHaveBeenCalled()
    wait(400)
    expect(onChange.mock.calls).toEqual([[25]])
  })

  it('reports at once on leaving the field, once', () => {
    const { onChange, input } = setup()
    fireEvent.change(input, { target: { value: '250' } })
    fireEvent.blur(input)
    wait(1000)
    expect(onChange.mock.calls).toEqual([[250]])
  })

  it('never reports a number out of range while typing, and clamps it on leaving', () => {
    const { onChange, input } = setup()
    fireEvent.change(input, { target: { value: '9000' } })
    wait(1000)
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.blur(input)
    wait(0)
    expect(onChange.mock.calls).toEqual([[5000]])
  })

  it('accepts more than the slider covers', () => {
    const { onChange, input, slider } = setup({ value: 3000 })
    expect(slider).toHaveValue('1000')
    expect(slider).toHaveAttribute('aria-valuetext', '3.000')
    fireEvent.change(input, { target: { value: '4000' } })
    fireEvent.blur(input)
    expect(onChange).toHaveBeenLastCalledWith(4000)
  })

  it('shows an unknown value as empty and says so on the slider', () => {
    const { input, slider } = setup({ value: null })
    expect(input).toHaveValue('')
    expect(slider).toHaveAttribute('aria-valuetext', 'nicht angegeben')
  })

  it('does not lose a change when the page is left right after it', () => {
    const { onChange, view, input } = setup()
    fireEvent.change(input, { target: { value: '175' } })
    view.unmount()
    expect(onChange.mock.calls).toEqual([[175]])
  })

  it.each([['empty', ''], ['unreadable', '12a'], ['out of range', '9000']])(
    'drops the number still waiting once the text is %s', (_label, text) => {
      const { onChange, view, input, slider } = setup()
      fireEvent.change(input, { target: { value: '25' } })
      wait(200)
      fireEvent.change(input, { target: { value: text } })
      expect(slider).toHaveValue('100')
      wait(2000)
      expect(onChange).not.toHaveBeenCalled()
      view.unmount()
      expect(onChange).not.toHaveBeenCalled()
    })

  it('saves nothing after deleting digit by digit, and shows the saved number again on leaving', () => {
    const { onChange, view, input } = setup({ value: 600, slider: false })
    for (const text of ['60', '6', '']) fireEvent.change(input, { target: { value: text } })
    fireEvent.blur(input)
    wait(2000)
    expect(input).toHaveValue('600')
    fireEvent.change(input, { target: { value: '6' } })
    fireEvent.change(input, { target: { value: '' } })
    view.unmount()
    expect(onChange).not.toHaveBeenCalled()
  })
})
