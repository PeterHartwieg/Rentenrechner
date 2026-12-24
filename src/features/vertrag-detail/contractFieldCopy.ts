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
import { formatPercent } from '../../utils/format'

export function contractFieldLabel(productId: MultiInstanceProductId, spec: ContractFieldSpec): string {
  if (spec.id === 'currentValueEUR') return 'Aktueller Wert (€)'
  if (spec.id === contributionFieldId(productId)) {
    return productId === 'bav' ? 'Dein monatlicher Bruttobeitrag (€)' : `${spec.label} (€)`
  }
  if (spec.id === 'contractStartYear') return 'Jahr des Vertragsbeginns'
  switch (spec.unit) {
    case 'ratio': return `${spec.label} (%)`
    case 'EUR': return `${spec.label} (€)`
    case 'EUR/Monat': return `${spec.label} (€/Monat)`
    case 'years': return `${spec.label} (Jahre)`
    default: return spec.label
  }
}

const CURRENT_VALUE_HINT: Record<MultiInstanceProductId, string> = {
  etf: 'Was dein Depot heute wert ist.',
  bav: 'Steht in der letzten Standmitteilung.',
  versicherung: 'Steht in der letzten Standmitteilung.',
  basisrente: 'Steht in der letzten Standmitteilung.',
  riester: 'Steht in der letzten Standmitteilung, inklusive Zulagen.',
  altersvorsorgedepot: 'Was dein Depot heute wert ist.',
}

export function contractFieldHint(productId: MultiInstanceProductId, spec: ContractFieldSpec): string | undefined {
  if (spec.hint) return spec.hint
  switch (spec.id) {
    case 'currentValueEUR':
      return CURRENT_VALUE_HINT[productId]
    case 'monthlyGrossConversion':
      return 'Steht als Entgeltumwandlung auf deiner Gehaltsabrechnung. Vor Steuern, ohne Arbeitgeberzuschuss.'
    case 'monthlyOwnContribution':
      return 'Was du selbst zahlst, ohne die Zulagen.'
    case 'contractStartYear':
      return productId === 'versicherung' ? 'Vom Jahr hängt ab, wie die Auszahlung besteuert wird.' : undefined
    case 'contractualFixedMonthly':
      return '0 bedeutet: kein zusätzlicher fester Arbeitgeberbeitrag.'
    case 'eligibility.directlyEligible':
      return 'Trifft meist zu, wenn du angestellt bist und in die gesetzliche Rentenversicherung einzahlst.'
    default:
      return spec.unknownMode === 'assumed-default'
        ? 'Wenn du es nicht weißt, bleibt die hinterlegte Art als angenommen markiert.' : undefined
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

/**
 * What the calculation uses for the fields behind "Mehr Details" as long as
 * nobody filled them in. Empty once every listed value has been answered.
 */
export function assumedDetails(draft: ContractDraft): readonly string[] {
  const cost = draft.productId === 'etf'
    ? assumedRate(draft, ['annualAssetFee'])
    : assumedRate(draft, ['fees.wrapperAssetFee', 'fees.fundAssetFee'])
  return [
    assumedOption(draft, 'durchfuehrungsweg'),
    assumedOption(draft, 'subtype'),
    assumedOption(draft, 'payoutMode'),
    cost === null ? null : `laufende Kosten ${formatPercent(cost, 2)} pro Jahr`,
  ].filter((entry): entry is string => entry !== null)
}
