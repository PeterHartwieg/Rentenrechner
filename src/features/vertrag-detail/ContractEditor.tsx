import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { ContractEditorHostProps } from './VertragBearbeitenPage'
import { draftFieldValue, draftToCandidateInstance, FORM_ERROR_KEY, type ContractFieldSpec } from '../inventory/contractDraft'
import type { UseContractDraftApi } from '../inventory/useContractDraft'
import { capitalTaxReadinessForInstance } from '../../engine/capitalTaxReadiness'
import { activeRules } from '../../rules'
import type { InstanceCommon } from '../../domain/instances'
import { useFocusOnArrival } from '../../ui/useFocusOnArrival'
import { ContractEditorEvidence, ContractEditorField } from './ContractEditorField'
import { assumedDetails, contractFieldLabel } from './contractFieldCopy'
import './ContractEditor.css'

export interface ContractEditorProps extends Pick<ContractEditorHostProps,
  'draft' | 'fieldSpecs' | 'patchField' | 'setFieldUnknown' | 'restoreField' | 'errors' | 'save'> {
  mode: 'new' | 'edit'
  productLabel: string
  /** One sentence on what this type is. */
  productDescription?: string
  productHint?: string
  retirementEndAge: number
  /** Answers "Hast du das schon?"; only asked while adding. */
  setOwnership?: UseContractDraftApi['setOwnership']
  cancel: () => void
  back: () => void
  onEditSharedHorizon: () => void
  onOpenFurtherInputs: () => void
  onOpenDetail?: () => void
  remove?: () => void
}

export function ContractEditor(props: ContractEditorProps) {
  const { draft, fieldSpecs, errors } = props
  const id = useId()
  const isNew = props.mode === 'new'
  const heading = useFocusOnArrival<HTMLHeadingElement>()
  const summary = useRef<HTMLDivElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const details = useRef<HTMLDetailsElement>(null)
  const [attempt, setAttempt] = useState(0)
  useLayoutEffect(() => { if (attempt > 0) summary.current?.focus() }, [attempt])
  const essential = fieldSpecs.filter((spec) => spec.section === 'minimum')
  const extra = fieldSpecs.filter((spec) => spec.section !== 'minimum')
  const costs = extra.filter((spec) => spec.section === 'fees' || spec.id === 'annualAssetFee')
  const sharedHorizon = draft.productId === 'etf' || draftFieldValue(draft, 'payoutMode') === 'kapitalverzehr'
  // QA-10: say before saving that an ETF with a current value needs its tax
  // history for a net estimate, using the same rule as the plan readiness.
  const missingTaxFields = draft.productId === 'etf'
    ? capitalTaxReadinessForInstance('etf', draftToCandidateInstance(draft) as unknown as InstanceCommon, undefined, activeRules)
      .missingFields.filter((key) => key !== 'currentValueEUR')
    : []
  const missingTaxSpecs = fieldSpecs.filter((spec) => missingTaxFields.includes(spec.id))
  const assumed = assumedDetails(draft)
  const openDetails = () => { if (details.current) details.current.open = true }
  const focusField = (spec: ContractFieldSpec) => {
    if (extra.includes(spec)) openDetails()
    const field = Array.from(form.current?.querySelectorAll<HTMLElement>('[data-contract-field]') ?? [])
      .find((element) => element.dataset.contractField === spec.id)
    field?.querySelector<HTMLElement>('input, select')?.focus()
  }
  const renderField = (spec: ContractFieldSpec) => (
    <ContractEditorField key={spec.id} draft={draft} spec={spec}
      patchField={props.patchField} setFieldUnknown={props.setFieldUnknown} restoreField={props.restoreField}
      error={attempt > 0 ? errors[spec.id] : undefined} />
  )

  return (
    <section className="contract-editor" data-testid="contract-editor" aria-labelledby={`${id}-title`}>
      <button type="button" className="contract-editor__link" onClick={props.back}>
        ← {isNew ? 'Andere Vorsorge wählen' : 'Zurück zum Ergebnis'}
      </button>
      <header>
        <p className="contract-editor__kicker">{isNew ? 'Vorsorge hinzufügen' : 'Vorsorge bearbeiten'}</p>
        <h1 id={`${id}-title`} ref={heading} tabIndex={-1}>{props.productLabel}</h1>
        {isNew && props.productDescription && <p>{props.productDescription}</p>}
        {!isNew && props.onOpenDetail && (
          <button type="button" className="contract-editor__link contract-editor__detail-link" onClick={props.onOpenDetail}>
            Ergebnis im Detail ansehen →
          </button>
        )}
        {props.productHint && <p className="contract-editor__note">{props.productHint}</p>}
      </header>
      <form ref={form} noValidate onSubmit={(event) => {
        event.preventDefault()
        if (!props.save()) {
          if (extra.some((spec) => errors[spec.id])) openDetails()
          setAttempt((current) => current + 1)
        }
      }}>
        {attempt > 0 && Object.keys(errors).length > 0 && (
          <div ref={summary} tabIndex={-1} role="alert" className="contract-editor__errors">
            <strong>Noch nicht gespeichert. Bitte prüfe:</strong>
            <ul>
              {fieldSpecs.filter((spec) => errors[spec.id]).map((spec) => (
                <li key={spec.id}><button type="button" className="contract-editor__link"
                  onClick={() => focusField(spec)}>{contractFieldLabel(draft.productId, spec)}</button></li>
              ))}
              {errors[FORM_ERROR_KEY] && <li>{errors[FORM_ERROR_KEY]}</li>}
            </ul>
          </div>
        )}
        {isNew && draft.ownership && props.setOwnership && (
          <fieldset className="contract-editor__choice">
            <legend>Hast du das schon?</legend>
            {([['existing', 'Ja, das habe ich schon'], ['new', 'Nein, ich fange neu an']] as const).map(([value, text]) => (
              <label key={value}>
                <input type="radio" name={`${id}-ownership`} value={value} checked={draft.ownership === value}
                  onChange={() => props.setOwnership?.(value)} />
                <span>{text}</span>
              </label>
            ))}
            {draft.ownership === 'new' && <p className="contract-editor__note">Wir rechnen mit 0 € Startwert und Beiträgen ab jetzt.</p>}
          </fieldset>
        )}
        <fieldset>
          <legend>{isNew ? 'Das brauchen wir' : 'Das Wichtigste'}</legend>
          <div className="contract-editor__grid">{essential.map(renderField)}</div>
          {missingTaxSpecs.length > 0 && <div className="contract-editor__note" role="note" data-testid="contract-editor-tax-basis-note">
            <p>Ohne {missingTaxSpecs.map((spec) => `„${spec.label}“`).join(' und ')} bleibt deine Gesamtrente offen, weil wir die Steuer nicht schätzen. Speichern kannst du trotzdem. Deine übrigen Renten siehst du dann als Teilergebnis ohne dieses Depot.</p>
          </div>}
        </fieldset>
        {assumed.length > 0 && <p className="contract-editor__assumed" data-testid="contract-editor-assumed">
          Vorerst angenommen: {assumed.join(', ')}. Das kannst du unter „Mehr Details“ ändern.
        </p>}
        <details ref={details} className="contract-editor__details">
          <summary>Mehr Details</summary>
          <fieldset>
            <legend>Vertrag und Auszahlung</legend>
            <div className="contract-editor__grid">{extra.filter((spec) => !costs.includes(spec)).map(renderField)}</div>
            {sharedHorizon && <p className="contract-editor__note">
              Die gemeinsame Entnahmedauer bis Alter {props.retirementEndAge} gilt für alle Depots und Kapitalverzehr-Verträge.{' '}
              {/* Leaving the page would throw away a contract that is not saved yet. */}
              {isNew ? 'Du änderst sie später unter „Angaben“.'
                : <a href="/eingaben/" onClick={(event) => { event.preventDefault(); props.onEditSharedHorizon() }}>Gemeinsame Entnahmedauer ändern</a>}
            </p>}
          </fieldset>
          <fieldset>
            <legend>Kosten</legend>
            <p className="contract-editor__note">„Angenommen“ heißt: Wir rechnen vorläufig mit diesem Wert. Deine Kosten stehen im Kostenblatt oder in den Vertragsunterlagen.</p>
            <div className="contract-editor__grid">{costs.map(renderField)}</div>
          </fieldset>
          <details className="contract-editor__help">
            <summary>Werte aus Belegen bestätigen</summary>
            {fieldSpecs.map((spec) => <ContractEditorEvidence key={spec.id} draft={draft} spec={spec} patchField={props.patchField} />)}
          </details>
          {!isNew && <button type="button" className="contract-editor__link" onClick={props.onOpenFurtherInputs}>Weitere Felder auf der Seite „Verträge“ →</button>}
        </details>
        <div className="contract-editor__actions">
          <button className="contract-editor__primary" type="submit">{isNew ? 'Speichern und Ergebnis ansehen' : 'Änderungen speichern'}</button>
          <button className="contract-editor__secondary" type="button" onClick={props.cancel}>Abbrechen</button>
        </div>
        {!isNew && props.remove && <button type="button" className="contract-editor__link" onClick={props.remove}>Vorsorge entfernen</button>}
      </form>
    </section>
  )
}
