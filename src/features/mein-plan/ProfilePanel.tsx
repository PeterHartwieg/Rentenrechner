import { useState } from 'react'
import { pensionEstimateOf } from '../../domain/inputStatus'
import type { Scenario } from '../../domain/workspace'
import { ASSUMED_CAREER_START_AGE } from '../../app/quickStart'
import { SUGGESTED_TARGET_SHARE, type PlanTarget } from '../../app/planTarget'
import {
  MAX_AGE,
  MAX_RETIREMENT_AGE,
  MIN_AGE,
  MIN_CAREER_START_AGE,
  pensionDraftFromScenario,
  profileDraftFromScenario,
  setDraftFieldValue,
  type PensionDraft,
  type ProfileDraft,
} from '../inventory/onboardingDraft'
import { ONBOARDING_LAUNCHER_PROPS } from '../inventory/onboardingLauncher'
import { LiveNumberField } from '../../ui/LiveNumberField'
import { formatNumber, formatPercent } from '../../utils/format'
import { useFeedbackTarget } from '../qa-feedback'

const RETIREMENT_SLIDER = { min: 60, max: 75 } as const
const TARGET_SLIDER = { min: 0, max: 6000 } as const

export type EditDrafts = (edit: (profile: ProfileDraft, pension: PensionDraft) => readonly [ProfileDraft, PensionDraft]) => string | null

export interface ProfilePanelProps {
  scenario: Scenario
  target: PlanTarget | null
  onSetTarget: (value: number | undefined) => void
  /** Applies an edit to the plan; returns a message when the plan would not be valid. */
  onEdit: EditDrafts
  /** Occupation, health insurance and everything else that has a default. */
  onOpenMore: () => void
}

/** The estimate counts every year since the start; say how many it left out. */
function pauseText(years: number | null): string {
  return years ? `Jahre ohne Arbeit: ${formatNumber(years, 1)}.` : 'Ohne Pausen gerechnet.'
}

/** What the result rests on. Every change recalculates it at once. */
export function ProfilePanel({ scenario, target, onSetTarget, onEdit, onOpenMore }: ProfilePanelProps) {
  const { targetProps } = useFeedbackTarget({ id: 'results.profile', label: 'Deine Angaben', precision: 'section' })
  const [error, setError] = useState<string | null>(null)
  const profile = profileDraftFromScenario(scenario)
  const pension = pensionDraftFromScenario(scenario)
  const isGrv = pension.system === 'grv'
  const usesAmount = pension.method === 'document' || pension.method === 'projected-gross'
  // The stored method decides which entry shows. The visitor may open the
  // amount before it holds a number; the plan keeps its estimate until then,
  // and the open field ends with that estimate, wherever it is changed.
  const { pensionEntryMethod } = scenario.assumptions.statutoryPension
  const storedEntry = JSON.stringify(pensionEntryMethod ?? null)
  const [amountOpenedOver, setAmountOpenedOver] = useState<string | null>(null)
  // The last statutory amount the plan held, with its source, so switching back
  // does not ask again. An amount from another pension system never counts here.
  const { monthlyGrossEUR } = pension
  const [keptAmount, setKeptAmount] = useState<Pick<PensionDraft, 'method' | 'monthlyGrossEUR'> | null>(null)
  if (!isGrv) {
    if (keptAmount) setKeptAmount(null)
  } else if (usesAmount && monthlyGrossEUR.value !== null && (keptAmount?.method !== pension.method
    || keptAmount.monthlyGrossEUR.value !== monthlyGrossEUR.value || keptAmount.monthlyGrossEUR.status !== monthlyGrossEUR.status)) {
    setKeptAmount({ method: pension.method, monthlyGrossEUR })
  }
  const showAmount = pension.system !== 'none' && (!isGrv || usesAmount || amountOpenedOver === storedEntry)
  // The estimate the amount replaced, with its own answers still in the draft.
  const estimateMethod = pensionEstimateOf(pensionEntryMethod)?.kind
    ?? (pension.entgeltpunkte.status === 'entered' || pension.entgeltpunkte.status === 'document' ? 'points' : 'career')
  const usesEntry = pension.method === 'years' || pension.method === 'points'
  const setAmount = (value: number) => setError(onEdit((p, q) => [p, {
    ...setDraftFieldValue(q, 'monthlyGrossEUR', value, isGrv ? 'document' : 'entered'),
    method: isGrv ? 'document' : 'projected-gross',
  }]))
  const editProfile = (key: 'age' | 'grossSalaryYear' | 'retirementAge', value: number) =>
    setError(onEdit((p, q) => [setDraftFieldValue(p, key, value), q]))
  const age = profile.age.value
  return (
    <section className="plan-card plan-profile" id="angaben" tabIndex={-1} data-motion="profile" aria-labelledby="plan-profile-title" {...targetProps}>
      <header className="plan-card__head"><h2 id="plan-profile-title">Deine Angaben</h2></header>
      {error && <p className="plan-notice plan-notice--error" role="alert">{error}</p>}
      <div className="plan-fields">
        <LiveNumberField label="Wunschrente netto (€)" value={target?.monthly ?? null} min={0} max={100_000} step={50} groupingDot
          sliderMin={TARGET_SLIDER.min} sliderMax={TARGET_SLIDER.max} onChange={(value) => onSetTarget(value > 0 ? value : undefined)}
          hint={target?.suggested ? `Vorschlag: ${formatPercent(SUGGESTED_TARGET_SHARE, 0)} von deinem Netto heute.` : 'In heutigen Euro.'} />
        <LiveNumberField label="Rente ab Alter" assumed={profile.retirementAge.status === 'assumed'} value={profile.retirementAge.value} min={MIN_AGE + 1} max={MAX_RETIREMENT_AGE}
          sliderMin={RETIREMENT_SLIDER.min} sliderMax={RETIREMENT_SLIDER.max} onChange={(value) => editProfile('retirementAge', Math.floor(value))} />
        <LiveNumberField label="Dein Alter" value={age} min={MIN_AGE} max={MAX_AGE} slider={false}
          onChange={(value) => editProfile('age', Math.floor(value))} />
        <LiveNumberField label={profile.employment.value === 'self_employed' ? 'Gewinn pro Jahr (€)' : 'Brutto pro Jahr (€)'}
          value={profile.grossSalaryYear.value} min={0} max={1_000_000} step={1000} slider={false} groupingDot
          onChange={(value) => editProfile('grossSalaryYear', value)} />
      </div>
      {pension.system !== 'none' && <fieldset className="plan-fields plan-pension">
        <legend>{isGrv ? 'Gesetzliche Rente' : pension.system === 'beamtenpension' ? 'Beamtenversorgung' : 'Versorgungswerk'}</legend>
        {isGrv && <div className="plan-segments" role="group" aria-label="Woher kommt der Betrag?">
          <button type="button" aria-pressed={!showAmount} onClick={() => {
            setAmountOpenedOver(null)
            // Back to the estimate: the amount no longer counts.
            if (usesAmount) setError(onEdit((p, q) => [p, { ...q, method: estimateMethod }]))
          }}>Geschätzt</button>
          <button type="button" aria-pressed={showAmount} onClick={() => {
            if (usesAmount) return
            setAmountOpenedOver(storedEntry)
            if (keptAmount) setError(onEdit((p, q) => [p, { ...q, ...keptAmount }]))
          }}>Renteninformation</button>
        </div>}
        {showAmount
          ? <LiveNumberField label="Monatsrente brutto (€)" value={usesAmount ? pension.monthlyGrossEUR.value : null} min={0} max={20_000} step={10}
            slider={false} groupingDot hint={isGrv ? 'Die hochgerechnete Regelaltersrente, ohne künftige Anpassungen.' : 'Aus deiner Versorgungsauskunft.'}
            onChange={setAmount} />
          : usesEntry
            ? <p className="plan-muted">Aus {pension.method === 'years' ? 'deinen Beitragsjahren' : 'deinen Entgeltpunkten'} berechnet. Änderbar unter „Weitere Angaben“.</p>
            : <LiveNumberField label="Berufsstart mit" assumed={pension.method === 'career' && pension.careerStartAge.status === 'assumed'} value={pension.method === 'career' ? pension.careerStartAge.value : null}
              min={MIN_CAREER_START_AGE} max={age ?? MAX_AGE} sliderMin={MIN_CAREER_START_AGE} sliderMax={35} placeholder={`z. B. ${ASSUMED_CAREER_START_AGE}`}
              hint={`Bezahlte Ausbildung zählt mit. ${pauseText(pension.pauseYears.value)}`}
              onChange={(value) => setError(onEdit((p, q) => [p, { ...setDraftFieldValue(q, 'careerStartAge', Math.floor(value)), method: 'career' }]))} />}
      </fieldset>}
      <button type="button" className="plan-link" {...ONBOARDING_LAUNCHER_PROPS} onClick={() => {
        setAmountOpenedOver(null)
        onOpenMore()
      }}>Weitere Angaben: Beruf, Krankenversicherung, Kinder</button>
    </section>
  )
}
