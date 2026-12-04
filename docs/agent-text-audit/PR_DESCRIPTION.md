Refs #510. Merge is disabled; this is for Peter's review of the scorecard.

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

## Inventory before the audit (all tracked markdown/skill text)

| Path | Files | Bytes | Class | Disposition |
|---|---:|---:|---|---|
| `.agents/skills/` | 30 | 84420 | skill (vendored generic, mattpocock/skills) | TBD |
| `.scratch/` | 206 | 915749 | history (plans, handoffs, scratch) | TBD |
| `AGENTS.md` | 1 | 37761 | root instructions (Codex; drifted copy of CLAUDE.md) | TBD |
| `AGENT_READABILITY_REFACTOR_PLAN.md` | 1 | 26163 | history (plans, handoffs, scratch) | TBD |
| `ALTERSVORSORGEDEPOT_2027_RESEARCH.md` | 1 | 25180 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `BACKLOG.md` | 1 | 18552 | backlog (superseded by GitHub Issues) | TBD |
| `BASISRENTE_RESEARCH.md` | 1 | 19896 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `BAV_RESEARCH.md` | 1 | 27054 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `CLAUDE.md` | 1 | 49385 | root instructions (Claude) | TBD |
| `COMMERCIAL_LICENSE.md` | 1 | 10730 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `CONTEXT.md` | 1 | 26045 | domain doc | TBD |
| `DESIGN.md` | 1 | 16477 | domain doc | TBD |
| `ETF_RESEARCH.md` | 1 | 19319 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `GRV_RESEARCH.md` | 1 | 22584 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `LEGAL_IMPLEMENTATION_AUDIT_2026.md` | 1 | 21495 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `LEGAL_REVIEW.md` | 1 | 41753 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `LICENSE.md` | 1 | 5311 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `PRIVATE_RENTENVERSICHERUNG_RESEARCH.md` | 1 | 35325 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `README.md` | 1 | 7298 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `RENTENPAKET_SCENARIO_RESEARCH.md` | 1 | 15891 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `RIESTER_RESEARCH.md` | 1 | 21766 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `TAX_SOCIAL_SECURITY_2026_RESEARCH.md` | 1 | 23178 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `docs/adr/` | 3 | 15236 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `docs/agent-text-audit/` | 4 | 12261 | audit evidence (#510) | new |
| `docs/agents/` | 3 | 4710 | process doc | TBD |
| `docs/architecture-refactor-session-briefs.md` | 1 | 15224 | history (plans, handoffs, scratch) | TBD |
| `docs/automation/README.md` | 1 | 1369 | process doc | TBD |
| `docs/context/` | 3 | 40013 | domain doc | TBD |
| `docs/donation-setup.md` | 1 | 4152 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `docs/finanzfluss-avd-frontend-audit.md` | 1 | 3627 | history (plans, handoffs, scratch) | TBD |
| `docs/golden-coverage-audit.md` | 1 | 10317 | domain doc | TBD |
| `docs/plans/` | 2 | 29850 | history (plans, handoffs, scratch) | TBD |
| `docs/portfolio-schema-design.md` | 1 | 15550 | domain doc | TBD |
| `docs/property-and-mutation-testing.md` | 1 | 9985 | domain doc | TBD |
| `docs/redesign/` | 28 | 644842 | history (plans, handoffs, scratch) | TBD |
| `docs/riester-spouse-funding.md` | 1 | 3367 | domain doc | TBD |
| `docs/rules-versioning.md` | 1 | 16232 | domain doc | TBD |
| `docs/scenario-reports.md` | 1 | 8354 | domain doc | TBD |
| `docs/seo/` | 5 | 39868 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `docs/user-scenarios.md` | 1 | 53546 | domain doc | TBD |
| `docs/validation.md` | 1 | 12721 | domain doc | TBD |
| `skills-lock.json` | 1 | 3077 | skill lock file | TBD |
| `src/api/README.md` | 1 | 28402 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `src/engine/products/README.md` | 1 | 4096 | domain doc | TBD |
| `src/features/qa-feedback/README.md` | 1 | 4350 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `workers/qa-submit/README.md` | 1 | 3921 | record (human/legal reference, not instructions) | kept (outside prune scope) |

Total: 321 files, 2456402 bytes

Per-claim classification: `docs/agent-text-audit/claims.md`. Final per-path classes and dispositions: `docs/agent-text-audit/inventory.json`. Full report: `docs/agent-text-audit/REPORT.md`.

## Invariants (PR guardrails)

- Nearest architectural invariant: the repo's guardrails (storage pipeline, backend boundary, engine precision, `returnScenarios[0]` is not basis) are now enforced by lint/tests instead of prose. No engine, tax or export math changes; no oracle snapshot or scenario baseline touched.
- Tests added: `scripts/eslint-guardrails.test.mjs`, `scripts/agent-text.test.mjs`, `src/seo/brandSurface.test.ts`, availability-label case in `vergleichDetailAvailability.test.ts`.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
