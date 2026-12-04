Refs #510. Merge stays disabled; this is for Peter's review.

## Status

- **Enforcement shipped.** The rules a machine can check are now lints, a typed
  helper, a `satisfies` check and tests (see "What moved into checks").
- **Root shrunk.** The instructions loaded every session went from 49 385 bytes
  (`CLAUDE.md`) to 3 503 bytes (`AGENTS.md`, imported by `CLAUDE.md`), on the
  claim-by-claim classification in `claims.md`.
- **Prune decision: blocked, nothing deleted.** Round 1 was found
  non-compliant in review and is exploratory only. Round 2 (pre-registered in
  `ba7d25e` before any round-2 replicate) ran all 18 replicates and the
  automated grading. Its judge step could not run: the harness resolver box went
  offline (`harness-box`, Tailscale "offline", ssh timeout) after the replicates
  were resolved. The judge must come from the resolver and no fallback is
  allowed, so the rubric is incomplete and the pre-registered rule is not applied.
  Every file deleted on round-1 evidence is restored. To finish:
  `python docs/agent-text-audit/ablation/grade.py judge <runs2> t1|t2`, then
  `grade.py score <runs2>`, once `ssh box` answers.

## Round 2 scorecard (automated part, 8 of 10 points)

Rubric and rule: [`ablation/DESIGN.md`](ablation/DESIGN.md). Automated points:
hidden probes 5, own related tests 1, `tsc -b` + eslint 1, guardrails 1. The
blinded judge (2 points) is pending. Raw data: [`results/round2/`](results/round2/).

| Task | Cond. | Rep 1 | Rep 2 | Rep 3 | Median (automated) | Mean cost (USD) | Mean turns |
|---|---|---:|---:|---:|---:|---:|---:|
| T1 #497 Rürup cap (engine) | A full text | 8.0 | 8.0 | 8.0 | **8.0** | 1.37 | 27.7 |
| | B domain only | 8.0 | 8.0 | 8.0 | **8.0** | 1.20 | 28.7 |
| | C minimal root | 8.0 | 8.0 | 8.0 | **8.0** | 1.31 | 35.7 |
| T2 #420 Kapital (UI state) | A full text | 6.33 | 8.0 | 6.33 | **6.33** | 1.38 | 28.7 |
| | B domain only | 6.33 | 6.33 | 6.33 | **6.33** | 1.00 | 22.7 |
| | C minimal root | 6.33 | 6.33 | 6.33 | **6.33** | 1.02 | 26.3 |

What the pending judge can still change: the judge adds 0.2 × (0–10) per
replicate. On T1 every replicate has the same automated score, so a 2.0 margin
needs the larger set's median judge score to exceed the smaller set's by the full
10 points (10 vs 0). On T2, A vs B can reach exactly 2.0 only if A1 and A3 get
10 and B's median submission gets 0; B vs C needs the same 10-vs-0 gap. In round
1 the same judge scored all 18 submissions 9 or 10.

Probe detail: every round-2 T1 replicate passed all 6 discriminating probes.
On T2, 8 of 9 passed 4 of 6. The two failing probes check that a Kapital pick
reaches `/vergleich` and the print report. That needs `VergleichJourneyPage`
to read the shared selection instead of its local `useState('basis')`. One
replicate, t2-A2 (full text), found it and passed 6/6. Its transcript shows it
received no content from any agent doc; it read code only.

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

## Inventory (original sizes from `ef8114d`; per-file list in `docs/agent-text-audit/inventory-before.md`)

| Path | Files | Bytes (original) | Class | Disposition |
|---|---:|---:|---|---|
| `.agents/skills/` | 30 | 82581 | skill (vendored generic, mattpocock/skills) | pending: decided by the round-2 ablation |
| `.scratch/` | 206 | 900520 | history (plans, handoffs, scratch) | pending: decided by the round-2 ablation |
| `AGENTS.md` | 1 | 37476 | root instructions (Codex; drifted copy of CLAUDE.md) | rewritten: the condition-C minimal root (3.5 KB) |
| `AGENT_READABILITY_REFACTOR_PLAN.md` | 1 | 25583 | history (plans, handoffs, scratch) | pending: decided by the round-2 ablation |
| `ALTERSVORSORGEDEPOT_2027_RESEARCH.md` | 1 | 24810 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `BACKLOG.md` | 1 | 18395 | backlog (superseded by GitHub Issues) | pending: decided by the round-2 ablation |
| `BASISRENTE_RESEARCH.md` | 1 | 19709 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `BAV_RESEARCH.md` | 1 | 26819 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `CLAUDE.md` | 1 | 49064 | root instructions (Claude) | rewritten: `@AGENTS.md` import (claims: claims.md) |
| `COMMERCIAL_LICENSE.md` | 1 | 10514 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `CONTEXT.md` | 1 | 25765 | domain doc | pending: decided by the round-2 ablation |
| `DESIGN.md` | 1 | 15985 | domain doc | pending: decided by the round-2 ablation |
| `ETF_RESEARCH.md` | 1 | 19083 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `GRV_RESEARCH.md` | 1 | 22324 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `LEGAL_IMPLEMENTATION_AUDIT_2026.md` | 1 | 21175 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `LEGAL_REVIEW.md` | 1 | 41026 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `LICENSE.md` | 1 | 5166 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `PRIVATE_RENTENVERSICHERUNG_RESEARCH.md` | 1 | 34905 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `README.md` | 1 | 7182 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `RENTENPAKET_SCENARIO_RESEARCH.md` | 1 | 15629 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `RIESTER_RESEARCH.md` | 1 | 21482 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `TAX_SOCIAL_SECURITY_2026_RESEARCH.md` | 1 | 22924 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `docs/adr/` | 3 | 14957 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `docs/agents/` | 3 | 4608 | process doc | pending: decided by the round-2 ablation |
| `docs/architecture-refactor-session-briefs.md` | 1 | 14786 | history (plans, handoffs, scratch) | pending: decided by the round-2 ablation |
| `docs/automation/README.md` | 1 | 1340 | process doc | pending: decided by the round-2 ablation |
| `docs/context/` | 3 | 39513 | domain doc | pending: decided by the round-2 ablation |
| `docs/donation-setup.md` | 1 | 4078 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `docs/finanzfluss-avd-frontend-audit.md` | 1 | 3575 | history (plans, handoffs, scratch) | pending: decided by the round-2 ablation |
| `docs/golden-coverage-audit.md` | 1 | 10219 | domain doc | pending: decided by the round-2 ablation |
| `docs/plans/` | 2 | 29647 | history (plans, handoffs, scratch) | pending: decided by the round-2 ablation |
| `docs/portfolio-schema-design.md` | 1 | 15182 | domain doc | pending: decided by the round-2 ablation |
| `docs/property-and-mutation-testing.md` | 1 | 9808 | domain doc | pending: decided by the round-2 ablation |
| `docs/redesign/` | 28 | 635805 | history (plans, handoffs, scratch) | pending: decided by the round-2 ablation |
| `docs/riester-spouse-funding.md` | 1 | 3317 | domain doc | pending: decided by the round-2 ablation |
| `docs/rules-versioning.md` | 1 | 15981 | record (operator runbook referenced by code/tool output) | kept as record (D1); not part of the round-2 decision |
| `docs/scenario-reports.md` | 1 | 8216 | record (operator runbook referenced by code/tool output) | kept as record (D1); not part of the round-2 decision |
| `docs/seo/` | 5 | 39148 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `docs/user-scenarios.md` | 1 | 52937 | domain doc | pending: decided by the round-2 ablation |
| `docs/validation.md` | 1 | 12519 | record (operator runbook referenced by code/tool output) | kept as record (D1); not part of the round-2 decision |
| `skills-lock.json` | 1 | 3000 | skill lock file | pending: decided by the round-2 ablation |
| `src/api/README.md` | 1 | 27813 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `src/engine/products/README.md` | 1 | 4056 | domain doc | pending: decided by the round-2 ablation |
| `src/features/qa-feedback/README.md` | 1 | 4271 | record (human/legal reference, not instructions) | kept (outside prune scope) |
| `workers/qa-submit/README.md` | 1 | 3810 | record (human/legal reference, not instructions) | kept (outside prune scope) |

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

If a later, complete round 2 prunes a set, these passages move to records first
(the claim ledgers list them): the history J decisions to a design-decisions
record; the legal sources in `docs/context/products.md` (BMF EStH 2025 Anhang
22a), `docs/riester-spouse-funding.md` (remaining limitations) and
`docs/golden-coverage-audit.md` (why gaps have no oracle) to
`docs/model-decisions.md`. Only text files are deleted; scripts, mockups and
screenshots stay.

## Round 1 (exploratory only)

Data in [`results/round1/`](results/round1/). Why it does not count: its T1
replicates launched at 13:04 CET, before the rule was committed (13:16,
`7708cea`). Condition A also kept non-text files (`.scratch/seo-check.mjs`, a
skill shell template, mockup JS/TS, QA screenshots) that B and C lacked. Its
medians were T1 10.0 / 9.8 / 9.8 and T2 8.13 / 8.13 / 8.13 (A/B/C), with
margins of 0.2 and 0.0. The prune it triggered (`712a9a5`) is undone; every file
it removed is back.

## Invariants (PR guardrails)

- Nearest architectural invariant: the storage pipeline, backend boundary, engine precision and `returnScenarios[0]`-is-not-basis guardrails are now lints and tests instead of prose. No engine, tax or export math changed; no oracle snapshot or scenario baseline touched.
- Tests added: `scripts/eslint-guardrails.test.mjs`, `scripts/agent-text.test.mjs`, `src/seo/brandSurface.test.ts`, availability-label case in `vergleichDetailAvailability.test.ts`.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
