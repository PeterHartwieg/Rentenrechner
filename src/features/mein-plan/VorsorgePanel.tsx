import { useEffect, useRef } from 'react'
import { Plus } from 'lucide-react'
import type { PlanSourceRow } from '../../app/planSummary'
import type { PlanTotals } from '../../app/planChange'
import type { ContractChange, MultiInstanceProductId } from '../../app/portfolioState'
import { householdTotalNeedsCapitalBasis, listWorkspaceInstances, type AnyWorkspaceInstance } from '../../app/resultReadiness'
import type { Workspace } from '../../domain/workspace'
import { PRODUCT_REGISTRY } from '../../engine/productRegistry'
import { getProductMeta } from '../../app/productPresentation'
import { ROUTES } from '../../app/useRoute'
import { QUICK_CONTRACT_CONTRIBUTION_EUR } from '../../app/quickPlan'
import { vorsorgeTypeCopy } from '../../content/vorsorgeTypes'
import { contributionFieldId, draftFieldValue, draftFromInstance, visibleFieldSpecs, type ContractFieldSpec } from '../inventory/contractDraft'
import { contractFieldHint, contractFieldLabel } from '../vertrag-detail/contractFieldCopy'
import { LiveNumberField } from '../../ui/LiveNumberField'
import { RouteLink, type Navigate } from '../../ui/chrome/RouteLink'
import { formatCurrency } from '../../utils/format'
import { useFeedbackTarget } from '../qa-feedback'
import { PlanDurationText } from './PlanDurationText'
import { contractCardId } from './contractCardId'
import { sourceColor } from './planColors'

/** The last change, with its undo and, for a contract, what it did to the result. */
export interface PlanNotification {
  /** Identity of the change, so its notice takes focus once and not on every visit. */
  id?: string
  message: string
  onUndo?: () => void
  contract?: Pick<ContractChange, 'kind' | 'instanceId'> & {
    /** `null` when there was no complete total to compare with. */
    totalsBefore: PlanTotals | null
  }
}

export interface VorsorgePanelProps {
  workspace: Workspace
  rows: readonly PlanSourceRow[]
  /** A contract's share of the net total in the chosen money basis; `null` while the total is open. */
  amountOf: (row: PlanSourceRow) => number | null
  /** Current net cost of all contributions per month; `null` when it is open. */
  monthlyCost: number | null
  notification?: PlanNotification
  /** What the last change did to the total, ready to read. */
  changeText: string | null
  /** Product a visitor came for; its button is the highlighted one. */
  suggestedProduct?: MultiInstanceProductId
  navigate: Navigate
  onAdd: (productId: MultiInstanceProductId) => void
  onChange: (productId: MultiInstanceProductId, instanceId: string, fieldId: string, value: number) => void
  onRemove: (productId: MultiInstanceProductId, instanceId: string) => void
}

const PRODUCTS = PRODUCT_REGISTRY.map(({ metadata }) => metadata)

/** Survives remounts, so coming back to the result does not grab focus again. */
let announcedNotificationId: string | undefined

/** Every contract with its own live controls, and one button per type to add. */
export function VorsorgePanel(props: VorsorgePanelProps) {
  const { workspace, rows, notification, navigate } = props
  const { targetProps } = useFeedbackTarget({ id: 'results.vorsorge', label: 'Deine Vorsorge', precision: 'section' })
  const noticeRef = useRef<HTMLDivElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const noticeId = notification?.contract && notification.id
  // The button that caused the change may be gone. Take focus, and with it the
  // scroll position, to what happened.
  useEffect(() => {
    if (!noticeId || announcedNotificationId === noticeId) return
    announcedNotificationId = noticeId
    if (document.activeElement === null || document.activeElement === document.body) noticeRef.current?.focus()
  }, [noticeId])
  const contracts = listWorkspaceInstances(workspace.baseline.assumptions).flatMap(({ productId, instance }) => {
    const row = rows.find((candidate) => candidate.instanceId === instance.instanceId)
    return row ? [{ productId: productId as MultiInstanceProductId, instance, row }] : []
  })
  const hasChildren = workspace.baseline.profile.childBirthYears.length > 0
  return (
    <section className="plan-card plan-vorsorge" id="vorsorge" aria-labelledby="plan-vorsorge-title" {...targetProps}>
      <header className="plan-card__head">
        <h2 id="plan-vorsorge-title" ref={headingRef} tabIndex={-1}>Deine Vorsorge</h2>
        {contracts.length > 0 && props.monthlyCost !== null
          && <p>Kostet dich netto {formatCurrency(props.monthlyCost)} im Monat.</p>}
      </header>
      <div role="status" className="plan-vorsorge__status">
        {notification && <div className="plan-notice plan-notice--change" ref={noticeRef} tabIndex={-1}>
          <p><strong>{notification.message}</strong></p>
          {props.changeText && <p data-testid="plan-change-effect">{props.changeText}</p>}
          {notification.onUndo && <button type="button" className="plan-link" onClick={() => {
            notification.onUndo?.()
            headingRef.current?.focus()
          }}>Rückgängig</button>}
        </div>}
      </div>
      {contracts.length > 0 && <ul className="plan-contracts" aria-label="Deine Verträge">
        {contracts.map(({ productId, instance, row }) => <ContractCard key={instance.instanceId}
          productId={productId} instance={instance} row={row} amount={props.amountOf(row)} hasChildren={hasChildren}
          navigate={navigate}
          onChange={(fieldId, value) => props.onChange(productId, instance.instanceId, fieldId, value)}
          onRemove={() => props.onRemove(productId, instance.instanceId)} />)}
      </ul>}
      <div className={`plan-add${contracts.length > 0 ? ' plan-add--compact' : ''}`} role="group" aria-labelledby="plan-add-title">
        <h3 id="plan-add-title">{contracts.length > 0 ? 'Noch etwas hinzufügen' : 'Was sparst du, oder was willst du ausprobieren?'}</h3>
        <ul>
          {PRODUCTS.map((product) => <li key={product.id}>
            <button type="button" aria-label={`${product.label} hinzufügen`}
              data-suggested={props.suggestedProduct === product.id ? '' : undefined}
              onClick={() => props.onAdd(product.id)}>
              <Plus size={18} aria-hidden="true" />
              <span>
                <strong>{contracts.length > 0 ? product.shortLabel : product.label}</strong>
                {contracts.length === 0 && <small>{vorsorgeTypeCopy[product.id]}</small>}
              </span>
            </button>
          </li>)}
        </ul>
        {contracts.length === 0 && <p className="plan-muted">Startet mit {formatCurrency(QUICK_CONTRACT_CONTRIBUTION_EUR)} im Monat. Den Betrag änderst du direkt hier.</p>}
      </div>
    </section>
  )
}

/** The slider covers everyday amounts; a larger contribution widens it. */
function contributionSliderMax(value: number | null): number {
  return (value ?? 0) > 1000 ? 5000 : 1000
}

function ContractCard({ productId, instance, row, amount, hasChildren, navigate, onChange, onRemove }: {
  productId: MultiInstanceProductId
  instance: AnyWorkspaceInstance
  row: PlanSourceRow
  amount: number | null
  hasChildren: boolean
  navigate: Navigate
  onChange: (fieldId: string, value: number) => void
  onRemove: () => void
}) {
  const draft = draftFromInstance(productId, instance, hasChildren)
  const contributionId = contributionFieldId(productId)
  // Tax history only matters, and is only asked for, once there is a balance
  // whose payout cannot be taxed without it.
  const needsTaxHistory = householdTotalNeedsCapitalBasis(productId, instance, false)
  const specs = visibleFieldSpecs(draft)
  const taxHistory = needsTaxHistory ? specs.filter((spec) => spec.id.startsWith('historical')) : []
  const contribution = specs.find((spec) => spec.id === contributionId)
  const currentValue = specs.find((spec) => spec.id === 'currentValueEUR')
  const productLabel = getProductMeta(productId)?.label ?? productId
  const field = (spec: ContractFieldSpec, options: { slider?: boolean; hint?: string } = {}) => {
    const raw = draftFieldValue(draft, spec.id)
    const value = typeof raw === 'number' ? raw : null
    const isContribution = spec.id === contributionId
    return <LiveNumberField key={spec.id} label={contractFieldLabel(productId, spec)} value={value}
      min={spec.min ?? 0} max={spec.max ?? 10_000_000} step={isContribution ? 5 : spec.step}
      slider={options.slider ?? false} sliderMax={contributionSliderMax(value)}
      groupingDot hint={options.hint} onChange={(next) => onChange(spec.id, next)} />
  }
  return (
    <li className="plan-contract" id={contractCardId(instance.instanceId)}>
      <header>
        <i className="plan-swatch" style={{ background: sourceColor(row) }} aria-hidden="true" />
        <h3>{row.label}</h3>
        <strong>{amount === null ? 'Noch offen' : `Anteil ${formatCurrency(amount)}`}</strong>
        <small>
          {row.label !== productLabel && !productLabel.startsWith(row.label) && <>{productLabel} · </>}
          <PlanDurationText duration={row.duration} />
          {instance.status === 'paid_up' && <> · beitragsfrei</>}
        </small>
      </header>
      {contribution && instance.status !== 'paid_up' && field(contribution, { slider: true })}
      {currentValue && field(currentValue)}
      {taxHistory.length > 0 && <div className="plan-contract__tax">
        <p>Für die Steuer auf den heutigen Wert:</p>
        {taxHistory.map((spec) => field(spec, { hint: contractFieldHint(productId, spec) }))}
      </div>}
      <footer>
        <RouteLink to={ROUTES.vertragBearbeiten(instance.instanceId)} navigate={navigate}
          aria-label={`Kosten, Auszahlung und mehr: ${row.label}`}>Kosten, Auszahlung, mehr</RouteLink>
        <button type="button" className="plan-link plan-link--quiet" aria-label={`${row.label} entfernen`} onClick={onRemove}>Entfernen</button>
      </footer>
    </li>
  )
}
