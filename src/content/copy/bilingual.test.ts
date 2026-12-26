import { describe, it, expect } from 'vitest'
import { buildTranslationReport } from './bilingual'
import type { CopySource } from './sources'
import type { CopyEntry } from './types'

const src = (entries: CopyEntry[]): CopySource[] => [{ file: 'test/fixture.copy.json', entries }]

describe('buildTranslationReport — crafted sources', () => {
  it('counts translated vs missing for a given language', () => {
    const report = buildTranslationReport(
      'en',
      src([
        { key: 'a.one', de: 'eins', en: 'one', surface: 'a', risk: 'normal' },
        { key: 'a.two', de: 'zwei', surface: 'a', risk: 'normal' },
        { key: 'a.three', de: 'drei', en: '   ', surface: 'a', risk: 'normal' }, // blank → missing
      ]),
    )
    expect(report.total).toBe(3)
    expect(report.translated).toBe(1)
    expect(report.missing.map((m) => m.key).sort()).toEqual(['a.three', 'a.two'])
  })

  it('does not crash on malformed sources/entries (skips them)', () => {
    const report = buildTranslationReport('de', [
      { file: 'test/bad.copy.json', entries: { not: 'array' } as unknown as CopyEntry[] },
      { file: 'test/ok.copy.json', entries: [null, 7, { key: 'a.one', de: 'eins', surface: 'a', risk: 'normal' }] as unknown as CopyEntry[] },
    ])
    expect(report.total).toBe(1) // only the one valid entry is counted
    expect(report.translated).toBe(1)
    expect(report.missing).toEqual([])
  })
})
