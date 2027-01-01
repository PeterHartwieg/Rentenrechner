import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import type { Scenario } from '../../domain/workspace'
import { ModalSlot } from '../../ui/chrome/ModalSlot'
import { useFeedbackTarget } from '../qa-feedback'
import { useOnboardingDraft } from './useOnboardingDraft'
import { OnboardingExtras, OnboardingProfileStep } from './OnboardingProfileStep'
import { OnboardingPensionStep } from './OnboardingPensionStep'
import { onboardingErrorEntries } from './onboardingFieldLabels'
import { ONBOARDING_LAUNCHER_SELECTOR } from './onboardingLauncher'
import './InventoryWizard.css'

export type WizardSection = 'profile' | 'pension'

export interface InventoryWizardProps {
  scenario: Scenario
  /** Section that receives focus on open. Both are always on screen. */
  section?: WizardSection
  /**
   * `onboarding`: values nobody entered open blank and must be answered.
   * `edit`: stored values are shown and stay valid as they are.
   */
  mode: 'onboarding' | 'edit'
  onComplete: (scenario: Scenario) => void
  onDismiss: () => void
}

const FIELD_SELECTOR = 'input:not([disabled]), select:not([disabled]), textarea:not([disabled])'

/**
 * The one form between a visitor and their result. Everything needed for a
 * first number is on this screen; only a successful commit hands a scenario to
 * the host.
 */
export function InventoryWizard({ scenario, section = 'profile', mode, onComplete, onDismiss }: InventoryWizardProps) {
  const draft = useOnboardingDraft({ scenario, requireEntered: mode === 'onboarding' })
  const { errors, commit, patchPension, resetDeferredPension } = draft
  const [attempt, setAttempt] = useState(0)
  const summaryRef = useRef<HTMLDivElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const profileRef = useRef<HTMLElement>(null)
  const pensionRef = useRef<HTMLElement>(null)
  // ModalSlot's FocusTrap must not re-mount its effect when a caller rerenders.
  const dismissRef = useRef(onDismiss)
  useEffect(() => { dismissRef.current = onDismiss }, [onDismiss])
  const dismiss = useCallback(() => dismissRef.current(), [])
  const primaryLabel = mode === 'edit' ? 'Angaben übernehmen' : 'Ergebnis anzeigen'
  const shownErrors = attempt > 0 ? onboardingErrorEntries(errors) : []
  const showErrors = mode === 'edit' || attempt > 0
  const { targetProps: dialogTargetProps } = useFeedbackTarget({ id: 'inventory.wizard.dialog', label: 'Deine Angaben', precision: 'section' })
  const { targetProps: profileTargetProps } = useFeedbackTarget({ id: 'inventory.wizard.step0', label: 'Über dich', precision: 'section' })
  const { targetProps: pensionTargetProps } = useFeedbackTarget({ id: 'inventory.wizard.step1', label: 'Deine Rente', precision: 'section' })
  const { targetProps: primaryTargetProps } = useFeedbackTarget({ id: 'inventory.wizard.primaryCta', label: primaryLabel })

  const initializedScenario = useRef<string | null>(null)
  // Layout effect: the start method must be set before the form can be clicked.
  // A passive effect could run after a quick answer and overwrite it.
  useLayoutEffect(() => {
    if (initializedScenario.current === scenario.id) return
    initializedScenario.current = scenario.id
    if (mode !== 'onboarding') return
    const pension = scenario.assumptions.statutoryPension
    const system = pension.pensionBaselineType ?? 'grv'
    // Opened to answer a pension that was left open: start on a method that
    // asks for a number instead of on "Später ergänzen".
    if (pension.pensionEntryMethod?.kind === 'skipped') {
      resetDeferredPension()
      if (section === 'pension' && system !== 'none') patchPension('method', system === 'grv' ? 'career' : 'projected-gross')
      return
    }
    // Entgeltpunkte carried over from the Angaben pages (QA-06) keep their
    // points method; only an unanswered pension starts on the rough estimate.
    const pointsGiven = scenario.assumptions.inputStatus?.['statutoryPension.currentEntgeltpunkte'] === 'entered'
    if (!pension.pensionEntryMethod && !pointsGiven && system === 'grv' && pension.manualMonthlyGross == null) {
      patchPension('method', 'career')
    }
  }, [mode, section, scenario.id, scenario.assumptions.statutoryPension, scenario.assumptions.inputStatus, patchPension, resetDeferredPension])

  useEffect(() => {
    // QA-05: put focus on the section's first field, while ModalSlot keeps the
    // original opener for restore.
    const target = section === 'pension' ? pensionRef.current : profileRef.current
    target?.querySelector<HTMLElement>(FIELD_SELECTOR)?.focus()
    if (section === 'pension') target?.scrollIntoView?.({ block: 'start' })
  }, [section])
  useEffect(() => {
    if (attempt > 0) summaryRef.current?.focus()
  }, [attempt])

  function focusField(field: string) {
    const form = formRef.current
    const focus = () => {
      const control = form?.querySelector<HTMLElement>(`[data-onboarding-field="${field}"] :is(input, select)`)
      control?.focus()
      return control != null
    }
    if (focus()) return
    // The field sits in a closed disclosure, which renders its content on open.
    const fold = form?.querySelector<HTMLDetailsElement>(`details[data-onboarding-fields~="${field}"]`)
    if (!fold) return
    fold.addEventListener('toggle', () => window.setTimeout(focus), { once: true })
    fold.open = true
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const result = commit()
    if (result === null) { setAttempt((value) => value + 1); return }
    // A contract-free plan still needs the explicit edit stamp used by hasStartedPlan.
    onComplete({ ...result, lastEditedAt: Date.now() })
  }

  return (
    <ModalSlot open onClose={dismiss} panelClassName="inventory-modal onboarding-modal"
      title={mode === 'edit' ? 'Deine Angaben' : 'Rente berechnen'}
      closeLabel="Angaben schließen"
      // The landing launch button unmounts when the plan view takes over.
      returnFocusFallback={ONBOARDING_LAUNCHER_SELECTOR}>
      <div className="inventory-step-content" {...dialogTargetProps}>
        <form ref={formRef} noValidate onSubmit={submit}>
          <div className="inventory-body onboarding-sections">
            {shownErrors.length > 0 && <div ref={summaryRef} tabIndex={-1} role="alert" className="inventory-validation-errors">
              <p>Hier fehlt noch etwas:</p>
              <ul>{shownErrors.map(({ field, text }) => <li key={field}>
                <button type="button" className="onboarding-text-button" onClick={() => focusField(field)}>{text}</button>
              </li>)}</ul>
            </div>}
            <section ref={profileRef} aria-label="Über dich" {...profileTargetProps}>
              <OnboardingProfileStep draft={draft} mode={mode} errors={errors.profile} showErrors={showErrors} />
            </section>
            <section ref={pensionRef} className="onboarding-section--pension" aria-label="Deine Rente" {...pensionTargetProps}>
              <OnboardingPensionStep draft={draft} mode={mode} errors={errors.pension} showErrors={showErrors} />
            </section>
            <OnboardingExtras draft={draft} mode={mode} errors={errors.profile} showErrors={showErrors} />
          </div>
          <footer className="inventory-footer">
            <div className="inventory-footer-actions">
              {mode === 'edit' && <button type="button" className="inventory-btn-ghost" onClick={dismiss}>Zurück zum Ergebnis</button>}
              <button type="submit" className="inventory-btn-primary" {...primaryTargetProps}>{primaryLabel}</button>
            </div>
            <p className="inventory-footer-note">Keine Steuer-, Rechts- oder Anlageberatung.</p>
          </footer>
        </form>
      </div>
    </ModalSlot>
  )
}
