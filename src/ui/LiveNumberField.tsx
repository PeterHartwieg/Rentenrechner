import './LiveNumberField.css'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AssumedTag } from './AssumedTag'
import { NumberField } from './NumberField'
import { formatNumber } from '../utils/format'

/** Follow a dragged slider closely, but let a typed number finish first. */
const DRAG_DELAY_MS = 30
const TYPE_DELAY_MS = 450

export interface LiveNumberFieldProps {
  label: string
  /** `null` shows an empty field: nobody has given a value yet. */
  value: number | null
  min: number
  max: number
  step?: number
  suffix?: string
  /** Upper end of the slider; the number field still accepts up to `max`. */
  sliderMax?: number
  /** Lower end of the slider; the number field still accepts from `min`. */
  sliderMin?: number
  /** Leave the slider out for open-ended amounts such as a salary. */
  slider?: boolean
  /** Read `50.000` as fifty thousand; for whole-euro amounts. */
  groupingDot?: boolean
  placeholder?: string
  hint?: string
  /** Nobody gave this value; it is shown with the label "Annahme" until someone does. */
  assumed?: boolean
  /**
   * Called while the visitor drags or types; never with a value out of range,
   * and never with a leftover once the text is no longer a usable number.
   */
  onChange: (value: number) => void
  feedbackTargetId?: string
}

/**
 * A number the result follows while it changes: label, exact value and, for
 * bounded amounts, a slider underneath. Unlike `RangeNumberField` it does not
 * wait for the release, so it belongs on surfaces whose recalculation is one
 * cheap run (the plan), not on the comparison with its Monte Carlo.
 */
export function LiveNumberField({
  label, value, min, max, step = 1, suffix, sliderMin = min, sliderMax = max, slider = true,
  groupingDot, placeholder, hint, assumed, onChange, feedbackTargetId,
}: LiveNumberFieldProps) {
  const [pending, setPending] = useState<number | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const next = useRef<number | null>(null)
  const latestOnChange = useRef(onChange)
  useEffect(() => { latestOnChange.current = onChange }, [onChange])

  const flush = useCallback(() => {
    window.clearTimeout(timer.current)
    const settled = next.current
    next.current = null
    setPending(null)
    if (settled !== null) latestOnChange.current(settled)
  }, [])
  // Leaving the page right after a change must not lose it.
  useEffect(() => () => {
    window.clearTimeout(timer.current)
    if (next.current !== null) latestOnChange.current(next.current)
    next.current = null
  }, [])

  /** `null` is an emptied or unreadable field: the last saved value stays. */
  const schedule = (raw: number | null, delay: number) => {
    window.clearTimeout(timer.current)
    if (raw === null || !Number.isFinite(raw) || raw < min || raw > max) {
      next.current = null
      setPending(null)
      return
    }
    next.current = raw
    setPending(raw)
    timer.current = window.setTimeout(flush, delay)
  }

  const shown = pending ?? value
  const isAssumed = assumed && pending === null
  const unit = suffix ? ` ${suffix}` : ''
  return (
    <div className="live-number-field">
      <NumberField label={label} labelSuffix={isAssumed && !hint ? <> <AssumedTag /></> : undefined} value={shown} min={min} max={max} step={step} suffix={suffix}
        groupingDot={groupingDot} placeholder={placeholder} feedbackTargetId={feedbackTargetId}
        allowEmpty onChange={(raw) => schedule(raw, TYPE_DELAY_MS)}
        onCommit={(raw) => {
          const clamped = Math.min(max, Math.max(min, Number(raw)))
          if (clamped !== value) schedule(clamped, 0)
          flush()
        }} />
      {slider && <input type="range" className="live-number-field__slider"
        min={sliderMin} max={sliderMax} step={step} value={Math.min(sliderMax, Math.max(sliderMin, shown ?? sliderMin))}
        aria-label={`${label} (Schieberegler)`}
        aria-valuetext={shown === null ? 'nicht angegeben' : `${formatNumber(shown)}${unit}`}
        data-qa-sensitive="true"
        onChange={(event) => schedule(Number(event.target.value), DRAG_DELAY_MS)} />}
      {hint && <p className="live-number-field__hint">{isAssumed && <AssumedTag />} {hint}</p>}
    </div>
  )
}
