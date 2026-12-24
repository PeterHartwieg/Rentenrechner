import { useCallback, useEffect, type SetStateAction } from 'react'
import './AngabenPage.css'
import { publicRouteRegistry } from '../../seo/publicRouteRegistry'
import { RULES_YEAR } from '../../rules'
import { defaultAssumptions } from '../../data/defaultScenario'
import type { Route } from '../../app/useRoute'
import { ROUTES } from '../../app/useRoute'
import { shouldUseSpaNavigation } from '../../app/spaNavigation'
import { useAngabenState } from '../../app/useAngabenState'
import type { WorkspaceUiState } from '../../app/useWorkspaceUiState'
import { buildStateJson } from '../../storage'
import { downloadJsonBlob } from '../../app/downloadJsonBlob'
import { AngabenPersonSection } from './sections/AngabenPersonSection'
import { AngabenEinkommenSection } from './sections/AngabenEinkommenSection'
import { AngabenRenteneintrittSection } from './sections/AngabenRenteneintrittSection'
import { useScenarioLibrary } from '../../app/useScenarioLibrary'
import { AngabenAnnahmenSection } from './sections/AngabenAnnahmenSection'
import { focusUnreadableField } from './focusUnreadableField'
import { PENSION_PROMPT_SEARCH } from '../../app/angabenPlanHandoff'

interface Props {
  navigate?: (target: Route, search?: string) => void
  /**
   * Workspace UI state lifted from `App`. `AngabenPage` does not
   * itself consume `selectedScenarioId` — the per-product input surface that
   * does was moved to `AngabenProduktePage` in PR 2. The prop is
   * kept on both pages so `App.tsx` can pass the same lifted store to either
   * page without a branch on route variant.
   *
   * Optional so existing `<AngabenPage />` test call-sites compile unchanged.
   */
  workspaceUi?: WorkspaceUiState
}

interface Section {
  /** Stable fragment id — used for `<h2 id>` and deep links.
   *  Year-free so `/eingaben#person` keeps working when `RULES_YEAR` rolls
   *  forward. Mirrors the MethodePage pattern. */
  readonly id: string
  /** Mono kicker label, e.g. "§ 1". */
  readonly n: string
  /** Section heading shown to the user. */
  readonly title: string
}

// Sections rendered in this order. Section 4 ("Annahmen") folds in the
// pre-redesign Annahmen tab; the chrome nav drops Annahmen entirely. The
// former § 5 "Produkt-Eingaben" / "Meine Verträge" section has moved to a
// dedicated page (`/eingaben/produkte`) — see `AngabenProduktePage`.
const SECTIONS: ReadonlyArray<Section> = [
  { id: 'person', n: '§ 1', title: 'Person' },
  { id: 'einkommen', n: '§ 2', title: 'Einkommen' },
  { id: 'renteneintritt', n: '§ 3', title: 'Renteneintritt' },
  { id: 'annahmen', n: '§ 4', title: 'Annahmen' },
]

/**
 * Required return-scenario ids — module-eval-time fail-fast (mirrors
 * `RESOLVED_RENDITEN` in `MethodePage.tsx`). If any of these slugs is renamed
 * in `defaultAssumptions.returnScenarios`, this page fails to import rather
 * than silently rendering 0 %.
 *
 * Per CLAUDE.md: never index `returnScenarios[0]` for Basis — order in the
 * default array is [konservativ, basis, optimistisch], not part of the contract.
 */
const REQUIRED_SCENARIO_IDS = ['konservativ', 'basis', 'optimistisch'] as const
type ScenarioId = (typeof REQUIRED_SCENARIO_IDS)[number]

const RESOLVED_RENDITEN: Readonly<Record<ScenarioId, number>> = (() => {
  const out = {} as Record<ScenarioId, number>
  for (const id of REQUIRED_SCENARIO_IDS) {
    const scenario = defaultAssumptions.returnScenarios.find((s) => s.id === id)
    if (!scenario) {
      throw new Error(
        `AngabenPage: missing return scenario "${id}" in defaultAssumptions.returnScenarios — ` +
          `Renditeannahmen receipt cannot render without it.`,
      )
    }
    out[id] = scenario.annualReturn
  }
  return out
})()

/**
 * Compare-mode-only wrapper around `AngabenAnnahmenSection` that mounts
 * `useScenarioLibrary`. The hook is unconditionally called on every render of
 * this component — React's Rules of Hooks are satisfied because this
 * component is only ever rendered when `mode === 'compare'` (gated by the
 * parent). Combine-mode renders the plain `<AngabenAnnahmenSection mode="combine">`
 * sibling instead, so no scenario-library state is allocated in combine-mode.
 */
function CompareModeAnnahmenSection({
  profile,
  setProfile,
  assumptions,
  setAssumptions,
  syncMonthlyContribution,
  resolvedRenditen,
  num,
  id,
  title,
}: {
  profile: Parameters<typeof useScenarioLibrary>[0]
  setProfile: Parameters<typeof useScenarioLibrary>[2]
  assumptions: Parameters<typeof AngabenAnnahmenSection>[0]['assumptions']
  setAssumptions: Parameters<typeof AngabenAnnahmenSection>[0]['setAssumptions']
  syncMonthlyContribution: (targetNet: number) => void
  resolvedRenditen: Parameters<typeof AngabenAnnahmenSection>[0]['resolvedRenditen']
  num: string
  id: string
  title: string
}) {
  const scenarioLib = useScenarioLibrary(profile, assumptions, setProfile, setAssumptions)
  return (
    <AngabenAnnahmenSection
      mode="compare"
      assumptions={assumptions}
      setAssumptions={setAssumptions}
      resolvedRenditen={resolvedRenditen}
      num={num}
      id={id}
      title={title}
      onSyncMonthlyContribution={syncMonthlyContribution}
      scenarioLib={scenarioLib}
    />
  )
}

/**
 * `/eingaben` — Deine Angaben (PR 5).
 *
 * A form page: label above, value cell, contextual hint below. Not routed
 * through `ArticleLayout` and not part of `isEditorialChromeRoute`.
 *
 * One column: H1 + summary (from the registry), four § sections (Person /
 * Einkommen / Renteneintritt / Annahmen, each in `sections/AngabenXxxSection.tsx`),
 * the footer actions, and two folded notes ("Warum wir das fragen",
 * "Datenhaltung"). The primary action opens the result.
 *
 * State scope: profile / assumptions flow through `useAngabenState`
 * (issue #282 — mode-aware binding). The hook captures the active mode once
 * at mount via `detectSavedMode()` and routes reads + writes to whichever
 * store is authoritative:
 *   - compare-mode (or first-time visitor with no saved state): edits flow
 *     into `useCalculatorState` and persist via `STORAGE_KEY_V1`; the `/`
 *     compare dashboard reads the same key on next mount.
 *   - combine-mode (returning user with `mode: 'combine'` on the v2
 *     workspace): edits flow into the workspace `baseline.profile` /
 *     `baseline.assumptions` and persist via `STORAGE_KEY_V2`; the `/`
 *     combine dashboard reads the same workspace on next mount.
 * The mode-detection heuristic and the workspace-projection strategy live in
 * `src/app/useAngabenState.ts` — extend behaviour there, not here.
 *
 * Every control on this page is bound to a persisted engine input (since the
 * input-followups cleanup there are no page-local Familienstand/Bundesland
 * strings and no interactive Kirchensteuer control — § 1 now carries the
 * salary Steuerklasse select bound to `profile.taxClass`; saved `churchTax`
 * values stay valid in storage but no surface offers the control).
 * `retirementHealthStatus` lives on `assumptions.statutoryPension` and
 * persists via the active store in both modes.
 *
 * Statutory values rendered on this page (return scenarios, Sparer-
 * Pauschbetrag, Bezugsgröße, etc.) are read from `activeRules` and
 * `defaultAssumptions`. Paragraph citations (`§ 3 Nr. 63`, `§ 39b EStG`)
 * are acceptable as literals — they reference statutes by name, not values.
 *
 * JSON-LD: emitted into the document head by the SSG `renderRouteHeadHtml`
 * pipeline (`buildJsonLd` returns a WebPage block from
 * `publicRouteRegistry['/eingaben']`). We do NOT emit a second block inline.
 */
export function AngabenPage({ navigate }: Props) {
  const route = publicRouteRegistry['/eingaben']

  // Mode-aware state binding (issue #282). `useAngabenState` captures the
  // active session mode once at mount and routes reads + writes to either the
  // compare-mode singleton (STORAGE_KEY_V1) or the combine-mode workspace
  // (STORAGE_KEY_V2). Both `/eingaben` (this page) and `/eingaben/
  // produkte` mount the SAME hook so the per-page navigation
  // round-trips through localStorage and the unified-state contract holds.
  // The hook exposes the same `{ profile, setProfile, assumptions,
  // setAssumptions }` shape that `useCalculatorState` does — the four
  // section components below stay mode-agnostic. See
  // `src/app/useAngabenState.ts` for the routing logic and the heuristic
  // that pins the mode.
  const angabenState = useAngabenState()
  const { profile, setProfile, assumptions, setAssumptions, mode, resetToDefaults, workspace } =
    angabenState
  // Compare-mode-only contribution-sync setter from useAngabenState.
  // `useScenarioLibrary` is mounted inside `CompareModeAnnahmenSection`
  // below, which is only rendered when `mode === 'compare'`. This satisfies
  // React's Rules of Hooks (the hook always runs on the same render path
  // for a given component instance) while avoiding allocating scenario-
  // library state in combine-mode.
  const setSyncedMonthlyContribution = angabenState.setSyncedMonthlyContribution
  // `retirementHealthStatus` lives on `assumptions.statutoryPension`, so the
  // page reads it directly from the persisted scenario and writes it back via
  // `setAssumptions`. Fall back to 'kvdr' if the persisted scenario does not
  // carry one so the radio always has a checked option. The section component
  // takes a narrow `Dispatch<SetStateAction<RetirementHealthStatus>>` setter,
  // so we adapt the assumption-side update behind a memoised callback.
  const retirementHealthStatus =
    assumptions.statutoryPension.retirementHealthStatus ?? 'kvdr'
  const setRetirementHealthStatus = useCallback(
    (next: SetStateAction<'kvdr' | 'freiwillig_gkv' | 'pkv'>) => {
      setAssumptions((current) => {
        const prev = current.statutoryPension.retirementHealthStatus ?? 'kvdr'
        const resolved = typeof next === 'function' ? next(prev) : next
        if (resolved === prev) return current
        return {
          ...current,
          statutoryPension: {
            ...current.statutoryPension,
            retirementHealthStatus: resolved,
          },
        }
      })
    },
    [setAssumptions],
  )

  useEffect(() => {
    if (typeof window === 'undefined') return
    // Direct-fragment-load retry (mirrors MethodePage): the browser fires
    // its fragment scroll before React mounts; once the ids are in the DOM
    // we re-trigger scrollIntoView so the right section comes into view.
    if (window.location.hash.length > 1) {
      const target = document.getElementById(window.location.hash.slice(1))
      if (target) target.scrollIntoView()
    }
  }, [])

  return (
    <div className="angaben-shell">
      <div className="angaben-main">
        <nav className="angaben-breadcrumb" aria-label="Pfad">
          <a
            href="/"
            className="angaben-breadcrumb-back"
            onClick={(event) => {
              if (!navigate) return
              if (!shouldUseSpaNavigation(event)) return
              event.preventDefault()
              navigate(ROUTES.home)
            }}
          >
            Startseite
          </a>
          <span className="angaben-breadcrumb-sep" aria-hidden="true">›</span>
          <span className="angaben-breadcrumb-cluster">Angaben</span>
        </nav>

          <article className="angaben-body">
            <h1 className="angaben-headline">{route.h1}</h1>
            <p className="angaben-summary">{route.summary}</p>

            <AngabenPersonSection
              profile={profile}
              setProfile={setProfile}
              setAge={angabenState.setAge}
              ageUnknown={angabenState.ageUnknown}
              setChildBirthYears={angabenState.setChildBirthYears}
              assumedChildBirthYearIndices={angabenState.assumedChildBirthYearIndices}
              num={SECTIONS[0].n}
              id={SECTIONS[0].id}
              title={SECTIONS[0].title}
            />

            <AngabenEinkommenSection
              mode={mode}
              profile={profile}
              setProfile={setProfile}
              setSalary={angabenState.setSalary}
              assumptions={assumptions}
              num={SECTIONS[1].n}
              id={SECTIONS[1].id}
              title={SECTIONS[1].title}
            />

            <AngabenRenteneintrittSection
              profile={profile}
              setProfile={setProfile}
              assumptions={assumptions}
              setAssumptions={setAssumptions}
              retirementHealthStatus={retirementHealthStatus}
              setRetirementHealthStatus={setRetirementHealthStatus}
              num={SECTIONS[2].n}
              id={SECTIONS[2].id}
              title={SECTIONS[2].title}
            />

            {mode === 'compare' ? (
              <CompareModeAnnahmenSection
                profile={profile}
                setProfile={setProfile}
                assumptions={assumptions}
                setAssumptions={setAssumptions}
                // Approach A runtime guard: useAngabenState always provides
                // this setter in compare-mode, but the type is `| undefined` on
                // the shared API surface. Throw rather than silently coercing
                // so a future hook-shape regression fails loud. (CR-R3-1)
                syncMonthlyContribution={
                  setSyncedMonthlyContribution ??
                  (() => {
                    throw new Error(
                      'setSyncedMonthlyContribution must be defined in compare mode',
                    )
                  })
                }
                resolvedRenditen={RESOLVED_RENDITEN}
                num={SECTIONS[3].n}
                id={SECTIONS[3].id}
                title={SECTIONS[3].title}
              />
            ) : (
              <AngabenAnnahmenSection
                mode="combine"
                assumptions={assumptions}
                setAssumptions={setAssumptions}
                resolvedRenditen={RESOLVED_RENDITEN}
                num={SECTIONS[3].n}
                id={SECTIONS[3].id}
                title={SECTIONS[3].title}
              />
            )}

            {/* Footer: result first, then contracts, compare-mode reset and
                JSON export. The reset button is
                compare-mode only (combine-mode has no parallel reset surface
                because the workspace is multi-instance and per-contract).
                Buttons do not need `shouldUseSpaNavigation` — there is no
                native navigation to defer to; `navigate(...)` runs
                unconditionally for plain activations. */}
            <div className="angaben-footer">
              <button
                type="button"
                className="angaben-footer__btn angaben-footer__btn--primary"
                onClick={(event) => {
                  if (focusUnreadableField(event.currentTarget)) return
                  // Persist before navigating so `/` opens the result, not the
                  // landing page (Codex P2, PR #344). QA-06: without a plan
                  // yet, these Angaben start it.
                  angabenState.saveAndStartPlan()
                  // This page has no pension question. If the answer is still
                  // missing, the result page asks for it right away.
                  navigate?.(ROUTES.home, PENSION_PROMPT_SEARCH)
                }}
              >
                Ergebnis anzeigen
              </button>
              <button
                type="button"
                className="angaben-footer__btn angaben-footer__btn--secondary"
                onClick={(event) => {
                  if (focusUnreadableField(event.currentTarget)) return
                  angabenState.saveAndStartPlan()
                  navigate?.(ROUTES.eingabenProdukte)
                }}
              >
                Verträge bearbeiten
              </button>
              {mode === 'compare' && resetToDefaults && (
                <button
                  type="button"
                  className="angaben-footer__btn angaben-footer__btn--secondary"
                  onClick={() => {
                  resetToDefaults()
                }}
                >
                  Zurücksetzen
                </button>
              )}
              <button
                type="button"
                className="angaben-footer__btn angaben-footer__btn--export"
                onClick={() => {
                  const json = mode === 'combine' && workspace
                    ? JSON.stringify(workspace, null, 2)
                    : buildStateJson(profile, assumptions)
                  const filename = mode === 'combine' ? 'rentenwiki-workspace.json' : 'rentenwiki-export.json'
                  downloadJsonBlob(json, filename)
                }}
              >
                Als JSON exportieren ↓
              </button>
            </div>

            <details className="angaben-aside">
              <summary>Warum wir das fragen</summary>
              <ul className="angaben-aside-list">
                <li className="angaben-aside-list-item">
                  <span className="angaben-aside-list-key">§ Person</span>
                  <span className="angaben-aside-list-val">
                    Dein Alter bestimmt, wie lange du noch bis zur Rente sparst.
                    Die Steuerklasse beeinflusst deinen Nettolohn und die Förderung.
                  </span>
                </li>
                <li className="angaben-aside-list-item">
                  <span className="angaben-aside-list-key">§ Einkommen</span>
                  <span className="angaben-aside-list-val">
                    Dein Bruttogehalt hilft uns, Nettolohn und mögliche Förderung
                    deiner betrieblichen Altersvorsorge zu berechnen.
                  </span>
                </li>
                <li className="angaben-aside-list-item">
                  <span className="angaben-aside-list-key">§ Renteneintritt</span>
                  <span className="angaben-aside-list-val">
                    Dein Rentenalter bestimmt die Sparzeit. Die Krankenversicherung
                    beeinflusst, was von deinen Auszahlungen übrig bleibt.
                  </span>
                </li>
                <li className="angaben-aside-list-item">
                  <span className="angaben-aside-list-key">§ Annahmen</span>
                  <span className="angaben-aside-list-val">
                    Renditeannahmen orientieren sich an langfristigen Aktienmarktrenditen.
                    Das Basis-Szenario ist eine nominale Modellannahme vor Inflation.
                    Die heutige Kaufkraft wird separat mit der Inflationsrate berechnet.
                  </span>
                </li>
              </ul>
            </details>

            <details className="angaben-aside">
              <summary>Datenhaltung</summary>
              <p className="angaben-aside-body">
                <strong>Lokal im Browser.</strong> Alter, Steuerklasse,
                Einkommen, Renteneintrittsalter und die Renditeannahmen werden
                im localStorage gespeichert. Keine Server-Übertragung, kein
                Account, keine Cookies, keine Identifier. Du kannst den
                Browser-Speicher jederzeit über die Einstellungen deines
                Browsers leeren — damit ist auch der gespeicherte
                RentenWiki-Stand entfernt.
              </p>
              <p className="angaben-aside-body">
                Methodische Details und die zugehörigen Paragrafen findest du auf{' '}
                <a
                  href="/methode/"
                  className="angaben-aside-list-val"
                  style={{ textDecoration: 'underline', color: 'var(--rw-accent)' }}
                  onClick={(event) => {
                    if (!navigate) return
                    if (!shouldUseSpaNavigation(event)) return
                    event.preventDefault()
                    navigate(ROUTES.methode)
                  }}
                >
                  Methode &amp; Quellen
                </a>
                .
              </p>
            </details>
          </article>
      </div>

      <p className="angaben-stand">
        Stand: {route.dateModified} · Werte für Deutschland {RULES_YEAR}
      </p>

    </div>
  )
}
