import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { ContractEditorHostProps } from './VertragBearbeitenPage'
import { draftFieldValue, draftToCandidateInstance } from '../inventory/contractDraft'
import { capitalTaxReadinessForInstance } from '../../engine/capitalTaxReadiness'
import { activeRules } from '../../rules'
import type { InstanceCommon } from '../../domain/instances'
import { ContractEditorEvidence, ContractEditorField } from './ContractEditorField'
import './ContractEditor.css'

export interface ContractEditorProps extends Pick<ContractEditorHostProps,
  'draft' | 'fieldSpecs' | 'patchField' | 'setFieldUnknown' | 'errors' | 'save'> {
  mode: 'new' | 'edit'
  productLabel: string
  retirementEndAge: number
  cancel: () => void
  back: () => void
  onEditSharedHorizon: () => void
  onOpenFurtherInputs: () => void
  onOpenDetail?: () => void
  remove?: () => void
  productHint?: string
}

export function ContractEditor(props: ContractEditorProps) {
  const { draft, fieldSpecs, errors } = props
  const id = useId()
  const summary = useRef<HTMLDivElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const details = useRef<HTMLDetailsElement>(null)
  const [attempt, setAttempt] = useState(0)
  useLayoutEffect(() => { if (attempt > 0) summary.current?.focus() }, [attempt])
  const minimum = fieldSpecs.filter((spec) => spec.section === 'minimum' || spec.id === 'oldContractTaxFreeEligible')
  const extra = fieldSpecs.filter((spec) => !minimum.includes(spec))
  const costs = extra.filter((spec) => spec.section === 'fees' || spec.id === 'annualAssetFee')
  const sharedHorizon = draft.productId === 'etf' || draftFieldValue(draft, 'payoutMode') === 'kapitalverzehr'
  // QA-10: say before saving that an ETF with a current value needs its tax
  // history for a net estimate, using the same rule as the plan readiness.
  const missingTaxFields = draft.productId === 'etf'
    ? capitalTaxReadinessForInstance('etf', draftToCandidateInstance(draft) as unknown as InstanceCommon, undefined, activeRules)
      .missingFields.filter((key) => key !== 'currentValueEUR')
    : []
  const missingTaxSpecs = fieldSpecs.filter((spec) => missingTaxFields.includes(spec.id))
  const focusField = (specId: string) => {
    if (details.current) details.current.open = true
    const field = Array.from(form.current?.querySelectorAll<HTMLElement>('[data-contract-field]') ?? [])
      .find((element) => element.dataset.contractField === specId)
    field?.querySelector<HTMLElement>('input, select')?.focus()
  }
  const renderField = (spec: (typeof fieldSpecs)[number]) => (
    <ContractEditorField key={spec.id} draft={draft} spec={spec}
      patchField={props.patchField} setFieldUnknown={props.setFieldUnknown}
      error={attempt > 0 ? errors[spec.id] : undefined} />
  )

  return (
    <section className="contract-editor" data-testid="contract-editor" aria-labelledby={`${id}-title`}>
      <button type="button" className="contract-editor__link" onClick={props.back}>
        ← {props.mode === 'new' ? 'Andere Sparform' : 'Zurück zum Ergebnis'}
      </button>
      <header>
        <p className="contract-editor__kicker">{props.mode === 'new' ? 'Vorsorge ergänzen' : 'Vorsorge bearbeiten'}</p>
        <h1 id={`${id}-title`}>{props.productLabel}</h1>
        <p>Trage ein, was du weißt. Unbekannte Werte bleiben offen.</p>
        {props.mode === 'edit' && props.onOpenDetail && (
          <button type="button" className="contract-editor__link contract-editor__detail-link" onClick={props.onOpenDetail}>
            Ergebnis im Detail ansehen →
          </button>
        )}
        {props.productHint && <p className="contract-editor__note">{props.productHint}</p>}
      </header>
      <form ref={form} noValidate onSubmit={(event) => {
        event.preventDefault()
        if (!props.save()) {
          if (details.current && extra.some((spec) => errors[spec.id])) details.current.open = true
          setAttempt((current) => current + 1)
        }
      }}>
        {attempt > 0 && Object.keys(errors).length > 0 && (
          <div ref={summary} tabIndex={-1} role="alert" className="contract-editor__errors">
            <strong>Bitte prüfe deine Angaben.</strong>
            <ul>{fieldSpecs.filter((spec) => errors[spec.id]).map((spec) => (
              <li key={spec.id}><button type="button" className="contract-editor__link" onClick={() => {
                if (details.current && extra.includes(spec)) details.current.open = true
                const field = Array.from(form.current?.querySelectorAll<HTMLElement>('[data-contract-field]') ?? [])
                  .find((element) => element.dataset.contractField === spec.id)
                field?.querySelector<HTMLElement>('input, select')?.focus()
              }}>{spec.label}: {errors[spec.id]}</button></li>
            ))}</ul>
          </div>
        )}
        <fieldset>
          <legend>Dein Vertrag</legend>
          <div className="contract-editor__grid">{minimum.map(renderField)}</div>
        </fieldset>
        <details ref={details} className="contract-editor__details">
          <summary>Kosten & Auszahlung</summary>
          <fieldset>
            <legend>Vertragsdetails</legend>
            <div className="contract-editor__grid">{extra.filter((spec) => !costs.includes(spec)).map(renderField)}</div>
          </fieldset>
          <fieldset>
            <legend>Kosten</legend>
            <p className="contract-editor__note">Unbekannt ist nicht kostenlos. Der Wert bleibt als offen markiert.</p>
            <p className="contract-editor__note">Nicht bestätigte Kosten sind Annahmen. Die angezeigten Werte werden vorläufig für die Berechnung verwendet.</p>
            <details className="contract-editor__help">
              <summary>Wo finde ich die Kosten?</summary>
              <p>Im Kostenblatt deines Depots oder Vertrags. Bei Versicherungen können mehrere Kostenarten genannt sein. Übernimm die einzelnen Angaben aus deinen Unterlagen; bestätige nur Werte, die du kennst.</p>
            </details>
            <div className="contract-editor__grid">{costs.map(renderField)}</div>
          </fieldset>
          <fieldset>
            <legend>Angaben aus Belegen</legend>
            {fieldSpecs.map((spec) => <ContractEditorEvidence key={spec.id} draft={draft} spec={spec} patchField={props.patchField} />)}
          </fieldset>
          {sharedHorizon && <p className="contract-editor__note">
            Die gemeinsame Entnahmedauer bis Alter {props.retirementEndAge} gilt für alle Depots und Kapitalverzehr-Verträge.{' '}
            <a href="/eingaben/" onClick={(event) => { event.preventDefault(); props.onEditSharedHorizon() }}>Gemeinsame Entnahmedauer ändern</a>
          </p>}
          <button type="button" className="contract-editor__link" onClick={props.onOpenFurtherInputs}>Weitere Angaben & Produktdetails</button>
        </details>
        {missingTaxSpecs.length > 0 && <div className="contract-editor__note" role="note" data-testid="contract-editor-tax-basis-note">
          <p>Für eine Netto-Schätzung dieses Depots fehlen noch: {missingTaxSpecs.map((spec) => `„${spec.label}“`).join(' und ')} (unter „Kosten &amp; Auszahlung“ → „Vertragsdetails“).</p>
          <p>Du kannst das Depot trotzdem hinzufügen. Dann bleibt deine Gesamtrente „Noch offen“. Deine übrigen Renten zeigt der Plan weiter, als Teilergebnis ohne dieses Depot. Wir schätzen die fehlenden Steuerdaten nicht.</p>
          <button type="button" className="contract-editor__link" onClick={() => focusField(missingTaxSpecs[0].id)}>Jetzt ergänzen</button>
        </div>}
        <div className="contract-editor__actions">
          <button className="contract-editor__primary" type="submit">{props.mode === 'new' ? 'Zum Plan hinzufügen' : 'Änderungen übernehmen'}</button>
          <button className="contract-editor__secondary" type="button" onClick={props.cancel}>Abbrechen</button>
        </div>
        {props.mode === 'edit' && props.remove && <button type="button" className="contract-editor__link" onClick={props.remove}>Vorsorge entfernen</button>}
      </form>
    </section>
  )
}
