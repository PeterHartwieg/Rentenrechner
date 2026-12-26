// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react'
import { defaultWorkspace, saveWorkspace, loadSavedWorkspace } from '../../storage'
import { PRODUCT_REGISTRY } from '../../engine/productRegistry'
import { selectResultReadiness } from '../../app/resultReadiness'
import { runCombineSimulation } from '../../app/useCombineSimulation'
import { ROUTES } from '../../app/useRoute'
import { activeRules } from '../../rules'
import type { InsuranceInstance, TransferEvent } from '../../domain/instances'
import { undoNoticeText, useWorkspaceUndoNotice } from '../../app/portfolioState'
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
    retirementEndAge={96} profile={defaultWorkspace.baseline.profile} onEditSharedHorizon={vi.fn()} onOpenFurtherInputs={vi.fn()} back={vi.fn()}
    onOpenDetail={onOpenDetail}
    cancel={() => { api.reset(); setOpen(false); onCancel() }}
    save={() => { if (!api.valid) return false; onSave(api.toPatch()); return true }} />
}

const capital = () => screen.getByRole('spinbutton', { name: 'Aktueller Wert (€)' })
const monthly = () => screen.getByRole('spinbutton', { name: 'Monatliche Sparrate (€)' })
const unknownCapital = () => screen.getByRole('checkbox', { name: 'Aktueller Wert (€): Weiß ich nicht' })
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
const type = (element: HTMLElement, value: string) => fireEvent.change(element, { target: { value } })
const documentLabel = 'Aus einem Beleg übernommen'
// The accessible name carries the field name (audit F20); the visible sentence stays generic.
const documentCheckboxName = /: Wert aus einem Beleg übernommen$/
const documentCheckbox = (field: string) => within(screen.getByRole('group', { name: field }))
  .getByRole('checkbox', { name: `${field}: Wert aus einem Beleg übernommen` })

afterEach(cleanup)

beforeEach(() => localStorage.clear())

describe('contract editor with real draft hook', () => {
  it('does not offer result details for a new contract even when a callback is supplied', () => {
    render(<Harness onOpenDetail={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Details ansehen →' })).not.toBeInTheDocument()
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
    const disclosure = screen.getByText('Mehr Details').closest('details')!
    fireEvent.click(screen.getByText('Mehr Details'))
    const name = screen.getByRole('textbox', { name: 'Eigener Name' })
    type(name, 'Mein Depot')
    const fee = screen.getByRole('spinbutton', { name: 'Fondskosten pro Jahr (TER) (%)' })
    type(fee, '0.35')
    fireEvent.click(documentCheckbox('Fondskosten pro Jahr (TER) (%)'))
    expect(fee).toHaveAccessibleDescription('lt. Beleg')
    fireEvent.click(screen.getByText('Mehr Details'))
    expect(disclosure).not.toHaveAttribute('open')
    fireEvent.click(screen.getByText('Mehr Details'))
    expect(name).toHaveValue('Mein Depot')
    expect(fee).toHaveValue('0.35')
    expect(screen.getByText(/Entnahme bis Alter 96, gemeinsam/)).toBeInTheDocument()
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
    fireEvent.click(screen.getByText('Mehr Details'))
    const checkbox = documentCheckbox('Monatliche Sparrate (€)')
    // Confirming documents is its own closed step inside the details.
    const evidence = screen.getByText('Werte aus Belegen bestätigen').closest('details')!
    expect(checkbox.closest('details')).toBe(evidence)
    expect(evidence).not.toHaveAttribute('open')
    expect(screen.getByText('Mehr Details').closest('details')).toContainElement(evidence)
    expect(checkbox).toHaveAccessibleDescription('Monatliche Sparrate (€)')
    expect(checkbox).not.toBeChecked()
    fireEvent.click(checkbox)
    expect(checkbox).toBeChecked()
    expect(monthly()).toHaveAccessibleDescription('lt. Beleg')
    expect(capital()).toHaveAccessibleDescription(/^von dir/)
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
    fireEvent.click(screen.getByText('Mehr Details'))
    expect(screen.queryByRole('group', { name: 'Monatliche Sparrate (€)' })).not.toBeInTheDocument()
    type(monthly(), '0')
    fireEvent.click(documentCheckbox('Monatliche Sparrate (€)'))
    expect(monthly()).toHaveAccessibleDescription('lt. Beleg')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Monatliche Sparrate (€): Weiß ich nicht' }))
    expect(screen.queryByRole('group', { name: 'Monatliche Sparrate (€)' })).not.toBeInTheDocument()
  })

  it('opens details on invalid cost input and preserves the blank after blur', () => {
    const onSave = vi.fn()
    render(<Harness onSave={onSave} />)
    type(capital(), '0'); type(monthly(), '100')
    fireEvent.click(screen.getByText('Mehr Details'))
    const fee = screen.getByRole('spinbutton', { name: 'Fondskosten pro Jahr (TER) (%)' })
    type(fee, '')
    fireEvent.blur(fee)
    fireEvent.click(screen.getByText('Mehr Details'))
    submit()
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.getByText('Mehr Details').closest('details')).toHaveAttribute('open')
    expect(fee).toHaveValue('')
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
    expect(screen.getByRole('spinbutton', { name: 'Vertragsbeginn (Jahr)' })).toBeInTheDocument()
    const kind = screen.getByRole('combobox', { name: 'Art der betrieblichen Vorsorge' })
    expect(kind).toContainHTML('Weiß ich nicht')
    expect(screen.getByRole('checkbox', { name: /Arbeitgeber zahlt 15 % gesetzlichen Zuschuss/ })).toBeInTheDocument()
    const contribution = screen.getByRole('spinbutton', { name: 'Dein Monatsbeitrag, brutto (€)' })
    expect(contribution).toHaveAccessibleDescription(/ohne Arbeitgeberzuschuss/)
    expect(screen.getByRole('spinbutton', { name: 'Fester Arbeitgeberbeitrag (€/Monat)' }))
      .toHaveAccessibleDescription(/Zusätzlich zum Zuschuss\. 0, wenn es keinen gibt\./)
    fireEvent.change(kind, { target: { value: '' } })
    expect(kind.closest('[data-contract-field]')).toHaveTextContent('Angenommen')
  })

  it('shows conditional insurance classification and preserves the three payout modes', () => {
    render(<Harness productId="versicherung" />)
    type(screen.getByRole('spinbutton', { name: 'Vertragsbeginn (Jahr)' }), '2000')
    expect(screen.getByRole('checkbox', { name: /Altvertrag.*Steuerfreiheits/ })).toBeInTheDocument()
    fireEvent.click(screen.getByText('Mehr Details'))
    const mode = screen.getByRole('combobox', { name: 'Auszahlungsform' })
    fireEvent.change(mode, { target: { value: 'zeitrente' } })
    expect(screen.getByRole('spinbutton', { name: 'Rente läuft (Jahre)' })).toBeInTheDocument()
    fireEvent.change(mode, { target: { value: 'kapitalverzehr' } })
    expect(screen.getByText(/Entnahme bis Alter \d+, gemeinsam/)).toBeInTheDocument()
  })

  it('renders only the allowed Basisrente mode and AVD-specific end age', () => {
    const view = render(<Harness productId="basisrente" />)
    fireEvent.click(screen.getByText('Mehr Details'))
    expect(screen.getByRole('combobox', { name: 'Auszahlungsform' }).querySelectorAll('option')).toHaveLength(1)
    view.unmount()
    render(<Harness productId="altersvorsorgedepot" />)
    expect(screen.getByRole('checkbox', { name: 'Ich bin selbst förderberechtigt' })).toBeInTheDocument()
    fireEvent.click(screen.getByText('Mehr Details'))
    fireEvent.change(screen.getByRole('combobox', { name: 'Auszahlungsform' }), { target: { value: 'certified_payout_plan' } })
    expect(screen.getByRole('spinbutton', { name: 'Auszahlplan bis Alter' })).toBeInTheDocument()
    expect(screen.queryByText(/Entnahme bis Alter \d+, gemeinsam/)).not.toBeInTheDocument()
  })
})

it('opens result details for an existing instance through the host callback', () => {
  const workspace = structuredClone(defaultWorkspace)
  workspace.baseline.assumptions.etf = [INVENTORY_PRODUCT_REGISTRY.etf.createDefault(2026, 1, () => 'etf-detail')]
  saveWorkspace(workspace)
  const navigate = vi.fn()
  render(<VertragBearbeitenPage instanceId="etf-detail" navigate={navigate} />)
  const button = screen.getByRole('button', { name: 'Details ansehen →' })
  expect(button).toHaveTextContent('Details ansehen →')
  fireEvent.click(button)
  expect(navigate).toHaveBeenCalledExactlyOnceWith(ROUTES.vertrag('etf-detail'))
})

it('removing goes back to the result, which offers the undo', () => {
  const workspace = structuredClone(defaultWorkspace)
  const instance = INVENTORY_PRODUCT_REGISTRY.etf.createDefault(2026, 1, () => 'etf-remove')
  workspace.baseline.assumptions.etf = [{ ...instance, label: 'Mein Depot' }]
  saveWorkspace(workspace)
  const navigate = vi.fn()
  render(<VertragBearbeitenPage instanceId="etf-remove" navigate={navigate} />)
  fireEvent.click(screen.getByRole('button', { name: 'Vorsorge entfernen' }))
  expect(navigate).toHaveBeenCalledExactlyOnceWith(ROUTES.home)
  expect(loadSavedWorkspace()!.baseline.assumptions.etf).toHaveLength(0)
  const { result } = renderHook(() => useWorkspaceUndoNotice())
  const handle = result.current.lastUndo!
  expect(undoNoticeText(handle)).toBe('„Mein Depot“ entfernt')
  act(() => { result.current.undo(handle) })
  expect(loadSavedWorkspace()!.baseline.assumptions.etf).toEqual(workspace.baseline.assumptions.etf)
})

it('saves a contract return as a ratio and clearing it restores the scenario value', () => {
  const onSave = vi.fn()
  render(<Harness onSave={onSave} />)
  type(capital(), '10000')
  type(monthly(), '100')
  const input = screen.getByRole('spinbutton', { name: 'Eigene Marktrendite vor Kosten (%)' })
  expect(input).toHaveValue('')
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
  const input = screen.getByRole('spinbutton', { name: 'Eigene Marktrendite vor Kosten (%)' })
  expect(input).toHaveValue('2.5')
  type(input, '')
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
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
  const input = screen.getByRole('spinbutton', { name: 'Eigene Marktrendite vor Kosten (%)' })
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
  type(screen.getByRole('spinbutton', { name: 'Eigene Marktrendite vor Kosten (%)' }), '')
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
  const saved = loadSavedWorkspace()!.baseline.assumptions.etf[0]
  expect(saved).not.toHaveProperty('expectedReturn')
  expect(saved.inputStatus ?? {}).not.toHaveProperty('expectedReturn')
})

it('keeps a saved return when the new one cannot be read, and says so instead of saving', () => {
  const workspace = structuredClone(defaultWorkspace)
  const base = INVENTORY_PRODUCT_REGISTRY.etf.createDefault(2026, 1, () => 'etf-typo')
  workspace.baseline.assumptions.etf = [{ ...base, expectedReturn: 0.025 }]
  saveWorkspace(workspace)
  const navigate = vi.fn()
  render(<VertragBearbeitenPage instanceId="etf-typo" navigate={navigate} />)
  const input = screen.getByRole('spinbutton', { name: 'Eigene Marktrendite vor Kosten (%)' })
  const save = () => fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
  type(input, '3,5 %')
  fireEvent.blur(input)
  save()
  expect(navigate).not.toHaveBeenCalled()
  expect(loadSavedWorkspace()!.baseline.assumptions.etf[0].expectedReturn).toBe(0.025)
  expect(input).toHaveValue('3,5 %')
  expect(input.closest('details')).toHaveAttribute('open')
  const alert = screen.getByRole('alert')
  expect(alert).toHaveFocus()
  fireEvent.click(within(alert).getByRole('button', { name: 'Eigene Marktrendite vor Kosten (%)' }))
  expect(input).toHaveFocus()

  type(input, '3,5')
  save()
  expect(loadSavedWorkspace()!.baseline.assumptions.etf[0].expectedReturn).toBeCloseTo(0.035)
  expect(navigate).toHaveBeenCalledExactlyOnceWith(ROUTES.home)
})

it('emptying a return after a typo still removes the override', () => {
  const onSave = vi.fn()
  render(<Harness onSave={onSave} />)
  type(capital(), '0'); type(monthly(), '100')
  const input = screen.getByRole('spinbutton', { name: 'Eigene Marktrendite vor Kosten (%)' })
  type(input, 'abc')
  submit()
  expect(onSave).not.toHaveBeenCalled()
  type(input, '')
  submit()
  expect(onSave.mock.lastCall![0].patch).toHaveProperty('expectedReturn', undefined)
})

describe('ETF tax history before saving (QA-10)', () => {
  afterEach(cleanup)
  it('announces the tax fields without unfolding them, opens them on request, and clears once they are entered', () => {
    render(<Harness />)
    const field = (id: string) => document.querySelector<HTMLElement>(`[data-contract-field="${id}"]`)!
    expect(screen.queryByTestId('contract-editor-tax-basis-note')).toBeNull()
    expect(field('historicalCostBasisEUR')).toBeNull()
    type(capital(), '10000')
    type(monthly(), '150')
    const note = screen.getByTestId('contract-editor-tax-basis-note')
    // The message sits in a live region that existed before the value was typed.
    expect(note.closest('[role="status"]')).not.toBeNull()
    expect(note).toHaveTextContent('Für die Steuer fehlen noch zwei Angaben.')
    expect(note).toHaveTextContent('Speichern geht auch ohne, deine Gesamtrente bleibt dann offen.')
    const fold = screen.getByTestId('contract-editor-tax-details')
    expect(fold).toContainElement(field('historicalCostBasisEUR'))
    expect(fold).toContainElement(field('historicalVorabpauschaleEUR'))
    expect(fold).not.toHaveAttribute('open')
    fireEvent.click(within(note).getByRole('button', { name: 'Jetzt ergänzen' }))
    expect(fold).toHaveAttribute('open')
    expect(within(field('historicalCostBasisEUR')).getByRole('spinbutton')).toHaveFocus()
    // The long list of other details stays closed.
    expect(screen.getByText('Mehr Details').closest('details')).not.toHaveAttribute('open')
    type(within(field('historicalCostBasisEUR')).getByRole('spinbutton'), '8000')
    expect(screen.getByTestId('contract-editor-tax-basis-note')).toHaveTextContent('Für die Steuer fehlt noch eine Angabe.')
    type(within(field('historicalVorabpauschaleEUR')).getByRole('spinbutton'), '0')
    expect(screen.queryByTestId('contract-editor-tax-basis-note')).toBeNull()
  })

  it('opens the tax fold right away for a saved contract with that gap', () => {
    const workspace = structuredClone(defaultWorkspace)
    const base = INVENTORY_PRODUCT_REGISTRY.etf.createDefault(2026, 1, () => 'etf-gap')
    workspace.baseline.assumptions.etf = [{ ...base, currentValueEUR: 8000 }]
    saveWorkspace(workspace)
    render(<VertragBearbeitenPage instanceId="etf-gap" navigate={vi.fn()} />)
    expect(screen.getByTestId('contract-editor-tax-details')).toHaveAttribute('open')
    expect(screen.getByText('Mehr Details').closest('details')).not.toHaveAttribute('open')
  })

  const totalStaysOpen = 'Speichern geht auch ohne, deine Gesamtrente bleibt dann offen.'
  const onlyCapitalStaysOpen = 'Für deine Gesamtrente nicht nötig, nur für den Betrag bei Kapitalauszahlung oder Kündigung.'

  it('does not tie the total to the paid-in amount while a new insurance pays a lifelong pension', () => {
    render(<Harness productId="versicherung" />)
    type(capital(), '10000')
    const note = screen.getByTestId('contract-editor-tax-basis-note')
    expect(note).toHaveTextContent('Für die Steuer fehlt noch eine Angabe.')
    expect(note).toHaveTextContent(onlyCapitalStaysOpen)
    expect(note).not.toHaveTextContent('bleibt dann offen')
    // The note follows the payout the user picks.
    fireEvent.change(screen.getByLabelText('Auszahlungsform'), { target: { value: 'kapitalverzehr' } })
    expect(note).toHaveTextContent(totalStaysOpen)
    expect(note).not.toHaveTextContent('nicht nötig')
    fireEvent.change(screen.getByLabelText('Auszahlungsform'), { target: { value: 'leibrente' } })
    expect(note).toHaveTextContent(onlyCapitalStaysOpen)
  })

  it.each([
    ['a lifelong pension', { payoutMode: 'leibrente' }, false, false],
    ['a capital drawdown', { payoutMode: 'kapitalverzehr' }, false, true],
    ['a fixed-term pension', { payoutMode: 'zeitrente' }, false, true],
    ['a lifelong pension that is surrendered into an ETF', { payoutMode: 'leibrente' }, true, true],
  ] as const)('says the same as the plan about a saved insurance with %s', (_name, terms, surrendered, blocksTotal) => {
    const workspace = structuredClone(defaultWorkspace)
    const { assumptions } = workspace.baseline
    const insurance: InsuranceInstance = {
      ...INVENTORY_PRODUCT_REGISTRY.versicherung.createDefault(2026, 1, () => 'versicherung-gap'), currentValueEUR: 10_000, ...terms }
    delete insurance.historicalCostBasisEUR
    // Stored on the receiving contract only, as the storage format allows.
    const event: TransferEvent = { type: 'surrender_reinvest', year: activeRules.year,
      sourceInstanceId: 'versicherung-gap', targetInstanceId: 'etf-target', amountEUR: 5_000, surrenderHaircutPct: 0 }
    assumptions.insurance = [insurance]
    assumptions.etf = [{ ...INVENTORY_PRODUCT_REGISTRY.etf.createDefault(2026, 1, () => 'etf-target'),
      ...(surrendered ? { transferEvents: [event] } : {}) }]
    saveWorkspace(workspace)
    const plan = selectResultReadiness(workspace, runCombineSimulation(workspace, activeRules))
    expect(plan.blocking.some((reason) => reason.code === 'instance-tax-basis-unknown' && reason.instanceId === 'versicherung-gap')).toBe(blocksTotal)
    render(<VertragBearbeitenPage instanceId="versicherung-gap" navigate={vi.fn()} />)
    expect(screen.getByTestId('contract-editor-tax-basis-note'))
      .toHaveTextContent(blocksTotal ? totalStaysOpen : onlyCapitalStaysOpen)
  })

  it('unticking "Weiß ich nicht" invents no zero: the field stays open until something is typed', () => {
    const onSave = vi.fn()
    render(<Harness onSave={onSave} />)
    type(capital(), '8000'); type(monthly(), '150')
    const basis = screen.getByRole('spinbutton', { name: 'Einstandswert deiner Anteile (€)' })
    const vorab = screen.getByRole('spinbutton', { name: 'Bisherige Vorabpauschalen (€)' })
    const unknown = (label: string) => screen.getByRole('checkbox', { name: `${label}: Weiß ich nicht` })
    fireEvent.click(unknown('Einstandswert deiner Anteile (€)'))
    fireEvent.click(unknown('Bisherige Vorabpauschalen (€)'))
    expect(basis).toHaveValue('')
    expect(vorab).toHaveValue('')
    // An open answer blocks saving, so the note must not promise otherwise (#534).
    expect(screen.getByTestId('contract-editor-tax-basis-note')).toHaveTextContent('Trag einen Betrag ein oder wähle „Weiß ich nicht“.')
    expect(screen.getByTestId('contract-editor-tax-basis-note')).not.toHaveTextContent('Speichern geht auch ohne')
    submit()
    expect(onSave).not.toHaveBeenCalled()

    // An explicit zero is an answer, a second tick declines again.
    type(vorab, '0')
    fireEvent.click(unknown('Einstandswert deiner Anteile (€)'))
    submit()
    const saved = onSave.mock.lastCall![0] as ContractDraftPatch
    expect(saved.patch.historicalVorabpauschaleEUR).toBe(0)
    expect(saved.inputStatus.historicalVorabpauschaleEUR).toBe('entered')
    expect(saved.patch).not.toHaveProperty('historicalCostBasisEUR')
    expect(saved.inputStatus.historicalCostBasisEUR).toBe('unknown')
  })

  it('ticking and unticking an unanswered core field leaves it unanswered', () => {
    const onSave = vi.fn()
    render(<Harness onSave={onSave} />)
    type(monthly(), '150')
    fireEvent.click(unknownCapital())
    fireEvent.click(unknownCapital())
    expect(capital()).toHaveValue('')
    submit()
    expect(onSave).not.toHaveBeenCalled()
  })
})

describe('short form for a new contract', () => {
  const field = (id: string) => document.querySelector<HTMLElement>(`[data-contract-field="${id}"]`)
  const firstScreen = () => Array.from(document.querySelectorAll<HTMLElement>('[data-contract-field]'))
    .filter((element) => !element.closest('details')).map((element) => element.dataset.contractField)

  it.each([
    ['etf', ['monthlyContribution', 'currentValueEUR']],
    ['bav', ['monthlyGrossConversion', 'currentValueEUR', 'statutoryMinimumSubsidyEnabled']],
    ['versicherung', ['monthlyContribution', 'currentValueEUR', 'contractStartYear']],
    ['basisrente', ['monthlyGrossContribution', 'currentValueEUR']],
    ['riester', ['monthlyOwnContribution', 'currentValueEUR', 'eligibility.directlyEligible']],
  ] as const)('%s asks only for the essentials, contribution first', (productId, ids) => {
    render(<Harness productId={productId} />)
    expect(firstScreen()).toEqual(ids)
    expect(screen.getByText('Mehr Details').closest('details')).not.toHaveAttribute('open')
    // What was assumed in the meantime is named, not hidden.
    expect(screen.getByTestId('contract-editor-assumed')).toHaveTextContent(/Kosten .* pro Jahr/)
  })

  it('"Nein, neu" drops the questions about the past and stores a zero balance', () => {
    const onSave = vi.fn()
    render(<Harness onSave={onSave} />)
    type(capital(), '10000')
    expect(field('historicalCostBasisEUR')).not.toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: 'Nein, neu' }))
    expect(firstScreen()).toEqual(['monthlyContribution'])
    type(monthly(), '150')
    submit()
    const saved = onSave.mock.calls[0][0] as ContractDraftPatch
    expect(saved.patch.currentValueEUR).toBe(0)
    expect(saved.inputStatus.currentValueEUR).toBe('entered')
    fireEvent.click(screen.getByRole('radio', { name: 'Ja' }))
    expect(capital()).toHaveValue('10000')
  })

  it('dates the first contribution to a product that is not sold yet by its start year (#534)', () => {
    const { productStartYear } = activeRules.altersvorsorgedepot
    expect(activeRules.year).toBeLessThan(productStartYear)
    render(<Harness productId="altersvorsorgedepot" />)
    fireEvent.click(screen.getByRole('radio', { name: 'Nein, neu' }))
    expect(screen.getByText(`Start mit 0 €, Beiträge ab ${productStartYear}.`)).toBeInTheDocument()
    cleanup()
    render(<Harness />)
    fireEvent.click(screen.getByRole('radio', { name: 'Nein, neu' }))
    expect(screen.getByText('Start mit 0 €, Beiträge ab jetzt.')).toBeInTheDocument()
  })

  it('reads German thousands and decimals', () => {
    const onSave = vi.fn()
    render(<Harness onSave={onSave} />)
    type(capital(), '8.000')
    type(monthly(), '150,50')
    type(screen.getByRole('spinbutton', { name: 'Fondskosten pro Jahr (TER) (%)' }), '0,35')
    submit()
    const { patch } = onSave.mock.calls[0][0] as ContractDraftPatch
    expect(patch.currentValueEUR).toBe(8000)
    expect(patch.monthlyContribution).toBe(150.5)
    expect(patch.annualAssetFee).toBeCloseTo(0.0035)
  })

  it('names what is missing once, by the label on screen, and jumps there', () => {
    render(<Harness />)
    submit()
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('Noch nicht gespeichert. Bitte prüfen:')
    expect(within(alert).getAllByRole('button').map((button) => button.textContent))
      .toEqual(['Monatliche Sparrate (€)', 'Aktueller Wert (€)'])
    expect(field('currentValueEUR')).toHaveTextContent('Bitte einen Betrag eintragen oder „Weiß ich nicht“ ankreuzen.')
    fireEvent.click(within(alert).getByRole('button', { name: 'Aktueller Wert (€)' }))
    expect(capital()).toHaveFocus()
  })

  it('states a limit in the unit of the field', () => {
    render(<Harness />)
    type(capital(), '-1'); type(monthly(), '100')
    type(screen.getByRole('spinbutton', { name: 'Fondskosten pro Jahr (TER) (%)' }), '500')
    submit()
    expect(field('currentValueEUR')).toHaveTextContent('Bitte mindestens 0 € eintragen.')
    expect(field('annualAssetFee')).toHaveTextContent(/Bitte höchstens \d+ % eintragen\./)
    expect(screen.getByText('Mehr Details').closest('details')).toHaveAttribute('open')
  })

  it('says why a hidden value blocks saving', () => {
    render(<Harness productId="bav" />)
    type(screen.getByRole('spinbutton', { name: 'Dein Monatsbeitrag, brutto (€)' }), '100')
    type(capital(), '0')
    const mode = screen.getByLabelText('Auszahlungsform')
    fireEvent.change(mode, { target: { value: 'zeitrente' } })
    type(screen.getByRole('spinbutton', { name: 'Rente läuft (Jahre)' }), '999')
    fireEvent.change(mode, { target: { value: 'leibrente' } })
    submit()
    expect(screen.getByRole('alert')).toHaveTextContent('Rente läuft: Bitte höchstens')
  })
})

it('leads back to "Verträge" when the editor was opened there', () => {
  const workspace = structuredClone(defaultWorkspace)
  workspace.baseline.assumptions.etf = [INVENTORY_PRODUCT_REGISTRY.etf.createDefault(2026, 1, () => 'etf-back')]
  saveWorkspace(workspace)
  window.history.replaceState(null, '', '/vertrag/etf-back/bearbeiten?von=vertraege')
  const navigate = vi.fn()
  render(<VertragBearbeitenPage instanceId="etf-back" navigate={navigate} />)
  fireEvent.click(screen.getByRole('button', { name: '← Verträge' }))
  fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }))
  expect(navigate.mock.calls).toEqual([[ROUTES.eingabenProdukte], [ROUTES.eingabenProdukte]])
  window.history.replaceState(null, '', '/')
})
