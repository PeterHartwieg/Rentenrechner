import '../../ui/forms.css'
import type React from 'react'
import type {
  GrvClaimInfo,
  ManualMonthlyGrossBasis,
  PensionBaselineType,
  ScenarioAssumptions,
  StatutoryPensionAssumptions,
} from '../../domain';
import { NumberField } from '../../ui/NumberField';
import { formatCurrency, formatNumber } from '../../utils/format';
import { useFeedbackTarget } from '../qa-feedback';
import { applyPensionPoints } from '../inventory/pensionPoints';
import { grvClaimHint } from './grvClaimHint';
import {
  MAX_MANUAL_MONTHLY_GROSS,
  RENTENWERT_GROWTH_INPUT_MAX,
  RENTENWERT_GROWTH_INPUT_MIN,
} from '../../utils/scenarioSchema';
import { clampNumber } from '../../ui/formatting';
import { legalConstants } from '../../rules/legalConstants';

type Props = {
  assumptions: ScenarioAssumptions;
  onAssumptionsChange: React.Dispatch<React.SetStateAction<ScenarioAssumptions>>;
  statutoryPensionResult: {
    projectedEntgeltpunkte: number;
    grossMonthlyPension: number;
    netMonthlyPension: number;
    taxMonthly: number;
    kvPvMonthly: number;
    pkvRetirementMonthlyCost: number;
    grvReductionApplied: number;
    /** §77 SGB VI claim facts for the selected Rentenbeginn (GRV only). */
    grvClaim?: GrvClaimInfo;
  };
  /**
   * Selected Rentenbeginn (profile.retirementAge). Required: a Rentenbeginn-
   * specific statement must record the claiming age it covers, or the loader
   * discards it (scenarioSchema.sanitizeManualPension).
   */
  retirementAge: number;
};

const BASELINE_LABELS: Record<PensionBaselineType, string> = {
  grv: 'Gesetzliche Rentenversicherung',
  versorgungswerk: 'Berufsständisches Versorgungswerk',
  beamtenpension: 'Beamtenversorgung',
  none: 'Keine',
}

const SECTION_TITLES: Record<PensionBaselineType, string> = {
  grv: 'Gesetzliche Rentenversicherung (GRV)',
  versorgungswerk: 'Berufsständisches Versorgungswerk',
  beamtenpension: 'Beamtenversorgung',
  none: 'Kein Pflichtrentenversicherungssystem',
}

function patchSp(
  current: ScenarioAssumptions,
  patch: Partial<StatutoryPensionAssumptions>,
): ScenarioAssumptions {
  return {
    ...current,
    statutoryPension: { ...current.statutoryPension, ...patch },
  }
}

/**
 * A typed gross amount answers the pension (#506 review): it replaces a
 * deferral ("Später ergänzen" / "Weiß ich nicht") or an estimate method in the
 * same update, so the plan no longer shows the pension as „Noch offen“. A 0 is
 * what the "Manuell eingegeben" switch seeds, not an answer, and is left alone.
 */
export function answerManualMonthlyGross(current: ScenarioAssumptions): ScenarioAssumptions {
  const sp = current.statutoryPension
  const gross = sp.manualMonthlyGross
  if (gross === null || gross === undefined || !(gross > 0)) return current
  const kind = sp.pensionEntryMethod?.kind === 'document' ? 'document' : 'projected-gross'
  const inputStatus = { ...(current.inputStatus ?? {}) }
  inputStatus['statutoryPension.manualMonthlyGross'] = kind === 'document' ? 'document' : 'entered'
  if (inputStatus['statutoryPension.currentEntgeltpunkte'] === 'unknown') {
    delete inputStatus['statutoryPension.currentEntgeltpunkte']
  }
  return {
    ...current,
    statutoryPension: { ...sp, pensionEntryMethod: { kind, monthlyGrossEUR: gross } },
    inputStatus,
  }
}

/**
 * Back from a manual amount to the Entgeltpunkte: the amount no longer answers
 * the pension. Points the user gave keep it answered; otherwise it is open
 * again ("Später ergänzen") instead of silently using the default points.
 */
export function leaveManualMonthlyGross(current: ScenarioAssumptions): ScenarioAssumptions {
  const sp = current.statutoryPension
  const kind = sp.pensionEntryMethod?.kind
  if (kind !== 'document' && kind !== 'projected-gross') return current
  const inputStatus = { ...(current.inputStatus ?? {}) }
  delete inputStatus['statutoryPension.manualMonthlyGross']
  const epStatus = inputStatus['statutoryPension.currentEntgeltpunkte']
  if (epStatus === 'entered' || epStatus === 'document') {
    return {
      ...current,
      statutoryPension: { ...sp, pensionEntryMethod: { kind: 'points', entgeltpunkte: sp.currentEntgeltpunkte } },
      inputStatus,
    }
  }
  inputStatus['statutoryPension.currentEntgeltpunkte'] = 'unknown'
  inputStatus['statutoryPension.manualMonthlyGross'] = 'unknown'
  return { ...current, statutoryPension: { ...sp, pensionEntryMethod: { kind: 'skipped' } }, inputStatus }
}

export function GRVInputs({ assumptions, onAssumptionsChange, statutoryPensionResult, retirementAge }: Props) {
  const sp = assumptions.statutoryPension
  const baselineType: PensionBaselineType = sp.pensionBaselineType ?? 'grv'
  const isManual = sp.manualMonthlyGross !== null
  const isEp = !isManual
  const { targetProps: baselineTypeProps } = useFeedbackTarget({
    id: 'inputs.grv.baselineType',
    label: 'Pflichtversorgungssystem',
    precision: 'exact',
  })
  const { targetProps: grundlageProps } = useFeedbackTarget({
    id: 'inputs.grv.grundlage',
    label: 'Grundlage (Schätzen / manuell)',
    precision: 'exact',
  })
  const { targetProps: healthStatusProps } = useFeedbackTarget({
    id: 'inputs.grv.healthStatus',
    label: 'Krankenversicherung in Rente',
    precision: 'exact',
  })

  const salaryGrowth = sp.annualSalaryGrowthRate ?? 0
  const rentenwertGrowth = sp.rentenwertGrowthRate ?? 0
  const healthStatus = sp.retirementHealthStatus ?? 'kvdr'
  const erweitertParts: string[] = []
  if (salaryGrowth !== 0) {
    const sign = salaryGrowth > 0 ? '+' : '−'
    erweitertParts.push(`Gehalt ${sign}${Math.abs(salaryGrowth * 100).toFixed(1)} %/Jahr ggü. Durchschnittslohn`)
  } else erweitertParts.push('Gehalt wächst wie der Durchschnittslohn')
  if (rentenwertGrowth !== 0) erweitertParts.push(`Rentenwert +${(rentenwertGrowth * 100).toFixed(1)} %/Jahr über Inflation`)
  else erweitertParts.push('Rentenwert hält Kaufkraft')
  if (baselineType === 'grv' && sp.includeGrvReduction) erweitertParts.push('bAV-Minderung')
  erweitertParts.push(
    healthStatus === 'kvdr'
      ? 'KVdR'
      : healthStatus === 'freiwillig_gkv'
        ? 'freiwillig GKV'
        : 'PKV',
  )
  const erweitertSummary = erweitertParts.join(' · ')
  const claim = baselineType === 'grv' ? statutoryPensionResult.grvClaim : undefined
  const claimHint =
    claim ? grvClaimHint(claim, retirementAge) : undefined

  return (
    <>
      <div className="subsection-heading">
        <h3>{SECTION_TITLES[baselineType]}</h3>
        <p>
          {baselineType === 'grv' && 'Basisschutz aus der gesetzlichen Rente — als Schätzung berechnet oder manuell eingegeben.'}
          {baselineType === 'versorgungswerk' && 'Berufsständische Altersversorgung (z. B. Ärzte-, Anwalts-, Architektenversorgung) — ersetzt die GRV für kammerpflichtige Berufe.'}
          {baselineType === 'beamtenpension' && 'Versorgung nach Beamtenversorgungsgesetz — prozentual vom letzten Grundgehalt (Ruhegehaltssatz). Geben Sie den Betrag aus Ihrer Versorgungsauskunft ein.'}
          {baselineType === 'none' && 'Kein gesetzliches Pflichtversicherungssystem modelliert (z. B. dauerhaft befreite Selbstständige).'}
        </p>
      </div>

      <label className="field" {...baselineTypeProps}>
        <span>Pflichtversorgungssystem</span>
        <select
          value={baselineType}
          onChange={(event) => {
            const newType = event.target.value as PensionBaselineType
            onAssumptionsChange((current) =>
              patchSp(current, {
                pensionBaselineType: newType,
                manualMonthlyGross:
                  newType === 'beamtenpension'
                    ? (current.statutoryPension.manualMonthlyGross ?? 0)
                    : current.statutoryPension.manualMonthlyGross,
              }),
            )
          }}
        >
          {(Object.keys(BASELINE_LABELS) as PensionBaselineType[]).map((key) => (
            <option key={key} value={key}>{BASELINE_LABELS[key]}</option>
          ))}
        </select>
      </label>

      {baselineType === 'none' && (
        <p className="field-hint">Keine Basisrente eingerechnet — alle Altersvorsorge über die Produkte unten.</p>
      )}

      {baselineType !== 'none' && (
        <>
          {baselineType !== 'beamtenpension' && (
            <label className="field" {...grundlageProps}>
              <span>Grundlage</span>
              <select
                value={isManual ? 'manual' : 'ep'}
                onChange={(event) =>
                  onAssumptionsChange((current) => {
                    const next = patchSp(current, {
                      manualMonthlyGross: event.target.value === 'manual' ? 0 : null,
                    })
                    return event.target.value === 'manual' ? next : leaveManualMonthlyGross(next)
                  })
                }
              >
                <option value="ep">Schätzen (Entgeltpunkte)</option>
                <option value="manual">Manuell eingegeben</option>
              </select>
            </label>
          )}

          {(isManual || baselineType === 'beamtenpension') && (
            <>
            <NumberField
              label={
                baselineType === 'beamtenpension'
                  ? 'Bruttopension (Versorgungsauskunft)'
                  : 'Progn. Bruttorente (manuell)'
              }
              feedbackTargetId="inputs.grv.manualMonthlyGross"
              value={sp.manualMonthlyGross ?? 0}
              min={0}
              max={MAX_MANUAL_MONTHLY_GROSS}
              step={10}
              suffix="EUR mtl."
              onChange={(value) =>
                onAssumptionsChange((current) =>
                  answerManualMonthlyGross(patchSp(current, {
                    // Same bound as the loader (scenarioSchema), so a saved value always reloads.
                    manualMonthlyGross: Math.min(MAX_MANUAL_MONTHLY_GROSS, Math.max(0, Number(value))),
                    // A claim-specific amount is entered for the Rentenbeginn selected now.
                    ...(current.statutoryPension.manualMonthlyGrossBasis === 'rentenbeginn'
                      ? { manualMonthlyGrossClaimAge: Math.floor(retirementAge) }
                      : {}),
                  })),
                )
              }
            />
            {baselineType === 'grv' && (
              <>
                <label className="field">
                  <span>Betrag bezieht sich auf</span>
                  <select
                    value={sp.manualMonthlyGrossBasis === 'rentenbeginn' ? 'rentenbeginn' : 'regelaltersrente'}
                    onChange={(event) =>
                      onAssumptionsChange((current) => {
                        const basis = event.target.value as ManualMonthlyGrossBasis
                        const next = patchSp(current, {
                          manualMonthlyGrossBasis: basis,
                          ...(basis === 'rentenbeginn'
                            ? { manualMonthlyGrossClaimAge: Math.floor(retirementAge) }
                            : {}),
                        })
                        if (basis === 'regelaltersrente') {
                          delete next.statutoryPension.manualMonthlyGrossClaimAge
                        }
                        return next
                      })
                    }
                  >
                    <option value="regelaltersrente">Regelaltersrente (Renteninformation)</option>
                    <option value="rentenbeginn">Gewählten Rentenbeginn (Rentenauskunft / Rentenbescheid)</option>
                  </select>
                </label>
                {statutoryPensionResult.grvClaim?.manualStatementNeedsUpdate && (
                  <p className="field-warning" data-testid="grv-statement-needs-update">
                    Der Betrag gilt für einen Rentenbeginn mit {sp.manualMonthlyGrossClaimAge}. Ob er
                    einen Abschlag enthält, ist nicht eindeutig (abschlagsfrei nach {legalConstants.grvAltersrente.wartezeitBesondersLangjaehrigYears} Jahren Wartezeit
                    möglich). Bitte den Betrag für den gewählten Rentenbeginn eintragen — bis dahin ist
                    die gesetzliche Rente nicht eingerechnet.
                  </p>
                )}
                <p className="field-hint">
                  {sp.manualMonthlyGrossBasis !== 'rentenbeginn'
                    ? 'Abschlag oder Zuschlag für den gewählten Rentenbeginn wird hier berechnet.'
                    : statutoryPensionResult.grvClaim?.manualStatementNeedsUpdate
                      ? 'Betrag für den gewählten Rentenbeginn eintragen.'
                      : sp.manualMonthlyGrossClaimAge !== undefined &&
                        sp.manualMonthlyGrossClaimAge !== Math.floor(retirementAge)
                      ? `Der Betrag gilt für einen Rentenbeginn mit ${sp.manualMonthlyGrossClaimAge}. Für ${Math.floor(retirementAge)} wird er mit dem Zugangsfaktor beider Alter umgerechnet (§77 SGB VI).`
                      : 'Der Betrag enthält Abschlag oder Zuschlag bereits und wird nicht noch einmal angepasst.'}
                </p>
              </>
            )}
            </>
          )}

          {isEp && baselineType !== 'beamtenpension' && (
            <>
              <NumberField
                label={
                  baselineType === 'versorgungswerk'
                    ? 'Entgeltpunkte-Äquivalent bisher'
                    : 'Entgeltpunkte bisher (EP)'
                }
                feedbackTargetId="inputs.grv.currentEntgeltpunkte"
                value={sp.currentEntgeltpunkte}
                min={0}
                max={200}
                step={0.1}
                suffix="EP"
                onChange={(value) =>
                  onAssumptionsChange((current) =>
                    applyPensionPoints(current, Math.max(0, Number(value))),
                  )
                }
              />
              <p className="field-hint">
                EP bei Rentenbeginn: ~{formatNumber(statutoryPensionResult.projectedEntgeltpunkte, 1)} EP
                {' '}· Bruttorente: ~{formatCurrency(statutoryPensionResult.grossMonthlyPension, 0)}/Monat
              </p>
            </>
          )}

          {claimHint && (
            <p className={claimHint.warning ? 'field-warning' : 'field-hint'} data-testid="grv-claim-hint">
              {claimHint.text}
            </p>
          )}

          <p className="field-hint">
            {baselineType === 'beamtenpension' ? 'Pension' : 'Rente'} netto
            {baselineType === 'grv' || baselineType === 'versorgungswerk'
              ? ' (nach Steuer und KV/PV)'
              : ''}
            :{' '}
            <strong>{formatCurrency(statutoryPensionResult.netMonthlyPension, 0)}/Monat</strong>
            {' '}(Steuer {formatCurrency(statutoryPensionResult.taxMonthly, 0)} +
            {' '}gesetzliche KV/PV {formatCurrency(statutoryPensionResult.kvPvMonthly, 0)}
            {statutoryPensionResult.pkvRetirementMonthlyCost > 0 && <>
              {' '}+ private KV/PV abzgl. Zuschuss §106 {formatCurrency(statutoryPensionResult.pkvRetirementMonthlyCost, 0)}
            </>})
            {statutoryPensionResult.grvReductionApplied > 0 && (
              <> · bAV-Minderung {formatCurrency(statutoryPensionResult.grvReductionApplied, 0)}/Monat abgezogen</>
            )}
          </p>

          <details className="erweitert-section">
            <summary>
              <span className="erweitert-toggle">Erweitert</span>
              <span className="erweitert-assumption">{erweitertSummary}</span>
            </summary>
            <div className="erweitert-content">
              {isEp && baselineType !== 'beamtenpension' && (
                <>
                  <NumberField
                    label="Gehaltswachstum über Durchschnittslohn p.a."
                    feedbackTargetId="inputs.grv.salaryGrowth"
                    value={(sp.annualSalaryGrowthRate ?? 0) * 100}
                    min={-10}
                    max={20}
                    step={0.5}
                    suffix="% p.a."
                    onChange={(value) =>
                      onAssumptionsChange((current) =>
                        patchSp(current, {
                          annualSalaryGrowthRate: Number(value) / 100,
                          salaryGrowthBasis: 'aboveAverageWage',
                        }),
                      )
                    }
                  />
                  <p className="field-hint">
                    Wie viel schneller (oder langsamer) dein Gehalt steigt als der Durchschnittslohn.
                    0 % = dein Gehalt hält mit den Löhnen Schritt, du erwirbst jedes Jahr so viele
                    Entgeltpunkte wie heute. Die allgemeine Lohnentwicklung steckt im Rentenwert
                    und zählt nicht ein zweites Mal.
                  </p>
                </>
              )}

              <NumberField
                label={
                  baselineType === 'beamtenpension'
                    ? 'Pensionswert-Wachstum über Inflation p.a.'
                    : 'Rentenwert-Wachstum über Inflation p.a.'
                }
                feedbackTargetId="inputs.grv.rentenwertGrowth"
                value={(sp.rentenwertGrowthRate ?? 0) * 100}
                min={RENTENWERT_GROWTH_INPUT_MIN * 100}
                max={RENTENWERT_GROWTH_INPUT_MAX * 100}
                step={0.5}
                suffix="% p.a."
                onChange={(value) =>
                  onAssumptionsChange((current) =>
                    // Clamp typed values to the field's −5…10 % range. The schema
                    // accepts a wider stored range only so migrated legacy rates
                    // keep their exact real equivalent (#495).
                    patchSp(current, {
                      rentenwertGrowthRate:
                        clampNumber(Number(value), RENTENWERT_GROWTH_INPUT_MIN * 100, RENTENWERT_GROWTH_INPUT_MAX * 100) / 100,
                    }),
                  )
                }
              />
              <p className="field-hint">
                {baselineType === 'beamtenpension'
                  ? 'Reale Steigerung der Pension über der Inflation bis Pensionsbeginn. 0 % = die Pension behält ihre heutige Kaufkraft; der Wert bleibt in heutigen Euro.'
                  : 'Reales Wachstum des Rentenwerts über der Inflation bis Rentenbeginn. 0 % = die Rente behält ihre heutige Kaufkraft, wie in der Renteninformation; der Wert bleibt in heutigen Euro. Beispiel: 2,8 % Rentenanpassung bei 2 % Inflation sind etwa 0,8 % real.'}
                {(isManual || baselineType === 'beamtenpension') && (
                  <> Wird auf den Auskunftswert angewendet.</>
                )}
              </p>

              {baselineType === 'grv' && (
                <label className="field field-inline">
                  <input
                    type="checkbox"
                    checked={sp.includeGrvReduction}
                    onChange={(event) =>
                      onAssumptionsChange((current) =>
                        patchSp(current, { includeGrvReduction: event.target.checked }),
                      )
                    }
                  />
                  <span>GRV-Minderung durch bAV-Umwandlung abziehen</span>
                </label>
              )}

              {baselineType === 'versorgungswerk' && (
                <>
                  <div className="subsection-heading" style={{ marginTop: 4 }}>
                    <h3>Beiträge (für Rürup-Schicht-1-Cap)</h3>
                  </div>
                  <p className="field-hint">
                    Versorgungswerk-Beiträge zählen wie Rentenversicherungsbeiträge zum Schicht-1-Höchstbetrag für die Basisrente (§10 Abs. 3 Nr. 2 EStG).
                    Tragen Sie Ihre tatsächlichen Monatsbeiträge ein.
                  </p>
                  <NumberField
                    label="Eigener VW-Beitrag (Arbeitnehmeranteil)"
                    feedbackTargetId="inputs.grv.versorgungswerkContribution"
                    value={sp.versorgungswerkMonthlyContribution ?? 0}
                    min={0}
                    step={10}
                    suffix="EUR mtl."
                    onChange={(value) =>
                      onAssumptionsChange((current) =>
                        patchSp(current, {
                          versorgungswerkMonthlyContribution: Math.max(0, Number(value)),
                        }),
                      )
                    }
                  />
                  <NumberField
                    label="AG-Anteil VW (falls angestellt)"
                    feedbackTargetId="inputs.grv.versorgungswerkEmployer"
                    value={sp.versorgungswerkEmployerMonthly ?? 0}
                    min={0}
                    step={10}
                    suffix="EUR mtl."
                    onChange={(value) =>
                      onAssumptionsChange((current) =>
                        patchSp(current, {
                          versorgungswerkEmployerMonthly: Math.max(0, Number(value)),
                        }),
                      )
                    }
                  />
                </>
              )}

              <label className="field" {...healthStatusProps}>
                <span>Krankenversicherung in Rente</span>
                <select
                  value={healthStatus}
                  onChange={(event) =>
                    onAssumptionsChange((current) =>
                      patchSp(current, {
                        retirementHealthStatus: event.target.value as
                          | 'kvdr'
                          | 'freiwillig_gkv'
                          | 'pkv',
                      }),
                    )
                  }
                >
                  <option value="kvdr">Pflichtversichert (KVdR) — kein KV/PV auf AVD/Riester/Rürup</option>
                  <option value="freiwillig_gkv">Freiwillig GKV — voller Beitrag auf alle Renteneinkünfte</option>
                  <option value="pkv">Privat versichert (PKV) — kein gesetzlicher KV/PV-Abzug</option>
                </select>
              </label>
              <p className="field-hint" style={{ marginTop: 0 }}>
                Gilt für AVD, Riester und Basisrente. Pflichtversicherte Rentner zahlen
                auf diese sonstigen Einkünfte keinen GKV/PV-Beitrag (kein Versorgungsbezug
                nach §229 SGB V); freiwillig Versicherte zahlen den vollen Beitrag bis zur
                Beitragsbemessungsgrenze (§240 SGB V). bAV und GRV werden separat behandelt.
              </p>
            </div>
          </details>
        </>
      )}
    </>
  );
}
