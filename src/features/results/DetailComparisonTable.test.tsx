// @vitest-environment jsdom
/**
 * Render tests for DetailComparisonTable (Group G issue 26).
 *
 * Coverage:
 *   - share button is absent when onCopyLink is undefined (combine mode guard)
 *   - share button is present when onCopyLink is provided (compare mode)
 */

import { describe, it, expect, afterEach, vi } from 'vitest'
import { render, cleanup } from '@testing-library/react'
import { DetailComparisonTable } from './DetailComparisonTable'

afterEach(() => cleanup())

const emptyProps = {
  products: [],
  linkCopied: false,
  onExportCsv: vi.fn(),
  onPrint: vi.fn(),
}

describe('DetailComparisonTable share button visibility', () => {
  it('hides the "Link kopieren" button when onCopyLink is undefined (combine mode)', () => {
    const { queryByText } = render(
      <DetailComparisonTable {...emptyProps} />
    )
    expect(queryByText('Link kopieren')).toBeNull()
  })

  it('shows the "Link kopieren" button when onCopyLink is provided (compare mode)', () => {
    const { getByText } = render(
      <DetailComparisonTable {...emptyProps} onCopyLink={vi.fn()} />
    )
    expect(getByText('Link kopieren')).not.toBeNull()
  })
})
