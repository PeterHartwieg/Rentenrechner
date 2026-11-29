import { describe, expect, it } from 'vitest'
import { activeRules, RULES_YEAR } from '../rules'
import { getTerm } from './terms'

const de = (value: number, decimals = 0) =>
  value.toLocaleString('de-DE', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })

// #488: glossary figures are derived from the active rule set, not hand-typed.
describe('glossary statutory figures', () => {
  it('shows the active Rentenwert', () => {
    const help = getTerm('aktueller-rentenwert')?.shortHelp ?? ''
    expect(help).toContain(`${de(activeRules.socialSecurity.aktuellerRentenwert, 2)} EUR/EP`)
    expect(help).toContain(`Rechenstand ${RULES_YEAR}`)
    expect(help).not.toContain('40,79')
  })

  it('shows the active, nationwide BBG values', () => {
    const help = getTerm('bbg')?.shortHelp ?? ''
    const ss = activeRules.socialSecurity
    expect(help).toContain(`${RULES_YEAR}:`)
    expect(help).toContain(`${de(ss.pensionCapYear)} EUR/Jahr`)
    expect(help).toContain(`${de(ss.healthCareCapYear)} EUR/Jahr`)
    expect(help).toContain(`${de(ss.careCapYear)} EUR/Jahr`)
    expect(help).not.toMatch(/West|96\.600/)
  })
})
