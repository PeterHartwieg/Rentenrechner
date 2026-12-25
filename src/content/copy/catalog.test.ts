import { describe, it, expect, vi } from 'vitest'
import { copy, createCopyAccessor, allCopyEntries } from './catalog'
import { structuralIssues } from './validate'
import type { CopyEntry } from './types'

/**
 * Slice 1 acceptance:
 * - keys are stable and NOT derived from German text,
 * - missing-key access fails loudly (dev / test),
 * - the catalog loads and is internally consistent.
 */

describe('copy catalog — loaded entries', () => {
  it('the loaded catalog has no structural issues', () => {
    expect(structuralIssues(allCopyEntries())).toEqual([])
  })
})

describe('copy catalog — fail-loud on missing key', () => {
  it('throws for an unknown key (strict, the default in dev/test)', () => {
    expect(() => copy.de('landing.does.not.exist')).toThrow(/missing key/)
  })

  it('en() of an unknown key fails loudly', () => {
    expect(() => copy.en('landing.nope')).toThrow(/missing key/)
  })
})

describe('createCopyAccessor — strict validation', () => {
  const valid: CopyEntry[] = [
    { key: 'a.one', de: 'eins', surface: 'a', risk: 'normal' },
    { key: 'a.two', de: 'zwei', surface: 'a', risk: 'normal', en: 'two' },
  ]

  it('serves both German and English when present', () => {
    const c = createCopyAccessor(valid, { strict: true })
    expect(c.de('a.one')).toBe('eins')
    expect(c.en('a.two')).toBe('two')
    expect(c.en('a.one')).toBeUndefined()
  })

  it('text(key, lang) returns the language with an explicit German fallback', () => {
    const c = createCopyAccessor(valid, { strict: true })
    expect(c.text('a.two', 'en')).toBe('two') // en present
    expect(c.text('a.two', 'de')).toBe('zwei') // de requested
    expect(c.text('a.one', 'en')).toBe('eins') // no en → falls back to de
  })

  it('throws on duplicate keys', () => {
    const dup: CopyEntry[] = [
      { key: 'a.one', de: 'eins', surface: 'a', risk: 'normal' },
      { key: 'a.one', de: 'noch eins', surface: 'a', risk: 'normal' },
    ]
    expect(() => createCopyAccessor(dup, { strict: true })).toThrow(/duplicate-key/)
  })

  it('throws on a missing German value', () => {
    const bad = [{ key: 'a.one', de: '', surface: 'a', risk: 'normal' }] as CopyEntry[]
    expect(() => createCopyAccessor(bad, { strict: true })).toThrow(/missing-de/)
  })

  it('throws on a key derived from prose (spaces / uppercase)', () => {
    const bad = [
      { key: 'Das ist Deutsch', de: 'x', surface: 'a', risk: 'normal' },
    ] as CopyEntry[]
    expect(() => createCopyAccessor(bad, { strict: true })).toThrow(/bad-key-format/)
  })
})

describe('createCopyAccessor — lenient (production) fallback', () => {
  it('returns the key and logs instead of throwing when not strict', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      const c = createCopyAccessor(
        [{ key: 'a.one', de: 'eins', surface: 'a', risk: 'normal' }],
        { strict: false },
      )
      expect(c.de('a.missing')).toBe('a.missing')
      expect(errorSpy).toHaveBeenCalled()
    } finally {
      errorSpy.mockRestore()
    }
  })
})
