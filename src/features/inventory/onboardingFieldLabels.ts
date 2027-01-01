import { REQUIRE_ENTERED_MESSAGE, type PensionDraftErrors, type ProfileDraftErrors } from './onboardingDraft'

/** Short field names for the error summary of the onboarding form. */
const FIELD_LABELS: Readonly<Record<string, string>> = {
  age: 'Alter',
  grossSalaryYear: 'Jahreseinkommen',
  employment: 'Tätigkeit',
  publicHealthInsurance: 'Krankenversicherung',
  pkvMonthlyPremium: 'Private Krankenversicherung',
  pPVMonthlyPremium: 'Private Pflegeversicherung',
  retirementAge: 'Rentenbeginn',
  monthlyGrossEUR: 'Monatsrente',
  careerStartAge: 'Berufsstart',
  pauseYears: 'Jahre ohne Arbeit',
  contributionYears: 'Beitragsjahre',
  entgeltpunkte: 'Entgeltpunkte',
  versorgungswerkMonthlyContribution: 'Eigener Beitrag zum Versorgungswerk',
  versorgungswerkEmployerMonthly: 'Arbeitgeberbeitrag zum Versorgungswerk',
}

export interface OnboardingErrorEntry {
  /** Draft key; matches `data-onboarding-field` in the form. */
  field: string
  text: string
}

/** Names each field to fix. A missing answer needs no sentence besides its name. */
export function onboardingErrorEntries(errors: {
  profile: ProfileDraftErrors
  pension: PensionDraftErrors
}): OnboardingErrorEntry[] {
  return Object.entries({ ...errors.profile, ...errors.pension })
    .filter((entry): entry is [string, string] => entry[1] !== undefined)
    .map(([field, message]) => {
      const label = FIELD_LABELS[field]
      if (!label) return { field, text: message }
      return { field, text: message === REQUIRE_ENTERED_MESSAGE ? label : `${label}: ${message}` }
    })
}
