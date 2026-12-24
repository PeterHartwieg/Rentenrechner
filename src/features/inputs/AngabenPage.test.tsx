// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToString } from 'react-dom/server'
import { cleanup, fireEvent, render, renderHook, act } from '@testing-library/react'
import { createElement, type ReactElement } from 'react'
import { AppShell } from '../../ui/chrome/AppShell'
import { pathToRoute, ROUTES, detectSavedMode } from '../../app/useRoute'
import { AngabenPage } from './AngabenPage'
import { publicRouteRegistry } from '../../seo/publicRouteRegistry'
import { RULES_YEAR } from '../../rules'
import { activeRules } from '../../rules'
import { defaultAssumptions, defaultProfile } from '../../data/defaultScenario'
import { buildStateJson, defaultWorkspace, STORAGE_KEY_V1, STORAGE_KEY_V2 } from '../../storage'
import { addInstanceToWorkspace } from '../../features/inventory/inventoryHelpers'
import type { Workspace } from '../../domain/workspace'
import type { ScenarioAssumptions } from '../../domain'
import { useAngabenState } from '../../app/useAngabenState'
import { useCalculatorState } from '../../app/useCalculatorState'
import { buildShareUrl } from '../../utils/urlShare'
import {
  resolveNettoBelastungTarget,
  syncMonthlyContributions,
} from '../../utils/syncContributions'
import { formatCurrency } from '../../utils/format'
import { eachViewport, mockViewport } from '../../test/viewport'
import { simulateRetirementComparison } from '../../engine/simulate'

// PR 2 of the Direction D /eingaben redesign split this page in two. § 5
// (Produkt-Eingaben / Meine Verträge) moved to `/eingaben/produkte`
// (`AngabenProduktePage`). Tests that depended on § 5 fields being on the
// same page either moved to `AngabenProduktePage.test.tsx` or were
// re-cast against § 4 (still on this page). The architectural invariant
// (Codex R2 P1 — one `useAngabenState` per page, lifted via storage
// round-trip) holds because both pages mount the SAME hook.

beforeEach(() => {
  // Compare-mode useCalculatorState lazy-initialises from URL + localStorage
  // on mount; tests that don't seed state must see a clean slate so the page
  // boots with `defaultProfile` / `defaultAssumptions`. Clearing both keys
  // prevents pollution from any v2 workspace a previous test wrote.
  localStorage.clear()
  // `?` query params are read once by `readUrlState`; reset the URL so the
  // page mounts in the absent-URL-state branch.
  window.history.pushState(null, '', '/eingaben')
})

afterEach(() => {
  cleanup()
  mockViewport('desktop')
})

function inShell(node: ReactElement, path: string = '/eingaben') {
  return createElement(AppShell, {
    route: pathToRoute(path),
    navigate: () => {},
    children: node,
  })
}

describe('AngabenPage — /eingaben route content', () => {
  it('renders the registry H1 verbatim', () => {
    const { getByRole } = render(<AngabenPage />)
    expect(getByRole('heading', { level: 1 }).textContent).toBe(
      publicRouteRegistry['/eingaben'].h1,
    )
  })

  it('renders the registry summary as the page lead paragraph', () => {
    const { container } = render(<AngabenPage />)
    const lead = container.querySelector('.angaben-summary')
    expect(lead).not.toBeNull()
    expect(lead!.textContent).toBe(publicRouteRegistry['/eingaben'].summary)
  })

  it('renders every § section as an h2 with a stable slug id', () => {
    const { container } = render(<AngabenPage />)
    const h2 = Array.from(container.querySelectorAll('h2'))
    // The body emits four § sections; their ids drive `/eingaben#…` deep links.
    expect(h2.length).toBeGreaterThanOrEqual(4)
    // Ids are year-free so `/eingaben#renteneintritt` keeps working when
    // RULES_YEAR rolls forward.
    const expectedIds = ['person', 'einkommen', 'renteneintritt', 'annahmen']
    const renderedIds = h2.map((h) => h.id)
    for (const id of expectedIds) {
      expect(renderedIds).toContain(id)
    }
  })

  it('renders mono § kicker labels for each section', () => {
    const { container } = render(<AngabenPage />)
    const kickers = Array.from(container.querySelectorAll('.angaben-section-num')).map(
      (n) => n.textContent ?? '',
    )
    // The mock + handoff convention is "§ 1", "§ 2", …; assert each present.
    expect(kickers).toContain('§ 1')
    expect(kickers).toContain('§ 2')
    expect(kickers).toContain('§ 3')
    expect(kickers).toContain('§ 4')
  })

  it('emits no inline JSON-LD (head pipeline owns the /eingaben WebPage block)', () => {
    // The /eingaben WebPage JSON-LD is emitted into <head> by
    // `renderRouteHeadHtml('/eingaben')` via the SSG prerender path. Emitting
    // a second copy inline would duplicate the schema and trip the
    // "single JSON-LD per route" invariant.
    const html = renderToString(<AngabenPage />)
    expect(html).not.toMatch(/application\/ld\+json/)
  })

  it('contains no fictional bylines or unsanctioned licence claims', () => {
    const { container } = render(<AngabenPage />)
    const text = container.textContent ?? ''
    // Single-maintainer posture inherited from PR 2/3/4 retros.
    expect(text).not.toMatch(/Fachprüfung/i)
    expect(text).not.toMatch(/CC\s?BY-SA/i)
    expect(text).not.toMatch(/318\s?Contributor/i)
    expect(text).not.toMatch(/RentenWiki e\.\s?V\./i)
    // MIT is for someone else's project; we ship under PolyForm.
    expect(text).not.toMatch(/\bMIT-Lizenz\b/i)
    // Public chrome must not regress to "Rentenrechner" (P0 brand guardrail).
    expect(text).not.toContain('Rentenrechner')
  })

  it('renders all four section titles', () => {
    const { container } = render(<AngabenPage />)
    const titles = Array.from(container.querySelectorAll('.angaben-section-title')).map(
      (h) => h.textContent ?? '',
    )
    expect(titles).toContain('Person')
    expect(titles).toContain('Einkommen')
    expect(titles).toContain('Renteneintritt')
    expect(titles).toContain('Annahmen')
  })

  it('renders the breadcrumb back-link via SPA navigation', () => {
    const navigate = vi.fn()
    const { container } = render(<AngabenPage navigate={navigate} />)
    const back = container.querySelector('.angaben-breadcrumb-back') as HTMLAnchorElement | null
    expect(back).not.toBeNull()
    fireEvent.click(back!)
    expect(navigate).toHaveBeenCalledWith(ROUTES.home)
  })

  it('preserves modified-click default on the breadcrumb back-link', () => {
    // Modifier-click (Cmd/Ctrl/middle/Shift) must NOT preventDefault, so users
    // can open the breadcrumb target in a new tab. `shouldUseSpaNavigation`
    // guards every SPA-intercept anchor — verify the guard fires here too.
    const navigate = vi.fn()
    const { container } = render(<AngabenPage navigate={navigate} />)
    const back = container.querySelector('.angaben-breadcrumb-back') as HTMLAnchorElement | null
    expect(back).not.toBeNull()
    fireEvent.click(back!, { metaKey: true })
    expect(navigate).not.toHaveBeenCalled()
  })

  it('renders TOC items with aria-current on the active section', () => {
    const { container } = render(<AngabenPage />)
    const tocLinks = Array.from(container.querySelectorAll('.angaben-toc-link'))
    // Before IntersectionObserver fires (jsdom doesn't implement it), the
    // first TOC item carries `aria-current="location"` as the fallback.
    const active = tocLinks.filter((a) => a.getAttribute('aria-current') === 'location')
    expect(active.length).toBe(1)
  })

  it('routes the Methode link in the right rail through the SPA navigator', () => {
    const navigate = vi.fn()
    const { container } = render(<AngabenPage navigate={navigate} />)
    const methodeLinks = Array.from(container.querySelectorAll('a')).filter((a) =>
      (a.getAttribute('href') ?? '') === '/methode/',
    )
    expect(methodeLinks.length).toBeGreaterThan(0)
    fireEvent.click(methodeLinks[0])
    expect(navigate).toHaveBeenCalledWith(ROUTES.methode)
  })

  it('preserves modified-click default on the Methode aside link', () => {
    const navigate = vi.fn()
    const { container } = render(<AngabenPage navigate={navigate} />)
    const methodeLink = container.querySelector('a[href="/methode/"]') as HTMLAnchorElement | null
    expect(methodeLink).not.toBeNull()
    fireEvent.click(methodeLink!, { ctrlKey: true })
    expect(navigate).not.toHaveBeenCalled()
  })

  it('renders the registered Stand line', () => {
    const { container } = render(<AngabenPage />)
    const stand = container.querySelector('.angaben-stand')
    expect(stand).not.toBeNull()
    expect(stand!.textContent).toContain(
      `Stand: ${publicRouteRegistry['/eingaben'].dateModified}`,
    )
    expect(stand!.textContent).toContain(`Werte für Deutschland ${RULES_YEAR}`)
  })

  it('renders the "Warum wir das fragen" card with one entry per § section', () => {
    const { container } = render(<AngabenPage />)
    const items = container.querySelectorAll('.angaben-aside-list-item')
    // One bullet per § section (Person / Einkommen / Renteneintritt / Annahmen).
    expect(items.length).toBe(4)
    const text = Array.from(items).map((i) => i.textContent ?? '').join(' ')
    expect(text).toContain('bis zur Rente sparst')
    // The aside explains the effect in everyday language.
    expect(text).toContain('Steuerklasse')
    expect(text).toContain('Nettolohn')
    expect(text).not.toContain('§ 32a Abs. 5')
    // #408: the right rail no longer names MSCI World — no dataset behind
    // the rates is recorded (docs/validation.md), so the orientation copy
    // stays generic.
    expect(text).toContain('langfristigen Aktienmarktrenditen')
    expect(text).not.toMatch(/MSCI/)
    expect(text).toContain('nominale Modellannahme vor Inflation')
    expect(text).not.toContain('realer Median')
  })

  it('renders the not-advice disclaimer when wrapped in AppShell (compliance)', () => {
    const { container } = render(inShell(<AngabenPage />))
    expect(container.textContent).toContain('Modellrechnung')
    expect(container.textContent).toMatch(/keine Anlage-, Steuer- oder Rechtsberatung/i)
  })

  it('marks Angaben as the active chrome nav tab when wrapped in AppShell', () => {
    const { container } = render(inShell(<AngabenPage />))
    // The chrome's desktop nav renders the "Angaben" tab with the active class
    // when the route is `/eingaben` (per chromeRoutes.routeToNavId).
    const active = container.querySelector('.rw-app-header__nav-item--active')
    expect(active?.textContent).toBe('Angaben')
  })

  it('renders the page without throwing at every viewport', () => {
    eachViewport(() => {
      expect(() => renderToString(inShell(<AngabenPage />))).not.toThrow()
    })
  })

  // -------------------------------------------------------------------------
  // PR 2 — DStepIndicator + footer button row.
  // -------------------------------------------------------------------------

  it('renders <DStepIndicator current={1} /> with step I active (PR 2)', () => {
    const { container } = render(<AngabenPage />)
    const indicator = container.querySelector('[data-testid="d-step-indicator"]')
    expect(indicator).not.toBeNull()
    expect(indicator!.getAttribute('data-step')).toBe('1')
    // Step I label must render verbatim from the brief.
    const text = indicator!.textContent ?? ''
    expect(text).toContain('Über dich')
    expect(text).toContain('Deine Verträge')
  })

  it('navigates to /eingaben/produkte when "Speichern und weiter zu Verträgen" is clicked', () => {
    const navigate = vi.fn()
    const { getByRole } = render(<AngabenPage navigate={navigate} />)
    const btn = getByRole('button', {
      name: 'Speichern und weiter zu Verträgen',
    })
    fireEvent.click(btn)
    expect(navigate).toHaveBeenCalledWith(ROUTES.eingabenProdukte)
  })

  it('persists compare-mode state on "Speichern und weiter zu Verträgen" before navigating (Codex P2)', () => {
    // First-time visitor: nothing persisted yet → detectSavedMode would be null.
    localStorage.clear()
    const navigate = vi.fn()
    const { getByRole } = render(<AngabenPage navigate={navigate} />)
    expect(localStorage.getItem(STORAGE_KEY_V1)).toBeNull()

    fireEvent.click(
      getByRole('button', { name: 'Speichern und weiter zu Verträgen' }),
    )

    // "Speichern" wrote the v1 snapshot, so detectSavedMode now resolves.
    expect(localStorage.getItem(STORAGE_KEY_V1)).not.toBeNull()
    // QA-06: with no plan yet, "Speichern" also starts the plan from these
    // Angaben, so `/` opens it (combine) instead of the empty start screen.
    expect(detectSavedMode()).toBe('combine')
    expect(navigate).toHaveBeenCalledWith(ROUTES.eingabenProdukte)
  })

  it('"Standardwerte wiederherstellen" resets profile + assumptions to defaults in compare-mode', () => {
    // Seed a non-default age so we can detect the reset.
    const seededProfile = { ...defaultProfile, age: 47 }
    localStorage.setItem(
      STORAGE_KEY_V1,
      buildStateJson(seededProfile, defaultAssumptions),
    )
    const { container, getByRole } = render(<AngabenPage />)
    // Sanity: the page hydrated from the seeded value.
    const ageInput = Array.from(container.querySelectorAll('label.field'))
      .filter((l) => (l.querySelector('span')?.textContent ?? '').startsWith('Alter'))
      .map((l) => l.querySelector('input[type="number"], input[data-number-input]'))[0] as HTMLInputElement
    expect(ageInput.value).toBe('47')

    fireEvent.click(getByRole('button', { name: 'Standardwerte wiederherstellen' }))

    // Reset writes defaults back to STORAGE_KEY_V1.
    const raw = localStorage.getItem(STORAGE_KEY_V1)
    expect(raw).not.toBeNull()
    const parsed = JSON.parse(raw!) as { profile: { age: number } }
    expect(parsed.profile.age).toBe(defaultProfile.age)
  })

  it('"Standardwerte wiederherstellen" resets the Steuerklasse select to default (input-followups plan 1)', () => {
    // Steuerklasse is a persisted `profile.taxClass` field. Change it to a
    // non-default value, click reset, assert the select returns to the
    // default (class 1) AND the persisted envelope carries the default too —
    // resetToDefaults() writes defaults back to STORAGE_KEY_V1.
    const { container, getByRole } = render(<AngabenPage />)

    const taxClassSelect = container.querySelector<HTMLSelectElement>('select')
    expect(taxClassSelect).not.toBeNull()
    fireEvent.change(taxClassSelect!, { target: { value: '3' } })
    expect(taxClassSelect!.value).toBe('3')

    fireEvent.click(getByRole('button', { name: 'Standardwerte wiederherstellen' }))

    expect(taxClassSelect!.value).toBe('1')
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY_V1)!) as {
      profile: { taxClass: number }
    }
    expect(parsed.profile.taxClass).toBe(defaultProfile.taxClass)
  })

  it('hides "Standardwerte wiederherstellen" in combine-mode', () => {
    // Reset is a compare-mode-only convenience — combine-mode workspaces
    // don't expose a parallel "reset whole portfolio" surface.
    const seed: Workspace = (() => {
      const ws = JSON.parse(JSON.stringify(defaultWorkspace)) as Workspace
      return { ...ws, mode: 'combine' }
    })()
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(seed))
    const { queryByRole } = render(<AngabenPage />)
    const btn = queryByRole('button', { name: 'Standardwerte wiederherstellen' })
    expect(btn).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// NumberField tap-target — phone breakpoint must put every NumberField wrapper
// over the 44 px tap-target threshold (WCAG 2.2 SC 2.5.8). The pure-CSS bump
// is applied in `src/ui/forms.css` under `@media (max-width: 639px)`.
//
// jsdom doesn't apply stylesheets at full fidelity (no real layout engine),
// so we read the CSS source directly and assert the rule exists. This guards
// against accidental regression of the CSS itself.
// ---------------------------------------------------------------------------
describe('AngabenPage — phone tap target rule', () => {
  it('compiles a phone-specific padding bump for .field .input-shell input', async () => {
    const { readFile } = await import('node:fs/promises')
    const { join } = await import('node:path')
    // process.cwd() is the repo root under vitest. The test guards the
    // canonical forms.css path that ships the WCAG 2.2 tap-target rule.
    const formsCssPath = join(process.cwd(), 'src', 'ui', 'forms.css')
    const formsCss = await readFile(formsCssPath, 'utf8')
    expect(formsCss).toContain('max-width: 639px')
    expect(formsCss).toMatch(/\.field\s+\.input-shell\s+input/)
    // Parallel rule for `<select>` — without this, select-size regressions
    // (e.g. someone editing forms.css and dropping the `, .field select`
    // selector from the phone-padding bump) would slip past the test that
    // currently only guards the `input` half of the pair.
    expect(formsCss).toMatch(/\.field\s+select/)
    expect(formsCss).toMatch(/padding-top:\s*12px/)
    expect(formsCss).toMatch(/padding-bottom:\s*12px/)
  })
})

// ---------------------------------------------------------------------------
// Right-rail accordion (round-1 review finding 5). Each `.angaben-aside-card`
// folds into a button-triggered disclosure on phone. The disclosure pattern
// is WAI-ARIA's: a `<button>` carries `aria-expanded` + `aria-controls`
// pointing to a body region with the matching `id`. Desktop + tablet render
// the cards expanded with the button `disabled` (kicker reads as a label).
// ---------------------------------------------------------------------------
describe('AngabenPage — right-rail accordion a11y', () => {
  it('renders an aria-expanded button per aside card with matching aria-controls/id', () => {
    const { container } = render(<AngabenPage />)
    const toggles = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.angaben-aside-toggle'),
    )
    // Two aside cards (Warum wir das fragen / Datenhaltung).
    expect(toggles.length).toBe(2)
    for (const toggle of toggles) {
      // Every toggle is a real `<button>` so keyboard a11y (Enter/Space)
      // comes for free from the platform.
      expect(toggle.tagName).toBe('BUTTON')
      expect(toggle.getAttribute('aria-expanded')).not.toBeNull()
      const controlsId = toggle.getAttribute('aria-controls')
      expect(controlsId).toBeTruthy()
      // The id must resolve to a real element so screen readers can
      // navigate from disclosure to body.
      const body = container.querySelector(`#${controlsId}`)
      expect(body).not.toBeNull()
    }
  })

  it('starts expanded on desktop (kicker is a label, body always visible)', () => {
    mockViewport('desktop')
    const { container } = render(<AngabenPage />)
    const toggles = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.angaben-aside-toggle'),
    )
    for (const toggle of toggles) {
      // aria-expanded="true" so the kicker reads as a label that owns the
      // visible body, not a closed disclosure.
      expect(toggle.getAttribute('aria-expanded')).toBe('true')
      // Disabled on desktop + tablet so the click handler is a no-op and
      // assistive tech does not surface a false interactive control.
      expect(toggle.hasAttribute('disabled')).toBe(true)
    }
  })

  it('starts collapsed on phone and toggles on click', () => {
    mockViewport('phone')
    const { container } = render(<AngabenPage />)
    const toggle = container.querySelector<HTMLButtonElement>('.angaben-aside-toggle')
    expect(toggle).not.toBeNull()
    // Phone: collapsed by default — aria-expanded reads "false" and the
    // body region carries the `hidden` attribute.
    expect(toggle!.getAttribute('aria-expanded')).toBe('false')
    expect(toggle!.hasAttribute('disabled')).toBe(false)
    const controlsId = toggle!.getAttribute('aria-controls')!
    const body = container.querySelector(`#${controlsId}`) as HTMLElement
    expect(body.hasAttribute('hidden')).toBe(true)

    // Click expands.
    fireEvent.click(toggle!)
    expect(toggle!.getAttribute('aria-expanded')).toBe('true')
    expect(body.hasAttribute('hidden')).toBe(false)

    // Click again collapses.
    fireEvent.click(toggle!)
    expect(toggle!.getAttribute('aria-expanded')).toBe('false')
    expect(body.hasAttribute('hidden')).toBe(true)
  })

  it('keeps the Methode link inside the Datenhaltung card functional after expand', () => {
    mockViewport('phone')
    const navigate = vi.fn()
    const { container } = render(<AngabenPage navigate={navigate} />)
    const toggles = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.angaben-aside-toggle'),
    )
    // Datenhaltung is the second card; expand it so the Methode link is
    // visible to the click event.
    fireEvent.click(toggles[1])
    const methodeLink = container.querySelector(
      'a[href="/methode/"]',
    ) as HTMLAnchorElement | null
    expect(methodeLink).not.toBeNull()
    fireEvent.click(methodeLink!)
    expect(navigate).toHaveBeenCalledWith(ROUTES.methode)
    // Modified-click still falls through to native navigation.
    navigate.mockClear()
    fireEvent.click(methodeLink!, { ctrlKey: true })
    expect(navigate).not.toHaveBeenCalled()
  })
})

// ---------------------------------------------------------------------------
// State pipeline — Codex round-3 P1: AngabenPage was discarding edits on
// refresh / navigation. The page now consumes `useCalculatorState`
// (compare-mode singleton) so edits flow into STORAGE_KEY_V1 and the `/`
// dashboard picks them up on the next mount.
// ---------------------------------------------------------------------------
describe('AngabenPage — compare-mode state wiring (useCalculatorState)', () => {
  it('keeps a €500 contribution and profile edits across navigation when a compare workspace exists', () => {
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify({
      ...structuredClone(defaultWorkspace),
      mode: 'compare',
    }))
    const page = render(<AngabenPage navigate={vi.fn()} />)
    fireEvent.change(page.getByRole('spinbutton', { name: 'Alter Jahre' }), {
      target: { value: '42' },
    })
    const contribution = page.getByRole('spinbutton', { name: 'Netto-Beitrag EUR mtl.' })
    fireEvent.change(contribution, { target: { value: '500' } })
    fireEvent.blur(contribution)
    expect(contribution).toHaveValue('500')
    fireEvent.click(page.getByRole('button', { name: 'Speichern und weiter zu Verträgen' }))
    page.unmount()

    // Step 2 and the comparison each remount their own state hook.
    const products = renderHook(() => useAngabenState())
    expect(products.result.current.assumptions.equalInputAmountEUR).toBe(500)
    expect(products.result.current.profile.age).toBe(42)
    products.unmount()
    const comparison = renderHook(() => useCalculatorState())
    expect(comparison.result.current.assumptions.equalInputAmountEUR).toBe(500)
    expect(comparison.result.current.profile.age).toBe(42)
    const simulation = simulateRetirementComparison(
      comparison.result.current.profile,
      comparison.result.current.assumptions,
      activeRules,
    )
    // Within the documented fixed-point residual (`syncContributions.test.ts`).
    expect(Math.abs(simulation.bavFunding.monthlyNetCost - 500)).toBeLessThan(0.1)
  })

  /**
   * Find the "Alter" NumberField. The section component renders the label as
   * the first `<span>` child of the wrapping `<label>` — we read every label
   * on the page and pick the one whose text starts with "Alter".
   */
  function findAgeInput(container: HTMLElement): HTMLInputElement {
    const labels = Array.from(container.querySelectorAll('label.field'))
    for (const label of labels) {
      const span = label.querySelector('span')
      if (span && (span.textContent ?? '').trim().startsWith('Alter')) {
        const input = label.querySelector('input[type="number"], input[data-number-input]')
        if (input) return input as HTMLInputElement
      }
    }
    throw new Error('Alter NumberField not found in rendered AngabenPage')
  }

  it('writes edits to STORAGE_KEY_V1 (compare-mode singleton)', () => {
    // Clean slate (no seed) — page boots with `defaultProfile`. Editing the
    // Alter NumberField fires `onChange` per keystroke, which dispatches
    // `setProfile`. The `useEffect` in `useCalculatorState` then writes the
    // new state to STORAGE_KEY_V1.
    const { container } = render(<AngabenPage />)
    const ageInput = findAgeInput(container)
    expect(ageInput.value).toBe(String(defaultProfile.age))

    fireEvent.change(ageInput, { target: { value: '42' } })

    const raw = localStorage.getItem(STORAGE_KEY_V1)
    expect(raw).not.toBeNull()
    const parsed = JSON.parse(raw!) as {
      version: number
      profile: { age: number }
    }
    expect(parsed.version).toBe(1)
    expect(parsed.profile.age).toBe(42)
  })

  it('hydrates from STORAGE_KEY_V1 so persisted edits survive a fresh mount', () => {
    // Seed a non-default profile.age and assert the page renders it on mount.
    // This is the round-trip the Codex P1 finding called out: edits made on
    // /eingaben must persist across reload + navigation.
    const seededProfile = { ...defaultProfile, age: 47 }
    localStorage.setItem(
      STORAGE_KEY_V1,
      buildStateJson(seededProfile, defaultAssumptions),
    )

    const { container } = render(<AngabenPage />)
    const ageInput = findAgeInput(container)
    expect(ageInput.value).toBe('47')
  })

  it('shares state with the compare-mode dashboard via STORAGE_KEY_V1', () => {
    // Edits made on /eingaben must be visible to the compare-mode dashboard
    // on / — both routes use the same STORAGE_KEY_V1 envelope. We can't
    // mount Calculator here cheaply, so we assert the persisted envelope is
    // shape-compatible with the v1 reader: `{ version, profile, assumptions }`
    // with the new profile value in place.
    const { container } = render(<AngabenPage />)
    const ageInput = findAgeInput(container)
    fireEvent.change(ageInput, { target: { value: '55' } })

    const raw = localStorage.getItem(STORAGE_KEY_V1)
    expect(raw).not.toBeNull()
    const parsed = JSON.parse(raw!) as {
      version: number
      profile: { age: number; retirementAge: number; grossSalaryYear: number }
      assumptions: { compareSubMode?: string }
    }
    expect(parsed.version).toBe(1)
    expect(parsed.profile.age).toBe(55)
    // Other profile fields are preserved — only `age` changed.
    expect(parsed.profile.retirementAge).toBe(defaultProfile.retirementAge)
    expect(parsed.profile.grossSalaryYear).toBe(defaultProfile.grossSalaryYear)
    // The assumptions side is left intact so compare-mode rendering does
    // not pick up a stripped scenario shape.
    expect(parsed.assumptions).toBeDefined()
  })

  it('does not regress to the local-state defaults when a v1 envelope is present', () => {
    // Codex P1: before the fix the page initialised from `defaultProfile`
    // every mount, discarding any prior edits. This regression-guards that
    // path — seed a non-default `age`, mount, and confirm the input does
    // NOT show `defaultProfile.age`.
    const seededProfile = { ...defaultProfile, age: 33 }
    localStorage.setItem(
      STORAGE_KEY_V1,
      buildStateJson(seededProfile, defaultAssumptions),
    )

    const { container } = render(<AngabenPage />)
    const ageInput = findAgeInput(container)
    expect(ageInput.value).not.toBe(String(defaultProfile.age))
    expect(ageInput.value).toBe('33')
  })
})

// ---------------------------------------------------------------------------
// Field clamping — Codex round-4 P2: section setters wrote `Number(value)`
// directly to STORAGE_KEY_V1. Because `<input type="number">` does not reject
// typed out-of-range values, a user could persist an out-of-range
// `retirementAge` (e.g. age=30, retirementAge=25). validateState then rejects
// the snapshot on next load and the app silently falls back to defaults.
// Section setters now clamp to the same min/max bounds the NumberField
// declares so the persisted envelope is always validator-clean.
// ---------------------------------------------------------------------------
describe('AngabenPage — section setters clamp before persisting (round-4 P2)', () => {
  /**
   * Find the NumberField whose visible label starts with `prefix`. Reuses the
   * same `label.field` lookup as the `findAgeInput` helper above so the test
   * does not depend on internal section structure.
   */
  function findNumberInput(container: HTMLElement, prefix: string): HTMLInputElement {
    const labels = Array.from(container.querySelectorAll('label.field'))
    for (const label of labels) {
      const span = label.querySelector('span')
      if (span && (span.textContent ?? '').trim().startsWith(prefix)) {
        const input = label.querySelector('input[type="number"], input[data-number-input]')
        if (input) return input as HTMLInputElement
      }
    }
    throw new Error(`NumberField "${prefix}" not found in rendered AngabenPage`)
  }

  it('clamps retirementAge so it never falls below age + 1 (validateState invariant)', () => {
    // Seed age=30 with the default retirementAge (defaultProfile.retirementAge
    // is well above 30). Typing "25" into the retirementAge input would,
    // pre-fix, persist `retirementAge: 25` next to `age: 30`. validateState
    // would then reject the snapshot (`retirementAge >= age` invariant,
    // scenarioSchema.ts:32) and loadSavedState would return null. The clamp
    // adjusts to max(55, age+1) = 55 here.
    const seededProfile = { ...defaultProfile, age: 30 }
    localStorage.setItem(
      STORAGE_KEY_V1,
      buildStateJson(seededProfile, defaultAssumptions),
    )
    const { container } = render(<AngabenPage />)
    const retirementInput = findNumberInput(container, 'Renteneintrittsalter')

    fireEvent.change(retirementInput, { target: { value: '25' } })

    const raw = localStorage.getItem(STORAGE_KEY_V1)
    expect(raw).not.toBeNull()
    const parsed = JSON.parse(raw!) as {
      profile: { age: number; retirementAge: number }
    }
    // Clamp lifts 25 to max(55, age+1) = 55 for age=30.
    expect(parsed.profile.retirementAge).toBeGreaterThanOrEqual(
      parsed.profile.age + 1,
    )
    expect(parsed.profile.retirementAge).toBe(55)
  })

  it('persists a clamped retirementAge that round-trips through loadSavedState (no fallback to defaults)', () => {
    // The persisted envelope must pass validateState on next mount —
    // otherwise loadSavedState returns null and the page falls back to
    // defaultProfile, discarding the user's age=30. This guards the full
    // round-trip the wrong-number bug describes.
    const seededProfile = { ...defaultProfile, age: 30 }
    localStorage.setItem(
      STORAGE_KEY_V1,
      buildStateJson(seededProfile, defaultAssumptions),
    )
    const first = render(<AngabenPage />)
    fireEvent.change(
      findNumberInput(first.container, 'Renteneintrittsalter'),
      { target: { value: '25' } },
    )
    first.unmount()

    // Fresh mount — useCalculatorState re-runs the lazy initializer and
    // reads STORAGE_KEY_V1. If the persisted snapshot were invalid, the
    // hook would silently fall back to defaultProfile.age (something other
    // than 30). The clamp keeps the envelope validator-clean.
    const second = render(<AngabenPage />)
    const ageInput = findNumberInput(second.container, 'Alter')
    expect(ageInput.value).toBe('30')
  })

  it('clamps retirementAge above the page max (75) on typed overflow', () => {
    // The dynamic max (75) is enforced symmetrically. Typing 99 must clamp
    // to 75 so the persisted snapshot is still validator-clean (and
    // matches the user's visible NumberField max).
    const { container } = render(<AngabenPage />)
    const retirementInput = findNumberInput(container, 'Renteneintrittsalter')

    fireEvent.change(retirementInput, { target: { value: '99' } })

    const raw = localStorage.getItem(STORAGE_KEY_V1)
    expect(raw).not.toBeNull()
    const parsed = JSON.parse(raw!) as {
      profile: { retirementAge: number }
    }
    expect(parsed.profile.retirementAge).toBe(75)
  })

  it('clamps profile.age so it never crosses retirementAge - 1', () => {
    // Age must stay below retirementAge - 1 (validateState invariant).
    // Default retirementAge is 67, so typing 70 must clamp to 66.
    const { container } = render(<AngabenPage />)
    const ageInput = findNumberInput(container, 'Alter')

    fireEvent.change(ageInput, { target: { value: '70' } })

    const raw = localStorage.getItem(STORAGE_KEY_V1)
    expect(raw).not.toBeNull()
    const parsed = JSON.parse(raw!) as {
      profile: { age: number; retirementAge: number }
    }
    expect(parsed.profile.age).toBeLessThanOrEqual(parsed.profile.retirementAge - 1)
    expect(parsed.profile.age).toBe(defaultProfile.retirementAge - 1)
  })

  it('clamps retirementEndAge so it stays > retirementAge (cross-object invariant)', () => {
    // validateState rejects when retirementEndAge <= retirementAge
    // (scenarioSchema.ts:125). Default retirementAge is 67 here, so typing
    // 60 into "Kapital aufgebraucht bis" must clamp to 68.
    const { container } = render(<AngabenPage />)
    const endInput = findNumberInput(container, 'Kapital aufgebraucht bis')

    fireEvent.change(endInput, { target: { value: '60' } })

    const raw = localStorage.getItem(STORAGE_KEY_V1)
    expect(raw).not.toBeNull()
    const parsed = JSON.parse(raw!) as {
      profile: { retirementAge: number }
      assumptions: { retirementEndAge: number }
    }
    expect(parsed.assumptions.retirementEndAge).toBeGreaterThan(
      parsed.profile.retirementAge,
    )
    expect(parsed.assumptions.retirementEndAge).toBe(
      defaultProfile.retirementAge + 1,
    )
  })
})

// ---------------------------------------------------------------------------
// Compare-mode share-URL import — Codex R2 P2 / CodeRabbit Major on PR #283.
// The R1 fix added an unconditional first-effect-run skip to gate
// `lastEditedAt` to real user mutations. That skip was too broad — it also
// suppressed the mount-time write when state was hydrated from a `?s=`
// share-URL, so opening `/eingaben?s=…` and navigating away (without editing)
// dropped the imported state. The hook now signals load-bearing first writes
// via `initial.persistOnMount`; share-URL imports flip it on, while every
// other branch leaves it `false` so the no-op skip still fires.
// ---------------------------------------------------------------------------
describe('AngabenPage — compare-mode share-URL hydration (R2 P2 / Major)', () => {
  /**
   * Helper: encode a profile+assumptions pair into the URL's `?s=` query
   * string via the same `buildShareUrl` helper the calculator uses on its
   * "Link kopieren" button. Returns the search portion (e.g. `?s=abc…`) so
   * tests can push it directly into `window.history`.
   */
  function buildShareSearch(
    profile: typeof defaultProfile,
    assumptions: typeof defaultAssumptions,
  ): string {
    // `buildShareUrl` reads `window.location.href`, so we set it to a known
    // value first. The query portion is what we extract; the protocol/host
    // are irrelevant for `readUrlState`, which only consults `window.location.search`.
    window.history.pushState(null, '', '/eingaben')
    const fullUrl = buildShareUrl(profile, assumptions)
    return new URL(fullUrl).search
  }

  function findAgeInput(container: HTMLElement): HTMLInputElement {
    const labels = Array.from(container.querySelectorAll('label.field'))
    for (const label of labels) {
      const span = label.querySelector('span')
      if (span && (span.textContent ?? '').trim().startsWith('Alter')) {
        const input = label.querySelector('input[type="number"], input[data-number-input]')
        if (input) return input as HTMLInputElement
      }
    }
    throw new Error('Alter NumberField not found in rendered AngabenPage')
  }

  it('persists URL-imported state to STORAGE_KEY_V1 on mount even without user edits', () => {
    // Encode a non-default profile into a `?s=` share-URL. Then mount the
    // page from that URL with NO previously-saved v1 envelope. Without the
    // mount-time write, the import would be discarded the moment the user
    // navigates away — the canonical bug Codex R2 P2 + CodeRabbit Major
    // flagged. We assert the v1 envelope now carries the imported state.
    const importedProfile = { ...defaultProfile, age: 38 }
    const search = buildShareSearch(importedProfile, defaultAssumptions)
    // Pre-condition: v1 starts absent. The page must populate it from the URL.
    expect(localStorage.getItem(STORAGE_KEY_V1)).toBeNull()
    window.history.pushState(null, '', `/eingaben${search}`)

    const { container } = render(<AngabenPage />)
    // The page initially renders the URL-imported state.
    const ageInput = findAgeInput(container)
    expect(ageInput.value).toBe('38')

    // No user interaction. The first-effect-run write must still fire because
    // `initial.persistOnMount === true` for the share-URL branch.
    const raw = localStorage.getItem(STORAGE_KEY_V1)
    expect(raw).not.toBeNull()
    const parsed = JSON.parse(raw!) as {
      version: number
      profile: { age: number }
    }
    expect(parsed.version).toBe(1)
    expect(parsed.profile.age).toBe(38)
  })

  it('does NOT overwrite v1 with defaults when mounted without a share-URL (no-op skip still applies)', () => {
    // The first-run skip must continue to suppress the redundant mount-time
    // write when no URL state is present. We pre-seed v1 with a sentinel
    // value the lazy initializer would NOT have invented, then mount the
    // page with NO `?s=` query and assert the sentinel is preserved.
    //
    // (If the skip regressed and the page wrote `defaultProfile` over the
    // seeded snapshot, the sentinel `age: 47` would be lost. This guards
    // against an over-eager fix.)
    const seededProfile = { ...defaultProfile, age: 47 }
    const seededRaw = buildStateJson(seededProfile, defaultAssumptions)
    localStorage.setItem(STORAGE_KEY_V1, seededRaw)
    // No `?s=` on the URL — page must take the localStorage branch
    // (`persistOnMount: false`).
    window.history.pushState(null, '', '/eingaben')

    render(<AngabenPage />)

    const after = localStorage.getItem(STORAGE_KEY_V1)
    expect(after).not.toBeNull()
    const parsed = JSON.parse(after!) as {
      version: number
      profile: { age: number }
    }
    // The seeded sentinel must survive. If the first-effect-run skip
    // regressed in compare-mode-without-URL, the page would have overwritten
    // v1 on mount, and depending on the lazy initializer's source the age
    // could end up as defaultProfile.age (something other than 47).
    expect(parsed.version).toBe(1)
    expect(parsed.profile.age).toBe(47)
  })
})

// ---------------------------------------------------------------------------
// Combine-mode state wiring — issue #282. PR 5 wired AngabenPage into
// compare-mode singleton state via `useCalculatorState`. Issue #282 adds a
// `useAngabenState` wrapper that detects whether the active session is in
// compare-mode or combine-mode and routes edits to the matching store. These
// tests cover the combine-mode branch (workspace at STORAGE_KEY_V2):
//   - mode detection picks `'combine'` when the v2 workspace says so.
//   - edits write to the workspace, not the compare-mode singleton.
//   - v1 is left untouched when the user is in combine-mode (no leak between
//     the two storage keys).
//   - the singleton view of the workspace correctly seeds the form on mount.
// The 4 compare-mode tests above (R3 batch) plus the 5 R4 clamp tests must
// continue to pass — they all run with a clean slate (no v2 workspace), so
// detectSavedMode returns null and useAngabenState falls back to the
// compare-mode branch (parity with PR 5).
// ---------------------------------------------------------------------------
describe('AngabenPage — combine-mode state wiring (useAngabenState)', () => {
  /** Re-implement the helper from the compare-mode block to keep both blocks
   *  self-contained. */
  function findNumberInput(container: HTMLElement, prefix: string): HTMLInputElement {
    const labels = Array.from(container.querySelectorAll('label.field'))
    for (const label of labels) {
      const span = label.querySelector('span')
      if (span && (span.textContent ?? '').trim().startsWith(prefix)) {
        const input = label.querySelector('input[type="number"], input[data-number-input]')
        if (input) return input as HTMLInputElement
      }
    }
    throw new Error(`NumberField "${prefix}" not found in rendered AngabenPage`)
  }

  /** Deep-clone the default workspace so each test can mutate freely. */
  function cloneWorkspace(): Workspace {
    return JSON.parse(JSON.stringify(defaultWorkspace)) as Workspace
  }

  /** Build a minimal combine-mode workspace seed for these tests. */
  function buildCombineSeed(profileOverrides: Partial<typeof defaultProfile> = {}): Workspace {
    let workspace = cloneWorkspace()
    workspace = {
      ...workspace,
      mode: 'combine',
      baseline: {
        ...workspace.baseline,
        profile: { ...workspace.baseline.profile, ...profileOverrides },
      },
    }
    // Add a single bAV instance so the bAV-Brutto field has a place to write
    // back to (mirrors what a real combine-mode user produces via the wizard).
    workspace = addInstanceToWorkspace(workspace, 'bav')
    return workspace
  }

  it('writes profile edits to STORAGE_KEY_V2 (workspace) when v2 workspace has mode="combine"', () => {
    // Seed a combine workspace with profile.age=33 so we can detect that the
    // page actually hydrated from v2 (not from defaults via v1).
    const seed = buildCombineSeed({ age: 33 })
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(seed))

    const { container } = render(<AngabenPage />)
    const ageInput = findNumberInput(container, 'Alter')
    expect(ageInput.value).toBe('33')

    fireEvent.change(ageInput, { target: { value: '42' } })

    // Workspace must reflect the edit.
    const rawV2 = localStorage.getItem(STORAGE_KEY_V2)
    expect(rawV2).not.toBeNull()
    const parsed = JSON.parse(rawV2!) as Workspace
    expect(parsed.schemaVersion).toBe(2)
    expect(parsed.mode).toBe('combine')
    expect(parsed.baseline.profile.age).toBe(42)
  })

  it('does NOT write to STORAGE_KEY_V1 (compare singleton) when in combine-mode', () => {
    // Critical isolation: combine-mode edits must not leak into v1. If they
    // do, the next mount of `/` in compare-mode would read those edits, and
    // the dual-key architecture documented in storage.ts breaks down.
    const seed = buildCombineSeed({ age: 33 })
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(seed))
    // Pre-condition: v1 starts absent.
    expect(localStorage.getItem(STORAGE_KEY_V1)).toBeNull()

    const { container } = render(<AngabenPage />)
    const ageInput = findNumberInput(container, 'Alter')
    fireEvent.change(ageInput, { target: { value: '44' } })

    // v1 must still be absent — combine-mode edits do not touch it.
    expect(localStorage.getItem(STORAGE_KEY_V1)).toBeNull()
  })

  // The bAV-Brutto-edit-on-/eingaben test moved to AngabenProduktePage.test.tsx
  // when PR 2 split this page in two. Schritt 1 (this page) no longer renders
  // any per-product field.

  it('persists workspace-level assumptions (retirementEndAge, monteCarlo, inflation) in combine-mode', () => {
    // retirementEndAge, monteCarlo.annualVolatility, and inflationRate are
    // workspace-level fields in v2 (no per-instance projection needed). The
    // hook writes them directly onto `baseline.assumptions`. This exercises
    // the 1:1 mapping path in `projectSingletonAssumptionsToWorkspace`.
    const seed = buildCombineSeed()
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(seed))

    const { container } = render(<AngabenPage />)
    const endInput = findNumberInput(container, 'Kapital aufgebraucht bis')
    fireEvent.change(endInput, { target: { value: '92' } })

    const rawV2 = localStorage.getItem(STORAGE_KEY_V2)
    expect(rawV2).not.toBeNull()
    const parsed = JSON.parse(rawV2!) as Workspace
    expect(parsed.baseline.assumptions.retirementEndAge).toBe(92)
    // Mode is unchanged; schemaVersion is unchanged.
    expect(parsed.mode).toBe('combine')
    expect(parsed.schemaVersion).toBe(2)
  })

  it('falls back to compare-mode when the v2 workspace says mode="compare"', () => {
    // A v2 workspace can carry mode='compare' (legacy users migrated v1→v2).
    // In that case the page must NOT treat them as combine-mode — they should
    // see compare-mode singleton behaviour identical to a fresh visitor. This
    // is a key safety check for the `detectSavedMode` heuristic.
    const compareWorkspace: Workspace = {
      ...cloneWorkspace(),
      mode: 'compare',
    }
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(compareWorkspace))

    const { container } = render(<AngabenPage />)
    const ageInput = findNumberInput(container, 'Alter')
    fireEvent.change(ageInput, { target: { value: '38' } })

    // Compare-mode write target is STORAGE_KEY_V1 — v1 should now hold the edit.
    const rawV1 = localStorage.getItem(STORAGE_KEY_V1)
    expect(rawV1).not.toBeNull()
    const parsed = JSON.parse(rawV1!) as { version: number; profile: { age: number } }
    expect(parsed.version).toBe(1)
    expect(parsed.profile.age).toBe(38)
  })

  it('preserves combine-mode workspace fields the singleton view does not edit (whatIfs, pinnedComparisonIds)', () => {
    // The hook projects singleton → workspace via per-field mapping. Fields
    // the singleton does not expose (whatIfs, pinnedComparisonIds, scenario
    // metadata) must survive a round-trip — otherwise an edit on /eingaben
    // would silently wipe the user's what-if scenarios. This regression-guards
    // the architectural invariant that AngabenPage edits only touch the
    // baseline scenario, never the broader workspace structure.
    let seed = buildCombineSeed()
    // Stamp a fake pinned id to verify it survives a round-trip.
    seed = { ...seed, pinnedComparisonIds: ['some-whatif-id'] }
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(seed))

    const { container } = render(<AngabenPage />)
    const ageInput = findNumberInput(container, 'Alter')
    fireEvent.change(ageInput, { target: { value: '41' } })

    const rawV2 = localStorage.getItem(STORAGE_KEY_V2)
    const parsed = JSON.parse(rawV2!) as Workspace
    expect(parsed.pinnedComparisonIds).toEqual(['some-whatif-id'])
    expect(parsed.whatIfs).toEqual([])
    // The baseline edit still landed.
    expect(parsed.baseline.profile.age).toBe(41)
  })

  // -------------------------------------------------------------------------
  // Codex round-1 P1 (PR #283): mount-only renders must not bump
  // `baseline.lastEditedAt`. The persistence effect runs once on mount with
  // `profile` / `assumptions` already equal to the lazy-initialised storage
  // state, so a write would be a no-op — but a no-op write still stamps
  // `Date.now()`, which `BaselineStaleBadge` interprets as a baseline edit
  // and uses to flag every existing what-if as stale. The hook now skips the
  // first effect run via a `useRef` flag.
  // -------------------------------------------------------------------------
  it('does NOT bump baseline.lastEditedAt on mount (no-op write must be skipped)', () => {
    // Seed a workspace with a fixed `lastEditedAt`. A real what-if would be
    // pinned at the same timestamp via `derivedFromBaselineSnapshot.createdAt`
    // — if mount stamps `Date.now()` (a much larger number), the BaselineStaleBadge
    // logic `editedAt > snapshotCreatedAt` flips to true and the what-if is
    // mistakenly flagged stale just by opening /eingaben.
    const FIXED_TS = 1_700_000_000_000 // 2023-11-14, well before Date.now()
    let seed = buildCombineSeed()
    seed = {
      ...seed,
      baseline: {
        ...seed.baseline,
        lastEditedAt: FIXED_TS,
      },
    }
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(seed))

    render(<AngabenPage />)

    // After mount with zero user interaction, the persisted workspace must
    // still carry the original `lastEditedAt`. If the hook stamps Date.now()
    // here, the badge logic in CombineDashboardSidebar.tsx:1051
    // (`editedAt > snapshotCreatedAt`) would falsely fire for every
    // what-if snapshot taken before the page open.
    const rawV2 = localStorage.getItem(STORAGE_KEY_V2)
    expect(rawV2).not.toBeNull()
    const parsed = JSON.parse(rawV2!) as Workspace
    expect(parsed.baseline.lastEditedAt).toBe(FIXED_TS)
  })

  it('DOES bump baseline.lastEditedAt when the user edits a profile field', () => {
    // Regression guard for the inverse path: real user mutations must still
    // advance `lastEditedAt` so the badge logic CAN flag stale what-ifs once
    // the user has actually edited the baseline. The first-effect-run skip
    // must only suppress the mount-time no-op, not subsequent edits.
    const FIXED_TS = 1_700_000_000_000
    let seed = buildCombineSeed({ age: 33 })
    seed = {
      ...seed,
      baseline: {
        ...seed.baseline,
        lastEditedAt: FIXED_TS,
      },
    }
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(seed))

    const { container } = render(<AngabenPage />)
    const ageInput = findNumberInput(container, 'Alter')
    fireEvent.change(ageInput, { target: { value: '42' } })

    const rawV2 = localStorage.getItem(STORAGE_KEY_V2)
    expect(rawV2).not.toBeNull()
    const parsed = JSON.parse(rawV2!) as Workspace
    // The edit landed.
    expect(parsed.baseline.profile.age).toBe(42)
    // And `lastEditedAt` advanced past the seeded fixed timestamp — proving
    // real edits still stamp Date.now(), only the mount-time no-op is skipped.
    expect(parsed.baseline.lastEditedAt).toBeDefined()
    expect(parsed.baseline.lastEditedAt!).toBeGreaterThan(FIXED_TS)
  })
})

// ---------------------------------------------------------------------------
// Shared-state contract — Codex R2 P1 on PR #322. Before the fix, § 5
// (`AngabenProduktSection`) mounted its own `useCalculatorState()` (compare)
// or `usePortfolioState()` (combine) alongside the parent's `useAngabenState`.
// Both stores read+wrote the same storage envelope (STORAGE_KEY_V1 /
// STORAGE_KEY_V2), so a § 1 profile edit followed by a § 5 setting change
// silently reverted the § 1 edit (the § 5 store wrote a stale `profile`
// snapshot back to the same envelope on each keystroke).
//
// PR 2 of the Direction D redesign moved § 5 onto a dedicated Schritt 2
// page (`AngabenProduktePage`). The contract holds in a different shape:
// both pages mount the SAME `useAngabenState` (no second `useCalculatorState`
// / `usePortfolioState`), and edits round-trip via the lifted storage
// envelope. These tests pin the contract for cross-section edits *within
// Schritt 1* — the Schritt-1 ↔ Schritt-2 round-trip path is exercised in
// `AngabenProduktePage.test.tsx` (which mounts both pages in sequence).
// ---------------------------------------------------------------------------
describe('AngabenPage — § 1 / § 4 shared-state contract (Codex R2 P1)', () => {
  function findNumberInput(container: HTMLElement, prefix: string): HTMLInputElement {
    const labels = Array.from(container.querySelectorAll('label.field'))
    for (const label of labels) {
      const span = label.querySelector('span')
      if (span && (span.textContent ?? '').trim().startsWith(prefix)) {
        const input = label.querySelector('input[type="number"], input[data-number-input]')
        if (input) return input as HTMLInputElement
      }
    }
    throw new Error(`NumberField "${prefix}" not found in rendered AngabenPage`)
  }

  it('compare-mode: § 1 profile edit survives a subsequent § 4 setting change', () => {
    // Reproduction of the parallel-store bug shape, scoped to Schritt 1
    // sections only after PR 2's two-page split. Edit § 1 (age), then edit
    // § 4 ("Kapital aufgebraucht bis"). Before the fix, parallel stores in
    // a sibling subtree wrote stale snapshots to the shared envelope; after
    // the fix, both edits land independently against the single
    // `useAngabenState`-owned store.
    const { container } = render(<AngabenPage />)
    fireEvent.change(findNumberInput(container, 'Alter'), {
      target: { value: '52' },
    })
    fireEvent.change(findNumberInput(container, 'Kapital aufgebraucht bis'), {
      target: { value: '95' },
    })

    const raw = localStorage.getItem(STORAGE_KEY_V1)
    expect(raw).not.toBeNull()
    const parsed = JSON.parse(raw!) as {
      profile: { age: number }
      assumptions: { retirementEndAge: number }
    }
    expect(parsed.profile.age).toBe(52)
    expect(parsed.assumptions.retirementEndAge).toBe(95)
  })

  it('combine-mode: § 1 profile edit survives a subsequent § 4 setting change', () => {
    // Combine-mode mirror: edit § 1 (age) — workspace.baseline.profile.age
    // updates. Then edit § 4 (retirementEndAge). Single
    // `useAngabenState`-owned workspace state is the source of truth.
    const seed: Workspace = (() => {
      const ws = JSON.parse(JSON.stringify(defaultWorkspace)) as Workspace
      return {
        ...ws,
        mode: 'combine',
        baseline: {
          ...ws.baseline,
          profile: { ...ws.baseline.profile, age: 30 },
        },
      }
    })()
    const seeded = addInstanceToWorkspace(seed, 'bav')
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(seeded))

    const { container } = render(<AngabenPage />)
    fireEvent.change(findNumberInput(container, 'Alter'), {
      target: { value: '44' },
    })
    fireEvent.change(findNumberInput(container, 'Kapital aufgebraucht bis'), {
      target: { value: '92' },
    })

    const rawV2 = localStorage.getItem(STORAGE_KEY_V2)
    expect(rawV2).not.toBeNull()
    const parsed = JSON.parse(rawV2!) as Workspace
    // Both edits coexist.
    expect(parsed.baseline.profile.age).toBe(44)
    expect(parsed.baseline.assumptions.retirementEndAge).toBe(92)
  })
})

// ---------------------------------------------------------------------------
// CodeRabbit R3 Major (PR #322): no-op setter calls must NOT bump
// `baseline.lastEditedAt` in combine-mode. Before the fix,
// `setAssumptions(prev => prev)` evaluated the action, then unconditionally
// called `projectSingletonAssumptionsToWorkspace` — which ALWAYS allocates a
// fresh object — and stamped `Date.now()` on the baseline. Result: any caller
// that defensively passes a no-op updater (e.g. a memoised onChange, a
// reducer that returns the same state when no field changed) would falsely
// flag every what-if as stale just by re-rendering. The fix short-circuits on
// reference equality between `prevSingleton` and `nextSingleton` before the
// projection runs. `setProfile` already had the equivalent guard since PR #283.
// ---------------------------------------------------------------------------
describe('useAngabenState — no-op setters must not bump lastEditedAt (CodeRabbit R3 Major)', () => {
  function cloneWorkspace(): Workspace {
    return JSON.parse(JSON.stringify(defaultWorkspace)) as Workspace
  }

  /** Seed a combine-mode workspace with a fixed `lastEditedAt` so we can
   *  prove a no-op setter did not advance it. */
  function buildCombineWorkspaceWithFixedTs(): Workspace {
    let ws = cloneWorkspace()
    // Add a bAV instance so the singleton-view bAV slot has somewhere to
    // round-trip from — mirrors what a real combine-mode user produces via
    // the inventory wizard.
    ws = addInstanceToWorkspace(ws, 'bav')
    // Stamped *after* the add: `addInstanceToWorkspace` sets `lastEditedAt` to
    // `Date.now()` itself, which would otherwise leave the fixture's "old"
    // timestamp indistinguishable from the edit under test.
    return {
      ...ws,
      mode: 'combine',
      baseline: {
        ...ws.baseline,
        lastEditedAt: 1_700_000_000_000, // 2023-11-14, far below Date.now()
      },
    }
  }

  it('combine-mode setAssumptions(prev => prev) does NOT advance baseline.lastEditedAt', () => {
    const seed = buildCombineWorkspaceWithFixedTs()
    const FIXED_TS = seed.baseline.lastEditedAt!
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(seed))

    const { result } = renderHook(() => useAngabenState())
    expect(result.current.mode).toBe('combine')

    // No-op updater — same reference back. Before the fix, this still bumped
    // lastEditedAt because projectSingletonAssumptionsToWorkspace allocates a
    // fresh object every call.
    act(() => {
      result.current.setAssumptions((prev) => prev)
    })

    const rawV2 = localStorage.getItem(STORAGE_KEY_V2)
    expect(rawV2).not.toBeNull()
    const parsed = JSON.parse(rawV2!) as Workspace
    expect(parsed.baseline.lastEditedAt).toBe(FIXED_TS)
  })

  it('combine-mode setProfile(prev => prev) does NOT advance baseline.lastEditedAt', () => {
    // setProfile already had a reference-equality short-circuit since PR #283
    // — this regression-guards it so the symmetric path with setAssumptions
    // never drifts back.
    const seed = buildCombineWorkspaceWithFixedTs()
    const FIXED_TS = seed.baseline.lastEditedAt!
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(seed))

    const { result } = renderHook(() => useAngabenState())
    expect(result.current.mode).toBe('combine')

    act(() => {
      result.current.setProfile((prev) => prev)
    })

    const rawV2 = localStorage.getItem(STORAGE_KEY_V2)
    expect(rawV2).not.toBeNull()
    const parsed = JSON.parse(rawV2!) as Workspace
    expect(parsed.baseline.lastEditedAt).toBe(FIXED_TS)
  })

  it('combine-mode setAssumptions with a REAL change still advances baseline.lastEditedAt', () => {
    // Inverse path: a genuine edit must still stamp Date.now() so
    // BaselineStaleBadge keeps flagging what-ifs taken before the edit. The
    // short-circuit guards no-op updaters only, not real mutations.
    const seed = buildCombineWorkspaceWithFixedTs()
    const FIXED_TS = seed.baseline.lastEditedAt!
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(seed))

    const { result } = renderHook(() => useAngabenState())
    expect(result.current.mode).toBe('combine')

    act(() => {
      result.current.setAssumptions((prev) => ({
        ...prev,
        retirementEndAge: prev.retirementEndAge + 5,
      }))
    })

    const rawV2 = localStorage.getItem(STORAGE_KEY_V2)
    expect(rawV2).not.toBeNull()
    const parsed = JSON.parse(rawV2!) as Workspace
    expect(parsed.baseline.lastEditedAt).toBeGreaterThan(FIXED_TS)
  })
})

describe('useAngabenState — pinned AVD Eigenbeitrag', () => {
  it('uses profile-derived child eligibility for the shared compare-mode anchor', () => {
    const profile = {
      ...defaultProfile,
      childBirthYears: [RULES_YEAR - 5, RULES_YEAR - 3],
    }
    const assumptions: Parameters<typeof buildStateJson>[1] = {
      ...defaultAssumptions,
      visibleProducts: ['etf', 'bav', 'altersvorsorgedepot'],
      altersvorsorgedepot: {
        ...defaultAssumptions.altersvorsorgedepot,
        eligibility: {
          ...defaultAssumptions.altersvorsorgedepot.eligibility,
          eligibleChildren: 0,
        },
      },
    }
    localStorage.setItem(STORAGE_KEY_V1, buildStateJson(profile, assumptions))

    const { result } = renderHook(() => useAngabenState())
    act(() => {
      result.current.setAvdOwnContribution?.(150)
    })

    const simulation = simulateRetirementComparison(
      result.current.profile,
      result.current.assumptions,
      activeRules,
    )
    const basisRows = simulation.products.filter((row) => row.scenarioId === 'basis')
    const avd = basisRows.find((row) => row.productId === 'altersvorsorgedepot')
    const etf = basisRows.find((row) => row.productId === 'etf')

    expect(avd).toBeDefined()
    expect(etf).toBeDefined()
    // The pinned anchor is a fixed point over statutory whole-euro tax
    // rounding; CLAUDE.md documents a measured residual below €0.10/month.
    expect(Math.abs(etf!.monthlyUserCost - avd!.monthlyUserCost)).toBeLessThan(0.1)
  })
})

// ---------------------------------------------------------------------------
// Input-followups plan 2 — bAV-Brutto ownership on /eingaben § 2 (Einkommen).
//
// Before the fix, § 2 rendered `assumptions.bav.monthlyGrossConversion` as a
// plain editable NumberField in BOTH modes. In compare mode that field fought
// the contribution sync: `syncMonthlyContributions` back-solves the bAV gross
// from the shared Netto-Beitrag anchor, so a typed gross was silently reverted
// on the next sync (stale-gross bug). In combine mode the singleton projection
// routed the edit onto the FIRST active bAV instance — or dropped it when no
// instance existed — an ambiguous proxy for a per-contract field.
//
// The fix: compare mode shows the gross as a read-only metric re-derived with
// the canonical `syncMonthlyContributions` helper (no second funding formula —
// fair-comparison invariant); combine mode shows no bAV control at all and
// points at Schritt 2. These tests pin both behaviours at the page boundary.
// ---------------------------------------------------------------------------
describe('AngabenPage — bAV-Brutto ownership (input-followups plan 2)', () => {
  function findNumberInput(container: HTMLElement, prefix: string): HTMLInputElement {
    const labels = Array.from(container.querySelectorAll('label.field'))
    for (const label of labels) {
      const span = label.querySelector('span')
      if (span && (span.textContent ?? '').trim().startsWith(prefix)) {
        const input = label.querySelector('input[type="number"], input[data-number-input]')
        if (input) return input as HTMLInputElement
      }
    }
    throw new Error(`NumberField "${prefix}" not found in rendered AngabenPage`)
  }

  function cloneWorkspace(): Workspace {
    return JSON.parse(JSON.stringify(defaultWorkspace)) as Workspace
  }

  /** Re-derive the bAV gross exactly the way the section displays it: from
   *  the canonical anchor resolution + profile with the canonical sync
   *  helper. */
  function deriveGrossFromEnvelope(raw: string): number {
    const parsed = JSON.parse(raw) as {
      profile: typeof defaultProfile
      assumptions: typeof defaultAssumptions
    }
    const target = resolveNettoBelastungTarget(
      parsed.profile,
      parsed.assumptions,
      activeRules,
    )
    return syncMonthlyContributions(
      target,
      parsed.assumptions,
      parsed.profile,
      activeRules,
    ).bav.monthlyGrossConversion
  }

  it('compare-mode: § 2 shows the bAV gross as a read-only metric derived from the anchor', () => {
    const { container, getByRole, queryByRole } = render(<AngabenPage />)
    const contribution = getByRole('spinbutton', { name: 'Netto-Beitrag EUR mtl.' })
    fireEvent.change(contribution, { target: { value: '500' } })
    fireEvent.blur(contribution)

    // No editable bAV gross control exists — not an <input> inside the
    // metric, and no spinbutton carries the label anywhere on the page.
    expect(queryByRole('spinbutton', { name: /bAV-Brutto/ })).toBeNull()
    const metric = container.querySelector('[data-testid="angaben-bav-gross-derived"]')
    expect(metric).not.toBeNull()
    expect(metric!.querySelector('input')).toBeNull()

    // The displayed value equals the single-funding-formula derivation from
    // the persisted anchor — never a stale stored `monthlyGrossConversion`.
    const raw = localStorage.getItem(STORAGE_KEY_V1)
    expect(raw).not.toBeNull()
    expect(metric!.textContent).toContain(
      formatCurrency(deriveGrossFromEnvelope(raw!), 0),
    )

    // Fair-comparison invariant intact: the anchor is the net cost every
    // compare-mode product invests after the save.
    const parsed = JSON.parse(raw!) as {
      profile: typeof defaultProfile
      assumptions: typeof defaultAssumptions
    }
    const simulation = simulateRetirementComparison(
      parsed.profile,
      parsed.assumptions,
      activeRules,
    )
    // Within the documented fixed-point residual (`syncContributions.test.ts`).
    expect(Math.abs(simulation.bavFunding.monthlyNetCost - 500)).toBeLessThan(0.1)
  })

  it('compare-mode: a valid legacy equal_cash save without an anchor shows the dashboard-derived gross, not 0', () => {
    // Storage's post-merge migration keeps `compareSubMode: 'equal_cash'` but
    // clears the paired `equalInputAmountEUR`, so valid legacy saves load with
    // NO anchor. The dashboard's load path then falls back to the existing
    // bAV net cost (`resolveNettoBelastungTarget`). The § 2 display must
    // resolve the identical target — it used to read
    // `equalInputAmountEUR ?? 0` and showed 0 EUR for these saves.
    localStorage.setItem(
      STORAGE_KEY_V1,
      buildStateJson(defaultProfile, {
        ...defaultAssumptions,
        compareSubMode: 'equal_cash',
      }),
    )
    const { container } = render(<AngabenPage />)
    const displayed =
      container.querySelector('[data-testid="angaben-bav-gross-derived"]')
        ?.textContent ?? ''
    expect(displayed).not.toBe('')

    // `/` remounts the compare-mode store; derive its gross the same way.
    const comparison = renderHook(() => useCalculatorState())
    const dashboardGross = syncMonthlyContributions(
      resolveNettoBelastungTarget(
        comparison.result.current.profile,
        comparison.result.current.assumptions,
        activeRules,
      ),
      comparison.result.current.assumptions,
      comparison.result.current.profile,
      activeRules,
    ).bav.monthlyGrossConversion
    comparison.unmount()

    // Sanity: the legacy fallback actually produced a non-zero anchor.
    expect(dashboardGross).toBeGreaterThan(0)
    expect(displayed).toContain(formatCurrency(dashboardGross, 0))
  })

  it('compare-mode: the displayed gross tracks the anchor live (240 ≠ 500)', () => {
    // 240 (not the 200 default) so the first edit is a real state change —
    // no-op setter calls are legitimately skipped and never hit storage.
    const { container, getByRole } = render(<AngabenPage />)
    const contribution = getByRole('spinbutton', { name: 'Netto-Beitrag EUR mtl.' })
    const metricText = () =>
      container.querySelector('[data-testid="angaben-bav-gross-derived"]')
        ?.textContent ?? ''

    fireEvent.change(contribution, { target: { value: '240' } })
    fireEvent.blur(contribution)
    const rawAt240 = localStorage.getItem(STORAGE_KEY_V1)!
    const at240 = metricText()

    fireEvent.change(contribution, { target: { value: '500' } })
    fireEvent.blur(contribution)
    const at500 = metricText()

    expect(at240).not.toBe(at500)
    expect(at240).toContain(formatCurrency(deriveGrossFromEnvelope(rawAt240), 0))
    expect(at500).toContain(
      formatCurrency(deriveGrossFromEnvelope(localStorage.getItem(STORAGE_KEY_V1)!), 0),
    )
  })

  it('compare-mode: with a pinned AVD Eigenbeitrag the displayed gross derives from the pin, not the stored value', () => {
    // Seed a sentinel gross that the pin-based derivation would never produce.
    // If the display ever regresses to reading the stored
    // `bav.monthlyGrossConversion`, it shows 999 EUR and this test fails.
    const assumptions: ScenarioAssumptions = {
      ...defaultAssumptions,
      bav: { ...defaultAssumptions.bav, monthlyGrossConversion: 999 },
      contributionInput: { kind: 'avd-own', monthlyOwn: 150 },
      visibleProducts: ['etf', 'bav', 'altersvorsorgedepot'],
    }
    // In avd-own mode `syncMonthlyContributions` derives the anchor FROM the
    // pinned Eigenbeitrag and ignores the targetNet argument — passing 0
    // proves the pin (not the anchor) drives the expected value.
    const expected = syncMonthlyContributions(
      0,
      assumptions,
      defaultProfile,
      activeRules,
    ).bav.monthlyGrossConversion
    expect(expected).not.toBe(999)
    localStorage.setItem(STORAGE_KEY_V1, buildStateJson(defaultProfile, assumptions))

    const { container } = render(<AngabenPage />)
    const metric = container.querySelector('[data-testid="angaben-bav-gross-derived"]')
    expect(metric).not.toBeNull()
    expect(metric!.textContent).toContain(formatCurrency(expected, 0))
  })

  it('combine-mode: Schritt 1 renders no bAV gross input even with zero bAV contracts', () => {
    const ws: Workspace = {
      ...cloneWorkspace(),
      mode: 'combine',
      baseline: {
        ...cloneWorkspace().baseline,
        assumptions: { ...cloneWorkspace().baseline.assumptions, bav: [] },
      },
    }
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(ws))

    const { container, queryByRole } = render(<AngabenPage />)
    expect(queryByRole('spinbutton', { name: /bAV-Brutto/ })).toBeNull()
    expect(container.querySelector('[data-testid="angaben-bav-gross-derived"]')).toBeNull()
    // The pointer to Schritt 2 replaces the field — the user is never left
    // wondering where per-contract gross values are edited.
    expect(
      container.querySelector('[data-testid="angaben-bav-combine-hint"]'),
    ).not.toBeNull()
  })

  it('combine-mode: per-contract monthlyGrossConversion values survive a Schritt-1 edit + save', () => {
    let ws = cloneWorkspace()
    ws = { ...ws, mode: 'combine' }
    ws = addInstanceToWorkspace(ws, 'bav')
    ws = addInstanceToWorkspace(ws, 'bav')
    ws.baseline.assumptions.bav[0] = {
      ...ws.baseline.assumptions.bav[0],
      label: 'bAV Vertrag A',
      monthlyGrossConversion: 300,
    }
    ws.baseline.assumptions.bav[1] = {
      ...ws.baseline.assumptions.bav[1],
      label: 'bAV Vertrag B',
      monthlyGrossConversion: 400,
    }
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(ws))

    const { container, queryByRole } = render(<AngabenPage />)
    // No singleton bAV editor on Schritt 1 that could proxy-write one of the
    // two contracts.
    expect(queryByRole('spinbutton', { name: /bAV-Brutto/ })).toBeNull()

    // A genuine Schritt-1 edit + save must not touch per-contract fields.
    fireEvent.change(findNumberInput(container, 'Kapital aufgebraucht bis'), {
      target: { value: '93' },
    })

    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY_V2)!) as Workspace
    expect(
      parsed.baseline.assumptions.bav.map((i) => i.monthlyGrossConversion).sort(),
    ).toEqual([300, 400])
    expect(parsed.baseline.assumptions.retirementEndAge).toBe(93)
  })
})

// ---------------------------------------------------------------------------
// Input-followups plan 1 — § 1 Person only offers supported controls.
//
// The former Familienstand / Bundesland dropdowns changed page-local strings
// that never reached the engine while their hints promised splitting and
// regional church tax; the Kirchensteuer checkbox persisted a field no
// calculation consumes. All three are gone. The salary **Steuerklasse**
// select replaces them: `profile.taxClass` was always persisted and validated
// (scenarioSchema.ts:34) and drives the § 39b Lohnsteuer in
// `calculateSalaryResult` — it just had no UI until now.
//
// Pinned here: the select persists through the real store in both modes, the
// unsupported controls are gone (with their unsupported-effect hints), the
// legacy `churchTax` storage field still loads untouched, and a tax-class
// change moves the salary-phase funding while leaving the statutory-pension
// projection (and the filing status) alone.
// ---------------------------------------------------------------------------
describe('AngabenPage — § 1 Steuerklasse + unsupported controls removed (input-followups plan 1)', () => {
  function findNumberInput(container: HTMLElement, prefix: string): HTMLInputElement {
    const labels = Array.from(container.querySelectorAll('label.field'))
    for (const label of labels) {
      const span = label.querySelector('span')
      if (span && (span.textContent ?? '').trim().startsWith(prefix)) {
        const input = label.querySelector('input[type="number"], input[data-number-input]')
        if (input) return input as HTMLInputElement
      }
    }
    throw new Error(`NumberField "${prefix}" not found in rendered AngabenPage`)
  }

  function findTaxClassSelect(container: HTMLElement): HTMLSelectElement {
    const labels = Array.from(container.querySelectorAll('label.angaben-field'))
    for (const label of labels) {
      const span = label.querySelector('.angaben-field-label')
      if (span && (span.textContent ?? '').startsWith('Steuerklasse')) {
        const select = label.querySelector('select')
        if (select) return select as HTMLSelectElement
      }
    }
    throw new Error('Steuerklasse select not found in rendered AngabenPage')
  }

  function cloneWorkspace(): Workspace {
    return JSON.parse(JSON.stringify(defaultWorkspace)) as Workspace
  }

  it('renders a Steuerklasse select with all six classes bound to profile.taxClass (compare)', () => {
    localStorage.setItem(
      STORAGE_KEY_V1,
      buildStateJson({ ...defaultProfile, taxClass: 3 }, defaultAssumptions),
    )
    const { container } = render(<AngabenPage />)
    const select = findTaxClassSelect(container)
    // Hydrated from the persisted profile.
    expect(select.value).toBe('3')
    // Six statutory classes, values 1–6.
    const values = Array.from(select.options).map((o) => o.value)
    expect(values).toEqual(['1', '2', '3', '4', '5', '6'])

    // Editing persists through STORAGE_KEY_V1.
    fireEvent.change(select, { target: { value: '5' } })
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY_V1)!) as {
      profile: { taxClass: number }
    }
    expect(parsed.profile.taxClass).toBe(5)
  })

  it('persists the Steuerklasse to baseline.profile in combine-mode', () => {
    const ws: Workspace = {
      ...cloneWorkspace(),
      mode: 'combine',
      baseline: {
        ...cloneWorkspace().baseline,
        profile: { ...cloneWorkspace().baseline.profile, taxClass: 1 },
      },
    }
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(ws))
    const { container } = render(<AngabenPage />)
    const select = findTaxClassSelect(container)
    expect(select.value).toBe('1')

    fireEvent.change(select, { target: { value: '3' } })
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY_V2)!) as Workspace
    expect(parsed.baseline.profile.taxClass).toBe(3)
    expect(parsed.mode).toBe('combine')
  })

  /** Shared § 1 assertions (Opus-5 review correction): the removed controls
   *  stay removed, church tax stays an honest exclusion, and the copy never
   *  unconditionally claims joint retirement taxation is unsupported —
   *  combine mode wires it (CombineHaushaltSection → baseline.partner). The
   *  tax-class hint must instead scope itself to the salary phase. */
  function expectTruthfulPersonSection(container: HTMLElement): void {
    // Scope to the § 1 Person section — later sections legitimately own other
    // controls (e.g. § 4 scenario toggles).
    const personSection = container.querySelector('section.angaben-section')!
    const personText = personSection.textContent ?? ''
    const labels = Array.from(
      personSection.querySelectorAll('.angaben-field-label'),
    ).map((l) => l.textContent ?? '')
    expect(labels.join(' | ')).not.toMatch(/Familienstand|Bundesland|Kirchensteuer/)
    expect(personSection.querySelectorAll('input[type="checkbox"]').length).toBe(0)
    expect(personSection.querySelectorAll('select').length).toBe(1)

    // The tax-class selector is scoped to the salary phase: it affects
    // Lohnsteuer/Förderwirkung and explicitly does NOT choose the joint
    // retirement assessment (that switch lives in combine mode's household
    // controls). The caps themselves do not move with the class, so the old
    // "Förderhöchstbeträge" claim is gone too.
    expect(personText).toContain('wählt keine gemeinsame Veranlagung')
    expect(personText).toContain('Förderwirkung')
    expect(personText).not.toContain('Förderhöchstbeträge')

    // No unconditional exclusion of Ehegattensplitting anywhere in § 1 —
    // combine mode supports it through the shared retirement-tax pipeline.
    expect(personText).not.toContain('Ehegattensplitting')
    expect(personText).not.toContain('§ 32a Abs. 5')

    // The honest limitations stay: church tax is genuinely not calculated,
    // and the surface is not a complete household tax return.
    const limitation =
      container.querySelector('[data-testid="angaben-person-limitation"]')
        ?.textContent ?? ''
    expect(limitation).toContain('Kirchensteuer wird nicht berechnet')
    expect(limitation).toContain('keine vollständige Steuererklärung')
  }

  it('compare-mode: § 1 offers only supported controls and truthful scope copy', () => {
    const { container } = render(<AngabenPage />)
    expectTruthfulPersonSection(container)
    // No stale page-level claims (aside + Datenhaltung included).
    const text = container.textContent ?? ''
    expect(text).not.toContain('Splittingtarif')
    expect(text).not.toContain('Bayern/BW')
    expect(text).not.toMatch(/Kirchensteuersatz/)
  })

  it('combine-mode: § 1 offers only supported controls and truthful scope copy', () => {
    // Same contract in combine mode — the mode whose household controls DO
    // wire joint retirement taxation, which is exactly why § 1 must not
    // claim splitting is excluded.
    const ws: Workspace = {
      ...cloneWorkspace(),
      mode: 'combine',
    }
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(ws))
    const { container } = render(<AngabenPage />)
    expectTruthfulPersonSection(container)
  })

  it('still loads a legacy profile with churchTax: true and preserves the stored value', () => {
    // The UI no longer offers the control, but old saved profiles must load
    // without wiping state and the field must survive a fresh edit + save —
    // no storage migration, no reinterpretation.
    localStorage.setItem(
      STORAGE_KEY_V1,
      buildStateJson({ ...defaultProfile, churchTax: true }, defaultAssumptions),
    )
    const { container } = render(<AngabenPage />)
    expect(findNumberInput(container, 'Alter').value).toBe(
      String(defaultProfile.age),
    )

    fireEvent.change(findNumberInput(container, 'Alter'), {
      target: { value: String(defaultProfile.age) === '44' ? '45' : '44' },
    })

    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY_V1)!) as {
      profile: { churchTax: boolean; age: number }
    }
    expect(parsed.profile.churchTax).toBe(true)
    expect(parsed.profile.age).toBe(
      String(defaultProfile.age) === '44' ? 45 : 44,
    )
  })

  it('tax class 1 → 3 changes salary-phase funding but not the statutory-pension projection, and creates no partner', () => {
    // Save with class 1, re-load through the real compare-mode store, run the
    // simulation. Then repeat with class 3 seeded. Assertions run on the
    // post-save/post-navigation boundary (fresh mount + engine call), not on
    // the same render.
    const runWithTaxClass = (taxClass: 1 | 3) => {
      localStorage.setItem(
        STORAGE_KEY_V1,
        buildStateJson({ ...defaultProfile, taxClass }, defaultAssumptions),
      )
      const comparison = renderHook(() => useCalculatorState())
      const simulation = simulateRetirementComparison(
        comparison.result.current.profile,
        comparison.result.current.assumptions,
        activeRules,
      )
      comparison.unmount()
      return simulation
    }

    const class1 = runWithTaxClass(1)
    const class3 = runWithTaxClass(3)

    // Salary-phase funding moves: the same net anchor back-solves a different
    // bAV gross under the § 39b class-III tariff.
    expect(class3.bavFunding.monthlyGrossConversion).not.toBeCloseTo(
      class1.bavFunding.monthlyGrossConversion,
      0,
    )
    // The statutory-pension projection is gross-salary-driven — the tax class
    // must not touch it.
    expect(class3.statutoryPension.grossMonthlyPension).toBeCloseTo(
      class1.statutoryPension.grossMonthlyPension,
      6,
    )
  })

  it('selecting a tax class creates no partner in the combine-mode workspace', () => {
    const ws = cloneWorkspace()
    ws.mode = 'combine'
    delete ws.baseline.partner
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(ws))

    const { container } = render(<AngabenPage />)
    fireEvent.change(findTaxClassSelect(container), { target: { value: '3' } })

    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY_V2)!) as Workspace
    // Steuerklasse is a salary-phase input — the retirement filing status
    // pipeline (`buildCombineContext` derives it from partner presence) must
    // see no partner appear just because the user picked class III.
    expect(parsed.baseline.partner).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------
// Codex R3 P1 (PR #322): § 5 scenario-filter wiring. The regression test
// moved to `AngabenProduktePage.test.tsx` when PR 2 split this page in two
// — § 5 (Produkt-Eingaben / Meine Verträge) now lives on Schritt 2 and the
// `<InputsPanel>` mount happens there.
// ---------------------------------------------------------------------------
