import { describe, expect, it } from 'vitest'
import { generateTitle } from './buildTitle'
import type { FeedbackReport } from './types'

function makeReport(overrides: Partial<FeedbackReport> = {}): FeedbackReport {
  return {
    type: 'copy',
    severity: 'minor',
    comment: 'Wrong word',
    target: {
      id: 'inputs.bav.employerSubsidy.label',
      precision: 'exact',
    },
    environment: {
      route: '/',
      timestamp: '2026-05-05T10:00:00Z',
      viewport: { width: 1280, height: 800 },
      userAgentFamily: 'Chrome 124 / macOS',
      appBuild: 'dev',
    },
    privacyFlags: {
      sensitiveFieldsRedacted: true,
      scenarioStateIncluded: false,
      screenshotIncluded: false,
      localStorageIncluded: false,
      userInputsRedacted: true,
    },
    ...overrides,
  }
}

describe('generateTitle', () => {
  it('produces structured title from severity, type, and target id', () => {
    const title = generateTitle(makeReport({ severity: 'blocker' }))
    expect(title).toBe('[BLOCKER] qa(copy): inputs.bav.employerSubsidy.label')
  })

  it('uses target label instead of id when label is present', () => {
    const title = generateTitle(
      makeReport({
        target: { id: 'inputs.bav.employerSubsidy.label', label: 'Eingaben / bAV', precision: 'exact' },
      }),
    )
    expect(title).toBe('[Minor] qa(copy): Eingaben / bAV')
    expect(title).not.toContain('inputs.bav.employerSubsidy.label')
  })

  it('falls back to id when label is empty string', () => {
    const title = generateTitle(
      makeReport({
        target: { id: 'inputs.bav.employerSubsidy.label', label: '', precision: 'exact' },
      }),
    )
    expect(title).toContain('inputs.bav.employerSubsidy.label')
  })

  it('does not include the tester comment in the title', () => {
    const title = generateTitle(
      makeReport({ comment: 'Label says "Zuschuss" but should be "Pflichtzuschuss"' }),
    )
    expect(title).not.toContain('Zuschuss')
    expect(title).not.toContain('—')
  })

  it('uses severity-specific prefixes for non-blocker reports', () => {
    expect(generateTitle(makeReport({ severity: 'major' }))).toContain('[Major]')
    expect(generateTitle(makeReport({ severity: 'minor' }))).toContain('[Minor]')
    expect(generateTitle(makeReport({ severity: 'nit' }))).toContain('[Nit]')
  })

  it('encodes the feedback type as the qa(...) tag', () => {
    expect(generateTitle(makeReport({ type: 'a11y' }))).toContain('qa(a11y)')
    expect(generateTitle(makeReport({ type: 'layout' }))).toContain('qa(layout)')
  })

  it('falls back to a placeholder target when id and label are missing', () => {
    const title = generateTitle(
      makeReport({
        target: { id: '', precision: 'unknown' },
      }),
    )
    expect(title).toContain('unknown.target')
  })
})
