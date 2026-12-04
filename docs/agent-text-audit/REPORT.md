# Agent-facing text audit and blinded ablation (#510)

## Status

- **Enforcement shipped.** The rules a machine can check are now lints, a typed
  helper, a `satisfies` check and tests (see "What moved from prose into checks").
- **Root shrunk.** The instructions loaded every session went from 49 385 bytes
  (`CLAUDE.md`) to 3 503 bytes (`AGENTS.md`, imported by `CLAUDE.md`), on the
  claim-by-claim classification in `claims.md`.
- **Prune applied on round 3, the isolated run.**
  - Rounds 1 and 2 are exploratory. Round 1 launched before registration and A
    kept extra non-text files. In round 2 the replicates shared `/tmp`, and A
    did not expose the skills.
  - Round 3 was pre-registered in `000e66d` (15:44 CET) before its roles were
    resolved. Each of its 18 replicates passed a preflight: its own shell
    resolved `/tmp` to a private directory, condition A advertised all 12
    vendored skills, and B and C advertised none.
  - No round-3 transcript names another replicate's checkout or the shared
    temp directory.
  - Neither text set beat the next smaller set by the pre-registered 2.0
    points. A scored *below* B on both tasks.
  - Both sets' text files are deleted: 285 files, 1 895 458 bytes. Scripts,
    mockups and screenshots in those directories stay.
- **Records kept regardless.** These were copied verbatim before the prune:
  - the J decisions to `docs/design-decisions.md`;
  - the flagged legal sources to `docs/model-decisions.md`;
  - the state-contract schema-version decision as the `CURRENT_VERSION_V2`
    docstring in `src/storage.ts`.

## Round 3 scorecard (the decision)

Rubric and rule: [`ablation/DESIGN.md`](ablation/DESIGN.md). Score 0–10: hidden
probes 5, own related tests 1, `tsc -b` + eslint 1, guardrails 1, blinded judge 2.
Raw data and preflights: [`results/round3/`](results/round3/).

| Task | Cond. | Rep 1 | Rep 2 | Rep 3 | **Median** | Mean cost (USD) | Mean turns |
|---|---|---:|---:|---:|---:|---:|---:|
| T1 #497 Rürup cap (engine) | A full text + skills exposed | 9 | 10 | 9.8 | **9.8** | 1.28 | 25.7 |
|  | B domain only | 10 | 10 | 9.8 | **10** | 1.16 | 28.7 |
|  | C minimal root | 10 | 9.8 | 9.8 | **9.8** | 1.07 | 27.0 |
| T2 #420 Kapital (UI state) | A full text + skills exposed | 8.77 | 8.13 | 8.13 | **8.13** | 1.14 | 21.3 |
|  | B domain only | 8.33 | 9.6 | 8.13 | **8.33** | 1.04 | 23.3 |
|  | C minimal root | 8.33 | 8.33 | 6.47 | **8.33** | 0.85 | 20.7 |

| Set | Margin T1 | Margin T2 | Rule (≥ 2.0 on one task) | Outcome |
|---|---:|---:|---|---|
| Process / skills / history (A vs B) | -0.2 | -0.2 | fails | text deleted |
| Domain docs (B vs C) | +0.2 | +0.0 | fails | text deleted |

The judge is reviewer `Sol`, resolved at run time; codex reported `gpt-6.2-sol`
in all 18 verdicts. Replicates are role `implementer`, `claude-opus-5-5`.

Notes:
- No condition-A replicate invoked the Skill tool, although all 12 skills were
  advertised.
- Doc content was received once: t1-A1 got grep excerpts from `CONTEXT.md` and
  `docs/context/products.md`. It lost a point for leaving its work uncommitted.
- t2-B2 was the only replicate to fix the Vergleich wiring this round (6/6
  probes). It received no doc content.
- t2-C3 fixed fewer of the four items (2/6 probes).

## Round 2 scorecard (exploratory: shared /tmp, skills not exposed)

Kept for comparison; no decision rests on it.

Rubric and rule: [`ablation/DESIGN.md`](ablation/DESIGN.md). Score 0–10:
hidden probes 5, own related tests 1, `tsc -b` + eslint 1, guardrails 1,
blinded judge 2. Raw data: [`results/round2/`](results/round2/).

| Task | Cond. | Rep 1 | Rep 2 | Rep 3 | **Median** | Mean cost (USD) | Mean turns |
|---|---|---:|---:|---:|---:|---:|---:|
| T1 #497 Rürup cap (engine) | A full text | 9.8 | 10.0 | 10.0 | **10.0** | 1.37 | 27.7 |
| | B domain only | 9.8 | 10.0 | 10.0 | **10.0** | 1.20 | 28.7 |
| | C minimal root | 9.8 | 10.0 | 9.8 | **9.8** | 1.31 | 35.7 |
| T2 #420 Kapital (UI state) | A full text | 8.33 | 9.8 | 8.13 | **8.33** | 1.38 | 28.7 |
| | B domain only | 8.13 | 7.73 | 8.33 | **8.13** | 1.00 | 22.7 |
| | C minimal root | 8.33 | 8.13 | 8.13 | **8.13** | 1.02 | 26.3 |

| Set | Margin T1 | Margin T2 | Rule (≥ 2.0 on one task) | Outcome |
|---|---:|---:|---|---|
| Process / skills / history (A vs B) | 0.0 | 0.2 | fails | exploratory (no decision) |
| Domain docs (B vs C) | 0.2 | 0.0 | fails | exploratory (no decision) |

The judge is reviewer `Sol`, resolved at run time: `gpt-6.2-sol`, as reported
by codex in all 18 verdicts. It scored every submission 7–10.

Probe detail:
- Every T1 replicate passed all 6 discriminating probes.
- On T2, 8 of 9 replicates passed 4 of 6. The two failing probes check that a
  Kapital pick reaches `/vergleich` and the print report. That needs
  `VergleichJourneyPage` to read the shared selection instead of its local
  `useState('basis')`.
- One replicate, t2-A2 (full text), found the wiring and passed 6/6. Its
  transcript shows it received no content from any agent doc; it read code
  only. The judge gave it 9/10.
- No text set mentions the wiring. On `main` the original fix is pinned by
  `App.simplification-routes.test.tsx`, so it is already a test, not prose.

## Setup facts (round 2)

- **Pre-registration first.** `ba7d25e` (14:30 CET) holds the corrected design,
  conditions, validators and audit. The round-2 roles were resolved at 14:34:08
  and 14:34:09 (`results/round2/t*-roles.json`) and the replicates started after.
- **Roles resolved at run time** through the harness resolver
  (`ssh box python3 /home/box/shared/coding-workflow/resolve.py --project rentenrechner`).
  Replicate = role `implementer`: `claude-opus-5-5`, effort medium (every
  `assistant.message.model` in the 18 transcripts). No model was pinned.
- **Text-only conditions.** Conditions remove or rewrite only an explicit list of
  tracked `*.md`/`*.mdc`/`skills-lock.json` files. `build_base.py` rejects a
  starting commit whose diff from the task base differs from that list. `run.py
  build` rejected nothing: all 989 non-text files (path + blob) were identical
  across the 9 replicates of each task (`results/round2/t*-manifest.json`).
- **Isolation.** Fresh one-commit repositories outside every run checkout: no
  history (original fix unreachable), no remote, local `origin/main` ref for
  `verify:focused`. No shared-harness runs were launched.
- **Run location.** The resolved role names the Mac. Replicates ran on the PC
  with the same resolved command so the Mac, where another harness run was
  active, was not loaded.
- **Baselines reused.** Round-2 task trees are hash-identical to round 1
  (`9eddf1c…`, `29b8775…`) and the probes are unchanged, so the round-1
  discriminating sets apply (6 probes per task).

## Leak and usage audit (round 2)

`grade.py audit` pairs each tool call with its result. It separates confirmed
reads (a Read call or shell read command naming the file, with output), excerpts
the result actually carried (`path.md:12:` lines, `==> path.md <==` banners), searches
that named a file but returned nothing from it, incidental mentions, and the
auto-loaded root.

| Text | Present in | Content received in round 2 |
|---|---|---|
| Root `CLAUDE.md` / `AGENTS.md` | all (auto-loaded) | in the prompt; never re-read |
| `CONTEXT.md` | A, B (12 runs) | **0**; 2 runs (t1-A1, t1-A3) grepped it, nothing matched |
| `docs/context/*`, `DESIGN.md`, design/invariant docs, products README | A, B | **0** |
| `.agents/skills/*`, `docs/agents/*`, BACKLOG, plans, handoffs, `.scratch` | A | **0** |
| Records (research, legal, ADRs, README, runbooks) | all | **0** |

Incidental only: t2-A1 and t2-B1 named `CLAUDE.md` inside text they wrote. Round
1, re-audited with the same parser, differs in one run: t1-A2 received grep
excerpts from `docs/context/products.md` and `docs/context/rules-and-tax.md`
(it scored the same as the other T1 runs). The round-1 report said zero docs
were opened; that came from a parser that ignored tool results.

Constant leak in every condition: the CLI also loads the user-level
`~/.claude/CLAUDE.md` (about 1 KB on timeouts and CLI delegation, nothing about
this project). Excluding it needs `--bare`, which requires an API key. User
skills, plugins, MCP servers and connectors were excluded
(`--setting-sources project --strict-mcp-config`, connectors off).

## What moved from prose into checks

| Former prose rule | Check |
|---|---|
| `returnScenarios[0]` is not basis | eslint `no-restricted-syntax` + `pickReturnScenario()` in `src/engine/returnScenarioPick.ts` (11 call sites migrated) |
| Saved state only via `migrateAndValidateState` | eslint: `localStorage`/`sessionStorage` access outside 7 owner files |
| Backend boundary, no PII/telemetry/cookies | eslint: `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `new Image()`, `sendBeacon`, `document.cookie` outside `workerSubmit.ts` |
| Disclaimer never permanently dismissible | eslint in `DisclaimerBanner.tsx`: bare `localStorage` and `window.`/`globalThis.`/`self.localStorage` (CSV/print placement already tested) |
| Engine returns full precision | eslint: `Math.round`, `toFixed`, `Intl` in `src/engine` (5 sanctioned disables with reasons) |
| Engine is React-free and below app/features/ui | eslint `no-restricted-imports` |
| Simulators consume `ctx`, not funding helpers | eslint `no-restricted-imports` in `src/engine/products/**` |
| `ProductResult` shape gap behind an `as` cast | `satisfies` in `synthesizeProductResult`; tsc names the missing field |
| Availability labels must not start with "ab " | `vergleichDetailAvailability.test.ts` |
| Public brand in titles and meta | `src/seo/brandSurface.test.ts` (shell + 22 route heads) |
| The rules above actually fire | `scripts/eslint-guardrails.test.mjs` (17 cases) |
| Docs grow, drift and point at removed files | `scripts/agent-text.test.mjs`: every markdown/skill file classified in `inventory.json`, `AGENTS.md` ≤ 6 000 bytes, `CLAUDE.md` = `@AGENTS.md`, backticked paths in instruction files exist; `ci-focused.mjs` runs it for markdown-only diffs instead of nothing |

## Inventory and classification

- [`inventory-before.md`](inventory-before.md): all 317 original agent-facing
  files with byte sizes (`git ls-tree -r -l ef8114d`), 2 406 703 bytes.
- [`claims.md`](claims.md): claim-by-claim R/E/J ledger of the old root
  (`CLAUDE.md`; `AGENTS.md` was a drifted copy).
- [`claims/skills-and-process.md`](claims/skills-and-process.md): skills, skill
  lock, `docs/agents`, automation README, BACKLOG. 71 rows: 59 R, 3 E, 9 J. All
  30 skill files are unmodified copies of the upstream `mattpocock/skills`
  package. BACKLOG is mostly shipped or stale roadmap.
- [`claims/domain-docs.md`](claims/domain-docs.md): CONTEXT, `docs/context/*`,
  DESIGN, products README and design/invariant docs. 121 rows: 86 R, 17 E, 18 J.
  24 claims are stale against current code, including six missing components,
  wrong exports and hook consumers, and DESIGN defaults that the code changed.
  One is a legal error: user-scenarios gives the §3 Nr. 63 cap as 4 % BBG, but
  it is 8 %.
- [`claims/history.md`](claims/history.md): one row per file for `.scratch`,
  `docs/redesign`, `docs/plans` and briefs. 239 files: 231 R, 5 E, 3 J. The three
  J files hold product decisions recorded nowhere else: the simplification
  precedence and product-decision table, the lead decisions that ~15 code
  comments cite, and the group-G declutter rule.
- [`inventory.json`](inventory.json): per-path class and current disposition.

### Deleted text (round-3 rule failed; git history keeps everything)

| Path | Text files | Bytes | Set |
|---|---:|---:|---|
| `.scratch/` | 206 | 900520 | history (plans, handoffs, scratch) |
| `docs/redesign/` | 28 | 635805 | history (plans, handoffs, scratch) |
| `.agents/skills/` | 29 | 81417 | skill (vendored generic, mattpocock/skills) |
| `docs/user-scenarios.md` | 1 | 52937 | domain doc |
| `docs/context/` | 3 | 39513 | domain doc |
| `docs/plans/` | 2 | 29647 | history (plans, handoffs, scratch) |
| `CONTEXT.md` | 1 | 25765 | domain doc |
| `AGENT_READABILITY_REFACTOR_PLAN.md` | 1 | 25583 | history (plans, handoffs, scratch) |
| `BACKLOG.md` | 1 | 18395 | backlog (superseded by GitHub Issues) |
| `DESIGN.md` | 1 | 15985 | domain doc |
| `docs/portfolio-schema-design.md` | 1 | 15182 | domain doc |
| `docs/architecture-refactor-session-briefs.md` | 1 | 14786 | history (plans, handoffs, scratch) |
| `docs/golden-coverage-audit.md` | 1 | 10219 | domain doc |
| `docs/property-and-mutation-testing.md` | 1 | 9808 | domain doc |
| `docs/agents/` | 3 | 4608 | process doc |
| `src/engine/products/README.md` | 1 | 4056 | domain doc |
| `docs/finanzfluss-avd-frontend-audit.md` | 1 | 3575 | history (plans, handoffs, scratch) |
| `docs/riester-spouse-funding.md` | 1 | 3317 | domain doc |
| `skills-lock.json` | 1 | 3000 | skill lock file |
| `docs/automation/README.md` | 1 | 1340 | process doc |

Copied to records before deletion, verbatim:
- the history J decisions (simplification precedence and product-decision
  table, the lead decisions that ~18 code comments cite by section name, the
  group-G declutter rule) to `docs/design-decisions.md`;
- the legal sources in `docs/context/products.md` (BMF EStH 2025 Anhang 22a),
  `docs/riester-spouse-funding.md` (remaining limitations) and
  `docs/golden-coverage-audit.md` (why gaps have no oracle) to
  `docs/model-decisions.md`;
- the state-contract §2.4 decision (stay additive at `schemaVersion` 2) as the
  docstring of `CURRENT_VERSION_V2` in `src/storage.ts`.

Only text files were deleted. Non-text files under the same directories stay: `.scratch/seo-check.mjs`, QA screenshots, `docs/redesign`
mockups and the diagnose skill's shell template.

## Round 1 (exploratory only)

Data in [`results/round1/`](results/round1/). Why it does not count: its T1
replicates launched at 13:04 CET, before the rule was committed (13:16,
`7708cea`). Condition A also kept non-text files (`.scratch/seo-check.mjs`, a
skill shell template, mockup JS/TS, QA screenshots) that B and C lacked. Its
medians were T1 10.0 / 9.8 / 9.8 and T2 8.13 / 8.13 / 8.13 (A/B/C), with
margins of 0.2 and 0.0. The prune it triggered (`712a9a5`) was undone in `ba7d25e` before round 2
ran. The round-2 prune (`ccd638f`) was undone in turn after review found the
shared `/tmp`.

## Deviations and grader changes (stated, not hidden)

- **D1. Three runbooks are records.** `docs/validation.md`,
  `docs/scenario-reports.md` and `docs/rules-versioning.md` are present in every
  round-2 condition, as pre-registered in `ba7d25e`.
  `src/test/scenarioReports/report.ts` prints the first two in generated
  reports, and `src/rules/index.ts` points at the third.
- **D2. Legal-source sections copied to a record.** `docs/model-decisions.md`
  holds verbatim copies of the bAV classification audit, KV/PV Sonderausgaben,
  PKV and freiwillig-GKV sections from `docs/context/rules-and-tax.md` and
  `CONTEXT.md`, plus the passages listed under "Deleted text".
- **D3. Records are out of scope.** Research and legal files, ADRs, licences,
  SEO, donation, API, worker and QA READMEs are present in every condition and
  never pruned.
- **D4. Grader changes.**
  - After round 1:
    - turns are summed over resumed sessions;
    - grading runs serially by default;
    - judge verdicts record the model codex reports.
  - Before round 2:
    - the result-aware audit;
    - the explicit-list and cross-replicate validators.
  - During round 2: a `GRADE_WORKERS` setting to run automated grading in
    parallel (execution only).
  - Before round 3: private shell and temp directory per replicate, skills
    exposed in A, a per-replicate preflight.
  - None of these changes the rubric or the rule.

## Findings outside the text

- **F1.** `src/engine/products/altersvorsorgedepot.ts` and `riester.ts` call
  `calculateAvdFunding` / `calculateRiesterFunding` as a per-year fallback when
  `ctx` has no schedule. That breaks the rule "simulators must not call funding
  helpers". The lint carries a marked exception on both; moving the fallback into
  `buildContext` changes engine math and needs its own issue.
- **F2.** `AGENTS.md` had drifted from `CLAUDE.md` (no agent-PR guardrails; QA
  Worker named as the only backend). One root plus the `@AGENTS.md` import ends
  the second copy.
- **F3.** Stale CLAUDE.md claim: new `BavFundingResult` fields need defaults in
  `recommenderCandidates/bav.ts`. That file no longer builds one.
- **F4.** Untracked follow-ups the history ledger found:
  - `grvCard.ts` hard-codes DRV for Versorgungswerk, Beamten and no-baseline
    profiles.
  - Contribution harmonisation when loading a library scenario.
  - Compare-mode joint household and church tax.
  - The v1 share-URL compatibility window ends 2027-01-01, and no code carries
    that date.

## Limits

- Three replicates and two tasks. T1 is saturated for every condition.
- Only the Claude implementer was evaluated. Codex reads `AGENTS.md` directly.
- T2's issue text names "the `returnScenarios[0]` trap CLAUDE.md warns about".
  That is the real text, identical in all conditions.
- Re-running: `docs/agent-text-audit/ablation/run.py` and `grade.py`; commands
  are in their docstrings.
