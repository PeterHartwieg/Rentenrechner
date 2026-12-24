import { useEffect, useRef, type ReactNode } from 'react'
import type { PlanSummary, PlanSourceRow } from '../../app/planSummary'
import type { ReadinessReason } from '../../app/resultReadiness'
import type { PartialPlanSummary } from '../../app/partialPlanSummary'
import type { PlanTotals } from '../../app/planChange'
import type { ContractChange } from '../../app/portfolioState'
import { formatCurrency, formatNumber, formatPercent } from '../../utils/format'
import { MoneyBasisSelector } from '../../ui/MoneyBasisSelector'
import { PLAN_MONEY_BASIS_NOTE, planMoneyBasisLabel, type MoneyBasis } from '../../ui/moneyBasis'
import { formatInputStatusForExport } from '../results/provenanceHelpers'
import { ownReturnAnnotation } from '../../app/contractReturns'
import { PlanDurationText } from './PlanDurationSummary'
import { statutoryNotPayableAssumption, statutoryNotPayableExplanation, statutoryNotPayableHeadline, statutoryNotPayableRowText } from './statutoryStartCopy'
import { ONBOARDING_LAUNCHER_PROPS } from '../inventory/onboardingLauncher'
import './PlanOverview.css'

/**
 * An unsigned offer in the workspace (`status: 'offered'`). Offers never count
 * towards the household total, so they are listed apart from the source rows.
 */
export interface PlanOfferRow {
  instanceId: string
  label: string
  productLabel: string
  /** Quoted monthly contribution; `null` when unset. */
  contributionMonthly: number | null
  contributionLabel: string
}

/** The last change, with its undo and, for a contract, what it did to the result. */
export interface PlanNotification {
  /** Identity of the change, so its notice takes focus once and not on every visit. */
  id?: string
  message: string
  onUndo?: () => void
  contract?: Pick<ContractChange, 'kind' | 'instanceId'> & {
    /** `null` when there was no complete total to compare with. */
    totalsBefore: PlanTotals | null
  }
}

/**
 * A `?topic=<slug>` arrival on an existing plan. Returning users keep their
 * data, so the intent is shown as a banner with the two useful next steps.
 */
export interface PlanTopicIntent {
  /** Product the topic page was about, e.g. "Private Rentenversicherung". */
  productLabel?: string
  /** Add a contract or offer of that product. Absent when the topic has no product. */
  onAddProduct?: () => void
  /** Open the generic example comparison for the topic's products. */
  onCompareExample: () => void
  onDismiss: () => void
}

export interface PlanOverviewAssumptions {
  age: number
  /** The age was declined ("Weiß ich nicht"); `age` is only a model fallback (QA-02). */
  ageUnknown?: boolean
  grossSalaryYear: number
  /** The salary was declined ("Weiß ich nicht"); `grossSalaryYear` is only a model fallback. */
  grossSalaryUnknown?: boolean
  retirementAge: number
  /** The Rentenbeginn was not given; `retirementAge` is the stated default (QA-02). */
  retirementAgeAssumed?: boolean
  pensionMethodLabel: string
  /**
   * Work-gap years the rough career estimate used (QA-13). Only set for the
   * `career` method; an unknown or untouched gap is stored as 0.
   */
  careerPauseYears?: number
  inflationRate: number
  /** Expected annual return of the scenario the total is computed on. */
  returnRate?: number
  returnScenarioLabel?: string
  /**
   * Counted contracts whose own `expectedReturn` replaces `returnRate`
   * (`countContractsWithOwnReturn`). Absent or 0 adds no annotation.
   */
  ownReturnContractCount?: number
  /** Shared drawdown horizon for depots and Kapitalverzehr contracts. */
  retirementEndAge?: number
  /** Salary growth until retirement (EP-based statutory pension). */
  salaryGrowthRate?: number
  /**
   * Real growth of the Rentenwert above inflation until retirement. The
   * statutory pension is valued at today's Rentenwert grown by this, so it is
   * stated in today's euros.
   */
  pensionValueGrowthRate?: number
  /** Gross statutory pension at retirement in today's euros, before tax and KV/PV. */
  statutoryGrossMonthly?: number
}

export interface PlanOverviewProps {
  summary: PlanSummary | null
  /**
   * QA-10: the plan without the contracts that block the total. Rendered only
   * while the total is blocked, and always labelled as a partial result.
   */
  partial?: PartialPlanSummary
  retirementAge: number
  hasStarted: boolean
  hasContracts: boolean
  savedAlternativeCount: number
  moneyBasis: MoneyBasis
  onMoneyBasisChange: (basis: MoneyBasis) => void
  assumptions: PlanOverviewAssumptions
  notification?: PlanNotification
  /** Unsigned offers, listed apart from the counted sources. */
  offers?: readonly PlanOfferRow[]
  onEditOffer?: (offer: PlanOfferRow) => void
  /** Opens the flow that evaluates the offer against the plan; hidden when absent. */
  onReviewOffer?: (offer: PlanOfferRow) => void
  topicIntent?: PlanTopicIntent
  onStart: () => void
  onAddContract: () => void
  onTryAlternative: () => void
  onOpenSavedAlternatives: () => void
  onEditProfile: () => void
  onEditTarget: () => void
  onEditSource: (row: PlanSourceRow) => void
  /** Offered on contract rows only; the statutory pension cannot be removed. */
  onRemoveSource?: (row: PlanSourceRow) => void
  onNavigateReason: (reason: ReadinessReason) => void
  onOpenDuration: () => void
  onOpenKapital: () => void
  onOpenMethode: () => void
  onOpenEingaben: () => void
  /** Replaces the Wunschrente panel while the visitor edits it. */
  targetEditor?: ReactNode
  /** Scenario and assumption controls, at the end of "Angaben & Annahmen prüfen". */
  assumptionControls?: ReactNode
  analysisOpen?: boolean
  onAnalysisToggle?: (open: boolean) => void
  children?: ReactNode
}

/** Survives remounts, so coming back to the result does not grab focus again. */
let announcedNotificationId: string | undefined

/** "1.667 € → 2.198 € (+531 €)", computed on the rounded figures so it adds up. */
function totalChangeText(before: number, after: number): string {
  const difference = Math.round(after) - Math.round(before)
  if (difference === 0) return `Deine Rente bleibt bei ${formatCurrency(after)} im Monat.`
  return `Deine Rente: ${formatCurrency(before)} → ${formatCurrency(after)} (${difference > 0 ? '+' : '−'}${formatCurrency(Math.abs(difference))})`
}

export function PlanOverview(props: PlanOverviewProps) {
  const { summary, retirementAge, hasStarted, hasContracts, moneyBasis, assumptions, notification } = props
  const offers = props.offers ?? []
  const detailsRef = useRef<HTMLDetailsElement>(null)
  const noticeRef = useRef<HTMLDivElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const noticeId = notification?.contract && notification.id
  // The button that caused the change is gone, on this page or the one before.
  // Take focus, and with it the scroll position, to what happened.
  useEffect(() => {
    if (!noticeId || announcedNotificationId === noticeId) return
    announcedNotificationId = noticeId
    if (document.activeElement === null || document.activeElement === document.body) noticeRef.current?.focus()
  }, [noticeId])
  // Any non-zero rate (deflation included) separates the two bases.
  const hasInflation = assumptions.inflationRate !== 0
  const canSwitchBasis = hasInflation && (summary?.deflator ?? 1) !== 1
  const statutoryRow = summary?.rows.find((row) => row.key === 'statutory')
  const statutoryNotPayable = statutoryRow?.notPayableAtRetirement
  const openAssumptions = () => {
    const details = detailsRef.current
    if (!details) return
    details.open = true
    details.scrollIntoView?.({ block: 'start' })
    details.querySelector('summary')?.focus()
  }
  const canShow = !!summary?.readiness.canShowHouseholdTotal
    && summary.readiness.status !== 'error' && summary.readiness.status !== 'incomplete'
  const total = summary && (moneyBasis === 'real' ? summary.netMonthlyTotalReal : summary.netMonthlyTotalNominal)
  const limited = summary?.rows.filter((row) => row.duration.kind !== 'lifelong' && !row.notPayableAtRetirement) ?? []
  const gap = canShow ? summary?.gap : undefined
  const targetMonthly = gap
    ? moneyBasis === 'real' ? gap.targetMonthly
      : summary && summary.deflator > 0 ? gap.targetMonthly / summary.deflator : null
    : null
  const targetGap = gap && (moneyBasis === 'real' ? gap.gapReal : gap.gapNominal)
  // Share of the Wunschrente this plan covers, for the bar only; the text
  // carries the figures.
  const coverage = targetMonthly && total ? Math.min(100, Math.max(0, (total / targetMonthly) * 100)) : 0
  const blocking = summary?.readiness.blocking ?? []
  const isError = summary?.readiness.status === 'error'
  const ownReturnNote = ownReturnAnnotation(assumptions.ownReturnContractCount ?? 0)
  const partial = !canShow && summary?.readiness.status !== 'error' ? props.partial : undefined
  const partialTotal = partial && (moneyBasis === 'real' ? partial.summary.netMonthlyTotalReal : partial.summary.netMonthlyTotalNominal)
  const totalBefore = notification?.contract?.totalsBefore
    && (moneyBasis === 'real' ? notification.contract.totalsBefore.netMonthlyTotalReal : notification.contract.totalsBefore.netMonthlyTotalNominal)
  const changeText = !notification?.contract || !summary ? null
    : !canShow ? 'Deine Gesamtrente ist noch offen. Hier steht, was fehlt.'
      : typeof totalBefore === 'number' && typeof total === 'number' ? totalChangeText(totalBefore, total)
        : 'Deine Rente ist jetzt vollständig berechnet.'
  const changeBadge = (instanceId: string | undefined) =>
    notification?.contract && notification.contract.instanceId === instanceId
      && <span className="plan-overview__badge">{notification.contract.kind === 'added' ? 'Neu' : 'Geändert'}</span>
  const partialNames = partial?.excluded.map((entry) => `„${entry.label}“`).join(', ')
  return (
    <section className="plan-overview">
      {notification && <div className="plan-overview__notice plan-overview__change" role="status" ref={noticeRef} tabIndex={-1}>
        <p><strong>{notification.message}</strong></p>
        {changeText && <p data-testid="plan-change-effect">{changeText}</p>}
        {notification.onUndo && <button type="button" className="plan-overview__link" onClick={() => {
          notification.onUndo?.()
          headingRef.current?.focus()
        }}>Rückgängig</button>}
      </div>}
      {hasStarted && props.topicIntent && <div className="plan-overview__notice plan-overview__topic" role="status" data-testid="plan-topic-intent">
        <p><strong>Das ist dein gespeichertes Ergebnis.</strong>{' '}
          {props.topicIntent.productLabel
            ? `Füge ${props.topicIntent.productLabel} hinzu oder vergleiche ein Beispiel.`
            : 'Füge deine Vorsorge hinzu oder vergleiche ein Beispiel.'}
        </p>
        <div className="plan-overview__actions">
          {props.topicIntent.onAddProduct && props.topicIntent.productLabel && <button type="button" className="plan-overview__secondary" onClick={props.topicIntent.onAddProduct}>{props.topicIntent.productLabel} hinzufügen</button>}
          <button type="button" className="plan-overview__secondary" onClick={props.topicIntent.onCompareExample}>Beispiel vergleichen</button>
          <button type="button" className="plan-overview__link" onClick={props.topicIntent.onDismiss}>Ausblenden</button>
        </div>
      </div>}
      {!hasStarted ? <>
        <h1>Noch kein Ergebnis</h1>
        <p>Alter, Einkommen und Berufsstart reichen für eine erste Zahl.</p>
        <button type="button" className="plan-overview__primary" {...ONBOARDING_LAUNCHER_PROPS} onClick={props.onStart}>Rente berechnen</button>
      </> : <>
        <h1 ref={headingRef} tabIndex={-1}>Dein Ergebnis</h1>
        <div className="plan-overview__hero">
          <div className="plan-overview__figure">
            {canShow ? <>
              <p className="plan-overview__kicker">Deine Rente ab {retirementAge}</p>
              {total !== null && Number.isFinite(total) && <p className="plan-overview__number">{formatCurrency(total)}</p>}
              <p><strong>netto pro Monat</strong> · <span>{planMoneyBasisLabel(hasInflation, moneyBasis)}</span></p>
              <p className="plan-overview__muted">Geschätzt aus deinen Angaben, nach Steuern und Krankenversicherung.</p>
            </> : <>
              <p className="plan-overview__open">{isError ? 'Berechnung nicht möglich' : 'Noch offen'}</p>
              {blocking.length > 1 ? <>
                <p>Für dein Ergebnis fehlen noch Angaben:</p>
                <ul className="plan-overview__reasons">
                  {blocking.map((reason, index) => <li key={`${reason.code}-${reason.instanceId ?? index}`}>
                    <button type="button" className="plan-overview__link" onClick={() => props.onNavigateReason(reason)}>{reason.label}</button>
                  </li>)}
                </ul>
              </> : <p>{blocking[0]?.label ?? 'Für dein Ergebnis fehlen noch Angaben.'}</p>}
              {blocking.length > 0 && <button type="button" className="plan-overview__primary" onClick={() => props.onNavigateReason(blocking[0])}>
                {isError ? 'Angaben prüfen' : 'Angabe ergänzen'}
              </button>}
            </>}
          </div>
          {props.targetEditor ?? (canShow && <aside className="plan-overview__target" aria-label="Rentenlücke">
            {gap ? <>
              {targetGap !== undefined && targetGap > 0 ? <>
                <p className="plan-overview__kicker">Rentenlücke</p>
                <p className="plan-overview__gap">{formatCurrency(targetGap)}</p>
                <p>fehlen rechnerisch pro Monat</p>
              </> : <p><strong>Dein Wunsch ist in dieser Schätzung erreicht.</strong></p>}
              <div className="plan-overview__bar" aria-hidden="true"><span style={{ width: `${coverage}%` }} /></div>
              <p className="plan-overview__muted">Wunschrente: {targetMonthly !== null ? formatCurrency(targetMonthly) : '—'}</p>
              <button type="button" className="plan-overview__link" onClick={props.onEditTarget}>Wunschrente ändern</button>
            </> : <>
              <p><strong>Reicht das?</strong></p>
              <p className="plan-overview__muted">Sag uns, wie viel du im Monat brauchst.</p>
              <button type="button" className="plan-overview__secondary" onClick={props.onEditTarget}>Rentenlücke berechnen</button>
            </>}
          </aside>)}
          {canShow && canSwitchBasis && <div className="plan-overview__basis"><MoneyBasisSelector value={moneyBasis} onChange={props.onMoneyBasisChange} /></div>}
        </div>
        {canShow && <p className="plan-overview__assumption-line" data-testid="plan-assumption-line">
          <span>Annahmen:</span>
          {assumptions.retirementAgeAssumed && <span>Rentenbeginn mit {assumptions.retirementAge}</span>}
          {/* Return and drawdown only matter once a contract is in the plan. */}
          {hasContracts && assumptions.returnRate !== undefined && <span>Rendite {formatPercent(assumptions.returnRate, 1)} p. a.{assumptions.returnScenarioLabel ? ` (${assumptions.returnScenarioLabel})` : ''}{ownReturnNote}</span>}
          <span>Inflation {formatPercent(assumptions.inflationRate, 1)}</span>
          {hasContracts && assumptions.retirementEndAge !== undefined && <span>Entnahme bis {assumptions.retirementEndAge}</span>}
          {/* A growth rate someone set changes the result; the zero default is listed in the disclosure. */}
          {!!assumptions.salaryGrowthRate && <span>Einkommen {formatPercent(assumptions.salaryGrowthRate, 1)} p. a. über Durchschnittslohn</span>}
          {!!assumptions.pensionValueGrowthRate && <span>Rentenwert {formatPercent(assumptions.pensionValueGrowthRate, 1)} p. a. über Inflation</span>}
          <button type="button" className="plan-overview__link" onClick={openAssumptions}>Alle Annahmen</button>
        </p>}
        {partial && partialTotal !== undefined && Number.isFinite(partialTotal) && <div className="plan-overview__notice" role="note" data-testid="plan-partial">
          <p><strong>Teilergebnis ohne {partialNames}: {formatCurrency(partialTotal)}</strong> netto pro Monat ab {retirementAge} · {planMoneyBasisLabel(hasInflation, moneyBasis)}</p>
          <p>Das ist schon berechenbar. Für {partialNames} fehlen noch Angaben, deshalb ist {partial.excluded.length === 1 ? 'dieser Vertrag' : 'sind diese Verträge'} nicht enthalten.
            {' '}Steuern und Krankenversicherung sind hier ohne {partial.excluded.length === 1 ? 'ihn' : 'sie'} gerechnet. Die Gesamtrente bleibt offen, bis du die Angaben ergänzt.</p>
        </div>}
        {statutoryNotPayable && <div className="plan-overview__notice" role="note" data-testid="plan-statutory-start">
          <p><strong>{statutoryNotPayableHeadline(statutoryNotPayable, retirementAge)}</strong></p>
          {statutoryNotPayableExplanation(statutoryNotPayable, retirementAge).map((line) => <p key={line}>{line}</p>)}
          <button type="button" className="plan-overview__link" onClick={props.onEditProfile}>Rentenbeginn ändern</button>
        </div>}
        {limited.length > 0 && <div className="plan-overview__notice">
          <p>{limited.length === 1 ? <>{limited[0].label}: <PlanDurationText duration={limited[0].duration} />.</> : <>{limited.length} Auszahlungen enden zeitlich.</>} Danach fällt dieser Teil weg.</p>
          <button type="button" className="plan-overview__link" onClick={props.onOpenDuration}>Dauer ansehen →</button>
        </div>}
        {partial && <p className="plan-overview__muted">Die Einzelbeträge unten sind das Teilergebnis ohne {partialNames}.</p>}
        {summary && summary.pkvRetirementMonthlyCost > 0 && <p className="plan-overview__notice">
          Private Kranken- und Pflegeversicherung, abzgl. Zuschuss § 106 SGB VI:
          {' '}{canShow ? `−${formatCurrency(moneyBasis === 'real' ? summary.pkvRetirementMonthlyCost : summary.pkvRetirementMonthlyCost / summary.deflator)} / Monat` : '—'}
          {' '}Bereits im Gesamtbetrag abgezogen. Heutige Beiträge in heutigen Euro fortgeschrieben, ohne Steigerung über die Inflation.
        </p>}
        <h2 className="plan-overview__subhead">So setzt es sich zusammen</h2>
        <ul className="plan-overview__sources" aria-label="Deine Rentenquellen">
          {summary?.rows.map((row) => {
            // QA-10: while the total is blocked, rows the partial view could
            // calculate show its amount; the blocked contracts stay open.
            const partialRow = partial?.summary.rows.find((candidate) => candidate.key === row.key)
            const shownRow = canShow ? row : partialRow
            const amount = shownRow ? (moneyBasis === 'real' ? shownRow.netMonthlyReal : shownRow.netMonthlyNominal) : Number.NaN
            return <li key={row.key} data-changed={notification?.contract && notification.contract.instanceId === row.instanceId ? '' : undefined}>
              <button type="button" className="plan-overview__source" aria-label={`${row.label} bearbeiten`} onClick={() => props.onEditSource(row)}>
                <span>
                  <strong>{row.label}</strong>{changeBadge(row.instanceId)}
                  <small>
                    {row.notPayableAtRetirement ? statutoryNotPayableRowText(row.notPayableAtRetirement) : <PlanDurationText duration={row.duration} />}
                    {row.contributionStatus === 'unknown'
                      ? <> · <span>{row.contributionLabel}: unbekannt</span></>
                      : row.contributionMonthly != null && <> · <span>{row.contributionLabel}: {formatCurrency(row.contributionMonthly)} / Monat</span></>}
                    {' · '}<span>{row.provenanceLabel ?? (row.status === 'assumed' ? 'Angenommen' : formatInputStatusForExport(row.status))}</span>
                  </small>
                </span>
                <span className="plan-overview__source-end">
                  <span className="plan-overview__amount">{shownRow && row.status !== 'unknown' && !row.notPayableAtRetirement && Number.isFinite(amount) ? formatCurrency(amount)
                    : partial && !partialRow ? 'Noch offen' : '—'}</span>
                  <span className="plan-overview__edit" aria-hidden="true">Bearbeiten</span>
                </span>
              </button>
              {row.instanceId && props.onRemoveSource && <button type="button" className="plan-overview__link plan-overview__remove"
                aria-label={`${row.label} entfernen`} onClick={() => props.onRemoveSource?.(row)}>Entfernen</button>}
            </li>
          })}
        </ul>
        {!hasContracts && offers.length === 0 && <p className="plan-overview__muted">Hast du ein Depot, eine Betriebsrente oder einen anderen Vertrag? Füge ihn hinzu, dann zählt er mit.</p>}
        {offers.length > 0 && <section className="plan-overview__offers" aria-labelledby="plan-overview-offers-title" data-testid="plan-offers">
          <h2 id="plan-overview-offers-title">Angebote, noch nicht abgeschlossen</h2>
          <p className="plan-overview__muted">Zählen nicht zu deinem Ergebnis.</p>
          <ul className="plan-overview__sources">
            {offers.map((offer) => <li key={offer.instanceId}>
              <div className="plan-overview__offer">
                <span>
                  <strong>{offer.label}</strong>{changeBadge(offer.instanceId)}
                  <small>{offer.productLabel} · Angebot</small>
                  {offer.contributionMonthly !== null && <small>{offer.contributionLabel} lt. Angebot: {formatCurrency(offer.contributionMonthly)} / Monat</small>}
                </span>
                <span className="plan-overview__actions">
                  {props.onReviewOffer && <button type="button" className="plan-overview__secondary" aria-label={`Angebot prüfen: ${offer.label}`} onClick={() => props.onReviewOffer?.(offer)}>Angebot prüfen</button>}
                  <button type="button" className="plan-overview__link" aria-label={`Angebot bearbeiten: ${offer.label}`} onClick={() => props.onEditOffer?.(offer)}>Bearbeiten</button>
                </span>
              </div>
            </li>)}
          </ul>
        </section>}
        <div className="plan-overview__actions">
          <button type="button" className={canShow ? 'plan-overview__primary' : 'plan-overview__secondary'} onClick={props.onAddContract}>Vorsorge hinzufügen</button>
          <button type="button" className="plan-overview__secondary" onClick={props.onEditProfile}>Angaben ändern</button>
          {hasContracts && <button type="button" className="plan-overview__link" onClick={props.onTryAlternative}>Änderung ausprobieren</button>}
          {props.savedAlternativeCount > 0 && <button type="button" className="plan-overview__link" onClick={props.onOpenSavedAlternatives}>Gespeicherte Alternativen ({props.savedAlternativeCount})</button>}
        </div>
        <div className="plan-overview__disclosures">
        <details className="plan-overview__details" ref={detailsRef}>
          <summary>Angaben &amp; Annahmen prüfen</summary>
          {!!summary?.readiness.assumptions.length && <ul className="plan-overview__assumptions" aria-label="Verwendete Annahmen">
            {summary.readiness.assumptions.map((reason, index) => <li key={`${reason.code}-${reason.instanceId ?? index}`}>
              <button type="button" className="plan-overview__link" onClick={() => props.onNavigateReason(reason)}>{reason.label}</button>
            </li>)}
          </ul>}
          <p>{assumptions.ageUnknown ? 'Alter: unbekannt' : `${assumptions.age} Jahre`} · {assumptions.grossSalaryUnknown ? 'Jahreseinkommen vor Steuern: unbekannt' : `${formatCurrency(assumptions.grossSalaryYear)} Jahreseinkommen vor Steuern`} · Rente ab {assumptions.retirementAge}{assumptions.retirementAgeAssumed ? ' (angenommen, nicht von dir angegeben)' : ''}.</p>
          <p>Rentenangabe: {assumptions.pensionMethodLabel}</p>
          {statutoryNotPayable && <p data-testid="plan-statutory-start-assumption">
            {statutoryNotPayableAssumption(statutoryNotPayable, retirementAge)}
          </p>}
          {assumptions.careerPauseYears !== undefined && <p data-testid="plan-career-pauses">
            Jahre ohne Arbeit: {formatNumber(assumptions.careerPauseYears, 1)}
            {assumptions.careerPauseYears === 0 ? ' · Ohne Angaben rechnen wir mit 0 Jahren Pause.' : ''}
          </p>}
          <p>Inflation: {formatPercent(assumptions.inflationRate)} pro Jahr</p>
          {assumptions.returnRate !== undefined && <p>Rendite: {formatPercent(assumptions.returnRate)} pro Jahr{assumptions.returnScenarioLabel ? ` (Szenario „${assumptions.returnScenarioLabel}“)` : ''}{ownReturnNote}</p>}
          <p>Einkommen bis zur Rente: {formatPercent(assumptions.salaryGrowthRate ?? 0)} pro Jahr über dem Durchschnittslohn · Rentenwert: {formatPercent(assumptions.pensionValueGrowthRate ?? 0)} pro Jahr über der Inflation{(assumptions.salaryGrowthRate ?? 0) === 0 && (assumptions.pensionValueGrowthRate ?? 0) === 0 ? ' (beides ohne Wachstum angesetzt)' : ''}</p>
          {assumptions.retirementEndAge !== undefined && <p>Entnahme aus Depots und Kapitalverzehr geplant bis Alter {assumptions.retirementEndAge}.</p>}
          <p data-testid="plan-money-basis-note">{PLAN_MONEY_BASIS_NOTE}</p>
          {canShow && statutoryRow && assumptions.statutoryGrossMonthly !== undefined && assumptions.statutoryGrossMonthly > 0 && summary && <p className="plan-overview__muted" data-testid="plan-statutory-bridge">
            {statutoryRow.label} ab {retirementAge}: {formatCurrency(assumptions.statutoryGrossMonthly)} brutto
            {' → '}{formatCurrency(statutoryRow.netMonthlyReal)} netto nach Steuern und Kranken-/Pflegeversicherung, in heutigen Euro
            {hasInflation && <>{' → '}etwa {formatCurrency(statutoryRow.netMonthlyNominal)} in Euro des Rentenbeginns (nominal)</>}.
            {' '}Wie die Renteninformation rechnen wir mit dem heutigen Rentenwert, also in heutiger Kaufkraft.
          </p>}
          <div className="plan-overview__actions">
            <button type="button" className="plan-overview__link" onClick={props.onOpenMethode}>Weitere Annahmen &amp; Rechenweg</button>
            <button type="button" className="plan-overview__link" onClick={props.onOpenDuration}>Auszahlungen im Alter</button>
            <button type="button" className="plan-overview__link" onClick={props.onOpenEingaben}>Alle Eingaben</button>
            <button type="button" className="plan-overview__link" onClick={props.onOpenKapital}>Kapital im Verlauf ansehen →</button>
          </div>
          {props.assumptionControls}
        </details>
        {props.children != null && <details className="plan-overview__details" open={props.analysisOpen}
          onToggle={(event) => props.onAnalysisToggle?.(event.currentTarget.open)}><summary>Weitere Auswertungen</summary>{props.children}</details>}
        </div>
      </>}
    </section>
  )
}
