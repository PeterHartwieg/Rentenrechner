import { useId, useState, type ReactNode } from 'react'
import { UnknownNumberField } from '../../ui/UnknownNumberField'
import { NumberField } from '../../ui/NumberField'
import { previousFieldValue, type Field, type FieldStatus } from './onboardingDraft'

/**
 * Closed disclosures have no hidden tab stops; the hook retains their values.
 * `fields` names what is inside, so the error summary can open the right one.
 */
export function OnboardingDisclosure({ title, fields, children }: { title: string; fields?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <details className="onboarding-disclosure" data-onboarding-fields={fields} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary tabIndex={0}>{title}</summary>
      {open && <div className="onboarding-disclosure__body">{children}</div>}
    </details>
  )
}

export function OnboardingNumberField({
  name, label, field, onValue, onUnknown, error, showErrors, hint, step = 1, hideAssumed = false, placeholder, groupingDot = false,
}: {
  /** Draft key, unique across the form; the error summary focuses it by this. */
  name?: string
  label: string
  field: Field<number>
  onValue: (value: number, status?: FieldStatus) => void
  onUnknown: () => void
  error?: string
  showErrors: boolean
  hint?: string
  step?: number
  hideAssumed?: boolean
  placeholder?: string
  /** German thousands dot for whole-euro amounts (see `NumberField.groupingDot`). */
  groupingDot?: boolean
}) {
  const id = useId()
  const [blurredWithValue, setBlurredWithValue] = useState(false)
  const shownError = showErrors || blurredWithValue ? error : undefined
  const unknown = field.status === 'unknown'
  const value = previousFieldValue(field)
  const onboardingValue = field.status === 'assumed' || unknown || !Number.isFinite(value) ? null : value ?? null
  const provenance = unknown ? 'Unbekannt' : onboardingValue !== null
    ? field.status === 'document' ? 'lt. Beleg' : 'Von dir angegeben'
    : undefined
  const description = [shownError && `${id}-error`, hideAssumed && provenance && `${id}-provenance`].filter(Boolean).join(' ') || undefined
  return (
    <div className="onboarding-field" data-onboarding-field={name} role="group" aria-label={`Angabe: ${label}`}
      onBlur={(event) => {
        // Unknown toggles and empty inputs do not reveal a pristine field's errors.
        if (event.target instanceof HTMLInputElement && event.target.hasAttribute('data-number-input') && event.target.value.trim() !== '') {
          setBlurredWithValue(true)
        }
      }}
      aria-invalid={!!shownError || undefined} aria-describedby={description}>
      {hideAssumed ? <div className="unknown-number-field" data-qa-sensitive="true">
        <NumberField label={label} value={onboardingValue} allowEmpty step={step} placeholder={placeholder} groupingDot={groupingDot}
          onChange={(next) => onValue(next ?? Number.NaN)} />
        <label className="unknown-number-field__unknown" htmlFor={`${id}-unknown`}>
          <input id={`${id}-unknown`} type="checkbox" checked={unknown}
            aria-label={`${label}: Weiß ich nicht`} aria-describedby={provenance ? `${id}-provenance` : undefined}
            onChange={(event) => {
              if (event.target.checked) onUnknown()
              // Unticking returns to the state before: a model default nobody
              // entered goes back to an empty, unanswered field.
              else if (field.status === 'unknown' && field.previousAssumed && value !== undefined) onValue(value, 'assumed')
              else onValue(value ?? Number.NaN)
            }} />
          Weiß ich nicht
        </label>
        {provenance && <small id={`${id}-provenance`} className={`unknown-number-field__hint${unknown ? ' pec-prov--unknown' : provenance === 'Von dir angegeben' ? ' onboarding-provenance-entered' : ''}`}>{provenance}</small>}
      </div> : <UnknownNumberField
        label={label}
        value={hideAssumed && field.status === 'assumed' ? null : previousFieldValue(field) ?? null}
        placeholder={placeholder}
        status={field.status}
        step={step}
        groupingDot={groupingDot}
        // Unticking "Weiß ich nicht" must not turn a model default into an answer.
        onUnknownCleared={() => {
          const previous = previousFieldValue(field)
          if (field.status === 'unknown' && field.previousAssumed && previous !== undefined) onValue(previous, 'assumed')
          else onValue(previous ?? Number.NaN)
        }}
        onChange={(value, status) => {
          if (status === 'unknown') onUnknown()
          // An empty input stays invalid and editable. It is never confirmed as zero.
          else onValue(value ?? Number.NaN)
        }}
      />}
      {hint && <p className="onboarding-hint">{hint}</p>}
      {shownError && <p id={`${id}-error`} className="inventory-field-error">{shownError}</p>}
    </div>
  )
}
