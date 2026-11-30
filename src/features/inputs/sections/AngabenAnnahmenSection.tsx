import type { Dispatch, SetStateAction } from 'react'
import type { ScenarioAssumptions } from '../../../domain'
import { NumberField } from '../../../ui/NumberField'
import { clampNumber } from '../../../ui/formatting'
import { formatPercent } from '../../../utils/format'
import { NettoBelastungControl } from './NettoBelastungControl'
import { ScenariosPanel } from '../ScenariosPanel'
import {
  DEFAULT_EXPERT_INFLATION_RATE,
  DEFAULT_MONTHLY_NETTO_BELASTUNG_EUR,
} from '../../../data/defaultScenario'
import type { useScenarioLibrary } from '../../../app/useScenarioLibrary'

/**
 * `§ 4 Annahmen` for `/eingaben`. Folds in the pre-redesign Annahmen tab.
 * Extracted from `AngabenPage.tsx` so the page shell stays a thin
 * orchestrator and so the section conventions (one file per § section,
 * slice + setter props) match the rest of `src/features/inputs/sections/`.
 * Behaviour is byte-identical with the inline implementation that shipped in
 * PR 5; only the JSX scope changes.
 *
 * The three return-scenario rows are display-only — they read from the
 * caller-supplied `resolvedRenditen` map (resolved once at page module load
 * by `find(s => s.id === 'basis')` etc. so we never index by position).
 *
 * Numeric fields bound to engine-shaped state (Monte-Carlo volatility,
 * inflation rate) route through `<NumberField>` per the CLAUDE.md
 * "UI rounding boundary" rule.
 */

interface ResolvedRenditen {
  readonly konservativ: number
  readonly basis: number
  readonly optimistisch: number
}

interface AngabenAnnahmenSectionBase {
  assumptions: ScenarioAssumptions
  setAssumptions: Dispatch<SetStateAction<ScenarioAssumptions>>
  resolvedRenditen: ResolvedRenditen
  num: string
  id: string
  title: string
}

interface AngabenAnnahmenSectionCompareProps extends AngabenAnnahmenSectionBase {
  mode: 'compare'
  /**
   * Invoked when the user changes the shared `equalInputAmountEUR` anchor.
   * Required in compare-mode.
   */
  onSyncMonthlyContribution: (targetNet: number) => void
  /**
   * Compare-mode scenario library handles.
   * Typed structurally so the section does not directly depend on the hook
   * (the type is recovered via `ReturnType`).
   */
  scenarioLib: ReturnType<typeof useScenarioLibrary>
}

interface AngabenAnnahmenSectionCombineProps extends AngabenAnnahmenSectionBase {
  mode: 'combine'
  /** Not applicable in combine-mode: per-instance contribution model is used instead. */
  onSyncMonthlyContribution?: never
  /** Not applicable in combine-mode: per-scenario library (Plan vs. What-if) is used instead. */
  scenarioLib?: never
}

type AngabenAnnahmenSectionProps =
  | AngabenAnnahmenSectionCompareProps
  | AngabenAnnahmenSectionCombineProps

export function AngabenAnnahmenSection(props: AngabenAnnahmenSectionProps) {
  const {
    assumptions,
    setAssumptions,
    resolvedRenditen,
    num,
    id,
    title,
    mode,
  } = props
  // Any non-zero rate is active: a loaded negative (deflation) assumption is
  // within the validated range and changes the results, so it must show.
  const inflationEnabled = assumptions.inflationRate !== 0
  const inflationMinPct = Math.min(0, assumptions.inflationRate * 100)
  return (
    <section className="angaben-section">
      <div className="angaben-section-head">
        <span className="angaben-section-num">{num}</span>
        <h2 id={id} className="angaben-section-title">
          {title}
        </h2>
      </div>
      <p className="angaben-section-lead">
        Renditeannahmen für die kapitalmarktgebundenen Produkte und
        Inflationsmodellierung. Die Renditen sind nominale Modellannahmen.
        Die heutige Kaufkraft wird separat mit der Inflationsrate berechnet.
      </p>

      <div className="angaben-fields">
        <label className="angaben-field">
          <span className="angaben-field-label">Konservatives Szenario</span>
          <span className="angaben-field-shell">
            <span>{formatPercent(resolvedRenditen.konservativ, 1)}</span>
            <span className="angaben-field-suffix">nominal p.a.</span>
          </span>
          <span className="angaben-field-meta">
            <span className="angaben-field-hint">
              Niedrige Modellannahme vor Inflation
            </span>
          </span>
        </label>

        <label className="angaben-field">
          <span className="angaben-field-label">Basis-Szenario</span>
          <span className="angaben-field-shell">
            <span>{formatPercent(resolvedRenditen.basis, 1)}</span>
            <span className="angaben-field-suffix">nominal p.a.</span>
          </span>
          <span className="angaben-field-meta">
            <span className="angaben-field-hint">
              Mittlere Modellannahme vor Inflation
            </span>
          </span>
        </label>

        <label className="angaben-field">
          <span className="angaben-field-label">Optimistisches Szenario</span>
          <span className="angaben-field-shell">
            <span>{formatPercent(resolvedRenditen.optimistisch, 1)}</span>
            <span className="angaben-field-suffix">nominal p.a.</span>
          </span>
          <span className="angaben-field-meta">
            <span className="angaben-field-hint">
              Hohe Modellannahme vor Inflation
            </span>
          </span>
        </label>

        <div className="angaben-field">
          {/* Monte-Carlo volatility is bound to `assumptions.monteCarlo.annualVolatility`
              (engine-shaped state, stored as a decimal). NumberField renders the
              percent-display by scaling at the boundary: value is `vol × 100`,
              onChange divides by 100 on the way back. `decimals={0}` matches the
              integer step. */}
          <NumberField
            label="Monte-Carlo-Volatilität"
            value={Math.round(assumptions.monteCarlo.annualVolatility * 100)}
            min={0}
            max={50}
            step={1}
            decimals={0}
            suffix="% p.a."
            onChange={(value) =>
              setAssumptions((a) => ({
                ...a,
                monteCarlo: {
                  ...a.monteCarlo,
                  // Clamp to the UI bounds (0..50 %) so out-of-range typed
                  // values can't push annualVolatility above the schema's
                  // 0..0.6 range and trip validateState on next load.
                  annualVolatility: clampNumber(Number(value), 0, 50) / 100,
                },
              }))
            }
          />
          <span className="angaben-field-meta">
            <span className="angaben-field-hint">
              Annualisierte Volatilität für die stochastische Bandbreite
            </span>
          </span>
        </div>

        <label className="angaben-field">
          <span className="angaben-field-label">Inflation</span>
          <span className="angaben-check">
            <input
              type="checkbox"
              checked={inflationEnabled}
              onChange={(e) =>
                setAssumptions((a) => ({
                  ...a,
                  // Prefill from the documented default (docs/validation.md
                  // "Return Scenarios") — keep the hint copy below in sync.
                  inflationRate: e.target.checked
                    ? DEFAULT_EXPERT_INFLATION_RATE
                    : 0,
                }))
              }
            />
            <span>Inflation modellieren</span>
          </span>
          <span className="angaben-field-meta">
            <span className="angaben-field-hint">
              EZB-Mittelfrist-Ziel {formatPercent(DEFAULT_EXPERT_INFLATION_RATE, 0)} als Vorbelegung — beliebig anpassbar
            </span>
          </span>
        </label>

        {inflationEnabled && (
          <div className="angaben-field">
            {/* Inflation rate display is `inflationRate × 100`, rounded to 1
                decimal place via NumberField's `decimals={1}`. On change we
                divide back by 100 so the engine value stays a ratio. */}
            <NumberField
              label="Inflationsrate p.a."
              value={Number((assumptions.inflationRate * 100).toFixed(1))}
              min={inflationMinPct}
              max={8}
              step={0.1}
              decimals={1}
              suffix="% p.a."
              onChange={(value) =>
                setAssumptions((a) => ({
                  ...a,
                  // Clamp to the UI bounds (0..8 %, or down to a loaded
                  // negative rate) so typed values stay inside the schema's
                  // −0.1..0.2 range and never trip validateState on next load.
                  inflationRate: clampNumber(Number(value), inflationMinPct, 8) / 100,
                }))
              }
            />
            <span className="angaben-field-meta">
              <span className="angaben-field-hint">
                Rechnet zukünftige Beträge in heutige Kaufkraft um
              </span>
            </span>
          </div>
        )}
      </div>

      {/* PR 3 — Compare-mode anchors that used to live at the top of
          <InputsPanel> on /eingaben/produkte. Hosted here so the user can
          set them on Schritt 1 before reaching the per-product surface.
          Combine-mode has its own per-instance contribution model and per-
          scenario library (Plan vs. What-if); we hide both controls there.
          The discriminated union guarantees both props are present when
          mode === 'compare', so the runtime && guards are not needed. */}
      {mode === 'compare' && (
        <div className="angaben-section-aside">
          <NettoBelastungControl
            amountEUR={
              assumptions.equalInputAmountEUR ?? DEFAULT_MONTHLY_NETTO_BELASTUNG_EUR
            }
            onAmountChange={(value) =>
              props.onSyncMonthlyContribution(clampNumber(value, 0, 10_000))
            }
          />
        </div>
      )}

      {mode === 'compare' && (
        <details className="angaben-section-disclosure">
          <summary className="angaben-section-disclosure__summary">
            Szenarien laden / speichern
          </summary>
          <div className="angaben-section-disclosure__body">
            <ScenariosPanel
              onSelectPreset={setAssumptions}
              library={props.scenarioLib.library}
              onSave={props.scenarioLib.save}
              onLoad={props.scenarioLib.load}
              onDuplicate={props.scenarioLib.duplicate}
              onDelete={props.scenarioLib.remove}
              onRename={props.scenarioLib.rename}
            />
          </div>
        </details>
      )}
    </section>
  )
}
