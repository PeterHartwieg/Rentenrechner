import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ProductIcon } from '../../ui/ProductIcon'
import type { ProductId } from '../../domain'
import { getProductMeta } from '../../engine/productRegistry'
import { NumberField } from '../../ui/NumberField'
import { clampNumber } from '../../ui/formatting'
import { formatCurrency, formatPercent } from '../../utils/format'
import { qaTargetAttrs } from '../qa-feedback'
import { useQaMode } from '../qa-feedback/useQaMode'
import type { VergleichJourneyControls } from './VergleichJourneyPage'
import type { PlanProfileSummary } from './planProfileSummary'
import { productTaglines } from './productTaglines'
import './VergleichPage.css'

interface Props {
  controls: VergleichJourneyControls
  productIds: readonly ProductId[]
  onToggleProduct: (id: ProductId) => void
  renderResult: (onEditSetup: () => void, profileNote: ReactNode) => ReactNode
}

function healthLabel(publicHealthInsurance: boolean): string {
  return publicHealthInsurance ? 'gesetzlich versichert' : 'privat versichert'
}

/** Every figure the comparison is diffed against the plan on (`profileDiffersFrom`). */
function profileFacts(summary: PlanProfileSummary): string[] {
  return [
    `${summary.age} Jahre`,
    `${formatCurrency(summary.grossSalaryYear)} brutto im Jahr`,
    healthLabel(summary.publicHealthInsurance),
    `Rente mit ${summary.retirementAge}`,
    `Inflation ${formatPercent(summary.inflationRate)}`,
  ]
}

/** View navigation stays local; all edits use the container's compare-state handlers. */
export function VergleichJourneyView({ controls, productIds, onToggleProduct, renderResult }: Props) {
  const [view, setView] = useState<'setup' | 'result'>(() =>
    controls.selectedProducts.length === 0 ? 'setup' : 'result',
  )
  const root = useRef<HTMLDivElement>(null)
  const [hasNavigated, setHasNavigated] = useState(false)
  const { enabled: qaEnabled } = useQaMode()
  const { profile, setProfile } = controls

  useEffect(() => {
    if (!hasNavigated) return
    root.current?.querySelector('h1')?.focus()
  }, [view, hasNavigated])

  function changeView(next: 'setup' | 'result') {
    setHasNavigated(true)
    setView(next)
  }

  // The result page names the person it computes on. Without this the
  // comparison silently kept an older salary after the plan had been refined
  // (audit F11): the figures looked personal but were not the plan's.
  const plan = controls.planProfile
  const currentFacts = profileFacts({
    age: profile.age,
    retirementAge: profile.retirementAge,
    grossSalaryYear: profile.grossSalaryYear,
    publicHealthInsurance: profile.publicHealthInsurance,
    inflationRate: controls.inflationRate,
  })
  const current = currentFacts.join(' · ')
  const profileNote = (
    <div className="vergleich-profile-strip" role="note" data-testid="vergleich-profile-strip">
      <p>
        <strong>Beispielrechnung</strong>, nicht mit deinen Verträgen. {current}.
        {controls.hasSavedPlan && !controls.profileDiffersFromPlan && ' Wie in deinem Plan.'}
      </p>
      {controls.hasSavedPlan && plan && controls.profileDiffersFromPlan && (
        <p className="vergleich-profile-strip__diff">
          {/* Only what differs, so the reader does not have to compare two lines. */}
          In deinem Plan: {profileFacts(plan).filter((fact) => !currentFacts.includes(fact)).join(' · ')}.
          {' '}<button type="button" className="vergleich-actions__button" onClick={controls.seedFromPlan}>Aus dem Plan übernehmen</button>
        </p>
      )}
    </div>
  )

  return (
    <div ref={root} className="vergleich-journey">
      {view === 'result' ? renderResult(() => changeView('setup'), profileNote) : (
        <section className="vergleich-shell vergleich-journey-setup" data-testid="vergleich-setup">
          <div className="vergleich-main vergleich-body">
            <h1 className="vergleich-headline" tabIndex={-1}>Was möchtest du vergleichen?</h1>
            <form className="vergleich-setup-form" onSubmit={(event) => {
              event.preventDefault()
              changeView('result')
            }}>
              <fieldset className="vergleich-choice-fieldset">
                <legend>Sparformen</legend>
                <div className="vergleich-choice-grid">
                  {productIds.map((id) => (
                    <label key={id} className="vergleich-choice">
                      <input type="checkbox" checked={controls.selectedProducts.includes(id)}
                        aria-label={getProductMeta(id)?.label}
                        onChange={() => onToggleProduct(id)} />
                      <ProductIcon kind={id} />
                      <span><strong>{getProductMeta(id)?.label}</strong><small>{productTaglines[id]}</small></span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="vergleich-budget">
                <NumberField label="Eigenes Geld pro Monat (€)"
                  value={controls.ownMoneyMonthly} min={0} step={1} decimals={2}
                  onCommit={(value) => controls.setOwnMoneyMonthly(Math.max(0, Number(value)))} />
                <p className="vergleich-muted">Gleich für jede Sparform.</p>
              </div>
              {controls.hasSavedPlan ? (
                <div className="vergleich-profile-seed">
                  <button type="button" className="vergleich-actions__button" onClick={controls.seedFromPlan}>
                    Aus dem Plan übernehmen
                  </button>
                  <p data-testid="vergleich-profile-current" className="vergleich-muted" data-qa-sensitive="true">
                    {current}
                  </p>
                </div>
              ) : (
                <fieldset className="vergleich-choice-fieldset">
                  <legend>Deine Angaben</legend>
                  <p className="vergleich-muted">Beispielwerte, bitte anpassen.</p>
                  <div className="vergleich-profile-grid">
                    <NumberField label="Alter" feedbackTargetId="inputs.profile.age"
                      value={profile.age} min={18} max={profile.retirementAge - 1}
                      onCommit={(value) => setProfile((current) => ({ ...current,
                        age: clampNumber(Math.floor(Number(value)), 18, current.retirementAge - 1),
                      }))} />
                    <NumberField label="Jahreseinkommen brutto (€)" feedbackTargetId="inputs.profile.grossSalary"
                      value={profile.grossSalaryYear} min={0} step={1} groupingDot
                      onCommit={(value) => setProfile((current) => ({ ...current,
                        grossSalaryYear: Math.max(0, Number(value)),
                      }))} />
                    <fieldset className="vergleich-health">
                      <legend>Krankenversicherung</legend>
                      <label {...qaTargetAttrs(qaEnabled, { id: 'inputs.profile.krankenversicherung.gkv', label: 'Gesetzlich (GKV)', precision: 'exact' })}>
                        <input type="radio" name="vergleich-health" checked={profile.publicHealthInsurance}
                          onChange={() => setProfile((current) => ({ ...current, publicHealthInsurance: true }))} /> Gesetzlich (GKV)
                      </label>
                      <label {...qaTargetAttrs(qaEnabled, { id: 'inputs.profile.krankenversicherung.pkv', label: 'Privat (PKV)', precision: 'exact' })}>
                        <input type="radio" name="vergleich-health" checked={!profile.publicHealthInsurance}
                          onChange={() => setProfile((current) => ({ ...current, publicHealthInsurance: false }))} /> Privat (PKV)
                      </label>
                    </fieldset>
                  </div>
                </fieldset>
              )}
              <button type="submit" className="vergleich-primary">Vergleich ansehen</button>
            </form>
          </div>
        </section>
      )}

    </div>
  )
}
