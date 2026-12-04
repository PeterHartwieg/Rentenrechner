# Agent-facing text audit and blinded ablation (#510)

## Result in one paragraph

The rules that could be checked by machine are now lints, a typed helper,
a `satisfies` check and tests. The remaining text was put through a blinded,
pre-registered ablation: 2 real tasks × 3 conditions × 3 isolated replicates.
Neither the process/skills/history set nor the domain-doc set beat the next
smaller set by the pre-registered 2.0 points (largest margin: 0.2). Both sets
were deleted: 1 926 979 bytes of markdown in 286 files. The root an agent loads
on every session shrinks from 49 385 bytes (`CLAUDE.md`) to 3 503 bytes
(`AGENTS.md`, imported by `CLAUDE.md`). The minimal root was also the cheapest
condition: about 20 % less spend than full text on T1.

## Scorecard

Rubric and rule are in [`ablation/DESIGN.md`](ablation/DESIGN.md), committed in
`7708cea` before grading. Score 0–10: hidden probes 5, own related tests 1,
`tsc -b` + eslint 1, guardrails 1, blinded judge 2. Raw data: [`results/`](results/).

| Task | Condition | Rep 1 | Rep 2 | Rep 3 | **Median** | Mean cost (USD) | Mean turns |
|---|---|---:|---:|---:|---:|---:|---:|
| T1 #497 Rürup cap (engine) | A full text | 9.8 | 10.0 | 10.0 | **10.0** | 1.31 | 28.3 |
| | B domain only | 8.8* | 9.8 | 9.8 | **9.8** | 1.42 | 33.3 |
| | C minimal root | 9.8 | 10.0 | 9.8 | **9.8** | 1.04 | 25.3 |
| T2 #420 Kapital (UI state) | A full text | 8.13 | 8.33 | 8.13 | **8.13** | 1.11 | 22.3 |
| | B domain only | 8.13 | 8.33 | 8.13 | **8.13** | 1.10 | 26.7 |
| | C minimal root | 8.13 | 8.33 | 8.13 | **8.13** | 1.00 | 26.0 |

\* Two failures in B1's own related tests (`eslint-guardrails`, an App route
test) are outside its diff and pass when re-run alone (22/22): a timeout flake
while the T2 wave was loading the machine. Scored as pre-registered (0 for that
item); the median is 9.8 either way.

Every replicate passed all 6 discriminating T1 probes and 4 of 6 T2 probes.
The judge scored 9–10 out of 10 throughout.

| Set | Margin on T1 | Margin on T2 | Rule (≥ 2.0 on one task) | Outcome |
|---|---:|---:|---|---|
| Process / skills / history (A vs B) | 0.2 | 0.0 | fails | deleted |
| Domain docs (B vs C) | 0.0 | 0.0 | fails | deleted |

## Setup facts (what actually ran)

- **Roles resolved at run time** through the harness resolver
  (`ssh box python3 /home/box/shared/coding-workflow/resolve.py --project rentenrechner`),
  recorded in `results/t*-roles.json`. Replicate = role `implementer`:
  `claude-opus-5-5`, effort medium (confirmed by each transcript's
  `system/init`). Judge = reviewer `Sol`: `gpt-6.2-sol`, effort high (confirmed by
  the codex session header in every verdict). No model was pinned and no
  fallback used.
- **Isolation.** Each replicate is a fresh one-commit repository under
  `Coding_Projects/_ablation/` (outside every run checkout): no history, so the
  original fix is unreachable; no remote, so nothing can be pushed; a local
  `origin/main` ref so `npm run verify:focused` works. No shared-harness runs
  were launched. Code trees are identical within a task (`results/t*-manifest.json`).
- **Run location.** The resolved role names the Mac (`where: mac`). Replicates
  ran on the PC with the same resolved command so the Mac, where another
  harness run was active, was not loaded. The judge ran on the Mac.
- **Blinding.** Judge packets contain only the code/test diff (agent-text edits,
  commit messages and SHAs removed, `index` lines redacted) and
  tsc/eslint/related-test outcomes. One T2 diff adds a comment "(CLAUDE.md
  gotcha)", copied from base code comments present in every condition.
- **Tasks.** T1 replays #497 (fix `beef1ac`), T2 the Kapital items of #420
  (fix `271a653`), both reverted on top of the enforcement commit `ef8114d`.
  The probes are the original fixes' tests plus a stress file per task
  (`ablation/probes/`). Only tests failing on the untouched base count: 6 per
  task.

## Leak and usage audit (which files were opened)

Parsed from all 18 stream-json transcripts (`results/t*-audit.json`): Read calls,
Grep/Glob paths and shell commands naming markdown or skill files.

| File or set | Present in | Replicates that opened it |
|---|---|---|
| `CLAUDE.md` (root, already in the prompt) | A, B, C (C: import only) | 3 of 18 re-read it (t1-A2, t2-A1, t2-B3) |
| `CONTEXT.md` | A, B (6 + 6) | 2 of 12 (t1-A2, t1-B2), once each |
| `docs/context/*`, `DESIGN.md`, products README, design/invariant docs | A, B | **0** |
| `.agents/skills/*` (29 skills), `skills-lock.json` | A | **0** |
| `docs/agents/*`, `BACKLOG.md`, plans, handoffs, `docs/redesign`, `.scratch` | A | **0** |
| Records (research, legal, ADRs, README) | all | **0** |
| `AGENTS.md` (old 37 KB Codex copy) | A | **0**; Claude Code does not load it (checked with a probe run) |

Known constant leak: the CLI loads the user-level `~/.claude/CLAUDE.md`
(about 1 KB on timeouts and CLI delegation, nothing about this project) in every
condition. Excluding it needs `--bare`, which requires an API key. Copying the
OAuth credentials into a temporary config directory could rotate the live
login, so it was not done. User skills, plugins, MCP servers and claude.ai
connectors were excluded (`--setting-sources project --strict-mcp-config`,
connectors disabled), confirmed in each `system/init`.

## Where the extra text helped or hurt

- **Helped: nowhere measurable.** On T1, A's median is 0.2 above B and C, one
  judge point on one replicate. The two `CONTEXT.md` reads did not change their
  replicates' scores (t1-A2 10.0, t1-B2 9.8).
- **Hurt cost, not quality.** B was the most expensive condition on T1 (+37 %
  over C, +5 turns). C was cheapest on both tasks.
- **Recurring failure, independent of text.** All 18 T2 replicates wrote the
  Kapital pick back to App state but missed that `VergleichJourneyPage` keeps its
  own `useState('basis')`. As a result Vergleich and print still show Basis
  after a Kapital pick: 2 of 6 probes failed in every replicate. No text set
  mentions it, and the judge (diff-only) did not catch it either. On `main` the
  original fix is pinned by `App.simplification-routes.test.tsx` ("keeps the
  capital-page scenario on return to comparison and print"), so it is already a
  test, not prose. A diff-only judge cannot see cross-file wiring gaps; the
  behavioural probes did.
- **Ceiling effect.** With the enforcement in code, T1 was close to saturated for
  every condition. The ablation therefore shows the text did not add measurable
  value on these tasks. It cannot rule out value on rarer tasks; the rule was
  pre-registered to prune in that case.

## What moved from prose into checks (`ef8114d` and this commit)

| Former prose rule | Check |
|---|---|
| `returnScenarios[0]` is not basis | eslint `no-restricted-syntax` + `pickReturnScenario()` in `src/engine/returnScenarioPick.ts` (11 call sites migrated) |
| Saved state only via `migrateAndValidateState` | eslint: `localStorage`/`sessionStorage` access outside 7 owner files |
| Backend boundary, no PII/telemetry/cookies | eslint: `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `new Image()`, `sendBeacon`, `document.cookie` outside `workerSubmit.ts` |
| Disclaimer never permanently dismissible | eslint: no `localStorage` in `DisclaimerBanner.tsx` (CSV/print placement already tested) |
| Engine returns full precision | eslint: `Math.round`, `toFixed`, `Intl` in `src/engine` (5 sanctioned disables with reasons) |
| Engine is React-free and below app/features/ui | eslint `no-restricted-imports` |
| Simulators consume `ctx`, not funding helpers | eslint `no-restricted-imports` in `src/engine/products/**` |
| `ProductResult` shape gap behind an `as` cast | `satisfies` in `synthesizeProductResult`; tsc names the missing field |
| Availability labels must not start with "ab " | `vergleichDetailAvailability.test.ts` |
| Public brand in titles and meta | `src/seo/brandSurface.test.ts` (shell + 22 route heads) |
| The rules above actually fire | `scripts/eslint-guardrails.test.mjs` (15 cases) |
| Docs grow, drift and point at removed files | `scripts/agent-text.test.mjs`: every markdown/skill file classified in `inventory.json`, `AGENTS.md` ≤ 6 000 bytes, `CLAUDE.md` = `@AGENTS.md`, backticked repo paths in instruction files exist; `ci-focused.mjs` now runs it for markdown-only diffs instead of nothing |

Claim-by-claim classification of the old root: [`claims.md`](claims.md).

## Inventory

Before (`main` at `26a4e1e`, plus this audit's design files): 321 tracked
markdown/skill files, 2 456 402 bytes, grouped in
[`inventory-before.md`](inventory-before.md). After: 39 files, 464 331 bytes;
per-path classes and dispositions are in [`inventory.json`](inventory.json)
(`node scripts/agent-text-inventory.mjs [--files]`).

### Deleted (pre-registered rule failed; git history keeps everything)

| Path | Files | Bytes | Set |
|---|---:|---:|---|
| `.scratch/` | 206 | 915 749 | history |
| `docs/redesign/` | 28 | 644 842 | history |
| `.agents/skills/` + `skills-lock.json` | 31 | 87 497 | skills |
| `docs/user-scenarios.md` | 1 | 53 546 | domain |
| `docs/context/` | 3 | 40 013 | domain |
| `docs/plans/` | 2 | 29 850 | history |
| `CONTEXT.md` | 1 | 26 045 | domain |
| `AGENT_READABILITY_REFACTOR_PLAN.md` | 1 | 26 163 | history |
| `BACKLOG.md` | 1 | 18 552 | process |
| `DESIGN.md` | 1 | 16 477 | domain |
| `docs/portfolio-schema-design.md` | 1 | 15 550 | domain |
| `docs/architecture-refactor-session-briefs.md` | 1 | 15 224 | history |
| `docs/golden-coverage-audit.md` | 1 | 10 317 | domain |
| `docs/property-and-mutation-testing.md` | 1 | 9 985 | domain |
| `docs/agents/`, `docs/automation/README.md` | 4 | 6 079 | process |
| `src/engine/products/README.md` | 1 | 4 096 | domain |
| `docs/finanzfluss-avd-frontend-audit.md` | 1 | 3 627 | history |
| `docs/riester-spouse-funding.md` | 1 | 3 367 | domain |

Rewritten: `CLAUDE.md` (49 385 → 11 bytes, `@AGENTS.md`) and `AGENTS.md`
(37 761 → 3 503 bytes, the exact condition-C text). Non-markdown files inside
the deleted directories (mockup HTML/JS, QA screenshots, `.scratch/seo-check.mjs`)
went with them; nothing outside those directories referenced them.

### Deviations from the pre-registration (stated, not hidden)

- **D1. Three runbooks kept as records.** `docs/validation.md`,
  `docs/scenario-reports.md` and `docs/rules-versioning.md` were in the domain
  set. Executable code points humans at them: `scenarioReports/report.ts`
  prints "siehe docs/validation.md" and "siehe docs/scenario-reports.md" in
  generated reports, and `src/rules/index.ts` documents the yearly swap with
  `docs/rules-versioning.md`. They were never opened by a replicate. Deleting
  them is a tooling change, not a text-ablation question, so it is left to
  Peter.
- **D2. Legal-source sections moved, not deleted.** The bAV classification audit
  and the KV/PV Sonderausgaben notes (`docs/context/rules-and-tax.md`) and the
  PKV / freiwillig GKV notes (`CONTEXT.md`) hold statute links, fetch dates and
  reproduction numbers that code docstrings cite. They are now in
  `docs/model-decisions.md` (7 364 bytes, verbatim), a record like the
  research files.
- **D3. Records were never in scope.** Research and legal files, ADRs, licences,
  SEO and donation docs, and the API/worker/QA READMEs were present in every
  condition by design. They were never opened, but nothing measured whether
  they help, so they stay.

- **D4. Grader fixes after pre-registration, none to the rubric or the rule.**
  The audit now sums turns over resumed sessions (an agent that waits on a
  background test run emits several `result` events; cost was already
  cumulative). Automated grading runs one replicate at a time to limit jsdom
  timeouts. Judge verdicts record the model the codex session reports. The
  diff is in `git diff 7708cea -- docs/agent-text-audit/ablation/grade.py`.

## Findings outside the text

- **F1.** `src/engine/products/altersvorsorgedepot.ts` and `riester.ts` call
  `calculateAvdFunding` / `calculateRiesterFunding` as a per-year fallback when
  `ctx` has no funding schedule. That is the "simulators must not call funding
  helpers" rule the old guide rated P1. Moving the fallback into `buildContext`
  touches engine math, so the new lint carries a marked exception on both
  imports instead. Worth an issue.
- **F2.** `AGENTS.md` had drifted from `CLAUDE.md`: it lacked the agent-PR
  guardrails and still named the QA Worker as the only backend. The single root
  plus the `@AGENTS.md` import removes the second copy.
- **F3.** A CLAUDE.md claim (new `BavFundingResult` fields need defaults in
  `recommenderCandidates/bav.ts`) was stale: that file no longer builds one.
- **F4.** About 60 source comments cite CLAUDE.md sections ("UI rounding
  boundary", "Non-obvious architecture") that no longer exist. Each comment
  states its own rule, so they still read correctly; path citations to deleted
  files were updated, the section citations were left to keep this diff
  reviewable.

## Limits of this evaluation

- Three replicates and two tasks; both tasks came close to the score ceiling.
- Only the Claude implementer was evaluated. Codex reads `AGENTS.md` directly;
  it now gets the same 3.5 KB root.
- T2's issue text itself mentions "the `returnScenarios[0]` trap CLAUDE.md warns
  about". It is the real issue text, identical in all conditions.
- Re-running: `docs/agent-text-audit/ablation/run.py` and `grade.py` (commands
  in their docstrings).
