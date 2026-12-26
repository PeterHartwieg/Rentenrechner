import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { ContractEditorHostProps } from './VertragBearbeitenPage'
import { draftFieldValue, draftToCandidateInstance, FORM_ERROR_KEY, type ContractFieldSpec } from '../inventory/contractDraft'
import type { UseContractDraftApi } from '../inventory/useContractDraft'
import { capitalTaxReadinessForInstance } from '../../engine/capitalTaxReadiness'
import { activeRules } from '../../rules'
import type { PersonalProfile } from '../../domain'
import { householdTotalNeedsCapitalBasis, type AnyWorkspaceInstance } from '../../app/resultReadiness'
import { useFocusOnArrival } from '../../ui/useFocusOnArrival'
import { ContractEditorEvidence, ContractEditorField } from './ContractEditorField'
import { assumedDetails, contractFieldLabel } from './contractFieldCopy'
import './ContractEditor.css'

export interface ContractEditorProps extends Pick<ContractEditorHostProps,
  'draft' | 'fieldSpecs' | 'patchField' | 'setFieldUnknown' | 'restoreField' | 'errors' | 'save'> {
  mode: 'new' | 'edit'
  productLabel: string
  productHint?: string
  retirementEndAge: number
  /** Decides which tax rule an insurance pays out under, and so what is missing. */
  profile?: Pick<PersonalProfile, 'age' | 'retirementAge'>
  /** The plan surrenders this contract into another one, which needs its tax history. */
  hasSurrenderTransfer?: boolean
  /** Name of the page `back` leads to while editing; the result by default. */
  backLabel?: string
  /** Answers "Hast du das schon?"; only asked while adding. */
  setOwnership?: UseContractDraftApi['setOwnership']
  cancel: () => void
  back: () => void
  onEditSharedHorizon: () => void
  onOpenFurtherInputs: () => void
  onOpenDetail?: () => void
  remove?: () => void
}

/** Questions about the past that decide the tax; grouped apart from the terms. */
const TAX_HISTORY_FIELD_IDS: readonly string[] = ['historicalCostBasisEUR', 'historicalVorabpauschaleEUR']

/** A product that is not sold yet takes no contributions before its first year (#534). */
function contributionStart(productId: ContractEditorProps['draft']['productId']): string {
  const { productStartYear } = activeRules.altersvorsorgedepot
  return productId === 'altersvorsorgedepot' && activeRules.year < productStartYear ? String(productStartYear) : 'jetzt'
}

export function ContractEditor(props: ContractEditorProps) {
  const { draft, fieldSpecs, errors } = props
  const id = useId()
  const isNew = props.mode === 'new'
  const heading = useFocusOnArrival<HTMLHeadingElement>()
  const summary = useRef<HTMLDivElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const details = useRef<HTMLDetailsElement>(null)
  const taxDetails = useRef<HTMLDetailsElement>(null)
  const [attempt, setAttempt] = useState(0)
  useLayoutEffect(() => { if (attempt > 0) summary.current?.focus() }, [attempt])
  const essential = fieldSpecs.filter((spec) => spec.section === 'minimum')
  const extra = fieldSpecs.filter((spec) => spec.section !== 'minimum')
  const costs = extra.filter((spec) => spec.section === 'fees' || spec.id === 'annualAssetFee')
  const taxHistory = extra.filter((spec) => TAX_HISTORY_FIELD_IDS.includes(spec.id))
  const sharedHorizon = draft.productId === 'etf' || draftFieldValue(draft, 'payoutMode') === 'kapitalverzehr'
  // QA-10: say before saving that a contract with a current value lacks its tax
  // history, and what stays open without it, by the rules of the plan readiness.
  const candidate = draftToCandidateInstance(draft) as unknown as AnyWorkspaceInstance
  const missingTaxFields = taxHistory.length > 0
    ? capitalTaxReadinessForInstance(draft.productId, candidate, props.profile, activeRules).missingFields
    : []
  const missingTaxSpecs = taxHistory.filter((spec) => missingTaxFields.includes(spec.id))
  const totalNeedsTaxHistory = householdTotalNeedsCapitalBasis(draft.productId, candidate, props.hasSurrenderTransfer ?? false)
  // Someone who opens a saved contract with this gap came to close it.
  const [taxOpen, setTaxOpen] = useState(!isNew && missingTaxSpecs.length > 0)
  const assumed = assumedDetails(draft)
  /** Open the fold a field sits in, if it sits in one. */
  const reveal = (spec: ContractFieldSpec) => {
    if (!extra.includes(spec)) return
    const fold = (taxHistory.includes(spec) ? taxDetails : details).current
    if (fold) fold.open = true
  }
  const focusField = (spec: ContractFieldSpec) => {
    reveal(spec)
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
        ← {isNew ? 'Andere Vorsorge' : props.backLabel ?? 'Ergebnis'}
      </button>
      <header>
        <h1 id={`${id}-title`} ref={heading} tabIndex={-1}>{props.productLabel}</h1>
        {!isNew && props.onOpenDetail && (
          <button type="button" className="contract-editor__link contract-editor__detail-link" onClick={props.onOpenDetail}>
            Details ansehen →
          </button>
        )}
        {props.productHint && <p className="contract-editor__note">{props.productHint}</p>}
      </header>
      <form ref={form} noValidate onSubmit={(event) => {
        event.preventDefault()
        if (!props.save()) {
          extra.filter((spec) => errors[spec.id]).forEach(reveal)
          setAttempt((current) => current + 1)
        }
      }}>
        {attempt > 0 && Object.keys(errors).length > 0 && (
          <div ref={summary} tabIndex={-1} role="alert" className="contract-editor__errors">
            <strong>Noch nicht gespeichert. Bitte prüfen:</strong>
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
            {([['existing', 'Ja'], ['new', 'Nein, neu']] as const).map(([value, text]) => (
              <label key={value}>
                <input type="radio" name={`${id}-ownership`} value={value} checked={draft.ownership === value}
                  onChange={() => props.setOwnership?.(value)} />
                <span>{text}</span>
              </label>
            ))}
            {draft.ownership === 'new' && <p className="contract-editor__note">Start mit 0 €, Beiträge ab {contributionStart(draft.productId)}.</p>}
          </fieldset>
        )}
        <fieldset>
          <legend className="contract-editor__sr">Das Wichtigste</legend>
          <div className="contract-editor__grid">{essential.map(renderField)}</div>
          {/* Always mounted, so a screen reader announces the note when a balance
              makes it appear. It asks for nothing: the fields stay folded. */}
          <div role="status">
            {missingTaxSpecs.length > 0 && <div className="contract-editor__note contract-editor__callout" data-testid="contract-editor-tax-basis-note">
              <p>{missingTaxSpecs.length === 1 ? 'Für die Steuer fehlt noch eine Angabe' : 'Für die Steuer fehlen noch zwei Angaben'}. {draft.pending.some((key) => missingTaxFields.includes(key))
                // An unticked "Weiß ich nicht" is unanswered and does block saving.
                ? 'Trag einen Betrag ein oder wähle „Weiß ich nicht“.'
                : totalNeedsTaxHistory
                  ? 'Speichern geht auch ohne, deine Gesamtrente bleibt dann offen.'
                  : 'Für deine Gesamtrente nicht nötig, nur für den Betrag bei Kapitalauszahlung oder Kündigung.'}</p>
              {!taxOpen && <button type="button" className="contract-editor__link" onClick={() => focusField(missingTaxSpecs[0])}>Jetzt ergänzen</button>}
            </div>}
          </div>
        </fieldset>
        {assumed.length > 0 && <p className="contract-editor__assumed" data-testid="contract-editor-assumed">
          Angenommen: {assumed.join(', ')}.
        </p>}
        {taxHistory.length > 0 && <details ref={taxDetails} className="contract-editor__details" data-testid="contract-editor-tax-details" open={taxOpen}
          onToggle={(event) => setTaxOpen(event.currentTarget.open)}>
          <summary>Für die Steuer</summary>
          <div className="contract-editor__grid">{taxHistory.map(renderField)}</div>
        </details>}
        <details ref={details} className="contract-editor__details">
          <summary>Mehr Details</summary>
          <fieldset>
            <legend>Vertrag und Auszahlung</legend>
            <div className="contract-editor__grid">{extra.filter((spec) => !costs.includes(spec) && !taxHistory.includes(spec)).map(renderField)}</div>
            {sharedHorizon && <p className="contract-editor__note">
              Entnahme bis Alter {props.retirementEndAge}, gemeinsam für alle Depots und Kapitalentnahmen.{' '}
              {/* Leaving the page would throw away a contract that is not saved yet. */}
              {isNew ? 'Änderbar unter „Angaben“.'
                : <a href="/eingaben/" onClick={(event) => { event.preventDefault(); props.onEditSharedHorizon() }}>Ändern</a>}
            </p>}
          </fieldset>
          <fieldset>
            <legend>Kosten</legend>
            <p className="contract-editor__note">Stehen im Kostenblatt oder in den Vertragsunterlagen.</p>
            <div className="contract-editor__grid">{costs.map(renderField)}</div>
          </fieldset>
          <details className="contract-editor__help">
            <summary>Werte aus Belegen bestätigen</summary>
            {fieldSpecs.map((spec) => <ContractEditorEvidence key={spec.id} draft={draft} spec={spec} patchField={props.patchField} />)}
          </details>
          {!isNew && <button type="button" className="contract-editor__link" onClick={props.onOpenFurtherInputs}>Weitere Felder →</button>}
        </details>
        <div className="contract-editor__actions">
          <button className="contract-editor__primary" type="submit">Speichern</button>
          <button className="contract-editor__secondary" type="button" onClick={props.cancel}>Abbrechen</button>
        </div>
        {!isNew && props.remove && <button type="button" className="contract-editor__link" onClick={props.remove}>Vorsorge entfernen</button>}
      </form>
    </section>
  )
}
