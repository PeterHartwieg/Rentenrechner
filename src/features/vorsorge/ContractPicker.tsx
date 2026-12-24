import { useId } from 'react'
import { ROUTES } from '../../app/useRoute'
import { productAvailabilityCopy } from '../../content/productAvailabilityCopy'
import { vorsorgeTypeCopy } from '../../content/vorsorgeTypes'
import { useFocusOnArrival } from '../../ui/useFocusOnArrival'
import { ContractEditor } from '../vertrag-detail/ContractEditor'
import type { ContractPickerProps } from './VorsorgeNeuPage'
import './ContractPicker.css'

const avdAvailability = productAvailabilityCopy.altersvorsorgedepot
const avdNote = typeof avdAvailability === 'function' ? undefined : avdAvailability.note

/**
 * "Vorsorge hinzufügen": pick a type, then fill in the short form. Without a
 * saved pension estimate there is no result to add to, so that comes first.
 */
export function ContractPicker(props: ContractPickerProps & { retirementEndAge: number }) {
  if (props.selectedProductId && props.selectedProduct) {
    const back = () => props.navigate(ROUTES.vorsorgeNeu)
    if (props.onStartPlan) {
      return <PensionFirst key={props.selectedProductId} productLabel={props.selectedProduct.label}
        onStart={props.onStartPlan} onBack={back} />
    }
    return (
      <ContractEditor key={props.selectedProductId} {...props}
        mode="new" productLabel={props.selectedProduct.label}
        productDescription={vorsorgeTypeCopy[props.selectedProductId]}
        productHint={props.selectedProductId === 'altersvorsorgedepot' ? avdNote : undefined}
        cancel={props.onCancel} back={back}
        onEditSharedHorizon={() => props.navigate(ROUTES.eingaben)}
        onOpenFurtherInputs={() => props.navigate(ROUTES.eingabenProdukte)} />
    )
  }
  return <TypeChoice {...props} />
}

function TypeChoice(props: ContractPickerProps) {
  const id = useId()
  const heading = useFocusOnArrival<HTMLHeadingElement>()
  return (
    <section className="contract-picker" data-testid="contract-picker">
      <button type="button" className="contract-editor__link" onClick={props.onCancel}>← Zurück zum Ergebnis</button>
      <header>
        <p className="contract-editor__kicker">Vorsorge hinzufügen</p>
        <h1 ref={heading} tabIndex={-1}>Was möchtest du hinzufügen?</h1>
        <p>Nicht sicher, was du hast? Der Name steht auf der ersten Seite deiner Unterlagen.</p>
      </header>
      <div className="contract-picker__choices">
        {props.availableProducts.map((product) => (
          <button key={product.id} type="button" className="contract-picker__choice"
            aria-labelledby={`${id}-${product.id}`} aria-describedby={`${id}-${product.id}-text`}
            onClick={() => props.onSelectProduct(product.id)}>
            <strong id={`${id}-${product.id}`}>{product.label}</strong>
            <span id={`${id}-${product.id}-text`}>{vorsorgeTypeCopy[product.id]}</span>
            <span className="contract-picker__arrow" aria-hidden="true">→</span>
          </button>
        ))}
      </div>
    </section>
  )
}

function PensionFirst({ productLabel, onStart, onBack }: {
  productLabel: string
  onStart: () => void
  onBack: () => void
}) {
  const heading = useFocusOnArrival<HTMLHeadingElement>()
  return (
    <section className="contract-picker" data-testid="vorsorge-pension-first">
      <button type="button" className="contract-editor__link" onClick={onBack}>← Andere Vorsorge wählen</button>
      <header>
        <p className="contract-editor__kicker">Vorsorge hinzufügen</p>
        <h1 ref={heading} tabIndex={-1}>Erst kurz deine Rente, dann „{productLabel}“</h1>
        <p>Was dir das im Alter bringt, hängt von deinem Alter und Einkommen ab. Danach geht es direkt hier weiter.</p>
      </header>
      <button type="button" className="contract-editor__primary" onClick={onStart}>Weiter zu deinen Angaben</button>
    </section>
  )
}
