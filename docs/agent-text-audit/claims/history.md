# Claim classification: history, plans and handoffs (#510)

Scope: every `.md` file at `ef8114d` under `.scratch/` (206), `docs/redesign/` (28), `docs/plans/` (2), plus `docs/architecture-refactor-session-briefs.md`, `AGENT_READABILITY_REFACTOR_PLAN.md` and `docs/finanzfluss-avd-frontend-audit.md`. That is 239 files and 1,609,916 bytes. Each file gets one class for its dominant content: R = restates code, tests, git history, GitHub or another doc (delete); E = now enforced by a test, lint or guard; J = judgment worth keeping in condensed form.

## Summary

| Class | Files | Bytes |
|---|---:|---:|
| R | 231 | 1,559,521 |
| E | 5 | 12,392 |
| J | 3 | 38,003 |

Almost all of this text is history. Every PRD, plan and issue draft in it shipped, was closed as wontfix, or was replaced by later work. Many status lines are stale: `needs-triage`, `ready-for-agent`, `draft` and "noch nichts implementiert" all describe work that is already in `main`. That makes these files actively misleading for agents, beyond the context they cost.

### J files: decisions recorded nowhere else

1. `docs/redesign/simplification/implementation-plan.md` (23,960 B). Its precedence line overrides an older doc that is still in the repo: *"The latest user direction supersedes the May 2026 redesign's restrictions on calls to action and always-visible assumptions."* (The older `docs/redesign/implementation-plan.md` still says "No CTAs beyond `Angaben bearbeiten` / `Quellcode öffnen`".) Its Product decisions table also holds live rules, for example *"No global 'expert mode' switch"* and *"No automatic salary-derived target presented as the user's own wish."* Keep the precedence line and the table (about 2 KB, ideally moved to `docs/context/ui.md`). Delete the rest.
2. `docs/redesign/simplification/notes/lead-decisions.md` (7,913 B). This rule is not in code, `CONTEXT.md` or `docs/context/ui.md`: *"Ship nothing that does not persist to a real field"* (no silent no-op controls). Neither is *"No interactive demo"*, with the landing page keeping only a static, labelled example. About 15 code comments also cite this file by section name ("lead decision 'Target and undo'", "§10.3"). Either keep a condensed version (decisions only; drop the integration backlog and browser findings) or rewrite those comments so they stand alone.
3. `.scratch/group-g-qa/decisions.md` (6,130 B). Its visual declutter rule is recorded nowhere else: *"Standard/user-facing surfaces get one short heading and at most one short supporting sentence"*, with long explanations moved to tooltips or details. Move that rule into `docs/context/ui.md` and delete the file. Its inflation section is superseded: it says the default is 0 % with no real-value framing, but fresh plans now default to 2 %, with "In heutigen Euro" shown only when inflation is above 0.

### Untracked follow-ups to file as GitHub issues before deleting (R files)

- `docs/plans/input-followups.md`, "Deferred follow-ups": `src/features/produkte/grvCard.ts` still hard-codes `DRV · Schicht 1 · Pflicht` and "Gesetzliche Rentenversicherung", so it names the wrong system for Versorgungswerk, Beamtenpension and none baselines. I confirmed this at HEAD and found no GitHub issue for it. The file also lists two other untracked items: scenario-library contribution harmonisation, and the owner decision on whether compare mode stays an individual illustration or grows joint-household and church-tax support.

### E files

Five issue drafts whose substance is now a test or guard: archived group-g-qa #12 (`DatenschutzPage.test.tsx`), archived group-g-qa #13 and group-g-qa #29 (`src/seo/brandSurface.test.ts`), qa-feedback-mode #10 (`qa-feedback/__tests__` no-network and inert tests), and seo #12 (rule-year rollover guard #452). The drafts themselves can be deleted.

### State contract vs. the docstrings that cite it

`planSummary.ts` (§4), `resultReadiness.ts` (§3), `domain/inputStatus.ts` (§2), `features/inventory/contractDraft.ts` (§2, §11, §12) and `onboardingDraft.ts` (§2, §7, §11) cite `state-contract.md`. `storage.ts` (§2.4, §2.5, §10.1) and `compareSeed.ts` (§6) cite it too. The cited sections hold almost nothing that the code lacks:

- **§2 (input status):** the `unknown/assumed/entered/document` semantics, "0 is a valid entered value", the legacy-to-`assumed` fallback and "opening a screen never writes" are restated nearly word for word in the `inputStatus.ts`, `onboardingDraft.ts` and `contractDraft.ts` docstrings. The mapping table matches `provenanceHelpers.ts`, and the `mergeDeep` union rationale is in the `storage.ts` comment. **One reusable point is not in the code:** §2.4's reason for staying additive at `schemaVersion` 2. A bump would make `parseWorkspaceJson` on older clients reject the payload (`schemaVersion > 2 -> null`), which means data loss on downgrade. `storage.migration.test.ts` pins the rejection but not the reason. That reason belongs in one line of the `storage.ts` docstring.
- **§3 (readiness):** the 6-point policy is copied verbatim into the `resultReadiness.ts` docstring. The only extra is the list of consumers, which is derivable with grep.
- **§4 (summary and duration):** both invariants (never re-sum product headlines; one money basis, amended by #495) are in the `planSummary.ts` docstring. The per-product duration table is the code's switch. The rule that the Wunschrente gap does not use `RENTENLUCKE_DEFAULT_REPLACEMENT_RATIO` is commented at `planSummary.ts:431`.
- **§7 (career helper):** the validation codes and bounds are in `inventoryHelpers.ts` and `careerPension.test.ts`. "No migration of stored `currentEntgeltpunkte`" is in `docs/context/rules-and-tax.md:56`.
- **§11 to §14:** Phase-delivery notes that restate the shipped modules, their tests and their "deviations". These are history.
- **§10 (lead decisions):** each item is implemented, and most are cited in code with a rationale (PDF `—` vs. empty CSV cell in `PrintReport.tsx` and `csvExport.ts`; `shape-drift` refusal; one-level undo in `CONTEXT.md`).

Verdict: R. Remove the citations, or point them at the module's own docstring, and add the §2.4 downgrade sentence to `storage.ts`.

## Legend for repeated rationales

- **[ARCH]** Architecture-readability effort. Every file has `Status: done`; shipped through 43d5102. The ownership map now lives in `CONTEXT.md`.
- **[SLP]** Scenario-led portfolio (combine mode). Done or wontfix. Shipped as `portfolioAdapter`/`portfolioCombine`/recommender and described in the `CONTEXT.md` glossary.
- **[GGA]** Archived Group G QA issue, `Status: done`. Fixed in 883b061, 4f1b1d0, 10cccda, 1378705 and 2e55911 (2026-05-04/05).
- **[GGQ]** Group G QA round 2/3 (issues 29, 38-68). All `Status: done`, shipped in the same release-readiness waves.
- **[QFI]** Raw in-app QA reports (`needs-triage`). Triaged into `qa-followups/issues/01-06` and fixed there (see those rows).
- **[OV]** Optimiere deine Vorsorge. B1-B7 done (d2093b4). The modal was later replaced by `/vertrag/:id` (redesign PR 7, #286). Helpers remain in `src/app/optimiereVorsorge.ts`.
- **[API]** Pure front-end API. Shipped in c96d2b6, 365012c (`src/api/README.md`) and d511b86 (#226). The `needs-triage` status lines are stale.
- **[QFM]** QA feedback mode. Phases 0-4 shipped (34897f9 to d49931c). The contract is in `src/features/qa-feedback/README.md` and its tests; the backend is in ADR-0001.
- **[QFU]** QA follow-up triage/implementer cron. The pipeline was removed on 2026-10-29 (8eb0885; `docs/automation/README.md`).
- **[SEO]** Search/AI discovery. Shipped in f3cc6b7, e45ab6f, 07c7827, 7b0fb01, 93258d9, 599f478, 51b2907, 6782c93, 6266092, e5b96c5 and e22151b. Policy lives in `docs/seo/*`; the rules are pinned by `publicPages.test.tsx` and `routeHead.test.ts`.
- **[SEO-B]** Content brief. Superseded by the shipped `src/features/publicPages/<slug>.body.mdx` and its `publicRouteRegistry.ts` entry. The "Must-include caveats" are pinned by `publicPages.test.tsx`. The `draft` status is stale.
- **[RD]** May 2026 redesign handoff. Each one is superseded by the next; PRs #270-#292 merged. The review-loop playbook is obsolete (8eb0885). The "conventions" are lint rules or AGENTS.md rules.
- **[SIMP]** September 2026 simplification. Shipped in 4803b75 through 2e33ba4 (see `notes/handoff.md`).

## Per-file table

### `.scratch/archive/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| README.md | 1847 | notes | R | Archive convention; `sessions/` rule restates `.gitignore`; moot once `.scratch` is pruned |

### `.scratch/archive/architecture-readability/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| ORCHESTRATOR-PROMPT.md | 5408 | handoff | R | [ARCH] one-shot orchestrator prompt, executed |
| PRD.md | 13552 | PRD | R | [ARCH] |
| Plan.md | 14940 | plan | R | [ARCH] |

### `.scratch/archive/architecture-readability/issues/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| 01-extract-workspace-identity-and-mutation-module.md | 1210 | issue draft | R | [ARCH] |
| 02-centralize-combine-context-construction.md | 1328 | issue draft | R | [ARCH] |
| 03-extract-portfolio-projection-module.md | 1910 | issue draft | R | [ARCH] |
| 04-extract-portfolio-transfer-capital-policy-module.md | 1552 | issue draft | R | [ARCH] |
| 05-extract-portfolio-funding-apportionment-module.md | 1297 | issue draft | R | [ARCH] |
| 06-extract-sparerpauschbetrag-allocation-module.md | 1361 | issue draft | R | [ARCH] |
| 07-thin-portfolio-orchestration-and-clean-comments.md | 1431 | issue draft | R | [ARCH] |
| 08-split-storage-migration-validation-persistence.md | 2393 | issue draft | R | [ARCH] |
| 09-introduce-inventory-product-registry.md | 1657 | issue draft | R | [ARCH] |
| 10-consolidate-shared-inventory-field-primitives.md | 1122 | issue draft | R | [ARCH] |
| 11-modularize-recommender-product-candidate-generation.md | 1393 | issue draft | R | [ARCH] |
| 12-split-recommendation-rules-from-rendering-copy.md | 925 | issue draft | R | [ARCH] |
| 13-align-evidence-and-provenance-presentation.md | 1465 | issue draft | R | [ARCH] |
| 14-refresh-agent-context-docs-and-architecture-comments.md | 1787 | issue draft | R | [ARCH] shipped as 43d5102 (arch-14) |

### `.scratch/archive/group-g-qa/issues/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| 01-onboarding-product-checkbox-unclickable.md | 700 | issue draft | R | [GGA] |
| 02-onboarding-etf-not-a-vertrag.md | 1230 | issue draft | R | [GGA] |
| 03-onboarding-schaetzung-hint-persists.md | 976 | issue draft | R | [GGA] |
| 04-number-field-backspace-cannot-delete-zero.md | 972 | issue draft | R | [GGA] |
| 05-fee-einzelposten-overrides-fondskosten.md | 1379 | issue draft | R | [GGA] |
| 06-onboarding-missing-personal-details-section.md | 1197 | issue draft | R | [GGA] |
| 07-onboarding-inputs-not-persisted.md | 1123 | issue draft | R | [GGA] |
| 08-naechster-euro-scenario-change-no-update.md | 1194 | issue draft | R | [GGA] |
| 09-blocker-wizard-workspace-lost-on-complete.md | 1574 | issue draft | R | [GGA] |
| 10-blocker-clean-slate-guided-setup-writes-singleton.md | 1205 | issue draft | R | [GGA] |
| 11-blocker-combine-mode-renders-exports-singleton-data.md | 1287 | issue draft | R | [GGA] |
| 12-blocker-datenschutz-missing-v2-storage-keys.md | 1300 | issue draft | E | Now a test: `DatenschutzPage.test.tsx` asserts every storage key is listed |
| 13-blocker-rebrand-live-in-public-surfaces.md | 1422 | issue draft | E | Now a test: `src/seo/brandSurface.test.ts` + brand lint |
| 14-risk-combine-grv-kv-undermodeled-multi-bav.md | 1515 | issue draft | R | [GGA] |
| 15-risk-equal-input-compare-skips-bav-basisrente.md | 2033 | issue draft | R | [GGA] |
| 16-risk-transfer-event-ownership-inconsistent.md | 1334 | issue draft | R | [GGA] |
| 17-risk-stale-sparerpauschbetrag-warning-pinned-by-test.md | 1122 | issue draft | R | [GGA] |
| 18-risk-adapter-equivalence-coverage-too-thin.md | 1152 | issue draft | R | [GGA] |
| 19-cannot-add-new-vertraege-after-onboarding.md | 1485 | issue draft | R | [GGA] |
| 20-vergleich-overview-confusing-needs-dashboard.md | 1696 | issue draft | R | [GGA] |
| 21-personal-details-step-ui-incoherent.md | 1451 | issue draft | R | [GGA] |
| 22-eigenes-szenario-only-works-in-vergleich.md | 3640 | issue draft | R | [GGA] wontfix: covered by QA #25 (c7afdc9) |
| 23-assumptions-for-unfilled-products-not-visible.md | 1604 | issue draft | R | [GGA] |
| 24-details-and-export-tab-empty-in-mein-plan.md | 5087 | issue draft | R | [GGA] closed via #27/#28 (ea2065c, 7e8177e) |
| 25-blocker-combine-toolbar-mutates-singleton-scenario.md | 1968 | issue draft | R | [GGA] |
| 26-blocker-combine-share-link-exports-singleton.md | 1667 | issue draft | R | [GGA] |
| 27-blocker-combine-print-report-uses-singleton-profile-grv.md | 2150 | issue draft | R | [GGA] |
| 28-blocker-combine-details-tab-empty-product-table.md | 1712 | issue draft | R | [GGA] |
| 30-blocker-landing-page-overclaims-fair-comparison-invariant.md | 2006 | issue draft | R | [GGA] |
| 31-risk-legacy-single-sided-transfer-events-half-applied.md | 2027 | issue draft | R | [GGA] |
| 32-risk-recommender-confidence-ignores-private-insurance.md | 1279 | issue draft | R | [GGA] |
| 33-risk-byte-identity-tests-assert-cents-closeness.md | 1500 | issue draft | R | [GGA] |
| 34-risk-stale-sparerpauschbetrag-comments.md | 1690 | issue draft | R | [GGA] |
| 35-risk-guided-setup-post-hint-reads-singleton-in-combine.md | 1375 | issue draft | R | [GGA] |
| 36-risk-personal-details-validation-fails-silently.md | 1636 | issue draft | R | [GGA] |
| 37-risk-dirty-dependency-metadata-needs-resolution.md | 1722 | issue draft | R | [GGA] |

### `.scratch/archive/qa-feedback-issues/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| qa-2026-05-06T12-17-32-legal-footer-container.md | 1084 | issue draft | R | [QFI] raw tester report; triaged into qa-followups 01-06 |
| qa-2026-05-06T12-38-13-dashboard-rentenlucke-cta-optimiere.md | 1024 | issue draft | R | [QFI] raw tester report; triaged into qa-followups 01-06 |
| qa-2026-05-06T12-39-48-legal-footer-container.md | 1091 | issue draft | R | [QFI] raw tester report; triaged into qa-followups 01-06 |
| qa-2026-05-06T12-40-43-dashboard-rentenlucke-metric-projected.md | 930 | issue draft | R | [QFI] raw tester report; triaged into qa-followups 01-06 |
| qa-2026-05-06T13-57-13-dashboard-optimieremodal-overview-row-ve.md | 1246 | issue draft | R | [QFI] raw tester report; triaged into qa-followups 01-06 |
| qa-2026-05-06T13-58-05-dashboard-optimieremodal-dialog.md | 1475 | issue draft | R | [QFI] raw tester report; triaged into qa-followups 01-06 |

### `.scratch/archive/scenario-led-portfolio/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| PRD.md | 22407 | PRD | R | [SLP] |
| Plan.md | 31250 | plan | R | [SLP] |
| decisions.md | 17606 | notes | R | Q1-Q10 grilling log, all implemented: modes in `CONTEXT.md` glossary, license audience in `CONTEXT.md`/README, recommender in `recommendations.ts`. Parts superseded (dual landing CTAs, mode-per-workspace -> independent `/vergleich`; equal-input sub-mode dropped, issue 16), so keeping it misleads |

### `.scratch/archive/scenario-led-portfolio/issues/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| 01-v2-schema-types.md | 3919 | issue draft | R | [SLP] |
| 02-v1-to-v2-migration.md | 3932 | issue draft | R | [SLP] |
| 03-portfolio-adapter.md | 7184 | issue draft | R | [SLP] |
| 04-landing-page.md | 2749 | issue draft | R | [SLP] |
| 05-inventory-wizard.md | 3083 | issue draft | R | [SLP] |
| 06-multi-instance-ui.md | 2813 | issue draft | R | [SLP] |
| 07-baseline-and-empty.md | 4392 | issue draft | R | [SLP] |
| 08-portfolio-combine-engine.md | 5976 | issue draft | R | [SLP] |
| 09-evidence-and-confidence-ui.md | 3234 | issue draft | R | [SLP] |
| 10-rules-engine-skeleton.md | 2554 | issue draft | R | [SLP] |
| 11-cap-and-headroom-rules.md | 2481 | issue draft | R | [SLP] |
| 12-next-euro-recommender.md | 5441 | issue draft | R | [SLP] |
| 13-vintage-detection-rules.md | 6491 | issue draft | R | [SLP] |
| 14-three-card-decision-template.md | 3694 | issue draft | R | [SLP] |
| 15-transfer-events-engine.md | 7825 | issue draft | R | [SLP] |
| 16-equal-input-compare-mode.md | 3194 | issue draft | R | [SLP] wontfix; its maintainer decision (single Netto-Belastung anchor) is AGENTS.md rule 7 |
| 17-trigger-router-infrastructure.md | 3008 | issue draft | R | [SLP] wontfix, not planned |
| 18-new-persona-seeds.md | 3596 | issue draft | R | [SLP] wontfix, not planned |

### `.scratch/ci-main-verify-and-audit/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| PR_BODY.md | 2617 | PR body | R | Merged as #441 (86a497d) |

### `.scratch/ci-working-mode/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| PR_BODY.md | 12513 | PR body | R | Merged as #460 (74c3f69); open issue #461 already asks to delete it |

### `.scratch/fix-ertragsanteil-citation/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| PR.md | 2989 | PR body | R | Merged as #455 (0985b5d) |

### `.scratch/fix-ertragsanteil-table/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| PR.md | 3944 | PR body | R | Merged as #439 (e005f90) |

### `.scratch/gate-deploy-on-ci/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| PR_BODY.md | 3335 | PR body | R | Merged as #469 (24ea83b). Owner's call (keep the admin bypass on `verify`) is in the PR #469 body |

### `.scratch/group-g-qa/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| ORCHESTRATOR-HANDOFF-ROUND-2.md | 3949 | handoff | R | [GGQ] |
| ORCHESTRATOR-HANDOFF-ROUND-3.md | 3955 | handoff | R | [GGQ] |
| ORCHESTRATOR-HANDOFF.md | 9990 | handoff | R | [GGQ] |
| WAVE-PLAN-ROUND-2.md | 5411 | plan | R | [GGQ] |
| WAVE-PLAN-ROUND-3.md | 4152 | plan | R | [GGQ] |
| WAVE-PLAN.md | 3974 | plan | R | [GGQ] |
| decisions.md | 6130 | notes | J | **See J list.** Mostly shipped (filters, Lücke-schließen modal, Risiko-Check wording) and partly superseded (0 % inflation default -> 2 %, lead-decisions #3). One live rule is recorded nowhere else (quoted above) |

### `.scratch/group-g-qa/issues/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| 29-blocker-todo-brand-name-placeholder-in-launch-surfaces.md | 2211 | issue draft | E | Now a test: `src/seo/brandSurface.test.ts` + brand lint |
| 38-evidence-promotion-state-race.md | 2487 | issue draft | R | [GGQ] |
| 39-combine-sidebar-edit-collected-fields.md | 2806 | issue draft | R | [GGQ] |
| 40-combine-profile-editor.md | 2358 | issue draft | R | [GGQ] |
| 41-suppress-empty-estimate-badges.md | 2129 | issue draft | R | [GGQ] |
| 42-onboarding-fee-defaults-realistic.md | 2062 | issue draft | R | [GGQ] |
| 43-mode-aware-mein-plan-chrome.md | 2201 | issue draft | R | [GGQ] |
| 44-recommender-visual-ranking-hierarchy.md | 2383 | issue draft | R | [GGQ] |
| 45-add-vertrag-draft-confirm-flow.md | 1734 | issue draft | R | [GGQ] |
| 46-remove-double-plus-on-wizard-add-button.md | 1309 | issue draft | R | [GGQ] |
| 47-standard-netto-belastung-comparison.md | 2811 | issue draft | R | [GGQ] |
| 48-expert-only-inflation.md | 1697 | issue draft | R | [GGQ] |
| 49-luecke-schliessen-modal-recommender.md | 2040 | issue draft | R | [GGQ] |
| 50-recommender-ranking-filters.md | 1677 | issue draft | R | [GGQ] |
| 51-flexibility-and-effort-scoring.md | 2077 | issue draft | R | [GGQ] |
| 52-bav-offer-inputs-and-defaults.md | 1981 | issue draft | R | [GGQ] |
| 53-risiko-check-standard-wording-and-layout.md | 1793 | issue draft | R | [GGQ] |
| 54-mein-plan-lifecycle-chart.md | 2108 | issue draft | R | [GGQ] |
| 55-onboarding-grv-and-planned-children.md | 1854 | issue draft | R | [GGQ] |
| 56-onboarding-wording-and-evidence-confirmation.md | 1247 | issue draft | R | [GGQ] |
| 57-etf-onboarding-details-without-insurance-costs.md | 1452 | issue draft | R | [GGQ] |
| 58-standard-ui-visual-declutter-pass.md | 1800 | issue draft | R | [GGQ] |
| 59-optimiere-vorsorge-backlog.md | 2918 | issue draft | R | [GGQ] closed by d2093b4 (Optimiere B1-B7) |
| 60-onboarding-number-inputs-allow-empty-editing.md | 1575 | issue draft | R | [GGQ] |
| 61-suppress-schaetzung-note-empty-values.md | 1552 | issue draft | R | [GGQ] |
| 62-user-facing-german-umlauts.md | 1588 | issue draft | R | [GGQ] |
| 63-insurance-onboarding-fondskosten-only-effectivkosten.md | 1557 | issue draft | R | [GGQ] |
| 64-rename-beitraege-anpassen-mehr-sparen.md | 1297 | issue draft | R | [GGQ] |
| 65-action-buttons-grow-after-wunschnetto-change.md | 1363 | issue draft | R | [GGQ] |
| 66-luecke-schliessen-include-insurance-offers.md | 1563 | issue draft | R | [GGQ] |
| 67-luecke-schliessen-capital-at-retirement-net.md | 1378 | issue draft | R | [GGQ] |
| 68-als-plan-speichern-does-nothing.md | 1618 | issue draft | R | [GGQ] |

### `.scratch/optimiere-vorsorge/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| ORCHESTRATOR-HANDOFF.md | 11240 | handoff | R | [OV] |
| PRD.md | 16409 | PRD | R | [OV] (status line stale) |
| Plan.md | 17082 | plan | R | [OV] |
| decisions.md | 12878 | notes | R | [OV] Decisions implemented and then retired with the modal, including the non-persisted disclaimer-acknowledge step. Its replacement (/vertrag/:id) keeps neutral framing, pinned by VertragDetailPage.test |

### `.scratch/optimiere-vorsorge/issues/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| B1-beitrag-erhoehen-decision.md | 4698 | issue draft | R | [OV] |
| B2-simulate-contract-decision.md | 4520 | issue draft | R | [OV] |
| B3-audit-flag-atoms.md | 4845 | issue draft | R | [OV] |
| B4-audit-portfolio-aggregator.md | 3755 | issue draft | R | [OV] |
| B5-extract-contract-decision-cards.md | 4540 | issue draft | R | [OV] |
| B6-optimiere-vorsorge-modal.md | 9153 | issue draft | R | [OV] |
| B7-preview-and-verify.md | 4893 | issue draft | R | [OV] |

### `.scratch/pure-frontend-api/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| PRD.md | 30253 | PRD | R | [API] decisions (DTO separation, envelope, rule-year echo, exact numbers) restated in `src/api/README.md` |
| Plan.md | 9681 | plan | R | [API] |

### `.scratch/pure-frontend-api/issues/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| 01-api-envelope-manifest-and-rule-resolution.md | 2399 | issue draft | R | [API] |
| 02-structured-validation-diagnostics.md | 2865 | issue draft | R | [API] |
| 03-tax-api-core-primitives.md | 1508 | issue draft | R | [API] |
| 04-tax-api-salary-payroll.md | 1747 | issue draft | R | [API] |
| 05-tax-api-salary-phase-funding.md | 2514 | issue draft | R | [API] |
| 06-tax-api-retirement-phase-and-tax-mode-diagnostics.md | 1970 | issue draft | R | [API] |
| 07-comparison-api-summary-tracer-bullet.md | 2485 | issue draft | R | [API] |
| 08-comparison-api-detail-levels-and-heavy-results.md | 1824 | issue draft | R | [API] |
| 09-comparison-api-monte-carlo-option.md | 1789 | issue draft | R | [API] |
| 10-pure-compatibility-helpers-for-state-and-share-payloads.md | 1910 | issue draft | R | [API] |
| 11-react-comparison-hook-migrates-to-api-facade.md | 2090 | issue draft | R | [API] |
| 12-api-barrel-documentation-and-executable-examples.md | 2369 | issue draft | R | [API] |

### `.scratch/qa-feedback-mode/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| DECISIONS.md | 9306 | notes | R | [QFM] restated in `src/features/qa-feedback/README.md` + `__tests__`: `?qa=1` sessionStorage flag, in-memory drafts, zero-network. §6's "nothing to protect" premise was superseded by the ADR-0001 Worker |
| PHASE-PLAN.md | 6728 | plan | R | [QFM] |
| PRD.md | 16716 | PRD | R | [QFM] (status line stale) |

### `.scratch/qa-feedback-mode/issues/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| 01-lock-qa-mode-policy-and-target-id-convention.md | 1286 | issue draft | R | [QFM] |
| 02-screenshot-backed-local-qa-tracer-bullet.md | 1679 | issue draft | R | [QFM] |
| 03-privacy-redaction-and-context-opt-ins.md | 1262 | issue draft | R | [QFM] |
| 04-instrument-reusable-ui-targets.md | 1236 | issue draft | R | [QFM] |
| 05-capture-workspace-and-flow-context.md | 1167 | issue draft | R | [QFM] |
| 06-accessible-mobile-safe-composer.md | 1110 | issue draft | R | [QFM] |
| 07-downloadable-feedback-bundle-export.md | 1190 | issue draft | R | [QFM] |
| 08-prefilled-outbound-destinations-without-api-calls.md | 1070 | issue draft | R | [QFM] |
| 09-expand-charts-tables-legal-and-disclaimer-coverage.md | 1220 | issue draft | R | [QFM] |
| 10-harden-no-network-and-inert-disabled-guarantees.md | 1459 | issue draft | E | Now tests: `qa-feedback/__tests__/no-network-e2e`, `inert*.test.tsx`, plus the frontend no-network lint |
| 11-german-severity-labels.md | 1291 | issue draft | R | [QFM] |
| 12-computed-headline-from-context.md | 1916 | issue draft | R | [QFM] |
| 13-finer-selection-granularity.md | 2533 | issue draft | R | [QFM] |
| 14-local-issue-file-export.md | 2924 | issue draft | R | [QFM] |
| 15-keyboard-shortcut-qa-toggle.md | 2257 | issue draft | R | [QFM] |
| 16-instrument-remaining-fields-and-cards.md | 7481 | issue draft | R | [QFM] |
| 17-popups-and-modals-selectable.md | 7935 | issue draft | R | [QFM] |
| 18-temporary-footer-button-to-activate-qa.md | 7884 | issue draft | R | [QFM] |

### `.scratch/qa-followups/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| PRD.md | 1922 | notes | R | [QFU] |
| RUNBOOK-implementer.md | 30309 | handoff | R | [QFU] cron prompt for the retired pipeline |
| RUNBOOK.md | 12814 | handoff | R | [QFU] cron prompt for the retired pipeline |

### `.scratch/qa-followups/issues/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| 01-redundant-legal-footer-disclaimer.md | 3546 | issue draft | R | Fixed: one LegalFooter (#321, 450d4f3; 0413f2d) |
| 02-optimiere-cta-overflow-on-wide-viewport.md | 4056 | issue draft | R | Fixed in #30 (5b8a616) |
| 03-duplicate-of-01-legal-footer-redundancy.md | 1311 | issue draft | R | Fixed: one LegalFooter (#321, 450d4f3; 0413f2d) |
| 04-expand-grv-abbreviation-on-rentenlucke-headline.md | 3291 | issue draft | R | Obsolete: the Rentenlücke dashboard and Optimiere modal were replaced (#286, simplification 4803b75); GitHub #14/#19/#115 closed |
| 05-optimiere-overview-row-raw-atom-ids.md | 5678 | issue draft | R | Fixed in #33 (0c5d018) |
| 06-optimiere-modal-needs-broader-product-coverage.md | 4657 | issue draft | R | Obsolete: the Rentenlücke dashboard and Optimiere modal were replaced (#286, simplification 4803b75); GitHub #14/#19/#115 closed |

### `.scratch/seo-geo-discovery/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| PRD.md | 30339 | PRD | R | [SEO] implementation decisions pinned by tests (disclaimer, Stand line, JSON-LD matches visible content) or in `docs/seo/*` |

### `.scratch/seo-geo-discovery/briefs/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| altersvorsorgedepot-rechner.md | 6424 | notes | R | [SEO-B] |
| altersvorsorgeprodukte-vergleichen.md | 7533 | notes | R | [SEO-B] |
| basisrente-rechner.md | 6250 | notes | R | [SEO-B] |
| bav-rechner.md | 6468 | notes | R | [SEO-B] |
| etf-vs-bav.md | 7143 | notes | R | [SEO-B] |
| private-rentenversicherung-rechner.md | 6600 | notes | R | [SEO-B] |
| rente-netto-berechnen.md | 6713 | notes | R | [SEO-B] |
| rentenluecke-rechner.md | 8125 | notes | R | [SEO-B] |
| riester-rechner.md | 6660 | notes | R | [SEO-B] |
| riester-vs-altersvorsorgedepot.md | 6881 | notes | R | [SEO-B] |

### `.scratch/seo-geo-discovery/issues/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| 01-lock-seo-scope-architecture-decisions.md | 2576 | issue draft | R | [SEO] decisions folded into PRD/`docs/seo/`, shipped |
| 02-tracer-bullet-rentenluecke-rechner.md | 13175 | issue draft | R | [SEO] f3cc6b7 |
| 03-homepage-seo-upgrade.md | 10353 | issue draft | R | [SEO] 07c7827 |
| 04-topic-cluster-bav-etf.md | 7391 | issue draft | R | [SEO] 7b0fb01 |
| 05-topic-cluster-subsidized-pension-paths.md | 6834 | issue draft | R | [SEO] 93258d9 |
| 06-topic-cluster-basisrente-private-rv.md | 6031 | issue draft | R | [SEO] 599f478 |
| 07-topic-cluster-portfolio-planner-rente-netto.md | 7242 | issue draft | R | [SEO] 51b2907 |
| 08-open-graph-social-cards.md | 5957 | issue draft | R | [SEO] 6782c93 |
| 09-cloudflare-managed-robots-content-signals.md | 6559 | issue draft | R | [SEO] `docs/seo/crawler-policy.md` |
| 10-llms-txt-and-llms-full-txt.md | 5757 | issue draft | R | [SEO] 6266092, `docs/seo/llms-txt.md` |
| 11-measurement-setup-ai-prompt-lab.md | 6239 | issue draft | R | [SEO] e5b96c5, `docs/seo/measurement.md`, `ai-prompt-lab.md` |
| 12-statutory-rule-year-update-checklist.md | 6000 | issue draft | E | Now a guard: rule-year rollover guard (#452, eebc24d), plus `docs/seo/yearly-update-checklist.md` |
| 13-topic-preselection-deep-link.md | 11696 | issue draft | R | [SEO] e45ab6f |

### `.scratch/types-node-26/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| PR_BODY.md | 2465 | PR body | R | Merged as #466 (68888a6) |

### `.scratch/vitest-5/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| PR_BODY.md | 4206 | PR body | R | Merged as #467 (8a8e27a) |

### `./`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| AGENT_READABILITY_REFACTOR_PLAN.md | 25583 | plan | R | Self-marked SUPERSEDED -> `CONTEXT.md`; phases 0-11 shipped (21bdef3) |

### `docs/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| architecture-refactor-session-briefs.md | 14786 | plan | R | Self-marked SUPERSEDED; header names the shipped module for each of sessions 1-6 |
| finanzfluss-avd-frontend-audit.md | 3575 | audit | R | Shipped as `AvdContributionField` Eigenbeitrag input (#366, 64b03d0) |

### `docs/plans/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| input-followups-glm-review.md | 12710 | review | R | Review input, self-declared as folded into `input-followups.md` |
| input-followups.md | 16937 | plan | R | All 3 plans implemented (in-file status). **Before deleting, file issues for untracked items:** `grvCard.ts` still hard-codes DRV/GRV for Versorgungswerk/Beamten/none baselines; scenario-library harmonisation; household/church-tax scope decision |

### `docs/redesign/avd-audit-mockups/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| README.md | 2351 | notes | R | Index of HTML mockups; implemented in #366 |
| implementation-plan.md | 37658 | plan | R | Implemented (#366, 64b03d0); 'noch nichts implementiert' is stale. Engine cross-checks live in AVD tests |

### `docs/redesign/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| handoff-pr10-onwards.md | 33647 | handoff | R | [RD] |
| handoff-pr11-onwards.md | 25432 | handoff | R | [RD] |
| handoff-pr12-onwards.md | 30263 | handoff | R | [RD] |
| handoff-pr2-onwards.md | 10071 | handoff | R | [RD] |
| handoff-pr3-onwards.md | 14142 | handoff | R | [RD] |
| handoff-pr5-onwards.md | 19481 | handoff | R | [RD] |
| handoff-pr7-onwards.md | 29347 | handoff | R | [RD] |
| handoff-pr8-onwards.md | 33568 | handoff | R | [RD] |
| handoff-pr9-onwards.md | 33828 | handoff | R | [RD] |
| implementation-plan.md | 22597 | plan | R | May 2026 redesign PR 0-12, merged #270-#292. Locked decisions are in code/tests (neutral recommender framing pinned in `RecommenderCard.test.tsx`) and AGENTS.md. The 'No CTAs' rule is **superseded** by simplification/implementation-plan.md |

### `docs/redesign/simplification/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| implementation-plan.md | 23960 | plan | J | **See J list.** Sequence/ownership/acceptance sections are done (handoff.md); keep only the precedence line and the Product decisions table |

### `docs/redesign/simplification/notes/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| handoff.md | 6375 | handoff | R | [SIMP] commits 4803b75-2e33ba4; known limitations in `docs/context/ui.md` (employment reconstruction, blocked total) and `CONTEXT.md` (undo) |
| lead-decisions.md | 7913 | notes | J | **See J list.** Most items are cited by code comments ("lead decision ..." in portfolioState, contractDraft, PrintReport, csvExport, VergleichJourneyPage) and implemented. Integration backlog and browser findings are resolved (handoff.md) |
| state-contract.md | 94262 | notes | R | [SIMP] see the state-contract section below (everything except §2.4) |
| state-contract.md §2.4 (claim) | — | decision | J | Keep compatible schema changes additive at `schemaVersion` 2, because any client that sees a higher version rejects the payload and loses the user's data on downgrade. The tests pin the rejection, not when to bump. Preserved beside the constant: `src/storage.ts` `CURRENT_VERSION_V2` docstring (#510 review). |
| ui-journey-map.md | 56987 | notes | R | [SIMP] Phase-0 UI field map. §4 copy now in components / `src/content/copy`; §5 open questions answered in lead-decisions.md |
| ui-props.md | 30156 | notes | R | [SIMP] restates prop types/docstrings (`src/ui/UnknownNumberField.tsx`, `mein-plan/`, `alternativen/`); 2C/2B integration issues resolved |

### `docs/redesign/simplification/reference/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| astra-review.md | 9328 | review | R | [SIMP] mockup-review inputs; findings folded into revision-notes and the plan |
| fable-review.md | 22782 | review | R | [SIMP] mockup-review inputs; findings folded into revision-notes and the plan |
| original-audit.md | 26259 | audit | R | [SIMP] background input to the plan |
| review-synthesis.md | 3769 | review | R | [SIMP] mockup-review inputs; findings folded into revision-notes and the plan |
| revision-notes.md | 3260 | review | R | [SIMP] mockup-review inputs; findings folded into revision-notes and the plan |

### `docs/redesign/simplification/reviews/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| astra-novice-review.md | 20410 | review | R | [SIMP] UI reviews; findings fixed in d810ea5, ddfc203, 0abaf77 (per handoff.md) |
| fable-5-1-novice-review.md | 10991 | review | R | [SIMP] UI reviews; findings fixed in d810ea5, ddfc203, 0abaf77 (per handoff.md) |
| final-surface-recheck.md | 9521 | review | R | [SIMP] UI reviews; findings fixed in d810ea5, ddfc203, 0abaf77 (per handoff.md) |
| final-surface-sweep.md | 15773 | review | R | [SIMP] UI reviews; findings fixed in d810ea5, ddfc203, 0abaf77 (per handoff.md) |

### `docs/redesign/simplification/`

| File | Bytes | Kind | Class | Replacement or rationale |
|---|---:|---|---|---|
| start-here.md | 1674 | handoff | R | [SIMP] one-shot session prompt, executed |
