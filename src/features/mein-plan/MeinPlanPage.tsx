import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { GermanRules } from '../../domain'
import type { Workspace } from '../../domain/workspace'
import type { CombinedResult } from '../../engine/portfolioCombine'
import type { PlanSourceRow, PlanSummary } from '../../app/planSummary'
import type { ReadinessReason } from '../../app/resultReadiness'
import type { PartialPlanSummary } from '../../app/partialPlanSummary'
import type { MultiInstanceProductId } from '../../app/portfolioState'
import type { QuickStartAnswers } from '../../app/quickStart'
import { selectIncomeByAge } from '../../app/incomeByAge'
import { totalsWithoutContracts } from '../../app/planChange'
import { selectNetIncomeToday, selectPlanTarget } from '../../app/planTarget'
import { countContractsWithOwnReturn, ownReturnAnnotation } from '../../app/contractReturns'
import type { Route } from '../../app/useRoute'
import { resolveInputStatus } from '../results/provenanceHelpers'
import { QuickStartForm } from '../inventory/QuickStartForm'
import { formatCurrency, formatPercent } from '../../utils/format'
import { planMoneyBasisLabel, type MoneyBasis } from '../../ui/moneyBasis'
import { CapitalChart } from './CapitalChart'
import { PlanAdvanced } from './PlanAdvanced'
import { PlanResults } from './PlanResults'
import { ProfilePanel, type EditDrafts } from './ProfilePanel'
import { contractCardId } from './contractCardId'
import { VorsorgePanel, type PlanNotification } from './VorsorgePanel'
import { statutoryNotPayableExplanation, statutoryNotPayableHeadline } from './statutoryStartCopy'
import './MeinPlanPage.css'

/**
 * A `?topic=<slug>` arrival on an existing plan. Returning users keep their
 * data, so the intent is shown as a banner with the useful next steps.
 */
export interface PlanTopicIntent {
  /** Product the topic page was about, e.g. "Private Rentenversicherung". */
  productLabel?: string
  /** Add a contract of that product. Absent when the topic has no product. */
  onAddProduct?: () => void
  /** Open the generic example comparison for the topic's products. */
  onCompareExample: () => void
  onDismiss: () => void
}

export interface MeinPlanPageProps {
  workspace: Workspace
  /** One household total with its source rows and readiness, for `scenarioId`. */
  summary: PlanSummary
  /** QA-10: the plan without the contracts that block the total. */
  partialSummary?: PartialPlanSummary
  bundle: Parameters<typeof selectIncomeByAge>[0]['bundle']
  scenarioId: string
  rules: GermanRules
  navigate: (target: Route, search?: string, hash?: string) => void
  moneyBasis: MoneyBasis
  onMoneyBasisChange: (basis: MoneyBasis) => void
  /** No answers and no contracts yet: the page asks for age and income. */
  planNotStarted: boolean
  quickStartInitial?: Partial<QuickStartAnswers>
  onQuickStart: (answers: QuickStartAnswers) => void
  notification?: PlanNotification
  topicIntent?: PlanTopicIntent
  /** Product to highlight among the add buttons. */
  suggestedProduct?: MultiInstanceProductId
  onEditDrafts: EditDrafts
  onSetTarget: (value: number | undefined) => void
  onAddContract: (productId: MultiInstanceProductId) => void
  onChangeContract: (productId: MultiInstanceProductId, instanceId: string, fieldId: string, value: number) => void
  onRemoveContract: (productId: MultiInstanceProductId, instanceId: string) => void
  /** The complete form, for the person or the pension. */
  onEditProfile: () => void
  onEditPension: () => void
  /** Scenario, inflation and rule values, inside "Erweitert". */
  assumptionControls: ReactNode
  /** Entry to the contribution advice, inside "Erweitert". */
  recommendation: ReactNode
  onReviewOffer: (instanceId: string) => void
  /** Tables and exports, inside "Erweitert". */
  details: ReactNode
}

const SENSITIVITY_HASH = '#mein-plan-sensitivitaet'
const VORSORGE_HASH = '#vorsorge'
const FIELD_SELECTOR = 'input[data-number-input]'

/** Reasons only the complete form can answer. */
const PROFILE_REASONS: readonly ReadinessReason['code'][] = ['salary-unknown', 'age-unknown', 'pkv-premium-unknown']
const PENSION_REASONS: readonly ReadinessReason['code'][] = ['pension-entry-skipped', 'statutory-pension-unknown']
/** Reasons the contract's own card answers. */
const CONTRACT_REASONS: readonly ReadinessReason['code'][] =
  ['instance-capital-unknown', 'instance-contribution-unknown', 'instance-tax-basis-unknown']

/** Computed on the rounded figures, so it matches the two totals next to it. */
function shownDifference(before: number, after: number): number {
  return Math.round(after) - Math.round(before)
}

/** "1.667 € → 2.198 € (+531 €)" */
function totalChangeText(before: number, after: number): string {
  const difference = shownDifference(before, after)
  if (difference === 0) return `Deine Rente bleibt bei ${formatCurrency(after)} im Monat.`
  return `Deine Rente: ${formatCurrency(before)} → ${formatCurrency(after)} (${difference > 0 ? '+' : '−'}${formatCurrency(Math.abs(difference))})`
}

/**
 * The result page: the answer and its charts on the left, everything that
 * changes them on the right, all of it live. What few visitors need sits in one
 * "Erweitert" section at the end.
 */
export function MeinPlanPage(props: MeinPlanPageProps) {
  const { workspace, summary, planNotStarted, moneyBasis, navigate, rules, scenarioId } = props
  const { baseline } = workspace
  const { profile, assumptions } = baseline
  const { readiness, deflator } = summary
  const real = moneyBasis === 'real'
  const canShow = readiness.canShowHouseholdTotal && readiness.status !== 'error' && readiness.status !== 'incomplete'
  const [advancedOpen, setAdvancedOpen] = useState(() =>
    typeof window !== 'undefined' && window.location.hash === SENSITIVITY_HASH)
  const kpiRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function openFragment() {
      if (window.location.hash === SENSITIVITY_HASH) setAdvancedOpen(true)
      if (window.location.hash === VORSORGE_HASH) document.getElementById('vorsorge')?.scrollIntoView?.({ block: 'start' })
    }
    openFragment()
    window.addEventListener('hashchange', openFragment)
    window.addEventListener('rentenwiki:navigated', openFragment)
    return () => {
      window.removeEventListener('hashchange', openFragment)
      window.removeEventListener('rentenwiki:navigated', openFragment)
    }
  }, [])

  const income = useMemo(() => canShow && !planNotStarted
    ? selectIncomeByAge({ workspace, bundle: props.bundle, scenarioId, summary, retirementAge: profile.retirementAge, rules })
    : null, [canShow, planNotStarted, workspace, props.bundle, scenarioId, summary, profile.retirementAge, rules])
  const withoutContracts = useMemo(() => canShow && !planNotStarted
    ? totalsWithoutContracts(workspace, scenarioId, rules)
    : null, [canShow, planNotStarted, workspace, scenarioId, rules])
  const netTodayReal = useMemo(() => selectNetIncomeToday(baseline, rules), [baseline, rules])
  const target = selectPlanTarget(baseline, netTodayReal)

  if (planNotStarted) return <div className="plan-page plan-page--start">
    <h1>Was bleibt dir im Ruhestand?</h1>
    <p className="plan-lead">Zwei Angaben, dann siehst du dein Ergebnis.</p>
    <QuickStartForm initial={props.quickStartInitial} onSubmit={props.onQuickStart} />
  </div>

  // Today's euros into the chosen basis. Wishes and today's income are stated
  // in today's money, so the nominal view re-inflates them once.
  const inBasis = (amount: number) => real ? amount : amount / deflator
  const hasInflation = assumptions.inflationRate !== 0
  const total = real ? summary.netMonthlyTotalReal : summary.netMonthlyTotalNominal
  const contractRows = summary.rows.filter((row) => row.instanceId !== undefined)
  // Shares of the total, after the private-insurance cost was shared out, so the
  // figures in the cards, the bar and the chart are the same ones.
  const startAmounts = income && (real ? income.phases[0].real : income.phases[0].nominal)
  const amountOf = (row: PlanSourceRow) => startAmounts?.[row.key] ?? null
  const contractsMonthly = contractRows.length > 0 && withoutContracts
    ? shownDifference(real ? withoutContracts.netMonthlyTotalReal : withoutContracts.netMonthlyTotalNominal, total) : 0
  const partial = !canShow && readiness.status !== 'error' ? props.partialSummary : undefined
  const partialTotal = partial && (real ? partial.summary.netMonthlyTotalReal : partial.summary.netMonthlyTotalNominal)
  const notPayable = summary.rows.find((row) => row.key === 'statutory')?.notPayableAtRetirement
  const totalsBefore = props.notification?.contract?.totalsBefore
  const changeText = !props.notification?.contract ? null
    : !canShow ? 'Deine Gesamtrente ist noch offen.'
      : totalsBefore ? totalChangeText(real ? totalsBefore.netMonthlyTotalReal : totalsBefore.netMonthlyTotalNominal, total)
        : 'Deine Rente ist jetzt vollständig berechnet.'

  function answerReason(reason: ReadinessReason) {
    if (PENSION_REASONS.includes(reason.code)) return props.onEditPension()
    if (PROFILE_REASONS.includes(reason.code)) return props.onEditProfile()
    if (CONTRACT_REASONS.includes(reason.code) && reason.instanceId) {
      const card = document.getElementById(contractCardId(reason.instanceId))
      const fields = Array.from(card?.querySelectorAll<HTMLInputElement>(FIELD_SELECTOR) ?? [])
      const field = fields.find((input) => input.value === '') ?? fields[0]
      if (field) {
        field.focus()
        field.scrollIntoView?.({ block: 'center' })
        return
      }
    }
    navigate(reason.target.route,
      reason.target.route.kind === 'kapital' ? `?scenario=${encodeURIComponent(scenarioId)}` : undefined,
      reason.target.anchor ? `#${reason.target.anchor}` : undefined)
  }

  const scenario = assumptions.returnScenarios.find(({ id }) => id === scenarioId)
  const retirementAgeAssumed = resolveInputStatus(assumptions.inputStatus, undefined, 'profile.retirementAge') === 'assumed'
  const facts = [
    retirementAgeAssumed && `Rente ab ${profile.retirementAge}`,
    contractRows.length > 0 && scenario
      && `Rendite ${formatPercent(scenario.annualReturn, 1)} vor Kosten${ownReturnAnnotation(countContractsWithOwnReturn(assumptions))}`,
    `Inflation ${formatPercent(assumptions.inflationRate, 1)}`,
    // Zero is the default; a growth rate someone set changes the result.
    !!assumptions.statutoryPension.annualSalaryGrowthRate
      && `Einkommen ${formatPercent(assumptions.statutoryPension.annualSalaryGrowthRate, 1)} pro Jahr über Durchschnittslohn`,
    !!assumptions.statutoryPension.rentenwertGrowthRate
      && `Rentenwert ${formatPercent(assumptions.statutoryPension.rentenwertGrowthRate, 1)} pro Jahr über Inflation`,
    'nach Steuern und Krankenversicherung',
  ].filter(Boolean).join(' · ')

  return <div className="plan-page">
    <header className="plan-page__head">
      <h1>Dein Ergebnis</h1>
    </header>
    {props.topicIntent && <TopicBanner intent={props.topicIntent} />}
    <div className="plan-grid">
      <div className="plan-grid__results">
        {income ? <PlanResults
          retirementAge={profile.retirementAge} income={income} total={total} moneyBasis={moneyBasis}
          contractsMonthly={contractsMonthly}
          contractCount={contractRows.length}
          target={target} targetMonthly={target && inBasis(target.monthly)}
          netToday={netTodayReal === null ? null : inBasis(netTodayReal)}
          basisLabel={planMoneyBasisLabel(hasInflation, moneyBasis)} kpiRef={kpiRef} />
          : <OpenResult readiness={readiness} onAnswer={answerReason} />}
        {partial && partialTotal !== undefined && Number.isFinite(partialTotal) && <div className="plan-notice" role="note" data-testid="plan-partial">
          <p><strong>Ohne {partial.excluded.map((entry) => `„${entry.label}“`).join(', ')}: {formatCurrency(partialTotal)}</strong> netto im Monat ab {profile.retirementAge}.</p>
        </div>}
        {notPayable && <div className="plan-notice" role="note" data-testid="plan-statutory-start">
          <p><strong>{statutoryNotPayableHeadline(notPayable, profile.retirementAge)}</strong></p>
          {statutoryNotPayableExplanation(notPayable, profile.retirementAge).map((line) => <p key={line}>{line}</p>)}
        </div>}
        {summary.pkvRetirementMonthlyCost > 0 && canShow && <p className="plan-notice">
          Private Kranken- und Pflegeversicherung: −{formatCurrency(inBasis(summary.pkvRetirementMonthlyCost))} im Monat, schon abgezogen.
        </p>}
      </div>
      <div className="plan-grid__controls">
        <VorsorgePanel workspace={workspace} rows={contractRows} amountOf={amountOf} navigate={navigate}
          monthlyCost={summary.monthlyNetSavingCost ?? null}
          notification={props.notification} changeText={changeText} suggestedProduct={props.suggestedProduct}
          onAdd={props.onAddContract} onChange={props.onChangeContract} onRemove={props.onRemoveContract} />
        <ProfilePanel key={baseline.id} scenario={baseline} target={target} onSetTarget={props.onSetTarget}
          onEdit={props.onEditDrafts} onOpenMore={props.onEditProfile} />
      </div>
      <div className="plan-grid__more">
        {income && contractRows.length > 0 && <CapitalChart workspace={workspace} perInstance={props.bundle.perInstance}
          scenarioId={scenarioId} moneyBasis={moneyBasis} />}
        <p className="plan-facts" data-testid="plan-assumption-line">
          <span>Gerechnet mit: {facts}.</span>{' '}
          <button type="button" className="plan-link" onClick={() => {
            setAdvancedOpen(true)
            window.requestAnimationFrame(() => document.getElementById('erweitert')?.scrollIntoView?.({ block: 'start' }))
          }}>Annahmen ändern</button>
        </p>
      </div>
    </div>
    <PlanAdvanced open={advancedOpen} onToggle={setAdvancedOpen} workspace={workspace} summary={summary} canShow={canShow}
      income={income} combined={props.bundle.combinedByScenarioId[scenarioId] as CombinedResult | undefined}
      statutoryGrossMonthly={props.bundle.statutoryPension.grossMonthlyPension}
      rules={rules} scenarioId={scenarioId} moneyBasis={moneyBasis} onMoneyBasisChange={props.onMoneyBasisChange}
      navigate={navigate} assumptionControls={props.assumptionControls} recommendation={props.recommendation}
      onReviewOffer={props.onReviewOffer} onAnswer={answerReason} details={props.details} />
    {income && <StickyTotal watch={kpiRef} total={total} gap={target && inBasis(target.monthly) - total} />}
  </div>
}

function OpenResult({ readiness, onAnswer }: { readiness: PlanSummary['readiness']; onAnswer: (reason: ReadinessReason) => void }) {
  const isError = readiness.status === 'error'
  const [first] = readiness.blocking
  return (
    <section className="plan-card plan-open" data-testid="plan-open">
      <h2>{isError ? 'Berechnung nicht möglich' : 'Noch offen'}</h2>
      {readiness.blocking.length > 1 ? <>
        <p>Für dein Ergebnis fehlen noch Angaben:</p>
        <ul>
          {readiness.blocking.map((reason, index) => <li key={`${reason.code}-${reason.instanceId ?? index}`}>
            <button type="button" className="plan-link" onClick={() => onAnswer(reason)}>{reason.label}</button>
          </li>)}
        </ul>
      </> : <p>{first?.label ?? 'Für dein Ergebnis fehlen noch Angaben.'}</p>}
      {first && <button type="button" className="plan-button plan-button--primary" onClick={() => onAnswer(first)}>
        {isError ? 'Angaben prüfen' : 'Angabe ergänzen'}
      </button>}
    </section>
  )
}

function TopicBanner({ intent }: { intent: PlanTopicIntent }) {
  return (
    <div className="plan-notice plan-topic" role="status" data-testid="plan-topic-intent">
      <p><strong>Das ist dein gespeichertes Ergebnis.</strong></p>
      <div className="plan-actions">
        {intent.onAddProduct && intent.productLabel && <button type="button" className="plan-button" onClick={intent.onAddProduct}>{intent.productLabel} hinzufügen</button>}
        <button type="button" className="plan-button" onClick={intent.onCompareExample}>Beispiel vergleichen</button>
        <button type="button" className="plan-link" onClick={intent.onDismiss}>Ausblenden</button>
      </div>
    </div>
  )
}

/**
 * The controls reach further down than the figures they change. While the
 * figures are out of view, this bar repeats the two that matter.
 */
function StickyTotal({ watch, total, gap }: {
  watch: React.RefObject<HTMLDivElement | null>
  total: number
  gap: number | null
}) {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const element = watch.current
    if (!element || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) =>
      setVisible(!entry.isIntersecting && entry.boundingClientRect.top < 0))
    observer.observe(element)
    return () => observer.disconnect()
  }, [watch])
  return (
    // A repetition of figures already on the page, so it stays out of the
    // accessibility tree.
    <div className="plan-sticky" data-visible={visible ? '' : undefined} aria-hidden="true">
      <span>Rente <strong>{formatCurrency(total)}</strong></span>
      {gap !== null && <span>{gap > 0.5 ? 'Lücke' : 'Über Wunsch'} <strong>{formatCurrency(Math.abs(gap))}</strong></span>}
    </div>
  )
}
