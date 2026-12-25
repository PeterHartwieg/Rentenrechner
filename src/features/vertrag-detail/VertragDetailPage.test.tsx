// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { VertragDetailPage } from './VertragDetailPage'
import { defaultWorkspace, STORAGE_KEY_V2 } from '../../storage'
import { addInstanceToWorkspace } from '../inventory/inventoryHelpers'
import type { Workspace } from '../../domain/workspace'

beforeEach(() => {
  localStorage.clear()
  window.history.pushState(null, '', '/')
})

afterEach(() => {
  cleanup()
})

/**
 * Build a combine-mode workspace with one active bAV + one active ETF
 * instance so the page has real per-instance simulation results to render.
 * Seeds STORAGE_KEY_V2 with the workspace so `usePortfolioState` picks it
 * up on mount and `detectSavedMode` returns 'combine'.
 */
function seedCombineWorkspaceWithBav(): { workspace: Workspace; bavId: string; etfId: string } {
  let ws: Workspace = JSON.parse(JSON.stringify(defaultWorkspace))
  ws = { ...ws, mode: 'combine' }
  ws = addInstanceToWorkspace(ws, 'bav')
  ws = addInstanceToWorkspace(ws, 'etf')
  const bavId = ws.baseline.assumptions.bav[0].instanceId
  const etfId = ws.baseline.assumptions.etf[0].instanceId
  localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(ws))
  return { workspace: ws, bavId, etfId }
}

describe('VertragDetailPage — combine-mode drill-in surface', () => {
  it('renders the scenario table with at least one current-marked row', () => {
    const { bavId } = seedCombineWorkspaceWithBav()
    const { container } = render(
      <VertragDetailPage instanceId={bavId} navigate={() => {}} />,
    )
    const rows = container.querySelectorAll('.vertrag-scenario-row')
    expect(rows.length).toBeGreaterThan(0)
    const currentRows = container.querySelectorAll('.vertrag-scenario-row--current')
    // Weiterführen wie bisher always pins as current.
    expect(currentRows.length).toBe(1)
  })

  it('"Angaben bearbeiten" deep-links this contract\'s editor', () => {
    // The right-rail CTA sits next to the per-contract Vertragsdaten table, so
    // its intent is "edit this contract's numbers". Only the contract editor
    // can do that — the product list on /eingaben/produkte cannot.
    const { bavId } = seedCombineWorkspaceWithBav()
    const { container } = render(
      <VertragDetailPage instanceId={bavId} navigate={() => {}} />,
    )
    const editLink = container.querySelector<HTMLAnchorElement>('.vertrag-metadata-edit')
    expect(editLink).not.toBeNull()
    expect(editLink!.getAttribute('href')).toBe(`/vertrag/${bavId}/bearbeiten`)
  })

  it('labels an explicitly unknown field "Unbekannt", not "Standardwert"', () => {
    const { workspace, bavId } = seedCombineWorkspaceWithBav()
    workspace.baseline.assumptions.bav[0].inputStatus = { currentValueEUR: 'unknown' }
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(workspace))

    const { container } = render(
      <VertragDetailPage instanceId={bavId} navigate={() => {}} />,
    )
    const rows = Array.from(container.querySelectorAll('.vertrag-provenance-row'))
    const capitalRow = rows.find((r) =>
      r.textContent?.includes('Aktueller Vertragswert'),
    )
    expect(capitalRow?.textContent).toContain('Unbekannt')
    expect(capitalRow?.textContent).not.toContain('Standardwert')
  })

  it('warns above the KPI strip when a core field is unknown, and links to the editor', () => {
    const { workspace, bavId } = seedCombineWorkspaceWithBav()
    workspace.baseline.assumptions.bav[0].inputStatus = { currentValueEUR: 'unknown' }
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(workspace))

    const { container } = render(
      <VertragDetailPage instanceId={bavId} navigate={() => {}} />,
    )
    const note = container.querySelector('.vertrag-missing-note')
    expect(note).not.toBeNull()
    expect(note!.textContent).toContain('Für diesen Vertrag fehlen Angaben')
    expect(note!.textContent).toContain('Aktueller Vertragswert: unbekannt')
    expect(note!.textContent).toContain('rechnen mit dem Modellwert')
    const link = note!.querySelector<HTMLAnchorElement>('.vertrag-missing-note-link')
    expect(link!.getAttribute('href')).toBe(`/vertrag/${bavId}/bearbeiten`)

    // The note precedes the numbers it qualifies.
    const strip = container.querySelector('.vertrag-kpi-strip')
    expect(strip).not.toBeNull()
    expect(note!.compareDocumentPosition(strip!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('names an unknown contribution in the note as well', () => {
    const { workspace, bavId } = seedCombineWorkspaceWithBav()
    workspace.baseline.assumptions.bav[0].inputStatus = {
      monthlyGrossConversion: 'unknown',
    }
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(workspace))

    const { container } = render(
      <VertragDetailPage instanceId={bavId} navigate={() => {}} />,
    )
    expect(container.querySelector('.vertrag-missing-note')!.textContent).toContain(
      'Bruttoumwandlung pro Monat: unbekannt',
    )
  })

  it('shows no note when every core field is answered', () => {
    const { bavId } = seedCombineWorkspaceWithBav()
    const { container } = render(
      <VertragDetailPage instanceId={bavId} navigate={() => {}} />,
    )
    expect(container.querySelector('.vertrag-missing-note')).toBeNull()
  })

  it('falls back to the empty state when :instanceId does not match a workspace instance', () => {
    seedCombineWorkspaceWithBav()
    const { container } = render(
      <VertragDetailPage instanceId="bav-does-not-exist" navigate={() => {}} />,
    )
    expect(container.querySelector('.vertrag-empty')).not.toBeNull()
    expect(container.textContent ?? '').toContain('nicht gefunden')
    // No KPI / scenario / metadata sections in the fallback view.
    expect(container.querySelector('.vertrag-kpi-strip')).toBeNull()
    expect(container.querySelector('.vertrag-scenario-table')).toBeNull()
  })

  it('falls back to the compare-mode empty state when the saved mode is compare', () => {
    // Seed the v2 key with mode === 'compare' so detectSavedMode short-circuits
    // to the compare-mode empty state regardless of the instance id.
    const ws: Workspace = JSON.parse(JSON.stringify(defaultWorkspace))
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify({ ...ws, mode: 'compare' }))
    const { container } = render(
      <VertragDetailPage instanceId="bav-any" navigate={() => {}} />,
    )
    expect(container.querySelector('.vertrag-empty')).not.toBeNull()
    expect(container.textContent ?? '').toContain('Plan-Modus')
  })

  it('contains no "Rentenrechner" public-copy regression (brand P0 guardrail)', () => {
    const { bavId } = seedCombineWorkspaceWithBav()
    const { container } = render(
      <VertragDetailPage instanceId={bavId} navigate={() => {}} />,
    )
    // The chrome reads "RentenWiki" / "RentenWiki.de"; the working name
    // "Rentenrechner" must never appear in user-visible copy.
    expect(container.textContent ?? '').not.toContain('Rentenrechner')
  })

  it('contains no "Empfehlung" framing in the scenario rows (commercial-license P0 guardrail)', () => {
    const { bavId } = seedCombineWorkspaceWithBav()
    const { container } = render(
      <VertragDetailPage instanceId={bavId} navigate={() => {}} />,
    )
    // The page is illustrative; "Empfehlung" would imply Beratung the
    // free product is not licensed to give. The scenario table must
    // never surface that word.
    expect(container.textContent ?? '').not.toMatch(/Empfehlung/)
  })
})

describe('units and scope on the contract detail page (audit F06 / F19)', () => {
  it('names nominal Euro and the single-contract scope on the KPI strip and the household scope on the scenario table', () => {
    const { workspace, etfId } = seedCombineWorkspaceWithBav()
    // A positive inflation assumption so the heutige-Euro bridge has something to say.
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify({
      ...workspace,
      baseline: { ...workspace.baseline, assumptions: { ...workspace.baseline.assumptions, inflationRate: 0.02 } },
    }))
    const { container } = render(<VertragDetailPage instanceId={etfId} navigate={() => {}} />)
    const tiles = Array.from(container.querySelectorAll('.vertrag-kpi-sublabel')).map((el) => el.textContent)
    expect(tiles).toContain('pro Monat · nominal · nur dieser Vertrag')
    expect(tiles.some((t) => t?.endsWith('· nominal'))).toBe(true)
    const kpiScope = container.querySelector('[data-testid="vertrag-kpi-scope"]')
    expect(kpiScope?.textContent).toContain('für sich allein versteuert')
    expect(kpiScope?.textContent).toContain('In deinem Plan, gemeinsam mit allen Einkünften versteuert')
    expect(kpiScope?.textContent).toContain('in heutigen Euro')
    const tableScope = container.querySelector('[data-testid="vertrag-scenario-scope"]')
    expect(tableScope?.textContent).toContain('dein ganzer Plan')
    expect(container.querySelector('.vertrag-scenario-table thead')?.textContent).toContain('Netto-Rente gesamt')
    // Phone rendering repeats the column heading per cell via data-label.
    expect(container.querySelector('.vertrag-scenario-row td[data-label="Netto-Rente gesamt"]')).not.toBeNull()
  })

  it('uses the plan vocabulary for provenance pills', () => {
    const { etfId } = seedCombineWorkspaceWithBav()
    const { container } = render(<VertragDetailPage instanceId={etfId} navigate={() => {}} />)
    const pills = Array.from(container.querySelectorAll('.vertrag-provenance-pill')).map((el) => el.textContent)
    expect(pills.length).toBeGreaterThan(0)
    for (const pill of pills) {
      expect(['Angenommen', 'Von dir angegeben', 'lt. Beleg', 'Unbekannt']).toContain(pill)
    }
    expect(container.querySelector('.vertrag-provenance-intro')?.textContent).not.toContain('Modellwert')
  })
})
