# Claims: vendored skills, skills lock, docs/agents, docs/automation, BACKLOG (#510)

Summary: 71 rows, 59 R / 3 E / 9 J. All 30 `.agents/skills/**` files are R: they are unmodified copies of `mattpocock/skills`. `git log ef8114d -- .agents/skills` shows the single vendoring commit 61d3e94, and nothing in them mentions the repo.
J claims worth keeping (repo-specific, not stated elsewhere): (a) GitHub Issues is the only tracker: no new `.scratch/<slug>/issues/*.md`, and `.scratch/` is read-only history (docs/agents/issue-tracker.md). (b) Issues published by skills default to `needs-triage`. (c) Topic deep-link preselection extends `src/seo/publicRouteRegistry.ts` `preselection` rather than adding a new keyspace (BACKLOG P3). (d) Treat `docs/portfolio-schema-design.md` as binding for instance ids and baseline semantics, and re-check `LEGAL_IMPLEMENTATION_AUDIT_2026.md` before changing rules or tax logic (BACKLOG Watchlist).
BACKLOG.md is mostly roadmap. Its open items belong in GitHub Issues. Several items are stale (multi-instance, recommender and Beitragsfrei have shipped) or contradict the tracker doc (the `.scratch` PRD workflow). The disclaimer-guardrail line is E and is already covered by tests.

Sizes come from `git cat-file -s ef8114d:<path>`. Class key: R = restates code, config, git history or an upstream doc (delete). E = mechanically enforceable. J = judgment (keep if concise).

## .agents/skills/** (vendored from github mattpocock/skills, pinned in skills-lock.json)

| File | Bytes | Section / claim | Class | Replacement check or deletion rationale |
|---|---|---|---|---|
| .agents/skills/caveman/SKILL.md | 1916 | Whole file: terse-output persona, persistence, rules, auto-clarity exception | R | Upstream `skills/productivity/caveman/SKILL.md`. It has no repo content and is not an engineering skill. Reinstall with `npx skills add mattpocock/skills` when needed. |
| .agents/skills/diagnose/SKILL.md | 7163 | Phases 1-6 (feedback loop, reproduce, hypothesise, instrument, fix + regression test, cleanup) | R | Upstream `skills/engineering/diagnose/SKILL.md`. It is generic, with no repo commands. The repo's actual regression-test rule is AGENTS.md rule 10. |
| .agents/skills/diagnose/scripts/hitl-loop.template.sh | 1164 | HITL step/capture bash template | R | Upstream asset of the diagnose skill. It is not prose and not repo-specific. (This is the 30th file, a `.sh` beside the 29 `.md` files.) |
| .agents/skills/grill-me/SKILL.md | 635 | Interview the user until the decision tree is resolved | R | Upstream `skills/productivity/grill-me/SKILL.md`. |
| .agents/skills/grill-with-docs/SKILL.md | 3552 | Domain awareness, file structure, glossary challenge, inline CONTEXT.md and ADR updates | R | Upstream `skills/engineering/grill-with-docs/SKILL.md`. Its example trees are generic, and the repo layout is restated in docs/agents/domain.md. |
| .agents/skills/grill-with-docs/ADR-FORMAT.md | 2766 | ADR template, numbering, when to offer an ADR | R | Upstream companion file. The repo's own ADR precedent is `docs/adr/0001-0003`. |
| .agents/skills/grill-with-docs/CONTEXT-FORMAT.md | 3145 | CONTEXT.md structure, rules, single vs multi-context | R | Upstream companion file. Its examples (Ordering/Billing/Fulfillment) are not this domain, and the repo's real glossary is `CONTEXT.md`. |
| .agents/skills/improve-codebase-architecture/SKILL.md | 5140 | Glossary, explore, present candidates, grilling loop | R | Upstream `skills/engineering/improve-codebase-architecture/SKILL.md`. |
| .agents/skills/improve-codebase-architecture/DEEPENING.md | 2565 | Dependency categories, seam discipline, replace-don't-layer testing | R | Upstream companion file. |
| .agents/skills/improve-codebase-architecture/INTERFACE-DESIGN.md | 2725 | Parallel sub-agent interface designs, compare, recommend | R | Upstream companion file. |
| .agents/skills/improve-codebase-architecture/LANGUAGE.md | 3804 | Module/interface/depth/seam vocabulary, rejected framings | R | Upstream companion file. It duplicates tdd/deep-modules.md conceptually. |
| .agents/skills/setup-matt-pocock-skills/SKILL.md | 6861 | Installer: explore, ask, write the `## Agent skills` block and `docs/agents/*` | R | Upstream one-shot setup skill. Its output already exists (AGENTS.md@ef8114d:273 and docs/agents/*), so re-running it is unnecessary. |
| .agents/skills/setup-matt-pocock-skills/domain.md | 1986 | Template for docs/agents/domain.md | R | Upstream template. A diff against docs/agents/domain.md shows only the multi-context parts removed. |
| .agents/skills/setup-matt-pocock-skills/issue-tracker-github.md | 1065 | `gh issue` command recipes | R | Upstream template, which also restates `gh issue --help`. |
| .agents/skills/setup-matt-pocock-skills/issue-tracker-gitlab.md | 1545 | `glab` recipes | R | Upstream template. Not applicable here, because the repo uses GitHub. |
| .agents/skills/setup-matt-pocock-skills/issue-tracker-local.md | 838 | Local markdown tracker template | R | Upstream template. It contradicts the repo convention (docs/agents/issue-tracker.md forbids new `.scratch` issue files). |
| .agents/skills/setup-matt-pocock-skills/triage-labels.md | 1045 | Label mapping template | R | Upstream template. The repo copy is docs/agents/triage-labels.md. |
| .agents/skills/tdd/SKILL.md | 4395 | Philosophy, horizontal-slice anti-pattern, tracer bullet, red-green-refactor checklist | R | Upstream `skills/engineering/tdd/SKILL.md`. |
| .agents/skills/tdd/deep-modules.md | 1239 | Deep vs shallow modules | R | Upstream companion file (Ousterhout). |
| .agents/skills/tdd/interface-design.md | 653 | Testable interfaces | R | Upstream companion file. |
| .agents/skills/tdd/mocking.md | 1481 | Mock only at system boundaries | R | Upstream companion file. |
| .agents/skills/tdd/refactoring.md | 387 | Refactor candidate list | R | Upstream companion file. |
| .agents/skills/tdd/tests.md | 1640 | Good vs bad tests | R | Upstream companion file. The repo's real test constraints are oracle and baseline rules (AGENTS.md rule 8). |
| .agents/skills/to-issues/SKILL.md | 3177 | Vertical slices, quiz user, publish, issue template | R | Upstream `skills/engineering/to-issues/SKILL.md`. The tracker binding is in docs/agents/issue-tracker.md. |
| .agents/skills/to-prd/SKILL.md | 2800 | PRD template, publish to tracker | R | Upstream `skills/engineering/to-prd/SKILL.md`. |
| .agents/skills/triage/SKILL.md | 4883 | Roles/state machine, show attention queue, triage notes, needs-info template, AI-disclaimer prefix | R | Upstream `skills/engineering/triage/SKILL.md`. The label strings are mapped in docs/agents/triage-labels.md. |
| .agents/skills/triage/AGENT-BRIEF.md | 6243 | Durable, behavioural agent briefs; template and examples | R | Upstream companion file. Its examples (`src/triage/handler.ts`) are not this repo. |
| .agents/skills/triage/OUT-OF-SCOPE.md | 4282 | `.out-of-scope/` knowledge base format | R | Upstream companion file. `.out-of-scope/` does not exist at ef8114d, so the guidance is unused here; `wontfix` plus an issue comment covers the same purpose. |
| .agents/skills/write-a-skill/SKILL.md | 3056 | Skill structure, description requirements, review checklist | R | Upstream `skills/productivity/write-a-skill/SKILL.md`. |
| .agents/skills/zoom-out/SKILL.md | 430 | Give a higher-level map of the code area | R | Upstream `skills/engineering/zoom-out/SKILL.md`. |

## skills-lock.json

| File | Bytes | Section / claim | Class | Replacement check or deletion rationale |
|---|---|---|---|---|
| skills-lock.json | 3000 | 12 skills: source `mattpocock/skills`, skillPath, computedHash | E | A machine-readable lockfile, not prose. The hashes make drift in the vendored copies checkable (`npx skills` verify/update). If `.agents/skills/` is deleted, delete this file too, or keep it as the install manifest and gitignore the vendored copies. It carries no claims for agents to read. |

## docs/agents/*.md

| File | Bytes | Section / claim | Class | Replacement check or deletion rationale |
|---|---|---|---|---|
| docs/agents/domain.md | 1304 | "Before exploring read CONTEXT.md and docs/adr/; proceed silently if absent" | R | A trimmed copy of the upstream `setup-matt-pocock-skills/domain.md`. Both files exist at ef8114d. |
| | | Single-context file tree | R | Restates the repo tree (`CONTEXT.md` at root, `docs/adr/0001-0003`). |
| | | Use glossary vocabulary; flag ADR conflicts | R | Verbatim upstream text, also stated in grill-with-docs and improve-codebase-architecture. |
| docs/agents/issue-tracker.md | 2139 | Repository `PeterHartwieg/Rentenrechner` plus tracker URL | R | Restates `git remote -v` and the root AGENTS.md line "Issues live in GitHub Issues for `PeterHartwieg/Rentenrechner`". |
| | | Common operations (connector or `gh issue create/view/edit/comment`) | R | Upstream `issue-tracker-github.md` and `gh --help`. |
| | | One issue per independently actionable bug/enhancement/PRD/slice | R | Restates the upstream to-issues and to-prd skills. |
| | | Long briefs go in the issue body or comments, never local markdown. `.scratch/` is read-only history: no new `.scratch/<feature>/issues/*.md` | J | **Repo-specific; keep (1-2 lines).** It reverses the older local-file workflow (commit cbe08b3) and is the only text telling agents that `.scratch/` is frozen. BACKLOG.md still contradicts it. Could become E later: a test failing on new files under `.scratch/*/issues/`. |
| | | AI-triage comments start with "This was generated by AI during triage." | R | Upstream `triage/SKILL.md:13`. |
| | | "Publish to the issue tracker" means a GitHub issue labelled `needs-triage` unless told otherwise | J | Repo-specific default (upstream only says "Create a GitHub issue"). Keep as one line. |
| docs/agents/triage-labels.md | 1165 | Five-role to label mapping table (identity mapping) | R | Upstream template with the right-hand column left identical. Verifiable with `gh label list`, and the root AGENTS.md@ef8114d:281 restates it. |
| | | Every triaged issue carries exactly one state label | E | Mechanically checkable: a scheduled `gh issue list --json labels` check or a label-sync Action. No such check exists today. |
| | | Use GitHub `bug`/`enhancement` alongside the state label | J | Minor repo convention. Could merge into the issue-tracker line above. |

## docs/automation/README.md

| File | Bytes | Section / claim | Class | Replacement check or deletion rationale |
|---|---|---|---|---|
| docs/automation/README.md | 1340 | Purpose: one portable doc per automation; YAML lives in `.github/workflows/` | J | Low value. The workflow path is GitHub-mandated (R), and "portable" is the owner's preference. Delete along with the folder if it stays empty. |
| | | Old agent pipeline and calculation-review toolchain removed 2026-10-29, recoverable from git | R | Git history: 8eb0885, 6fc2ae8, 41e32df (#438). |
| | | "Current automations: None" | R | Restates `.github/workflows/`. It is also misleading: `main-verify.yml`, `pr-verify.yml` and `property-sweep.yml` exist at ef8114d. |
| | | How to add a new automation (6 steps) | J | Generic process advice with no repo content. It doesn't justify a file while no automation exists; drop it. |

## BACKLOG.md

| File | Bytes | Section / claim | Class | Replacement check or deletion rationale |
|---|---|---|---|---|
| BACKLOG.md | 18395 | Header: shipped work in `git log`, closed PRDs move to `.scratch/archive/` | R | The first half restates git history. The archive half contradicts docs/agents/issue-tracker.md (GitHub Issues is canonical). |
| | | "Where work lives": `.scratch/<slug>/PRD.md` plus numbered issue files | R | Contradicted by docs/agents/issue-tracker.md ("Do not create new `.scratch/<feature>/issues/*.md`"). This is the main stale instruction. Delete. |
| | | Run `npm run repo:stats` before large work, `npm run verify` after | R | Restates package.json scripts and the root AGENTS.md Commands section. |
| | | Active PRDs table (qa-feedback-mode, group-g-qa, pure-frontend-api) | R | Status mirrors `.scratch/*` and belongs in GitHub Issues labels (`needs-triage`, etc.). |
| | | Research references list | R | A file listing (`ls *_RESEARCH.md`, `docs/user-scenarios.md`, `docs/context/`). |
| | | Publication polish (donation UI, commercial-license page, PDF polish, logo, landing copy, i18n) | R | Roadmap items, not agent instructions. Move them to GitHub Issues (`enhancement`). |
| | | License-tier: revisit before pro-only features; record in COMMERCIAL_LICENSE.md | R | Restates the root AGENTS.md rule 9 (license posture) and COMMERCIAL_LICENSE.md. |
| | | Privacy analytics (Plausible/Umami) and frontend error tracking | R | Covered by the root AGENTS.md rule 2 (an ADR first) and the no-network lint. The bullet proposes something that rule blocks. |
| | | Decision views and UX expansion (11 bullets) | R | Duplicates the P2 list almost verbatim. "More trigger flows" cites `WIZARD_REGISTRY`/`PATH_OPTIONS`, which the P3 bullet says were removed and which are absent from `src` at ef8114d. Stale. |
| | | Backend deferred, stack candidates, OCR, sync, license endpoint | R | Stale "frontend-only" framing: ADR-0001 (qa-submission) and ADR-0002 (simulate API worker) already sanction backends. The governing rule is the root AGENTS.md rule 2. |
| | | Analytical/publishing (heatmap, buffer, real estate, multi-ETF) | R | Duplicated verbatim under "Group F". |
| | | Scenario coverage gaps and the suggested 5-step order | R | Steps 1-3 have shipped (combine-mode workspace, `rentenrechner-state-v2`, portfolio simulation). History, not guidance. |
| | | P1 foundation (10 bullets incl. multi-instance schema plan, recommender, cap engine) | R | Mostly shipped: multi-instance/v2 storage (`App.workspace-persistence.test.tsx`), the recommender, and `portfolioFunding.ts` caps. The schema plan restates `docs/portfolio-schema-design.md`. Move any open items to Issues. |
| | | P2 decision views and UX (17 bullets) | R | Roadmap, partly duplicating "Open themes". Move to GitHub Issues. |
| | | Group G follow-up: Beitragsfrei engine support, re-enable `beitragsfreiWhatIf` | R | Stale: `src/app/contractDecisions.ts:1225` already pushes `beitragsfreiWhatIf` into the decision list, and `whatIfPreview.ts` uses it. |
| | | P3 support work (ad-hoc savings, recommendation rule engine, returnee, guarantee seeker) | R | Roadmap. The "rule engine (e.g. `src/app/recommendations.ts`)" item is stale because that file exists. |
| | | P3 trigger mapping: extend `publicRouteRegistry.ts` `preselection` (read via `resolveTopicPreselection`) instead of inventing a new keyspace | J | **Repo-specific design direction; keep one line** (e.g. in docs/context/ui.md). The mechanics are R (code), but "prefer extending X over a new keyspace" is judgment and is written nowhere else. |
| | | Group F later analytical work | R | Duplicate of "Analytical/publishing". |
| | | Watchlist: no blockers; re-check `LEGAL_IMPLEMENTATION_AUDIT_2026.md` and research notes before touching rules, tax or payout logic | J | **Repo-specific; keep as one line** next to the root AGENTS.md rule 4. "No active blockers" is a point-in-time status (R/stale). |
| | | Keep `docs/user-scenarios.md` and BACKLOG in sync | J | Becomes moot once BACKLOG moves to Issues. Drop it. |
| | | Monte Carlo shipped (`src/engine/monteCarlo.ts`, `MonteCarloPanel.tsx`) | R | Restates code and git history. |
| | | Oracle safety net: `docs/golden-coverage-audit.md`; do not tidy goldens | R | Restates the root AGENTS.md rule 8. Keep only a pointer to the audit doc if rule 8 lacks one. |
| | | `docs/portfolio-schema-design.md` is binding for instance ids, baseline-vs-what-if and the v1 to v2 migration | J | **Repo-specific authority claim; keep one line.** It is not stated in the root AGENTS.md. (The parenthetical "update it (not in PRs)" is unclear; drop it.) |
| | | Disclaimer guardrail: banner session-only (`sessionStorage`), first child of `#print-report`, first section of `buildExportCsv` | E | Already enforced: `src/utils/csvExport.test.ts:405,416` (disclaimer-first CSV, also for two instances), `src/Calculator.readiness-export.test.tsx:112` (`pr-disclaimer` first child), and the disclaimer-placement lint/test named in the root AGENTS.md. It also restates the root AGENTS.md rule 1. The `sessionStorage`-only banner could be an explicit test on `DisclaimerBanner.tsx` if none exists. |
