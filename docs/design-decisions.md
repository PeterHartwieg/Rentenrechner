# Design decisions

Records moved out of planning and handoff notes when those were pruned in #510.
They are product and UI decisions recorded nowhere else; text unchanged, source
file named above each block. Source code comments cite `lead-decisions.md`
sections by name; those sections are reproduced here.

## From `docs/redesign/simplification/implementation-plan.md`

### Outcome and precedence

Implement the reviewed, revised interactive mockup as the real calculator UI: a short path to a useful retirement overview, minimal required input, and optional depth close to the question it answers. Preserve advanced capabilities without making every user encounter them.

The latest user direction supersedes the May 2026 redesign's restrictions on calls to action and always-visible assumptions. In particular, use clear actions such as “Vorsorge ergänzen” and progressively disclose detailed assumptions. Legal, privacy, calculation, and storage invariants in AGENTS.md still apply. This is a UI and state-integration project, not a new calculation engine or a new product recommendation policy.

### Read these first

1. Root `CONTEXT.md`, `AGENTS.md`, and `docs/context/ui.md`.
2. [Revised interactive mockup](reference/mockup.html): inspect it through computer use, including onboarding, contracts, comparison, and saved alternatives. It is the current visual and interaction reference.
3. [Revision notes](reference/revision-notes.md) and [review synthesis](reference/review-synthesis.md). The [Astra](reference/astra-review.md) and [Fable](reference/fable-review.md) reports reviewed the earlier version; the revised mockup already addresses their main findings. The [original audit](reference/original-audit.md) provides background, not authority to expand this implementation indefinitely.
4. Relevant current modules in the map below. Code takes precedence over stale architecture descriptions. For example, `useWorkspace.ts` is now only a legacy storage-key export; the active workspace hook is `usePortfolioState` in `portfolioState.ts`.

The reference is copied into this repository so implementation does not depend on another task's history or an old preview server. For local inspection, serve `reference/` with a local static server and open `mockup.html`. Its inline scripts and CSS are self-contained; the optional host design controls may be absent outside Codex.

### Product decisions

| Area | Production behavior |
|---|---|
| Start | One primary action to start or resume the personal plan; a quieter comparison action. New users are not silently assigned example contracts. A clearly labelled example is optional and must not overwrite saved work. |
| Setup | Two short steps: personal basics, then pension information. Pension choices: document amount, rough estimate without documents, or later. Contracts are optional and added after the first overview. |
| Pension estimate | Ask approximate age at first work; pauses are optional. Direct contribution years and existing Entgeltpunkte entry remain available under detail. Explain that a career-based estimate is approximate, not an official contribution record. |
| Main plan | One net monthly household total, retirement age, money basis, source rows, and concise uncertainty/duration cues. Main actions: add pension provision and try a change. Saved alternatives appear directly when present. |
| Contract editor | Start with current value and monthly contribution; reveal product-relevant subsidy or essential classification questions only when needed. Fees, payout settings, name, and specialist fields remain optional detail. Unknown and zero remain different. |
| Comparison | Only selected products; one plainly labelled own-money monthly budget. Preserve the net-cost fairness calculation. Do not call alternative product payouts a combined retirement income. Explain payout duration beside each amount. |
| Alternatives | Select a contract only if there is more than one. Change contribution or use the existing paid-up decision, preview the real before/after outcome, then save or explicitly apply. Returning to the plan does not apply the change. |
| Management | Remove contracts and saved alternatives with undo. Applying an alternative also supports undo. Saving survives reload using existing local persistence. |
| Detail | Fees, taxes, health insurance, inflation, payout assumptions, sources, charts, export, and advanced contract actions remain reachable by clear secondary links. No global “expert mode” switch. |
| Wunschrente | Optional explicit target, using existing `desiredNetMonthlyPension`. No automatic salary-derived target presented as the user's own wish. Show a gap only when its total and target are comparable. |

### Translate the mockup; do not ship its shortcuts

- Replace every fixture and multiplier with existing engine results. Never copy the 1,900 € pension, simple contribution multipliers, hardcoded product payouts, default “lifelong” labels, or hardcoded end age 90 into production.
- Remove the mockup-only design-preview banner and “Beispiel-Ergebnis” from actual personal results. Use truthful language such as an estimated result with assumptions; retain explicit example labels only in a separate demo. Keep the real not-advice disclaimer.
- Production saving is already local and durable across reload. Replace the mockup's “lost on reload” messages with accurate local-storage wording. Handle storage failure visibly; do not promise cloud sync.
- The mockup hides unsupported pension systems behind “other.” Production already supports GRV, Versorgungswerk, Beamtenpension and none. Preserve these distinctions and collect appropriate conditional fields; do not regress to GRV-only calculations.
- Payout duration comes from the actual mode: lifelong annuity, fixed term, drawdown horizon, or the AVD payout plan. `retirementEndAge` is not an annuity's death date. AVD has `payoutPlanEndAge`; fixed-term products have their own term. ETF drawdown currently uses the shared horizon. Expose that honestly as a shared assumption, including which other drawdown sources it affects. Do not invent per-ETF end-age persistence that the engine ignores.
- Keep the existing real `/kapital` chart as optional depth. Replace the mockup's simple duration page with an accurate source-duration summary and a link to that real chart, not with an unrelated capital example.
- Reuse actual fee structures. The mockup's single annual-fee field is not a universal replacement for wrapper costs, fund costs, acquisition costs, RIY, or payout fees.

## From `docs/redesign/simplification/notes/lead-decisions.md`

### Lead decisions (binding for all workers)

Companion to `state-contract.md` §10 and `ui-journey-map.md` §5. Code observations beat docs.

### Hosts and routes

- `/` stays landing (fresh) or personal plan (saved). `/vergleich` is the independent comparison journey (setup + result in one page, view state local). Route kinds to add (Opus): `vergleich`, `vorsorge-neu` (`/vorsorge/neu`, contract picker; `?produkt=<productId>` opens the editor for a new instance directly), `vertrag-bearbeiten` (`/vertrag/:instanceId/bearbeiten`, contract editor for an existing instance). `/vertrag/:instanceId` stays the read-only result detail. Every new route: `useRoute` union + constructors + both switches, `App.tsx` dispatch, `chromeRoutes`, `publicRouteRegistry` (only `/vergleich` is public/prerendered; the others are dynamic, not prerendered, like `/vertrag/:id`), `prerender.mjs`.
- Profile and pension editing reuse the onboarding steps: `InventoryWizard` opened with an initial step (`'profile' | 'pension'`) and `returnTo` = plan; "Angaben übernehmen" saves and closes. Onboarding = the same two steps, then straight to the plan. The old contract-checklist wizard step is gone; contracts are added from the plan via `/vorsorge/neu`.
- Contract editor draft state is component-local; cancel/back discards and navigates back to the plan. Saving goes through `addPopulatedInstance` / `updateInstance` only. Direct loads of `/vertrag/:id/bearbeiten` with an unknown id render the existing empty state.

### Comparison without a plan

- `/vergleich` setup shows the compact profile trio (age, income, GKV/PKV) when no saved plan exists, otherwise a button "Angaben aus meinem Plan verwenden" that seeds via `seedCompareFromWorkspace` (explicit, never automatic). Compare inputs are session-scoped compare state (existing compare-mode singleton state under STORAGE_KEY_V1 is acceptable as its persistence; it never writes the combine workspace).
- Only selected products render. Budget field = existing `equalInputAmountEUR` (netto own-money anchor) through the existing sync path. Empty selection is valid and shows the empty state.

### Household scope wording

- The headline is "Gesamt · netto pro Monat ab {Alter}" with a one-line scope note "Deine erfassten Renten nach Steuern und Krankenversicherung" (Opus confirms what `CombinedResult` covers; if partner income is not included, the note must not claim household). Default money basis: heutige Euro via `realDeflator`; nominal shown in the "Angaben & Annahmen prüfen" disclosure.
- PKV: collect the fields the engine actually consumes for retirement PKV cost (Opus names them in the Phase 1 delivery note). Each has an explicit unknown; unknown blocks the total.

### bAV subsidy on the minimum screen

- No merged "Zuschuss" field. Show: statutory 15 % pass-through toggle (existing field) and "Zusätzlicher fester Arbeitgeberbeitrag (€/Monat)" with unknown. Percent match stays under details. Durchführungsweg is on the minimum screen with an "Weiß ich nicht" option that stores the model default as `assumed`.

### Controls that are not wired today

- Ship nothing that does not persist to a real field. Riester/AVD wizard cost sliders, non-ETF Beitragsdynamik in the wizard, Familienstand/Bundesland stay (c) on `/eingaben` and are not added to the new editors. 2B adds a per-instance field only when it exists on the instance type; nothing edits a plan contract through the compare store.

### Target and undo

- Wunschrente is entered in heutigen Euro. Gap only when readiness is available/estimated and both figures are real-basis. Removing the target = `desiredNetMonthlyPension: undefined`; explicit 0 stays 0 and is treated as "no target" for the gap.
- Undo: one level, in memory, shown in the status bar until consumed or superseded by the next mutation. Not persisted.

### Demo and product availability

- No interactive demo. The landing keeps a static, clearly labelled example aside ("So kann ein Ergebnis aussehen … Frei gewähltes Beispiel · nicht dein Ergebnis"). AVD availability text comes from the existing `productAvailabilityCopy` registry; no new legal claims.

### Copy

- Use `ui-journey-map.md` §4 wording. Result kicker "Geschätzt aus deinen Angaben". Storage note per §4. Renteninformation help text may ship only after the implementer checks the DRV Renteninformation layout against a primary source (deutsche-rentenversicherung.de) and records the source in the note.

## From `.scratch/group-g-qa/decisions.md`

### Visual declutter rule

- Standard/user-facing surfaces get one short heading and at most one short supporting sentence.
- Primary meaning should come from numbers, charts, labels, icons, and layout.
- Long explanations move to tooltips, details, or expert sections.
- Avoid paragraph-style teaching text in dashboard cards unless legally required.
- Keep the legal disclaimer behavior untouched.

