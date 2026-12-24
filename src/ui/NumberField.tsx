import './forms.css'
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { formatNumber } from '../utils/format'
import { NUMBER_INPUT_FORMAT_MESSAGE, parseNumberInput } from '../utils/parseNumberInput'
import { useFeedbackTarget } from '../features/qa-feedback'

/**
 * Number of decimal places implied by a step value.
 *   1, 10, 1000     → 0
 *   0.5, 0.1        → 1
 *   0.05, 0.01      → 2
 * Float epsilon is ignored — we trust callers to supply round step values.
 */
function decimalsFromStep(step: number): number {
  if (!Number.isFinite(step) || step <= 0) return 0
  if (step >= 1) return 0
  // Count decimals via string representation to avoid log-rounding pitfalls.
  const s = step.toString()
  const dotIdx = s.indexOf('.')
  return dotIdx === -1 ? 0 : s.length - dotIdx - 1
}

interface NumberFieldBaseProps {
  label: string
  /** Optional inline content rendered next to the label (e.g. <InfoTip />). */
  labelSuffix?: ReactNode
  value: number | null
  required?: boolean
  placeholder?: string
  min?: number
  max?: number
  step?: number
  /**
   * Decimals shown when the field is not being edited. Default: derived from
   * `step` (e.g. step=10 → 0, step=0.5 → 1, step=0.05 → 2). Override when the
   * bound value's natural precision differs from the step (e.g. show currency
   * to 2 decimals while stepping by 1 EUR).
   *
   * Engine-derived values (funding nets, RIY, projected pensions etc.) MUST
   * pass through this field — never render raw floats in JSX. See "UI rounding"
   * in CLAUDE.md.
   */
  decimals?: number
  suffix?: string
  /**
   * Disables the input — e.g. a paid-up (beitragsfrei) contract whose
   * contribution can no longer change. Renders identically to today when
   * omitted (defaults to enabled).
   */
  disabled?: boolean
  /** Fires on blur or Enter. Use for clamped/validated inputs so partial keystrokes don't trigger range corrections. */
  onCommit?: (value: string) => void
  /**
   * QA-feedback target id (issue 02 — Phase 1 Lane A). When set, the wrapping
   * `<label>` carries a `data-qa-target` attribute so QA mode can pin the
   * field as a feedback subject. Inert when QA mode is disabled — the label
   * renders identically to today.
   */
  feedbackTargetId?: string
  /**
   * Tags the wrapping `<label>` with `data-qa-sensitive="true"` so the
   * QA-feedback redaction pass blurs the field's pixels before the screenshot
   * rasteriser runs (DECISIONS §5 / issue 03).
   *
   * Defaults to **`true`** because every NumberField in this app binds to
   * user-entered or engine-derived numbers — salary, contributions, retirement
   * assumptions, fees, ages — that the privacy guardrail treats as sensitive.
   * Pass `false` only for genuinely non-sensitive numbers (none today).
   *
   * Inert when QA mode is disabled — the attribute is harmless on the label.
   */
  feedbackSensitive?: boolean
  /**
   * Read a lone dot followed by three digits as a German thousands separator
   * (`50.000` → 50000). Opt in only for whole-euro amounts such as a salary;
   * left off, `2.950` stays 2.95 as in a percentage field (QA-03).
   */
  groupingDot?: boolean
}

type NumberFieldProps = NumberFieldBaseProps & (
  | {
    /**
     * Opt in to emitting null when the input is cleared. Text that is not a
     * number also emits null, with `unreadable` set: a caller for whom an empty
     * field means "remove the value" must not do that for a typing mistake.
     */
    allowEmpty: true
    onChange?: (value: number | null, unreadable?: boolean) => void
  }
  | {
    allowEmpty?: false
    /** Emits numbers while typing; clearing preserves the caller's value. */
    onChange?: (value: number) => void
  }
)

export function NumberField({
  label,
  labelSuffix,
  value,
  min,
  max,
  step = 1,
  decimals,
  suffix,
  disabled,
  required,
  placeholder,
  allowEmpty,
  onChange,
  onCommit,
  feedbackTargetId,
  feedbackSensitive,
  groupingDot = false,
}: NumberFieldProps) {
  const id = useId()
  const { targetProps } = useFeedbackTarget({
    id: feedbackTargetId ?? '',
    label,
    precision: 'exact',
  })
  const qaProps: Record<string, unknown> = feedbackTargetId ? { ...targetProps } : {}
  if (feedbackSensitive !== false) {
    qaProps['data-qa-sensitive'] = 'true'
  }
  const [draft, setDraft] = useState<string | null>(null)
  const effectiveDecimals = decimals ?? decimalsFromStep(step)
  // toFixed gives us bounded precision; Number(...) drops trailing zeros so
  // integer-step fields render as "110" rather than "110.00".
  const canonical = value === null ? '' : Number.isFinite(value)
    ? Number(value.toFixed(effectiveDecimals)).toString()
    : '0'
  const displayValue = draft ?? canonical
  // QA-03: German notation (`50.000,50`, `45,5`) is parsed, not dropped. A
  // lone `50.000` reads as thousands only where the caller opts in
  // (`groupingDot`), so a dot-decimal percentage like `2.950` keeps its meaning.
  const parse = (raw: string) => parseNumberInput(raw, { groupingDot })

  const commit = () => {
    if (draft === null) return
    const raw = draft
    const parsed = parse(raw)
    // Empty or unreadable text is not a valid number — discard without calling
    // onCommit so the engine value is preserved (the field reverts to
    // `canonical`). Unreadable text keeps the draft and its format message so
    // the user sees why it was not taken.
    if (raw.trim() !== '' && parsed === null) return
    setDraft(null)
    if (parsed === null) return
    onCommit?.(String(parsed))
  }

  // Show a recovery hint while the user is typing a value that lies outside
  // the allowed range. Without this, callers' clampNumber would silently
  // overwrite the value on commit and the user would not understand why.
  const draftNum = draft !== null && draft.trim() !== '' ? parse(draft) : null
  const unreadable = draft !== null && draft.trim() !== '' && draftNum === null
  const outOfRange =
    draftNum !== null && Number.isFinite(draftNum)
      ? (min !== undefined && draftNum < min) ||
        (max !== undefined && draftNum > max)
      : false

  const formatBound = (v: number) =>
    Number.isInteger(v) ? String(v) : formatNumber(v, 2)

  let recovery: string | null = unreadable ? NUMBER_INPUT_FORMAT_MESSAGE : null
  if (outOfRange && draftNum !== null) {
    if (min !== undefined && draftNum < min) {
      recovery = `Wert wird auf ${formatBound(min)}${suffix ? ' ' + suffix : ''} angehoben (Minimum).`
    } else if (max !== undefined && draftNum > max) {
      recovery = `Wert wird auf ${formatBound(max)}${suffix ? ' ' + suffix : ''} begrenzt (Maximum).`
    }
  }

  // Keep native constraint validation (form submit blocking) that
  // `type="number"` gave us through min/max: a text input needs it explicitly.
  const inputRef = useRef<HTMLInputElement>(null)
  const shown = displayValue.trim() === '' ? null : parse(displayValue)
  const shownOutOfRange = shown !== null &&
    ((min !== undefined && shown < min) || (max !== undefined && shown > max))
  const validity = unreadable ? NUMBER_INPUT_FORMAT_MESSAGE
    : shownOutOfRange ? `Bitte gib einen Wert${min !== undefined ? ` ab ${formatBound(min)}` : ''}${max !== undefined ? ` bis ${formatBound(max)}` : ''} ein.`
      : ''
  useLayoutEffect(() => {
    inputRef.current?.setCustomValidity(validity)
  }, [validity])

  return (
    <label htmlFor={id} className="field" {...qaProps}>
      <span>{label}{labelSuffix}</span>
      <div className="input-shell">
        <input
          id={id}
          ref={inputRef}
          // Text, not `type="number"`: browsers silently drop a German decimal
          // comma from number inputs before the app sees it (QA-03).
          type="text"
          inputMode="decimal"
          autoComplete="off"
          data-number-input=""
          // Number-field semantics on a text input (the React Aria pattern):
          // announced as a spin button, with arrow-key stepping below.
          role="spinbutton"
          aria-valuenow={value !== null && Number.isFinite(value) ? value : undefined}
          aria-valuemin={min}
          aria-valuemax={max}
          // Replaces the native min/max constraint state of `type="number"`.
          aria-invalid={unreadable || shownOutOfRange || undefined}
          // Marks an unresolved edit: text the user typed that is not a number.
          // Save actions block on this, never on an untouched stored value.
          data-number-unreadable={unreadable ? '' : undefined}
          disabled={disabled}
          required={required}
          placeholder={placeholder}
          value={displayValue}
          onChange={(event) => {
            const raw = event.target.value
            setDraft(raw)
            if (raw.trim() === '') {
              if (allowEmpty) onChange?.(null)
            } else {
              const parsed = parse(raw)
              if (parsed !== null) onChange?.(parsed)
              // Unreadable text must not leave a stale number behind as a
              // confirmed answer for optional fields.
              else if (allowEmpty) onChange?.(null, true)
            }
          }}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              commit()
              event.currentTarget.blur()
            } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              const current = parse(displayValue) ?? min ?? 0
              let next = current + (event.key === 'ArrowUp' ? step : -step)
              if (min !== undefined) next = Math.max(min, next)
              if (max !== undefined) next = Math.min(max, next)
              next = Number(next.toFixed(Math.max(effectiveDecimals, decimalsFromStep(step))))
              event.preventDefault()
              setDraft(String(next))
              onChange?.(next)
            }
          }}
        />
        {suffix ? <em>{suffix}</em> : null}
      </div>
      {recovery && <p className="field-warning">{recovery}</p>}
    </label>
  )
}
