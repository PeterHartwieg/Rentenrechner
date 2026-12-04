import { useId } from 'react'
import type { UseOnboardingDraftApi } from './useOnboardingDraft'
import { ASSUMED_RETIREMENT_AGE, type EmploymentKind, type ProfileDraftErrors } from './onboardingDraft'
import { OnboardingDisclosure, OnboardingNumberField } from './OnboardingFields'
import { legalConstants } from '../../rules/legalConstants'

const EARLIEST_GRV_CLAIM_AGE = legalConstants.grvAltersrente.earliestClaimAgeYears
const WARTEZEIT_EARLY = legalConstants.grvAltersrente.wartezeitLangjaehrigYears

export function OnboardingProfileStep({ draft, errors, mode, showErrors }: {
  mode: 'onboarding' | 'edit'
  draft: UseOnboardingDraftApi
  errors: ProfileDraftErrors
  showErrors: boolean
}) {
  const id = useId()
  const { profile, pension, setProfileValue, patchProfile, patchPension, setFieldUnknown } = draft
  const numberField = (key: 'age' | 'grossSalaryYear' | 'retirementAge' | 'pkvMonthlyPremium' | 'pPVMonthlyPremium', label: string) => (
    <OnboardingNumberField key={key} label={label} field={profile[key]} error={errors[key]} showErrors={showErrors}
      hideAssumed={mode === 'onboarding'} placeholder={key === 'age' ? 'z. B. 35' : key === 'grossSalaryYear' ? 'z. B. 60000' : undefined}
      step={key === 'pkvMonthlyPremium' || key === 'pPVMonthlyPremium' ? 0.01 : 1}
      groupingDot={key === 'grossSalaryYear'}
      onValue={(value) =>
        // #494: ages are whole years, floored like on load (scenarioSchema.validateProfile).
        setProfileValue(key, key === 'age' || key === 'retirementAge' ? Math.floor(value) : value)} onUnknown={() => setFieldUnknown('profile', key)} />
  )
  // The Rentenbeginn the commit will use when the user has not given one.
  const assumedRetirementAge = profile.retirementAge.status === 'unknown' ? ASSUMED_RETIREMENT_AGE
    : profile.retirementAge.status === 'assumed' ? profile.retirementAge.value : null
  const assumedChildren = new Set(profile.assumedChildBirthYearIndices ?? [])
  // QA-08: a Rentenbeginn before the earliest GRV claiming age stops work, but
  // the statutory pension cannot start then. Say so before the plan does.
  const enteredRetirementAge = profile.retirementAge.status === 'unknown' ? null : profile.retirementAge.value
  const beforeEarliestGrv = pension.system === 'grv' && enteredRetirementAge !== null &&
    Number.isFinite(enteredRetirementAge) && enteredRetirementAge > 0 && enteredRetirementAge < EARLIEST_GRV_CLAIM_AGE
  return (
    <div className="onboarding-step" data-testid="onboarding-profile-step">
      <div className="onboarding-grid">
        {numberField('age', 'Dein Alter')}
        {numberField('grossSalaryYear', profile.employment.value === 'self_employed'
          ? 'Gewinn vor Steuern pro Jahr (€)' : 'Jahreseinkommen brutto (€)')}
      </div>
      {profile.age.status === 'unknown' && <p className="onboarding-hint" data-testid="onboarding-age-unknown-hint">
        Kein Problem, du kannst trotzdem weitermachen. Wir setzen kein Alter ein:
        Ohne dein Alter bleibt dein Ergebnis „Noch offen“, bis du es ergänzt.
      </p>}
      {profile.grossSalaryYear.status === 'unknown' && <p className="onboarding-hint">
        Kein Problem, du kannst trotzdem weitermachen. Ohne Einkommen bleibt dein
        Ergebnis offen, bis du es unter Deine Angaben ergänzt.
      </p>}
      <div className="onboarding-grid">
        <label className="onboarding-select" htmlFor={`${id}-employment`}>Deine Tätigkeit
          <select id={`${id}-employment`} value={profile.employment.value ?? ''}
            onChange={(event) => {
              const employment = event.target.value as EmploymentKind
              setProfileValue('employment', employment)
              // A civil-service answer offers the matching supported pension path.
              // Other occupations retain any explicitly chosen pension system.
              if (employment === 'civil_servant' && pension.system === 'grv') {
                patchPension('system', 'beamtenpension')
                patchPension('method', 'projected-gross')
              }
            }}>
            {!profile.employment.value && <option value="" disabled>Bitte auswählen</option>}
            <option value="employee">Angestellt</option>
            <option value="self_employed">Selbstständig</option>
            <option value="civil_servant">Verbeamtet</option>
            <option value="other">Anderes</option>
          </select>
        </label>
        <label className="onboarding-select" htmlFor={`${id}-health`}>Krankenversicherung
          <select id={`${id}-health`} value={profile.publicHealthInsurance.value === null ? '' : profile.publicHealthInsurance.value ? 'gkv' : 'pkv'}
            onChange={(event) => setProfileValue('publicHealthInsurance', event.target.value === 'gkv')}>
            {profile.publicHealthInsurance.value === null && <option value="" disabled>Bitte auswählen</option>}
            <option value="gkv">Gesetzlich</option>
            <option value="pkv">Privat</option>
          </select>
        </label>
      </div>
      {profile.publicHealthInsurance.value === false && <section className="onboarding-step" aria-label="Private Versicherungsbeiträge">
        <div className="onboarding-grid">
          {numberField('pkvMonthlyPremium', 'Private Krankenversicherung (€/Monat)')}
          {numberField('pPVMonthlyPremium', 'Private Pflegeversicherung (€/Monat)')}
        </div>
        <p className="onboarding-hint">Ohne Beitrag bleibt dein Netto-Ergebnis offen.</p>
      </section>}
      {/* QA-02: an untouched or "Weiß ich nicht" Rentenbeginn is the stated
          default. Say so outside the closed disclosure, before "Weiter". */}
      {assumedRetirementAge !== null &&
        <p className="onboarding-hint" data-testid="onboarding-retirement-age-assumed">
          Ohne eigene Angabe rechnen wir mit Rentenbeginn mit {assumedRetirementAge} Jahren.
          Ändern kannst du das unter „Rentenalter &amp; weitere Angaben“.
        </p>}
      <OnboardingDisclosure title="Rentenalter & weitere Angaben">
        {numberField('retirementAge', 'Rentenbeginn mit')}
        {beforeEarliestGrv && <p className="onboarding-hint" data-testid="onboarding-retirement-before-grv">
          {/* Review Sol-r4-1: each condition is tied to its named route. */}
          Die Altersrente für langjährig Versicherte beginnt frühestens mit {EARLIEST_GRV_CLAIM_AGE}, wenn du {WARTEZEIT_EARLY} Jahre
          Wartezeit hast (oder ab dem späteren Alter, in dem du sie erreichst). Die Regelaltersrente gibt es ab der
          Regelaltersgrenze, wenn die allgemeine Wartezeit erfüllt ist. Welcher Beginn für dich gilt, lässt sich aus deinen Angaben nicht bestimmen. Bei einem früheren Rentenbeginn
          hörst du mit {enteredRetirementAge} auf zu arbeiten, und wir rechnen die gesetzliche Rente nicht ein.
        </p>}
        <div>
          <label className="onboarding-choice">
            <input type="checkbox" checked={profile.churchTax}
              aria-describedby={`${id}-church-tax-hint`}
              onChange={(event) => patchProfile('churchTax', event.target.checked)} />
            Kirchensteuer
          </label>
          {/* The engine has no church-tax path yet. The answer is stored so it
              survives a future update, but it must not look like it changes
              the result today. */}
          <p className="onboarding-hint" id={`${id}-church-tax-hint`}>
            Wird gespeichert, fließt aber noch nicht in die Berechnung ein. Alle
            Ergebnisse gelten ohne Kirchensteuer.
          </p>
        </div>
        <div>
          <p>Kinder-Geburtsjahre</p>
          <p className="onboarding-hint" data-testid="onboarding-child-birth-years">{profile.childBirthYears.length
            // QA-11: a year filled in from a children count is a model default.
            ? profile.childBirthYears.map((year, index) => assumedChildren.has(index) ? `${year} (angenommen)` : String(year)).join(', ')
            : 'Keine Kinder angegeben.'}
            {assumedChildren.size > 0 && <> · <strong>Angenommen</strong> heißt: nicht von dir angegeben. Du kannst die Geburtsjahre unter Deine Angaben eintragen.</>}
          </p>
        </div>
        <a href="/eingaben/">Weitere Angaben unter Deine Angaben</a>
      </OnboardingDisclosure>
    </div>
  )
}
