import '../../ui/forms.css'
import type React from 'react'
import type { PersonalProfile } from '../../domain'
import { NumberField } from '../../ui/NumberField'
import { clampNumber, updateNumber } from '../../ui/formatting'
import { de2026Rules } from '../../rules/de2026'
import { formatCurrency } from '../../utils/format'
import { qaTargetAttrs } from '../qa-feedback'
import { useQaMode } from '../qa-feedback/useQaMode'

type Props = {
  profile: PersonalProfile
  onProfileChange: React.Dispatch<React.SetStateAction<PersonalProfile>>
  pkv257SubsidyMonthly: number
  pkvNetMonthlyCost: number
}

export function ProfileInputs({ profile, onProfileChange, pkv257SubsidyMonthly, pkvNetMonthlyCost }: Props) {
  const { enabled: qaEnabled } = useQaMode()
  const maxPlannedChildYear = de2026Rules.year + 20

  return (
    <>
      <div className="field-grid">
        <NumberField
          label="Alter"
          feedbackTargetId="inputs.profile.age"
          value={profile.age}
          min={18}
          max={profile.retirementAge - 1}
          suffix="Jahre"
          onCommit={(value) =>
            onProfileChange((current) => ({
              ...current,
              age: clampNumber(Math.floor(Number(value)), 18, current.retirementAge - 1),
            }))
          }
        />
        <NumberField
          label="Rentenbeginn"
          feedbackTargetId="inputs.profile.retirementAge"
          value={profile.retirementAge}
          min={Math.max(55, profile.age + 1)}
          max={75}
          suffix="Jahre"
          onCommit={(value) =>
            onProfileChange((current) => ({
              ...current,
              retirementAge: clampNumber(Math.floor(Number(value)), Math.max(55, current.age + 1), 75),
            }))
          }
        />
        <NumberField
          label="Jahresbrutto"
          feedbackTargetId="inputs.profile.grossSalary"
          value={profile.grossSalaryYear}
          min={0}
          step={500}
          groupingDot
          suffix="EUR"
          onChange={(value) => updateNumber(onProfileChange, 'grossSalaryYear', String(value))}
        />
        {profile.publicHealthInsurance && (
          <NumberField
            label="GKV-Zusatzbeitrag"
            feedbackTargetId="inputs.profile.gkvAdditionalRate"
            value={profile.healthAdditionalContributionPct}
            min={0}
            max={5}
            step={0.1}
            suffix="%"
            onChange={(value) =>
              updateNumber(onProfileChange, 'healthAdditionalContributionPct', String(value))
            }
          />
        )}
      </div>

      <div className="field">
        <span>Krankenversicherung</span>
        <div className="radio-group">
          <label
            className="radio-option"
            {...qaTargetAttrs(qaEnabled, { id: 'inputs.profile.krankenversicherung.gkv', label: 'Gesetzlich (GKV)', precision: 'exact' })}
          >
            <input
              type="radio"
              name="krankenversicherung"
              checked={profile.publicHealthInsurance}
              onChange={() =>
                onProfileChange((current) => ({ ...current, publicHealthInsurance: true }))
              }
            />
            <span>Gesetzlich (GKV)</span>
          </label>
          <label
            className="radio-option"
            {...qaTargetAttrs(qaEnabled, { id: 'inputs.profile.krankenversicherung.pkv', label: 'Privat (PKV)', precision: 'exact' })}
          >
            <input
              type="radio"
              name="krankenversicherung"
              checked={!profile.publicHealthInsurance}
              onChange={() =>
                onProfileChange((current) => ({ ...current, publicHealthInsurance: false }))
              }
            />
            <span>Privat (PKV)</span>
          </label>
        </div>
      </div>

      <div className="field">
        <span>Kinder (Geburtsjahr)</span>
        {profile.childBirthYears.map((year, i) => {
          const isFuture = year > de2026Rules.year
          return (
            <div key={i} className="child-row">
              <span className="child-label">
                Kind {i + 1}
                {isFuture && ' (geplant)'}
              </span>
              <div className="child-year-input">
                <NumberField
                  label={`Geburtsjahr Kind ${i + 1}`}
                  value={year}
                  min={1900}
                  max={maxPlannedChildYear}
                  step={1}
                  decimals={0}
                  onCommit={(value) => {
                    const val = Math.round(clampNumber(Number(value), 1900, maxPlannedChildYear))
                    onProfileChange((cur) => ({
                      ...cur,
                      childBirthYears: cur.childBirthYears.map((y, j) => (j === i ? val : y)),
                    }))
                  }}
                />
              </div>
              <button
                type="button"
                className="child-remove-btn"
                aria-label={`Kind ${i + 1} entfernen`}
                onClick={() =>
                  onProfileChange((cur) => ({
                    ...cur,
                    childBirthYears: cur.childBirthYears.filter((_, j) => j !== i),
                  }))
                }
              >
                ×
              </button>
            </div>
          )
        })}
        {profile.childBirthYears.length < 10 && (
          <button
            type="button"
            className="child-add-btn"
            onClick={() =>
              onProfileChange((cur) => ({
                ...cur,
                childBirthYears: [...cur.childBirthYears, de2026Rules.year - 5],
              }))
            }
          >
            + Kind hinzufügen
          </button>
        )}
        <p className="field-hint">
          Geplante Kinder können mit zukünftigem Geburtsjahr eingetragen werden. Pflegebeiträge
          (Kinderlosenzuschlag, Beitragsabschlag) gelten erst ab dem Geburtsjahr; Riester-/AVD-Zulagen
          berücksichtigen das jeweilige Beitragsjahr.
        </p>
      </div>
      {!profile.publicHealthInsurance && (
        <div className="field-grid">
          <NumberField
            label="PKV-Prämie (KV)"
            feedbackTargetId="inputs.profile.pkvPremium"
            value={profile.pkvMonthlyPremium}
            min={0}
            step={10}
            suffix="EUR mtl."
            onCommit={(value) =>
              onProfileChange((current) => ({
                ...current,
                pkvMonthlyPremium: Math.max(0, Number(value)),
              }))
            }
          />
          <NumberField
            label="pPV-Prämie"
            feedbackTargetId="inputs.profile.ppvPremium"
            value={profile.pPVMonthlyPremium}
            min={0}
            step={5}
            suffix="EUR mtl."
            onCommit={(value) =>
              onProfileChange((current) => ({
                ...current,
                pPVMonthlyPremium: Math.max(0, Number(value)),
              }))
            }
          />
        </div>
      )}
      {!profile.publicHealthInsurance && (
        <p className="field-hint">
          AG-Zuschuss zur PKV (steuerfrei, §257 SGB V):{' '}
          {formatCurrency(pkv257SubsidyMonthly, 0)}/Monat.
          Netto-PKV-Kosten:{' '}
          {formatCurrency(pkvNetMonthlyCost, 0)}/Monat.
        </p>
      )}
    </>
  )
}
