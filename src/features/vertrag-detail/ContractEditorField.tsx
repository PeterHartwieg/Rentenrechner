import { useId, useLayoutEffect, useRef } from 'react'
import '../../ui/AssumedTag.css'
import { NumberField } from '../../ui/NumberField'
import { UnknownNumberField } from '../../ui/UnknownNumberField'
import {
  draftFieldState, draftFieldValue,
  type ContractFieldSpec,
} from '../inventory/contractDraft'
import { isTaxHistoryField } from '../../app/assumedDefaults'
import type { UseContractDraftApi } from '../inventory/useContractDraft'
import { contractFieldHint, contractFieldLabel, unknownKeepsResultOpen } from './contractFieldCopy'

interface Props extends Pick<UseContractDraftApi, 'draft' | 'patchField' | 'setFieldUnknown' | 'restoreField'> {
  spec: ContractFieldSpec
  error?: string
}

export function ContractEditorField({ draft, spec, patchField, setFieldUnknown, restoreField, error }: Props) {
  const id = useId()
  const root = useRef<HTMLDivElement>(null)
  const state = draftFieldState(draft, spec.id)
  const value = draftFieldValue(draft, spec.id)
  const scale = spec.unit === 'ratio' ? 100 : 1
  const numericValue = typeof value === 'number' && Number.isFinite(value) ? value : null
  const label = contractFieldLabel(draft.productId, spec)
  const hint = contractFieldHint(draft.productId, spec)
  const description = `${id}-status${hint ? ` ${id}-hint` : ''}${error ? ` ${id}-error` : ''}`
  const pending = state === 'empty'
  // An empty tax history falls back to the estimate, so it needs no "Weiß ich nicht".
  const estimated = isTaxHistoryField(spec.id)
  const unknownNumber = spec.kind === 'number' && spec.supportsUnknown && !estimated

  // The shared number inputs own their IDs and have no description props.
  // Extend only the rendered input's accessibility attributes in this adapter.
  useLayoutEffect(() => {
    if (spec.kind !== 'number') return
    const input = root.current?.querySelector<HTMLInputElement>('input[data-number-input]')
    if (!input) return
    input.required = Boolean(spec.core && state !== 'unknown')
    input.setAttribute('aria-describedby', description)
    input.setAttribute('aria-invalid', String(Boolean(error)))
    root.current?.querySelector<HTMLInputElement>('input[type="checkbox"]')
      ?.setAttribute('aria-describedby', description)
  }, [spec.kind, spec.core, state, description, error])

  const statusText = pending ? 'Noch nicht ausgefüllt'
    : state === 'assumed' ? 'Annahme' : state === 'document' ? 'lt. Beleg'
      // An empty optional override is not an unknown answer: the scenario applies.
      : state === 'unknown' ? spec.clearOnUnknown ? 'Szenariowert'
        : unknownKeepsResultOpen(draft, spec) ? 'Unbekannt. Deine Gesamtrente bleibt offen.' : 'Unbekannt'
        : 'von dir'
  // A blank or typed field speaks for itself; only the origins someone could
  // miss are printed. Screen readers get the line in every state.
  // A name or provider is no modelled value, so "Annahme" would mislead.
  const quietStatus = pending || state === 'entered' || spec.kind === 'text'
  const step = (spec.step ?? 1) * scale
  const isEuro = spec.unit === 'EUR' || spec.unit === 'EUR/Monat'
  const decimals = isEuro ? 2 : spec.unit === 'ratio' ? 3 : step < 1 ? 2 : 0

  return (
    <div className="contract-editor__field" ref={root} data-contract-field={spec.id} data-invalid={error ? '' : undefined}>
      {unknownNumber ? (
        <UnknownNumberField
          label={label}
          value={numericValue === null ? null : numericValue * scale}
          status={pending ? 'entered' : state}
          min={spec.min === undefined ? undefined : spec.min * scale}
          max={spec.max === undefined ? undefined : spec.max * scale}
          step={step} decimals={decimals} groupingDot={isEuro}
          onChange={(next, status) => status === 'unknown'
            ? setFieldUnknown(spec.id)
            : patchField(spec.id, next === null ? Number.NaN : next / scale)}
          onUnknownCleared={() => restoreField(spec.id)}
        />
      ) : spec.kind === 'number' ? (
        // No min/max here: `NumberField` announces that it corrects a value,
        // while this form keeps it and explains the limit on save.
        <NumberField label={label} value={numericValue === null ? null : numericValue * scale}
          step={step} decimals={decimals} groupingDot={isEuro} allowEmpty
          onChange={(next, unreadable) => {
            if (next !== null) patchField(spec.id, next / scale)
            // Only an empty field removes the answer; a typo is an error.
            else if ((spec.clearOnUnknown || estimated) && !unreadable) setFieldUnknown(spec.id)
            else patchField(spec.id, Number.NaN)
          }} />
      ) : spec.kind === 'boolean' ? (
        <label className="contract-editor__check" htmlFor={id}>
          <input id={id} type="checkbox" checked={value === true} aria-describedby={description}
            onChange={(event) => patchField(spec.id, event.target.checked)} />
          <span>{label}</span>
        </label>
      ) : (
        <>
          <label htmlFor={id}>{label}</label>
          {spec.kind === 'select' ? (
            <select id={id} value={String(value ?? '')} aria-describedby={description} aria-invalid={Boolean(error)}
              onChange={(event) => event.target.value === '' ? setFieldUnknown(spec.id) : patchField(spec.id, event.target.value)}>
              {spec.supportsUnknown && <option value="">Weiß ich nicht</option>}
              {spec.options?.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          ) : (
            <input id={id} type="text" value={String(value ?? '')} aria-describedby={description}
              aria-invalid={Boolean(error)} data-qa-sensitive="true"
              onChange={(event) => patchField(spec.id, event.target.value)} />
          )}
        </>
      )}
      {error && <p id={`${id}-error`} className="contract-editor__error">{error}</p>}
      {hint && <small id={`${id}-hint`}>{hint}</small>}
      <small id={`${id}-status`} className={quietStatus ? 'contract-editor__sr' : state === 'assumed' ? 'rw-assumed contract-editor__assumed-tag' : undefined}>{statusText}</small>
    </div>
  )
}

/** Accessible name of the per-field "aus einem Beleg übernommen" checkbox. */
function evidenceCheckboxName(fieldLabel: string): string {
  return `${fieldLabel}: Wert aus einem Beleg übernommen`
}

export function ContractEditorEvidence({ draft, spec, patchField }: Pick<Props, 'draft' | 'spec' | 'patchField'>) {
  const id = useId()
  const state = draftFieldState(draft, spec.id)
  const value = draftFieldValue(draft, spec.id)
  if (spec.kind !== 'number' || typeof value !== 'number' || !Number.isFinite(value) || state === 'unknown') return null
  const label = contractFieldLabel(draft.productId, spec)

  return (
    <div className="contract-editor__evidence" role="group" aria-labelledby={`${id}-field`}>
      <span id={`${id}-field`}>{label}</span>
      <label className="contract-editor__check" htmlFor={id}>
        {/* The visible sentence is the same for every field; the accessible
            name carries the field so a screen-reader user hears which value
            the checkbox confirms (audit F20). */}
        <input id={id} type="checkbox" checked={state === 'document'} aria-describedby={`${id}-field`}
          aria-label={evidenceCheckboxName(label)}
          onChange={(event) => patchField(spec.id, value, event.target.checked ? 'document' : 'entered')} />
        <span>Aus einem Beleg übernommen</span>
      </label>
    </div>
  )
}
