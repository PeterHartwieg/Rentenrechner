// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { defaultWorkspace, saveWorkspace, loadSavedWorkspace } from '../../storage'
import { PRODUCT_REGISTRY } from '../../engine/productRegistry'
import { ROUTES } from '../../app/useRoute'
import { useContractDraft } from '../inventory/useContractDraft'
import { INVENTORY_PRODUCT_REGISTRY, type MultiInstanceProductId } from '../inventory/inventoryProductRegistry'
import type { ContractDraftPatch } from '../inventory/contractDraft'
import { ContractEditor } from './ContractEditor'
import { VertragBearbeitenPage } from './VertragBearbeitenPage'

function Harness({ productId = 'etf', onSave = () => {}, onCancel = () => {}, onOpenDetail }: {
  productId?: MultiInstanceProductId
  onSave?: (patch: ContractDraftPatch) => void
  onCancel?: () => void
  onOpenDetail?: () => void
}) {
  const api = useContractDraft({ productId, instance: null, workspace: defaultWorkspace })
  const [open, setOpen] = useState(true)
  if (!open) return <button onClick={() => setOpen(true)}>Editor öffnen</button>
  return <ContractEditor {...api} fieldSpecs={api.visibleSpecs} mode="new"
    productLabel={PRODUCT_REGISTRY.find((entry) => entry.metadata.id === productId)!.metadata.label}
    retirementEndAge={96} onEditSharedHorizon={vi.fn()} onOpenFurtherInputs={vi.fn()} back={vi.fn()}
    onOpenDetail={onOpenDetail}
    cancel={() => { api.reset(); setOpen(false); onCancel() }}
    save={() => { if (!api.valid) return false; onSave(api.toPatch()); return true }} />
}

const capital = () => screen.getByRole('spinbutton', { name: 'Aktueller Wert (€)' })
const monthly = () => screen.getByRole('spinbutton', { name: 'Monatliche Sparrate (€)' })
const unknownCapital = () => screen.getByRole('checkbox', { name: 'Aktueller Wert (€): Weiß ich nicht' })
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Zum Plan hinzufügen' }))
const type = (element: HTMLElement, value: string) => fireEvent.change(element, { target: { value } })
const documentLabel = 'Ich habe diesen Wert aus einem Beleg (z. B. Kontoauszug, Vertragsunterlagen) übernommen'
// The accessible name carries the field name (audit F20); the visible sentence stays generic.
const documentCheckboxName = /: Wert aus einem Beleg übernommen$/
const documentCheckbox = (field: string) => within(screen.getByRole('group', { name: field }))
  .getByRole('checkbox', { name: `${field}: Wert aus einem Beleg übernommen` })

afterEach(cleanup)

beforeEach(() => localStorage.clear())

describe('contract editor with real draft hook', () => {
  it('does not offer result details for a new contract even when a callback is supplied', () => {
    render(<Harness onOpenDetail={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Ergebnis im Detail ansehen →' })).not.toBeInTheDocument()
  })

  it('starts with empty required core fields, not unknown, and focuses the error summary on failed save', () => {
    const onSave = vi.fn()
    render(<Harness onSave={onSave} />)
    expect(capital()).toHaveValue('')
    expect(capital()).toBeRequired()
    expect(unknownCapital()).not.toBeChecked()
    submit()
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveFocus()
    expect(capital()).toHaveAttribute('aria-invalid', 'true')
  })

  it('saves a typed zero contribution as entered and unknown capital as omitted without touching its neighbour', () => {
    const onSave = vi.fn()
    render(<Harness onSave={onSave} />)
    type(monthly(), '0')
    fireEvent.click(unknownCapital())
    expect(monthly()).toHaveValue('0')
    expect(capital()).not.toBeRequired()
    submit()
    const saved = onSave.mock.calls[0][0] as ContractDraftPatch
    expect(saved.patch.monthlyContribution).toBe(0)
    expect(saved.inputStatus.monthlyContribution).toBe('entered')
    expect(saved.patch).not.toHaveProperty('currentValueEUR')
    expect(saved.inputStatus.currentValueEUR).toBe('unknown')
  })

  it('restores a remembered value after unchecking unknown, and typing zero clears unknown', () => {
    const onSave = vi.fn()
    render(<Harness onSave={onSave} />)
    type(capital(), '1234.56')
    type(monthly(), '150')
    fireEvent.click(unknownCapital())
    fireEvent.click(unknownCapital())
    expect(capital()).toHaveValue('1234.56')
    fireEvent.click(unknownCapital())
    type(capital(), '0')
    expect(unknownCapital()).not.toBeChecked()
    submit()
    expect(onSave.mock.calls[0][0].patch.currentValueEUR).toBe(0)
    expect(onSave.mock.calls[0][0].inputStatus.currentValueEUR).toBe('entered')
  })

  it('clearing a known input stays blank and invalid after blur', () => {
    const onSave = vi.fn()
    render(<Harness onSave={onSave} />)
    type(capital(), '30')
    type(monthly(), '40')
    type(monthly(), '')
    fireEvent.blur(monthly())
    expect(monthly()).toHaveValue('')
    submit()
    expect(onSave).not.toHaveBeenCalled()
  })

  it('keeps disclosure edits, uses ratio storage and confirms document provenance explicitly', () => {
    const onSave = vi.fn()
    render(<Harness onSave={onSave} />)
    type(capital(), '0'); type(monthly(), '100')
    const disclosure = screen.getByText('Kosten & Auszahlung').closest('details')!
    fireEvent.click(screen.getByText('Kosten & Auszahlung'))
    const name = screen.getByRole('textbox', { name: 'Eigener Name (optional)' })
    type(name, 'Mein Depot')
    const fee = screen.getByRole('spinbutton', { name: 'Laufende Fondskosten p.a. (TER) (%)' })
    type(fee, '0.35')
    fireEvent.click(documentCheckbox('Laufende Fondskosten p.a. (TER)'))
    expect(fee).toHaveAccessibleDescription('lt. Beleg')
    fireEvent.click(screen.getByText('Kosten & Auszahlung'))
    expect(disclosure).not.toHaveAttribute('open')
    fireEvent.click(screen.getByText('Kosten & Auszahlung'))
    expect(name).toHaveValue('Mein Depot')
    expect(fee).toHaveValue(0.35)
    expect(screen.getByText(/Die gemeinsame Entnahmedauer bis Alter 96/)).toBeInTheDocument()
    submit()
    expect(onSave.mock.calls[0][0].patch.annualAssetFee).toBeCloseTo(0.0035)
    expect(onSave.mock.calls[0][0].inputStatus.annualAssetFee).toBe('document')
    expect(onSave.mock.calls[0][0].patch.label).toBe('Mein Depot')
  })

  it('confirms individual minimum fields only inside the disclosure and unchecks back to entered', () => {
    const onSave = vi.fn()
    render(<Harness onSave={onSave} />)
    type(capital(), '0'); type(monthly(), '100')
    for (const checkbox of screen.getAllByRole('checkbox', { name: documentCheckboxName })) {
      expect(checkbox).not.toBeVisible()
    }
    expect(screen.getAllByText(documentLabel).length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: 'Wert aus Beleg bestätigen' })).not.toBeInTheDocument()
    expect(monthly()).toHaveAccessibleDescription('von dir')
    fireEvent.click(screen.getByText('Kosten & Auszahlung'))
    const checkbox = documentCheckbox('Monatliche Sparrate')
    expect(checkbox.closest('details')).toBe(screen.getByText('Kosten & Auszahlung').closest('details'))
    expect(checkbox).toHaveAccessibleDescription('Monatliche Sparrate')
    expect(checkbox).not.toBeChecked()
    fireEvent.click(checkbox)
    expect(checkbox).toBeChecked()
    expect(monthly()).toHaveAccessibleDescription('lt. Beleg')
    expect(capital()).toHaveAccessibleDescription('von dir')
    submit()
    expect(onSave.mock.lastCall![0].inputStatus.monthlyContribution).toBe('document')
    fireEvent.click(checkbox)
    expect(checkbox).not.toBeChecked()
    expect(monthly()).toHaveAccessibleDescription('von dir')
    submit()
    expect(onSave.mock.lastCall![0].inputStatus.monthlyContribution).toBe('entered')
    expect(onSave.mock.lastCall![0].patch.monthlyContribution).toBe(100)
  })

  it('offers no document confirmation for blank or unknown values and accepts entered zero', () => {
    render(<Harness />)
    fireEvent.click(screen.getByText('Kosten & Auszahlung'))
    expect(screen.queryByRole('group', { name: 'Monatliche Sparrate' })).not.toBeInTheDocument()
    type(monthly(), '0')
    fireEvent.click(documentCheckbox('Monatliche Sparrate'))
    expect(monthly()).toHaveAccessibleDescription('lt. Beleg')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Monatliche Sparrate (€): Weiß ich nicht' }))
    expect(screen.queryByRole('group', { name: 'Monatliche Sparrate' })).not.toBeInTheDocument()
  })

  it('opens details on invalid cost input and preserves the blank after blur', () => {
    const onSave = vi.fn()
    render(<Harness onSave={onSave} />)
    type(capital(), '0'); type(monthly(), '100')
    fireEvent.click(screen.getByText('Kosten & Auszahlung'))
    const fee = screen.getByRole('spinbutton', { name: 'Laufende Fondskosten p.a. (TER) (%)' })
    type(fee, '')
    fireEvent.blur(fee)
    fireEvent.click(screen.getByText('Kosten & Auszahlung'))
    submit()
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.getByText('Kosten & Auszahlung').closest('details')).toHaveAttribute('open')
    expect(fee).toHaveValue(null)
    expect(fee).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('alert')).toHaveFocus()
  })

  it('cancel discards edits and never saves', () => {
    const onSave = vi.fn(), onCancel = vi.fn()
    render(<Harness onSave={onSave} onCancel={onCancel} />)
    type(monthly(), '444')
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }))
    expect(onCancel).toHaveBeenCalledOnce()
    expect(onSave).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Editor öffnen' }))
    expect(monthly()).toHaveValue('')
  })

  it('shows bAV classification and separate statutory and fixed employer support', () => {
    render(<Harness productId="bav" />)
    expect(screen.getByRole('spinbutton', { name: 'Jahr des Vertragsbeginns' })).toBeInTheDocument()
    const kind = screen.getByRole('combobox', { name: 'Art der betrieblichen Vorsorge' })
    expect(kind).toContainHTML('Weiß ich nicht')
    expect(screen.getByRole('checkbox', { name: /Gesetzlicher Arbeitgeberzuschuss/ })).toBeInTheDocument()
    const contribution = screen.getByRole('spinbutton', { name: 'Dein monatlicher Bruttobeitrag (€)' })
    expect(contribution).toHaveAccessibleDescription(/ohne Arbeitgeberzuschuss/)
    expect(screen.getByRole('spinbutton', { name: 'Zusätzlicher fester Arbeitgeberbeitrag (€/Monat)' }))
      .toHaveAccessibleDescription(/0 bedeutet: kein zusätzlicher/)
    fireEvent.change(kind, { target: { value: '' } })
    expect(kind.closest('[data-contract-field]')).toHaveTextContent('Angenommen')
  })

  it('shows conditional insurance classification and preserves the three payout modes', () => {
    render(<Harness productId="versicherung" />)
    type(screen.getByRole('spinbutton', { name: 'Jahr des Vertragsbeginns' }), '2000')
    expect(screen.getByRole('checkbox', { name: /Altvertrag.*Steuerfreiheits/ })).toBeInTheDocument()
    fireEvent.click(screen.getByText('Kosten & Auszahlung'))
    const mode = screen.getByRole('combobox', { name: 'Auszahlungsform' })
    fireEvent.change(mode, { target: { value: 'zeitrente' } })
    expect(screen.getByRole('spinbutton', { name: 'Laufzeit der Zeitrente (Jahre)' })).toBeInTheDocument()
    fireEvent.change(mode, { target: { value: 'kapitalverzehr' } })
    expect(screen.getByText(/Die gemeinsame Entnahmedauer/)).toBeInTheDocument()
  })

  it('renders only the allowed Basisrente mode and AVD-specific end age', () => {
    const view = render(<Harness productId="basisrente" />)
    fireEvent.click(screen.getByText('Kosten & Auszahlung'))
    expect(screen.getByRole('combobox', { name: 'Auszahlungsform' }).querySelectorAll('option')).toHaveLength(1)
    view.unmount()
    render(<Harness productId="altersvorsorgedepot" />)
    expect(screen.getByRole('checkbox', { name: 'Unmittelbar förderberechtigt' })).toBeInTheDocument()
    fireEvent.click(screen.getByText('Kosten & Auszahlung'))
    fireEvent.change(screen.getByRole('combobox', { name: 'Auszahlungsform' }), { target: { value: 'certified_payout_plan' } })
    expect(screen.getByRole('spinbutton', { name: 'Auszahlplan bis Alter' })).toBeInTheDocument()
    expect(screen.queryByText(/Die gemeinsame Entnahmedauer/)).not.toBeInTheDocument()
  })
})

it('opens result details for an existing instance through the host callback', () => {
  const workspace = structuredClone(defaultWorkspace)
  workspace.baseline.assumptions.etf = [INVENTORY_PRODUCT_REGISTRY.etf.createDefault(2026, 1, () => 'etf-detail')]
  saveWorkspace(workspace)
  const navigate = vi.fn()
  render(<VertragBearbeitenPage instanceId="etf-detail" navigate={navigate} />)
  const button = screen.getByRole('button', { name: 'Ergebnis im Detail ansehen →' })
  expect(button).toHaveTextContent('Ergebnis im Detail ansehen →')
  fireEvent.click(button)
  expect(navigate).toHaveBeenCalledExactlyOnceWith(ROUTES.vertrag('etf-detail'))
})

it('removing through the real container keeps an undo action after the instance disappears', () => {
  const workspace = structuredClone(defaultWorkspace)
  const instance = INVENTORY_PRODUCT_REGISTRY.etf.createDefault(2026, 1, () => 'etf-remove')
  workspace.baseline.assumptions.etf = [{ ...instance, label: 'Mein Depot' }]
  saveWorkspace(workspace)
  render(<VertragBearbeitenPage instanceId="etf-remove" navigate={vi.fn()} />)
  fireEvent.click(screen.getByRole('button', { name: 'Vorsorge entfernen' }))
  expect(screen.getByRole('status')).toHaveTextContent('„Mein Depot“ entfernt.')
  expect(loadSavedWorkspace()!.baseline.assumptions.etf).toHaveLength(0)
  fireEvent.click(screen.getByRole('button', { name: 'Rückgängig' }))
  expect(loadSavedWorkspace()!.baseline.assumptions.etf).toEqual(workspace.baseline.assumptions.etf)
  expect(screen.getByRole('button', { name: 'Änderungen übernehmen' })).toBeInTheDocument()
})


it('saves a contract return as a ratio and clearing it restores the scenario value', () => {
  const onSave = vi.fn()
  render(<Harness onSave={onSave} />)
  type(capital(), '10000')
  type(monthly(), '100')
  const input = screen.getByRole('spinbutton', { name: 'Erwartete Marktrendite vor Kosten (optional) (%)' })
  expect(input).toHaveValue(null)
  type(input, '2.5')
  submit()
  expect(onSave.mock.lastCall![0].patch.expectedReturn).toBe(0.025)
  type(input, '')
  submit()
  expect(onSave.mock.lastCall![0].patch).toHaveProperty('expectedReturn', undefined)
})


it('clears an existing return through the saved plan and keeps its neighbour unchanged', () => {
  const workspace = structuredClone(defaultWorkspace)
  const base = INVENTORY_PRODUCT_REGISTRY.etf.createDefault(2026, 1, () => 'etf-return')
  workspace.baseline.assumptions.etf = [
    { ...base, expectedReturn: 0.025 },
    { ...base, instanceId: 'etf-neighbour', expectedReturn: 0.07 },
  ]
  saveWorkspace(workspace)
  render(<VertragBearbeitenPage instanceId="etf-return" navigate={vi.fn()} />)
  const input = screen.getByRole('spinbutton', { name: 'Erwartete Marktrendite vor Kosten (optional) (%)' })
  expect(input).toHaveValue(2.5)
  type(input, '')
  fireEvent.click(screen.getByRole('button', { name: 'Änderungen übernehmen' }))
  const saved = loadSavedWorkspace()!.baseline.assumptions.etf
  expect(saved[0]).not.toHaveProperty('expectedReturn')
  expect(saved[1]).toEqual(workspace.baseline.assumptions.etf[1])
})


it('labels an empty contract return as the scenario value and saves no unknown status for it', () => {
  const onSave = vi.fn()
  render(<Harness onSave={onSave} />)
  const status = () => document.querySelector('[data-contract-field="expectedReturn"] small[id$="-status"]')
  expect(status()).toHaveTextContent(/^Szenariowert$/)
  // A core field left unknown keeps the "Unbekannt" label.
  fireEvent.click(unknownCapital())
  expect(document.querySelector('[data-contract-field="currentValueEUR"] small[id$="-status"]'))
    .not.toHaveTextContent('Szenariowert')
  type(monthly(), '100')
  submit()
  const saved = onSave.mock.lastCall![0] as ContractDraftPatch
  expect(saved.inputStatus).not.toHaveProperty('expectedReturn')
  expect(saved.inputStatus.currentValueEUR).toBe('unknown')
  const input = screen.getByRole('spinbutton', { name: 'Erwartete Marktrendite vor Kosten (optional) (%)' })
  type(input, '2')
  type(input, '')
  expect(status()).toHaveTextContent(/^Szenariowert$/)
  submit()
  expect(onSave.mock.lastCall![0].inputStatus).not.toHaveProperty('expectedReturn')
})


it('drops a stale unknown status for a cleared contract return on save', () => {
  const workspace = structuredClone(defaultWorkspace)
  const base = INVENTORY_PRODUCT_REGISTRY.etf.createDefault(2026, 1, () => 'etf-stale')
  workspace.baseline.assumptions.etf = [{
    ...base, expectedReturn: 0.02, inputStatus: { ...base.inputStatus, expectedReturn: 'unknown' },
  }]
  saveWorkspace(workspace)
  render(<VertragBearbeitenPage instanceId="etf-stale" navigate={vi.fn()} />)
  type(screen.getByRole('spinbutton', { name: 'Erwartete Marktrendite vor Kosten (optional) (%)' }), '')
  fireEvent.click(screen.getByRole('button', { name: 'Änderungen übernehmen' }))
  const saved = loadSavedWorkspace()!.baseline.assumptions.etf[0]
  expect(saved).not.toHaveProperty('expectedReturn')
  expect(saved.inputStatus ?? {}).not.toHaveProperty('expectedReturn')
})

describe('ETF tax history before saving (QA-10)', () => {
  afterEach(cleanup)
  it('names the missing tax fields before "Zum Plan hinzufügen" and clears once they are entered', () => {
    render(<Harness />)
    expect(screen.queryByTestId('contract-editor-tax-basis-note')).toBeNull()
    type(capital(), '10000')
    type(monthly(), '150')
    const note = screen.getByTestId('contract-editor-tax-basis-note')
    expect(note).toHaveTextContent('„Bisherige Anschaffungskosten / Beiträge“ und „Bisher angesetzte Vorabpauschalen“')
    expect(note).toHaveTextContent('Deine übrigen Renten zeigt der Plan weiter, als Teilergebnis ohne dieses Depot.')
    fireEvent.click(within(note).getByRole('button', { name: 'Jetzt ergänzen' }))
    const field = (id: string) => document.querySelector<HTMLElement>(`[data-contract-field="${id}"]`)!
    expect(field('historicalCostBasisEUR').contains(document.activeElement)).toBe(true)
    type(within(field('historicalCostBasisEUR')).getByRole('spinbutton'), '8000')
    expect(screen.getByTestId('contract-editor-tax-basis-note')).toHaveTextContent('„Bisher angesetzte Vorabpauschalen“')
    type(within(field('historicalVorabpauschaleEUR')).getByRole('spinbutton'), '0')
    expect(screen.queryByTestId('contract-editor-tax-basis-note')).toBeNull()
  })
})
