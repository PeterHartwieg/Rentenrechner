import type { ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { assumedContributionReason } from '../../app/assumedDefaults'
import type { DurationDescriptor, PlanSourceRow } from '../../app/planSummary'
import type { MultiInstanceProductId } from '../../app/portfolioState'
import { getProductMeta } from '../../app/productPresentation'
import type { AnyWorkspaceInstance } from '../../app/resultReadiness'
import { ROUTES } from '../../app/useRoute'
import type { Workspace } from '../../domain/workspace'
import { activeRules } from '../../rules'
import { AssumedTag } from '../../ui/AssumedTag'
import { LiveNumberField } from '../../ui/LiveNumberField'
import { ProductIcon } from '../../ui/ProductIcon'
import { RouteLink, type Navigate } from '../../ui/chrome/RouteLink'
import { formatCurrency, formatPercent } from '../../utils/format'
import {
  contributionFieldId, draftFieldState, draftFieldValue, draftFromInstance, visibleFieldSpecs,
  type ContractDraft, type ContractFieldSpec,
} from '../inventory/contractDraft'
import { assumedDetails, contractFieldLabel } from '../vertrag-detail/contractFieldCopy'
import { contractCardId } from './contractCardId'
import { sourceColor } from './planColors'

export interface ContractCardProps {
  workspace: Workspace
  productId: MultiInstanceProductId
  instance: AnyWorkspaceInstance
  row: PlanSourceRow
  /** The contract's share of the net total; `null` while the total is open. */
  amount: number | null
  /** Return of the chosen scenario, used unless the contract has its own. */
  annualReturn: number | null
  open: boolean
  onToggle: () => void
  /** What the last change did, shown on the contract it happened to. */
  notice?: ReactNode
  /** The result waits for an answer here that an estimate can give. */
  onEstimate?: () => void
  navigate: Navigate
  onChange: (fieldId: string, value: number) => void
  onRemove: () => void
}

/** The slider covers everyday amounts; a larger contribution widens it. */
function contributionSliderMax(value: number | null): number {
  return (value ?? 0) > 1000 ? 5000 : 1000
}

function durationText(duration: DurationDescriptor): string {
  return duration.kind === 'lifelong' ? 'lebenslang' : `bis ${duration.endAge}`
}

/** Everything the calculation takes for granted about this contract, in one sentence. */
function assumptionsText(draft: ContractDraft, annualReturn: number | null): string {
  const subsidyAssumed = draftFieldState(draft, 'statutoryMinimumSubsidyEnabled') === 'assumed'
    && draftFieldValue(draft, 'statutoryMinimumSubsidyEnabled') === true
  return [
    annualReturn !== null && draftFieldValue(draft, 'expectedReturn') === null
      && `${formatPercent(annualReturn, 1)} Rendite vor Kosten`,
    draft.productId === 'bav' && subsidyAssumed
      && `${formatPercent(activeRules.bav.statutoryEmployerSubsidyPct, 0)} Zuschuss vom Arbeitgeber`,
    ...assumedDetails(draft),
  ].filter(Boolean).join(' · ')
}

/**
 * One contract: a line with its share, and the two amounts that move it once
 * opened. Everything else has a likely value, named underneath.
 */
export function ContractCard({
  workspace, productId, instance, row, amount, annualReturn, open, onToggle, notice, onEstimate, navigate, onChange, onRemove,
}: ContractCardProps) {
  const draft = draftFromInstance(productId, instance, workspace.baseline.profile.childBirthYears.length > 0)
  const contributionId = contributionFieldId(productId)
  const specs = visibleFieldSpecs(draft)
  const contribution = instance.status === 'paid_up' ? undefined : specs.find((spec) => spec.id === contributionId)
  const currentValue = specs.find((spec) => spec.id === 'currentValueEUR')
  const contributionValue = draftFieldValue(draft, contributionId)
  const productLabel = getProductMeta(productId)?.label ?? productId
  const showsProduct = row.label !== productLabel && !productLabel.startsWith(row.label)
  const cardId = contractCardId(instance.instanceId)
  const assumptions = assumptionsText(draft, annualReturn)

  const field = (spec: ContractFieldSpec, slider: boolean) => {
    const raw = draftFieldValue(draft, spec.id)
    const value = typeof raw === 'number' ? raw : null
    const isContribution = spec.id === contributionId
    // A new contract starts empty; tagging that zero would only repeat the line below.
    const assumed = draftFieldState(draft, spec.id) === 'assumed' && (isContribution || value !== 0)
    return <LiveNumberField key={spec.id} label={contractFieldLabel(productId, spec)} value={value}
      min={spec.min ?? 0} max={spec.max ?? 10_000_000} step={isContribution ? 5 : spec.step}
      slider={slider} sliderMax={contributionSliderMax(value)} groupingDot assumed={assumed}
      hint={isContribution && assumed ? assumedContributionReason(productId, workspace, draft) : undefined}
      onChange={(next) => onChange(spec.id, next)} />
  }

  return (
    <li className="plan-contract" id={cardId} data-open={open ? '' : undefined} data-motion={cardId}
      style={{ borderLeftColor: sourceColor(row) }}>
      <header>
        <ProductIcon kind={productId} />
        <h3><button type="button" aria-expanded={open} aria-controls={open ? `${cardId}-details` : undefined} onClick={onToggle}>{row.label}</button></h3>
        <ChevronDown size={18} aria-hidden="true" />
        <small>
          {showsProduct && <>{productLabel} · </>}
          {instance.status === 'paid_up' ? 'beitragsfrei' : typeof contributionValue === 'number' && `${formatCurrency(contributionValue)} im Monat`}
          {` · ${durationText(row.duration)}`}
        </small>
        <strong>{amount === null ? 'Noch offen' : `Anteil ${formatCurrency(amount)}`}</strong>
      </header>
      {notice}
      {open && <div className="plan-contract__details" id={`${cardId}-details`}>
        {onEstimate && <div className="plan-notice">
          <p>Hier fehlt noch eine Angabe für dein Ergebnis.</p>
          <button type="button" className="plan-link" onClick={onEstimate}>Mit Schätzung rechnen</button>
        </div>}
        {contribution && field(contribution, true)}
        {currentValue && field(currentValue, false)}
        {assumptions && <p className="plan-contract__assumed"><AssumedTag /> {assumptions}</p>}
        <footer>
          <RouteLink to={ROUTES.vertragBearbeiten(instance.instanceId)} navigate={navigate}
            aria-label={`Kosten, Auszahlung und mehr: ${row.label}`}>Kosten, Auszahlung, mehr</RouteLink>
          <button type="button" className="plan-link plan-link--quiet" aria-label={`${row.label} entfernen`} onClick={onRemove}>Entfernen</button>
        </footer>
      </div>}
    </li>
  )
}
