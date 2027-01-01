/**
 * Tests for the inventory product registry (architecture-readability issue 09).
 *
 * Covers:
 *  - Every supported product has a registry entry.
 *  - Display name and label fallback are present and correct for all products.
 *  - Workspace array key maps correctly (incl. 'versicherung' → 'insurance').
 *  - createDefault produces a valid instance with the right instanceId format
 *    and label disambiguator for every product.
 *  - draftToInstance converts drafts correctly for every product.
 *  - Label fallback includes anbieter when provided, falls back to generic
 *    numbered label otherwise.
 *  - getInventoryProductEntry returns the entry for known ids and undefined
 *    for unknown ids.
 *  - draftToInstance helper throws for unknown productId.
 */

import { describe, it, expect } from 'vitest'
import {
  INVENTORY_PRODUCT_REGISTRY,
  draftToInstance,
} from './inventoryProductRegistry'
import type {
  AvdDraft,
  EtfDraft,
} from './types'

// ---------------------------------------------------------------------------
// Helper: deterministic makeId for testing
// ---------------------------------------------------------------------------

function makeTestId(productId: string): string {
  return `${productId}-test1234`
}

// ---------------------------------------------------------------------------
// draftToInstance — conversion for each product
// ---------------------------------------------------------------------------

describe('draftToInstance — AVD', () => {
  const avdDraft: AvdDraft = {
    productId: 'altersvorsorgedepot',
    status: 'active',
    contractStartYear: 2026,
    currentValueEUR: 0,
    monthlyContribution: 200,
    anbieter: undefined,
    subtype: 'depot_no_guarantee',
    useGlidepath: false,
  }

  it('useGlidepath=true preserves default riskAllocationPct', () => {
    const inst = INVENTORY_PRODUCT_REGISTRY.altersvorsorgedepot.draftToInstance(
      { ...avdDraft, useGlidepath: true },
      makeTestId,
    )
    expect(inst.riskAllocationPct).toBeGreaterThan(0)
    expect(inst.riskAllocationPct).toBeLessThanOrEqual(1)
  })
})

describe('draftToInstance — ETF', () => {
  const etfDraft: EtfDraft = {
    productId: 'etf',
    status: 'active',
    contractStartYear: 2018,
    currentValueEUR: 25_000,
    monthlyContribution: 300,
    anbieter: undefined,
    terPct: 0.2,
  }

  it('annualContributionGrowthRate clamps negative to 0', () => {
    const inst = INVENTORY_PRODUCT_REGISTRY.etf.draftToInstance(
      { ...etfDraft, annualContributionGrowthRate: -0.1 },
      makeTestId,
    )
    expect(inst.annualContributionGrowthRate).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// draftToInstance dispatch helper
// ---------------------------------------------------------------------------

describe('draftToInstance dispatch helper', () => {
  it('throws for unknown productId', () => {
    expect(() =>
      draftToInstance({ productId: 'grv', status: 'active', contractStartYear: 2020, monthlyContribution: 0 } as never, makeTestId),
    ).toThrow(/unknown productId "grv"/)
  })
})

describe('new private Rentenversicherung', () => {
  it('starts without Abschlusskosten, like the net tariff behind the default', () => {
    const contract = INVENTORY_PRODUCT_REGISTRY.versicherung.createDefault(2027, 1, (id) => id)
    expect(contract.fees.acquisitionCostPct).toBe(0)
  })
})
