import type { Dispatch, SetStateAction } from 'react'
import type { PersonalProfile } from '../../../domain'
import { RULES_YEAR } from '../../../rules'
import { NumberField } from '../../../ui/NumberField'
import { clampNumber } from '../../../ui/formatting'

/**
 * `§ 1 Person` for `/eingaben`. Extracted from `AngabenPage.tsx` so the page
 * shell stays a thin orchestrator and so the section conventions (one file
 * per § section, slice + setter props) match the rest of `src/features/inputs/
 * sections/`.
 *
 * Numeric fields bound to engine-shaped state (`profile.age`,
 * `profile.childBirthYears.length`) route through `<NumberField>` per the
 * CLAUDE.md "UI rounding boundary" rule.
 *
 * **Only supported controls** (input-followups plan 1): every control here is
 * bound to a `PersonalProfile` field the engine actually consumes. The former
 * Familienstand and Bundesland dropdowns changed page-local strings that never
 * reached the engine while their hints promised splitting and regional church
 * tax — they are gone. The Kirchensteuer checkbox is gone too: the stored
 * `profile.churchTax` field (and its saved values) remain valid for
 * compatibility, but no calculation path consumes it, so this surface no
 * longer offers it. The salary **Steuerklasse** select replaces the marital
 * status dropdown — `profile.taxClass` drives the § 39b EStG Lohnsteuer in
 * `calculateSalaryResult`. Steuerklasse is a payroll-tax input, not a marital
 * status: selecting III must not be read as joint retirement taxation
 * (retirement filing status derives from `calculateRetirementTax` /
 * `buildCombineContext`, not from the tax class).
 */

/** § 38b EStG salary tax classes I–VI. Neutral labels per the agreed plan —
 *  the class drives the payroll Lohnsteuer only; it neither infers a marital
 *  status for the retirement calculation nor promises splitting. */
const TAX_CLASS_OPTIONS: ReadonlyArray<{
  value: PersonalProfile['taxClass']
  label: string
}> = [
  { value: 1, label: 'Steuerklasse I' },
  { value: 2, label: 'Steuerklasse II' },
  { value: 3, label: 'Steuerklasse III' },
  { value: 4, label: 'Steuerklasse IV' },
  { value: 5, label: 'Steuerklasse V' },
  { value: 6, label: 'Steuerklasse VI' },
]

/** Model default for a child added by count only, labelled "Angenommen" (QA-11). */
const ASSUMED_CHILD_BIRTH_YEAR = RULES_YEAR - 5
const MIN_CHILD_BIRTH_YEAR = RULES_YEAR - 60

const KV_OPTIONS = [
  { value: 'gkv', label: 'Gesetzlich (GKV)' },
  { value: 'pkv', label: 'Privat (PKV)' },
] as const

interface Props {
  profile: PersonalProfile
  setProfile: Dispatch<SetStateAction<PersonalProfile>>
  /**
   * Writes a typed age. Combine mode also marks a declined age as entered
   * (QA-02); defaults to a plain `setProfile` age write.
   */
  setAge?: (age: number) => void
  /** The stored age is a declined "Weiß ich nicht": show it empty, never the fallback. */
  ageUnknown?: boolean
  /**
   * QA-11: writes birth years with per-child provenance (`assumed` when filled
   * in from the children count, `entered` when typed). Indices not listed keep
   * their status. Falls back to a plain `setProfile` write.
   */
  setChildBirthYears?: (years: number[], statuses: Readonly<Record<number, 'assumed' | 'entered'>>) => void
  /** Indices of stored birth years that are model defaults nobody entered. */
  assumedChildBirthYearIndices?: readonly number[]
  /** Section heading + § kicker — provided by the parent so the SECTIONS
   *  array stays the single source of truth for ordering and slug ids. */
  num: string
  id: string
  title: string
}

export function AngabenPersonSection({
  profile,
  setProfile,
  setAge,
  ageUnknown = false,
  setChildBirthYears,
  assumedChildBirthYearIndices = [],
  num,
  id,
  title,
}: Props) {
  const writeChildBirthYears = (years: number[], statuses: Readonly<Record<number, 'assumed' | 'entered'>>) => {
    if (setChildBirthYears) setChildBirthYears(years, statuses)
    else setProfile((p) => ({ ...p, childBirthYears: years }))
  }
  const assumedChildren = new Set(assumedChildBirthYearIndices)
  return (
    <section className="angaben-section">
      <div className="angaben-section-head">
        <span className="angaben-section-num">{num}</span>
        <h2 id={id} className="angaben-section-title">
          {title}
        </h2>
      </div>
      <p className="angaben-section-lead">
        Gib dein Alter, deine Steuerklasse und Krankenversicherung an. Damit
        schätzen wir deine Zeit bis zur Rente und dein verfügbares Einkommen.
      </p>

      <div className="angaben-fields">
        <div className="angaben-field">
          <NumberField
            label="Alter"
            value={ageUnknown ? null : profile.age}
            min={18}
            max={profile.retirementAge - 1}
            step={1}
            suffix="Jahre"
            allowEmpty
            onChange={(value) => {
              // Clearing keeps the stored value (and a declined age declined).
              if (value === null) return
              // Clamp so validateState's `retirementAge >= age` invariant
              // (scenarioSchema.ts:32) is never violated — otherwise the
              // next-load reader silently falls back to defaults.
              const age = clampNumber(Math.floor(Number(value)), 18, profile.retirementAge - 1)
              if (setAge) setAge(age)
              else setProfile((p) => ({ ...p, age }))
            }}
          />
          <span className="angaben-field-meta">
            <span className="angaben-field-hint">
              {ageUnknown
                ? 'Unbekannt: Du hast „Weiß ich nicht“ angegeben. Trag dein Alter ein, damit wir rechnen können.'
                : 'So viele Jahre bist du heute alt.'}
            </span>
          </span>
        </div>

        <label className="angaben-field">
          <span className="angaben-field-label">Steuerklasse (Lohnsteuer)</span>
          <span className="angaben-field-shell">
            <select
              value={profile.taxClass}
              onChange={(e) =>
                setProfile((p) => ({
                  ...p,
                  taxClass: Number(e.target.value) as PersonalProfile['taxClass'],
                }))
              }
            >
              {TAX_CLASS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <span className="angaben-field-caret" aria-hidden="true">▾</span>
          </span>
          <span className="angaben-field-meta">
            <span className="angaben-field-hint">
              Beeinflusst deinen Nettolohn und die Förderwirkung. Sie wählt keine gemeinsame
              Veranlagung für die Besteuerung im Ruhestand.
            </span>
          </span>
        </label>

        <div className="angaben-field">
          <span className="angaben-field-label">Krankenversicherung</span>
          <div className="angaben-radio-group">
            {KV_OPTIONS.map((opt) => (
              <label key={opt.value} className="angaben-radio">
                <input
                  type="radio"
                  name="kv"
                  checked={
                    opt.value === (profile.publicHealthInsurance ? 'gkv' : 'pkv')
                  }
                  onChange={() =>
                    setProfile((p) => ({
                      ...p,
                      publicHealthInsurance: opt.value === 'gkv',
                    }))
                  }
                />
                <span>{opt.label}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="angaben-field">
          <NumberField
            label="Kinder (Anzahl)"
            value={profile.childBirthYears.length}
            min={0}
            max={10}
            step={1}
            suffix="Kinder"
            onChange={(value) => {
              const n = Math.max(0, Math.min(10, Number(value)))
              const current = profile.childBirthYears
              if (n === current.length) return
              // A count alone has no birth years. New entries get a model
              // default that is labelled "Angenommen" and editable below
              // (QA-11), never presented as entered data.
              const years = n > current.length
                ? [...current, ...Array.from({ length: n - current.length }, () => ASSUMED_CHILD_BIRTH_YEAR)]
                : current.slice(0, n)
              // Only the added children are assumed; existing years keep theirs.
              const statuses: Record<number, 'assumed'> = {}
              for (let index = current.length; index < n; index++) statuses[index] = 'assumed'
              writeChildBirthYears(years, statuses)
            }}
          />
          <span className="angaben-field-meta">
            <span className="angaben-field-hint">
              Kann Pflegebeiträge und Riester-Zulagen verändern.
            </span>
          </span>
        </div>
      </div>

      {profile.childBirthYears.length > 0 && <div className="angaben-field-group" data-testid="angaben-child-birth-years">
        {assumedChildren.size > 0 && <p className="angaben-field-hint" data-testid="angaben-child-birth-years-assumed">
          <strong>Angenommen:</strong> Für {[...assumedChildren].map((index) => `Kind ${index + 1}`).join(', ')} rechnen wir
          {' '}ohne Angabe mit dem Geburtsjahr {ASSUMED_CHILD_BIRTH_YEAR}.
          {' '}Bitte trag die echten Geburtsjahre ein. Sie bestimmen, wie lange Kinderzulagen (Riester, AV-Depot) laufen
          und welcher Pflegeversicherungsbeitrag gilt. Nur die Anzahl reicht dafür nicht.
        </p>}
        <div className="angaben-grid">
          {profile.childBirthYears.map((year, index) => (
            <div className="angaben-field" key={index}>
              <NumberField
                label={`Geburtsjahr Kind ${index + 1}`}
                value={year}
                min={MIN_CHILD_BIRTH_YEAR}
                max={RULES_YEAR + 1}
                step={1}
                decimals={0}
                // Commit on blur: a half-typed year must not be clamped.
                onCommit={(value) => {
                  if (value === null || !Number.isFinite(Number(value))) return
                  const nextYear = clampNumber(Math.round(Number(value)), MIN_CHILD_BIRTH_YEAR, RULES_YEAR + 1)
                  // Confirms this child only; other defaults stay assumed.
                  writeChildBirthYears(profile.childBirthYears.map((y, j) => (j === index ? nextYear : y)), { [index]: 'entered' })
                }}
              />
              {assumedChildren.has(index) && <span className="angaben-field-meta">
                <span className="angaben-field-hint" data-testid={`angaben-child-birth-year-assumed-${index}`}>Angenommen, nicht von dir angegeben.</span>
              </span>}
            </div>
          ))}
        </div>
      </div>}

      {/* Honest-scope note (input-followups plan 1 + review correction): one
          concise line instead of the removed Familienstand/Bundesland/
          Kirchensteuer hints. Church tax stays an explicit exclusion — no
          calculation path consumes it. Joint retirement taxation is NOT
          excluded here: combine mode's wired household controls route through
          the shared retirement-tax pipeline, so an unconditional "kein
          Ehegattensplitting" would contradict that surface. */}
      <p className="angaben-field-hint" data-testid="angaben-person-limitation">
        Die Kirchensteuer wird nicht berechnet, und diese Rechnung ist keine
        vollständige Steuererklärung des Haushalts.
      </p>
    </section>
  )
}
