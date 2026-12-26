import { surrenderTransfersFrom } from '../../app/resultReadiness'
import { ROUTES } from '../../app/useRoute'
import type { ContractEditorHostProps } from './VertragBearbeitenPage'
import { ContractEditor } from './ContractEditor'

export function ContractEditorHost(props: ContractEditorHostProps) {
  if (!props.instance) {
    return (
      <section className="contract-editor" data-testid="vertrag-bearbeiten-empty">
        <h1>Vertrag nicht gefunden</h1>
        <p>Zu <code>{props.instanceId}</code> gibt es keinen Eintrag. Vielleicht hast du ihn entfernt.</p>
        <button type="button" className="contract-editor__link" onClick={props.onCancel}>← {props.backLabel ?? 'Ergebnis'}</button>
      </section>
    )
  }
  return (
    <div data-testid="vertrag-bearbeiten">
      <ContractEditor {...props} mode="edit" productLabel={editorTitle(props)}
        productHint={props.productLabel && editorTitle(props) !== props.productLabel ? props.productLabel : undefined}
        retirementEndAge={props.workspace.baseline.assumptions.retirementEndAge}
        profile={props.workspace.baseline.profile}
        hasSurrenderTransfer={surrenderTransfersFrom(props.workspace.baseline.assumptions, props.instanceId).length > 0}
        back={props.cancel}
        onEditSharedHorizon={() => props.navigate(ROUTES.eingaben)}
        onOpenFurtherInputs={() => props.navigate(ROUTES.eingabenProdukte)} />
    </div>
  )
}

/** Two ETF-Depots need telling apart, so the user's own name comes first. */
function editorTitle({ instance, productLabel }: ContractEditorHostProps): string {
  return instance?.label || productLabel || 'Vorsorge'
}
