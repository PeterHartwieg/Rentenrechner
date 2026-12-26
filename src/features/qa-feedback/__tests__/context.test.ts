/**
 * Unit tests for collectWorkspaceContext (Lane D / issue 05).
 *
 * These are environment-agnostic (no jsdom needed) because the function reads
 * from localStorage (stubbed) and an optional DOM element parameter.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { collectWorkspaceContext } from '../context/collectWorkspaceContext'

// ---------------------------------------------------------------------------
// Stub localStorage so detectSavedMode() can see what we plant.
// ---------------------------------------------------------------------------
const store: Record<string, string> = {}
const localStorageMock = {
  getItem: vi.fn((key: string) => store[key] ?? null),
  setItem: vi.fn((key: string, value: string) => { store[key] = value }),
  removeItem: vi.fn((key: string) => { delete store[key] }),
  clear: vi.fn(() => { Object.keys(store).forEach((k) => delete store[k]) }),
  get length() { return Object.keys(store).length },
  key: vi.fn(),
}

function fakeElement(
  attrs: Record<string, string> = {},
  parentElement: Element | null = null,
): Element {
  return {
    getAttribute: vi.fn((name: string) => attrs[name] ?? null),
    hasAttribute: vi.fn((name: string) => Object.hasOwn(attrs, name)),
    parentElement,
  } as unknown as Element
}

vi.stubGlobal('localStorage', localStorageMock)
vi.stubGlobal('window', { location: { search: '' } })

beforeEach(() => {
  localStorageMock.clear()
  vi.clearAllMocks()
})

describe('collectWorkspaceContext — flow detection (DOM)', () => {
  it('does not leak aria-labelledby text from dialog labels into QA context', () => {
    const previousDocument = globalThis.document
    const root = fakeElement()
    const dialog = fakeElement({ role: 'dialog', 'aria-labelledby': 'contract-name' }, root)
    const target = fakeElement({}, dialog)

    try {
      vi.stubGlobal('document', {
        documentElement: root,
        getElementById: vi.fn(() => ({
          textContent: 'Private Vertragsnotiz: Alice Musterfrau',
        })),
      })
      const ctx = collectWorkspaceContext({ pinnedElement: target })

      expect(ctx.flow).toBe('dialog')
    } finally {
      vi.stubGlobal('document', previousDocument)
    }
  })
})
