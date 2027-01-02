import { describe, expect, it } from 'vitest'
import { RULES_YEAR } from '../rules'
import { publicRouteRegistry } from '../seo/publicRouteRegistry'
import { SITE_STAND, SITE_STAND_ISO } from './siteStand'

describe('site Stand', () => {
  it('is shown as a German date in the active rules year', () => {
    expect(SITE_STAND).toBe('01.01.2027')
    expect(SITE_STAND_ISO.slice(0, 4)).toBe(String(RULES_YEAR))
  })

  it('keeps the privacy policy on its own date', () => {
    expect(publicRouteRegistry['/datenschutz'].dateModified).toBe('2026-09-09')
  })
})
