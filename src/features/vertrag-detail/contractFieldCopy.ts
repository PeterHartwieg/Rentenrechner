/**
 * Wording of the add / edit form. One place, so a field and the error summary
 * that points at it always use the same name.
 */
import type { MultiInstanceProductId } from '../inventory/inventoryProductRegistry'
import {
  contributionFieldId,
  draftFieldState,
  draftFieldValue,
  fieldSpecs,
  type ContractDraft,
  type ContractFieldSpec,
} from '../inventory/contractDraft'
import { formatCurrency, formatPercent } from '../../utils/format'

export function contractFieldLabel(productId: MultiInstanceProductId, spec: ContractFieldSpec): string {
  if (spec.id === 'currentValueEUR') return 'Aktueller Wert (€)'
  if (spec.id === contributionFieldId(productId)) {
    return productId === 'bav' ? 'Dein Monatsbeitrag, brutto (€)' : `${spec.label} (€)`
  }
  if (spec.id === 'contractStartYear') return 'Vertragsbeginn (Jahr)'
  switch (spec.unit) {
    case 'ratio': return `${spec.label} (%)`
    case 'EUR': return `${spec.label} (€)`
    case 'EUR/Monat': return `${spec.label} (€/Monat)`
    case 'years': return `${spec.label} (Jahre)`
    default: return spec.label
  }
}

/** Where to look the balance up. A depot shows its own value, so it needs no hint. */
const CURRENT_VALUE_HINT: Partial<Record<MultiInstanceProductId, string>> = {
  bav: 'Steht in der letzten Standmitteilung.',
  versicherung: 'Steht in der letzten Standmitteilung.',
  basisrente: 'Steht in der letzten Standmitteilung.',
  riester: 'Steht in der letzten Standmitteilung, mit Zulagen.',
}

export function contractFieldHint(productId: MultiInstanceProductId, spec: ContractFieldSpec): string | undefined {
  if (spec.hint) return spec.hint
  switch (spec.id) {
    case 'currentValueEUR':
      return CURRENT_VALUE_HINT[productId]
    case 'monthlyGrossConversion':
      return '„Entgeltumwandlung“ auf der Gehaltsabrechnung, ohne Arbeitgeberzuschuss.'
    case 'monthlyOwnContribution':
      return 'Ohne die Zulagen.'
    case 'contractStartYear':
      return productId === 'versicherung' ? 'Davon hängt die Steuer ab.' : undefined
    case 'rentenfaktor':
      return 'Monatsrente je 10.000 € Guthaben. Steht im Vertrag.'
    case 'fees.wrapperAssetFee':
      return 'Vom Guthaben, ohne Fondskosten.'
    case 'fees.acquisitionCostPct':
      return 'Anteil an der Summe aller Beiträge.'
    case 'fees.pensionPayoutFeePct':
      return 'Abzug von jeder Rentenzahlung.'
    case 'eligibility.directlyEligible':
      return 'Meist ja, wenn du gesetzlich rentenversichert angestellt bist.'
    default:
      return spec.unknownMode === 'assumed-default'
        ? 'Weißt du es nicht, rechnen wir mit dem Üblichen.' : undefined
  }
}

/** An unknown amount keeps the household total open only while the contract counts. */
export function unknownKeepsResultOpen(draft: ContractDraft, spec: ContractFieldSpec): boolean {
  if (!spec.core) return false
  const status = draftFieldValue(draft, 'status')
  return status === 'active' || (status === 'paid_up' && spec.id === 'currentValueEUR')
}

/** Without the detail in brackets: "Lebenslange Rente (Leibrente)" reads as "Lebenslange Rente". */
function assumedOption(draft: ContractDraft, id: string): string | null {
  if (draftFieldState(draft, id) !== 'assumed') return null
  const value = draftFieldValue(draft, id)
  const option = fieldSpecs(draft.productId).find((spec) => spec.id === id)?.options
    ?.find((candidate) => candidate.value === value)
  return option ? option.label.replace(/\s*\(.*\)$/, '') : null
}

function assumedRate(draft: ContractDraft, ids: readonly string[]): number | null {
  let sum = 0
  for (const id of ids) {
    const value = draftFieldValue(draft, id)
    if (draftFieldState(draft, id) !== 'assumed' || typeof value !== 'number') return null
    sum += value
  }
  return sum
}

/** A single assumed fee, or `null` once it is answered or costs nothing. */
function assumedFee(draft: ContractDraft, id: string): number | null {
  const value = assumedRate(draft, [id])
  return value ? value : null
}

/**
 * What the calculation uses for the fields behind "Mehr Details" as long as
 * nobody filled them in. Empty once every listed value has been answered.
 *
 * Every recurring charge is named with what it is taken from: the percentage
 * of the balance alone reads as the full price of the contract (#534).
 */
export function assumedDetails(draft: ContractDraft): readonly string[] {
  const isEtf = draft.productId === 'etf'
  const assetFee = isEtf
    ? assumedRate(draft, ['annualAssetFee'])
    : assumedRate(draft, ['fees.wrapperAssetFee', 'fees.fundAssetFee'])
  const contributionFee = isEtf ? null : assumedFee(draft, 'fees.contributionFee')
  const fixedFee = isEtf ? null : assumedFee(draft, 'fees.fixedMonthlyFee')
  const costs = [
    assetFee === null ? null : `${formatPercent(assetFee, 2)} vom Guthaben pro Jahr`,
    contributionFee === null ? null : `${formatPercent(contributionFee, 2)} je Beitrag`,
    fixedFee === null ? null : `${formatCurrency(fixedFee)} pro Monat`,
  ].filter((entry) => entry !== null)
  // Nothing was paid into an empty contract yet, so there is nothing to name.
  const paidIn = assumedRate(draft, ['historicalCostBasisEUR'])
  return [
    assumedOption(draft, 'durchfuehrungsweg'),
    assumedOption(draft, 'subtype'),
    assumedOption(draft, 'payoutMode'),
    costs.length === 0 ? null : `Kosten ${costs.join(' + ')}`,
    paidIn ? `${formatCurrency(paidIn)} vom heutigen Wert selbst eingezahlt` : null,
  ].filter((entry): entry is string => entry !== null)
}
