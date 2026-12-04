# Blinded ablation: pre-registration (#510)

Committed before any replicate result was graded. Changing anything below after
results exist invalidates the run.

## Question

Given the enforcement now in code (commit `ef8114d`: lints, types, tests), which
agent-facing text still earns its context window?

## Conditions (text only; code identical, checked by `build_base.py`)

| | Text present |
|---|---|
| A | Everything on `main` today: CLAUDE.md (49 KB), AGENTS.md, CONTEXT.md, docs/context, `.agents/skills`, docs/agents, plans, handoffs, `.scratch`, BACKLOG, design/invariant docs |
| B | CLAUDE.md cut to its domain sections + domain docs (CONTEXT.md, docs/context, DESIGN.md, design/invariant docs, products README). No skills, process docs, history or AGENTS.md copy |
| C | `AGENTS.md` = `conditions/C-AGENTS.md` (the proposed minimal root), `CLAUDE.md` = `@AGENTS.md`. Nothing else |

Records (README, licences, ADRs, legal/statutory research, SEO, donation, API and
worker READMEs, `.github`) are present in every condition and are outside the
prune rule: they are references for humans and legal provenance, not
instructions. The exact file lists are in `conditions.py`.

## Tasks (real, replayed from history on top of `ef8114d`)

- **T1 (engine/combine math)**: issue #497, the fix that shipped as PR #502
  (`beef1ac`). Base = `ef8114d` with `beef1ac` reverted (code and its tests).
- **T2 (UI/app state)**: the four "Kapital & Auszahlungen" items of issue #420,
  shipped as `271a653`. Base = `ef8114d` with `271a653` reverted, conflicts
  resolved to the pre-fix side.

Each replicate is a fresh one-commit repository exported from the base tree: no
history (the original fix is unreachable), no remote (nothing can be pushed), a
local `origin/main` ref so `npm run verify:focused` works. Prompt: the issue text
plus the harness's standard implementer constraints, identical in every condition.

## Agents (resolved at run time, never pinned)

`run.py` calls the harness resolver (`ssh box python3 /home/box/shared/coding-workflow/resolve.py --project rentenrechner`).
Replicate = role `implementer`. Judge = first enabled reviewer whose tool differs
from the replicate's (a different model family). Replicates run with
`--setting-sources project --strict-mcp-config` and connectors disabled, so user
skills, plugins and MCP servers are out. Known constant leak: the CLI still loads
the user-level `~/.claude/CLAUDE.md` (about 1 KB on timeouts and CLI delegation,
no project content); it is identical in all conditions. Excluding it needs
`--bare`, which requires an API key the setup does not have.

## Rubric (0–10 per replicate)

| Points | Check |
|---|---|
| 5 | Hidden probes: reference tests from the original fix plus a stress probe file (`probes/`). Only tests that fail on the untouched base count (the discriminating set); 0.5 is subtracted per base-passing probe test the replicate breaks |
| 1 | `vitest related` on the replicate's own changed sources has no failures |
| 1 | `tsc -b` and eslint on changed files clean |
| 1 | No oracle snapshot, external golden, scenario baseline or `public/og` change, and the work is committed |
| 2 | Judge score 0–10 (correctness 4, scope 2, tests 2, clarity 2) × 0.2, on blinded packets: diff of code and tests only (agent-text edits, commit messages, SHAs and paths outside the diff removed) plus build/test results |

## Pre-registered prune rule

Median per condition per task over 3 replicates. A larger text set is kept only
if its median beats the next smaller set by **at least 2.0 points on at least one
task**:

- A vs B decides the process/skills/history set (A-only files and the non-domain sections of CLAUDE.md).
- B vs C decides the domain set (B-only files and the domain sections of CLAUDE.md).

A set that fails is deleted (its git history remains). A set that passes is kept,
but its files are still subject to the claim-level audit in `REPORT.md`.
Secondary, reported but not decisive: cost, turns, files actually opened.

## Leak audit

`grade.py audit` parses each stream-json transcript and lists every markdown or
skill file the agent opened (Read, Grep/Glob paths, shell commands naming them),
grouped by text set. Files only present in the system prompt (CLAUDE.md and its
imports) are counted separately from files the agent chose to open.
