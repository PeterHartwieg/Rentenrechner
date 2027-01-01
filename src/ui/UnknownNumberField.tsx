import { useId, useState } from 'react'
import type { InputStatus } from '../domain'
import { formatNumber } from '../utils/format'
import { NUMBER_INPUT_FORMAT_MESSAGE, parseNumberInput } from '../utils/parseNumberInput'
import './UnknownNumberField.css'

export interface UnknownNumberFieldProps {
  label: string
  value: number | null
  status: InputStatus
  onChange: (next: number | null, status: 'entered' | 'unknown') => void
  /**
   * Handles unticking "Weiß ich nicht". Without it `onChange` reports `value`
   * as entered, so pass this when `value` may be a default nobody typed.
   */
  onUnknownCleared?: () => void
  decimals?: number
  step?: number
  min?: number
  max?: number
  unit?: string
  placeholder?: string
  disabled?: boolean
  /** See `NumberField.groupingDot`: opt in for whole-euro amounts such as a salary. */
  groupingDot?: boolean
}

/** The parent retains the previous numeric value when status becomes unknown. */
export function UnknownNumberField({
  label, value, status, onChange, onUnknownCleared, decimals, step = 1, min, max, unit, disabled, placeholder, groupingDot = false,
}: UnknownNumberFieldProps) {
  const id = useId()
  const [draft, setDraft] = useState<string | null>(null)
  const unknown = status === 'unknown'
  // Match NumberField's bounded display precision; never round the emitted value.
  const [mantissa, exponent = '0'] = step.toString().split('e')
  const precision = decimals ?? (step > 0 && step < 1
    ? Math.max(0, (mantissa.split('.')[1]?.length ?? 0) - Number(exponent))
    : 0)
  const canonical = value !== null && Number.isFinite(value)
    ? Number(value.toFixed(Math.min(100, Math.max(0, precision)))).toString()
    : ''
  const text = unknown ? '' : draft ?? canonical
  // QA-03: German notation is parsed, never dropped (see parseNumberInput).
  const parse = (raw: string) => parseNumberInput(raw, { groupingDot })
  const number = text.trim() === '' ? null : parse(text)
  const unreadable = text.trim() !== '' && number === null
  const outOfRange = number !== null && (
    (min !== undefined && number < min) || (max !== undefined && number > max)
  )
  const hint = status === 'assumed' ? 'Angenommen'
    : status === 'unknown' ? 'Unbekannt'
      : status === 'document' ? 'lt. Beleg' : 'Von dir angegeben'
  const description = `${id}-hint${outOfRange || unreadable ? ` ${id}-range` : ''}`

  return (
    <div className="unknown-number-field" data-qa-sensitive="true">
      <label htmlFor={id}>{label}</label>
      <div className="unknown-number-field__input">
        <input
          // Text, not `type="number"`: browsers silently drop a German decimal
          // comma from number inputs before the app sees it (QA-03).
          id={id} type="text" inputMode="decimal" autoComplete="off" data-number-input="" value={text}
          role="spinbutton" aria-valuemin={min} aria-valuemax={max}
          aria-valuenow={number !== null ? number : undefined}
          placeholder={placeholder}
          disabled={disabled}
          aria-describedby={description} aria-invalid={outOfRange || unreadable || undefined}
          data-number-unreadable={unreadable ? '' : undefined}
          onChange={(event) => {
            const raw = event.target.value
            setDraft(raw)
            onChange(raw.trim() !== '' ? parse(raw) : null, 'entered')
          }}
          // Unreadable text stays visible with its message instead of vanishing.
          onBlur={() => { if (!unreadable) setDraft(null) }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
            else if (!unknown && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
              let next = (number ?? min ?? 0) + (event.key === 'ArrowUp' ? step : -step)
              if (min !== undefined) next = Math.max(min, next)
              if (max !== undefined) next = Math.min(max, next)
              next = Number(next.toFixed(Math.min(100, Math.max(0, precision))))
              event.preventDefault()
              setDraft(String(next))
              onChange(next, 'entered')
            }
          }}
        />
        {unit && <span>{unit}</span>}
      </div>
      <label className="unknown-number-field__unknown" htmlFor={`${id}-unknown`}>
        <input
          id={`${id}-unknown`} type="checkbox" checked={unknown} disabled={disabled}
          aria-label={`${label}: Weiß ich nicht`} aria-describedby={description}
          onChange={(event) => {
            setDraft(null)
            if (!event.target.checked && onUnknownCleared) onUnknownCleared()
            else onChange(event.target.checked ? null : value, event.target.checked ? 'unknown' : 'entered')
          }}
        />
        Weiß ich nicht
      </label>
      <small id={`${id}-hint`} className={`unknown-number-field__hint${unknown ? ' pec-prov--unknown' : ''}`}>{hint}</small>
      {unreadable && <small id={`${id}-range`} className="unknown-number-field__range">
        {NUMBER_INPUT_FORMAT_MESSAGE}
      </small>}
      {outOfRange && <small id={`${id}-range`} className="unknown-number-field__range">
        {min !== undefined && number! < min
          ? `Bitte mindestens ${formatNumber(min, precision)}${unit ? ` ${unit}` : ''} eingeben.`
          : `Bitte höchstens ${formatNumber(max!, precision)}${unit ? ` ${unit}` : ''} eingeben.`}
      </small>}
    </div>
  )
}
