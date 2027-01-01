import { useEffect, useRef } from 'react'
import { Plus } from 'lucide-react'
import type { PlanSourceRow } from '../../app/planSummary'
import type { PlanTotals } from '../../app/planChange'
import type { ContractChange, MultiInstanceProductId } from '../../app/portfolioState'
import { scrollToElement } from '../../app/viewTransition'
import { listWorkspaceInstances } from '../../app/resultReadiness'
import type { PortfolioFunding, Workspace } from '../../domain/workspace'
import { PRODUCT_REGISTRY } from '../../engine/productRegistry'
import { vorsorgeTypeCopy } from '../../content/vorsorgeTypes'
import { ProductIcon } from '../../ui/ProductIcon'
import type { Navigate } from '../../ui/chrome/RouteLink'
import { formatCurrency } from '../../utils/format'
import { useFeedbackTarget } from '../qa-feedback'
import { ContractCard } from './ContractCard'
import { contractCardId } from './contractCardId'

/** The last change, with its undo and, for a contract, what it did to the result. */
export interface PlanNotification {
  /** Identity of the change, so the page moves to it once and not on every visit. */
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
  /** What the calculation grants each contract. */
  funding: PortfolioFunding
  /** Current net cost of all contributions per month; `null` when it is open. */
  monthlyCost: number | null
  /** Return of the chosen scenario. */
  annualReturn: number | null
  /** The one opened contract. */
  openContractId: string | null
  onOpenContract: (instanceId: string | null) => void
  /** Contracts whose missing answer an estimate can stand in for. */
  estimableIds: readonly string[]
  onEstimate: (instanceIds: readonly string[]) => void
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

/** Survives remounts, so coming back to the result does not move the page again. */
let announcedNotificationId: string | undefined

/** `true` the first time a change is asked about. */
function isNewChange(id: string): boolean {
  if (announcedNotificationId === id) return false
  announcedNotificationId = id
  return true
}

/** Every contract as one line that opens, and one button per type to add. */
export function VorsorgePanel(props: VorsorgePanelProps) {
  const { workspace, rows, notification, onOpenContract } = props
  const { targetProps } = useFeedbackTarget({ id: 'results.vorsorge', label: 'Deine Vorsorge', precision: 'section' })
  const headingRef = useRef<HTMLHeadingElement>(null)
  const contracts = listWorkspaceInstances(workspace.baseline.assumptions).flatMap(({ productId, instance }) => {
    const row = rows.find((candidate) => candidate.instanceId === instance.instanceId)
    return row ? [{ productId: productId as MultiInstanceProductId, instance, row }] : []
  })
  const changedId = notification?.contract?.kind === 'removed' ? undefined
    : contracts.find(({ instance }) => instance.instanceId === notification?.contract?.instanceId)?.instance.instanceId
  const noticeId = notification?.contract && notification.id
  // The button that caused the change may be gone or far away. Take focus, and
  // with it the window, to what happened: the new contract, opened, or the list.
  useEffect(() => {
    if (!noticeId || !isNewChange(noticeId)) return
    const active = document.activeElement
    if (active instanceof HTMLElement && active.matches('input, textarea, select')) return
    if (changedId) {
      const card = document.getElementById(contractCardId(changedId))
      card?.querySelector<HTMLElement>('h3 button')?.focus({ preventScroll: true })
      card?.scrollIntoView?.({ block: 'center' })
    } else {
      headingRef.current?.focus({ preventScroll: true })
      headingRef.current?.scrollIntoView?.({ block: 'nearest' })
    }
  }, [noticeId, changedId])

  const notice = notification && <div className="plan-notice plan-notice--change">
    {(!changedId || !props.changeText) && <p><strong>{notification.message}</strong></p>}
    {props.changeText && <p data-testid="plan-change-effect">{props.changeText}</p>}
    {notification.onUndo && <button type="button" className="plan-link" onClick={() => {
      notification.onUndo?.()
      headingRef.current?.focus({ preventScroll: true })
      scrollToElement(headingRef.current, 'nearest')
    }}>Rückgängig</button>}
  </div>

  return (
    <section className="plan-card plan-vorsorge" id="vorsorge" tabIndex={-1} aria-labelledby="plan-vorsorge-title" {...targetProps}>
      <header className="plan-card__head">
        <h2 id="plan-vorsorge-title" ref={headingRef} tabIndex={-1}>Deine Vorsorge</h2>
        {contracts.length > 0 && props.monthlyCost !== null
          && <p>Kostet dich netto {formatCurrency(props.monthlyCost)} im Monat.</p>}
      </header>
      {/* Always mounted, so the change is announced; it is shown on the contract itself. */}
      <div role="status" className="plan-vorsorge__status">
        {changedId ? <p className="plan-sr">{notification?.message} {props.changeText}</p> : notice}
      </div>
      {contracts.length > 0 && <ul className="plan-contracts" aria-label="Deine Verträge">
        {contracts.map(({ productId, instance, row }) => {
          const id = instance.instanceId
          const open = props.openContractId === id
          return <ContractCard key={id} workspace={workspace}
            productId={productId} instance={instance} row={row} funding={props.funding} amount={props.amountOf(row)} annualReturn={props.annualReturn}
            open={open} onToggle={() => onOpenContract(open ? null : id)}
            notice={changedId === id ? notice : undefined}
            onEstimate={props.estimableIds.includes(id) ? () => props.onEstimate([id]) : undefined}
            navigate={props.navigate}
            onChange={(fieldId, value) => props.onChange(productId, id, fieldId, value)}
            onRemove={() => props.onRemove(productId, id)} />
        })}
      </ul>}
      <div className={`plan-add${contracts.length > 0 ? ' plan-add--compact' : ''}`} role="group" aria-labelledby="plan-add-title" data-motion="add">
        <h3 id="plan-add-title">{contracts.length > 0 ? 'Noch etwas hinzufügen' : 'Was sparst du, oder was willst du ausprobieren?'}</h3>
        {contracts.length === 0 && <p className="plan-muted">Ein Klick rechnet sofort mit üblichen Werten. Alles lässt sich ändern.</p>}
        <ul>
          {PRODUCTS.map((product) => <li key={product.id}>
            <button type="button" aria-label={`${product.label} hinzufügen`}
              data-suggested={props.suggestedProduct === product.id ? '' : undefined}
              onClick={() => props.onAdd(product.id)}>
              <ProductIcon kind={product.id} size={contracts.length > 0 ? 'sm' : 'md'} />
              <span>
                <strong>{contracts.length > 0 ? product.shortLabel : product.label}</strong>
                {contracts.length === 0 && <small>{vorsorgeTypeCopy[product.id]}</small>}
              </span>
              <Plus size={18} aria-hidden="true" />
            </button>
          </li>)}
        </ul>
      </div>
    </section>
  )
}
