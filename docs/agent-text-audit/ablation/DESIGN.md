# Blinded ablation: pre-registration (#510)

## Round 3 (the run the decision rests on; pre-registered in 000e66d, run after it)

Round 2 (`../results/round2/`) is **exploratory only**, for two reasons found in
review:
- Replicates shared the machine's `/tmp`. Git Bash mounts `/tmp` from one mount
  table per installation, so t1-B2 read Vitest output from t1-B3 through
  `/tmp/vf.log`, and t2-A2 read another run's output the same way.
- Condition A kept the vendored skills only under `.agents/skills`, which Claude
  Code does not discover. All three conditions advertised the same built-in
  skill list.

Round 3 changes, everything else as in round 2:
- **Private shell and temp per replicate.** Each replicate gets its own copy of
  Git for Windows whose `etc/fstab` mounts `/tmp` to a private directory, wired
  in through `CLAUDE_CODE_GIT_BASH_PATH`, plus private `TEMP`/`TMP`/`TMPDIR`
  (`run.py private_shell`).
- **Skills exposed in A.** Condition A copies the vendored skill text to
  `.claude/skills/<name>/`, so the Skill tool lists all 12. B and C have none.
- **Preflight per replicate, before the task.** The resolved agent runs
  `cygpath -w /tmp` with its own Bash tool. The run aborts unless the result is
  the private directory, A advertises exactly the 12 vendored skills, and B and C
  advertise none (`run.py preflight`; results go to `<task>-preflight.json`).
- **Nothing deleted until round 3 is scored.** Text deleted on round-2 evidence
  is restored.

Smoke test of the round-3 machinery, using the 14:34 resolver snapshot (no graded
replicate): `../results/round3-preflight-smoke.json`. Both checks pass for a
condition-A and a condition-C checkout.

## Round 2 (exploratory after review; see round 3)

Round 1 (the results in `../results/round1/`) is **exploratory only**, for two
reasons found in review: its T1 replicates launched at 13:04 CET, 12 minutes
before this file was first committed (13:16, `7708cea`); and condition A kept
non-text files (`.scratch/seo-check.mjs`, a skill shell template, mockup JS/TS,
QA screenshots) that B and C lacked. Round 2 is committed in full before any
round-2 replicate is built or launched. Changes against round 1:

- Conditions remove or rewrite **only** an explicit list of tracked text files
  (`*.md`, `*.mdc`, `skills-lock.json`) inside the sets below; scripts, images and
  mockups in the same directories are identical in every condition.
  `build_base.py` rejects a starting commit whose diff from the task base is not
  exactly that list, and `run.py build` rejects a task whose replicates differ in
  any non-text file (path and blob).
- The transcript audit pairs each tool call with its result and separates
  confirmed reads, excerpts the result actually delivered, searches that returned
  nothing, incidental mentions and the auto-loaded root.
- `docs/rules-versioning.md`, `docs/scenario-reports.md` and `docs/validation.md`
  move from the domain set to records (present in every condition):
  `src/test/scenarioReports/report.ts` prints the latter two in generated reports
  and `src/rules/index.ts` points at the first.
- The prune rule acts on text files only; non-text files under a pruned
  directory are never deleted by it.

Unchanged from round 1: tasks, prompts, hidden probes, rubric, prune rule,
replicate count, role resolution, isolation and blinding. Grader changes after
round 1 (D4 in `REPORT.md`) are in place before round 2 starts.

Everything below is the round-1 text, which round 2 keeps except where the list
above says otherwise.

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
