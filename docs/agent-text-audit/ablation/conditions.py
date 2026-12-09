"""Pre-registered text sets for the blinded ablation (#510).

A  full current text: every agent-facing file as on main (CLAUDE.md, AGENTS.md,
   CONTEXT.md, docs/context, skills, plans, handoffs, .scratch, ...).
B  domain-only: CLAUDE.md reduced to its domain sections, plus the domain docs
   (CONTEXT.md, docs/context/*, DESIGN.md, design/invariant docs, product README).
   No skills, no process/workflow docs, no historical plans, no AGENTS.md copy.
C  minimal root only: AGENTS.md = conditions/C-AGENTS.md, CLAUDE.md imports it.
   No skills, no extra agent docs.

Records stay in every condition because they are not instructions: README,
licences, ADRs, legal/statutory research, SEO and donation docs, API/worker
READMEs, .github. Code is identical across conditions (build_base.py checks).
"""
from __future__ import annotations

import re
from pathlib import Path

HERE = Path(__file__).parent

# Text that exists only in A (process, skills, history).
PROCESS_SET = [
    ".agents", "skills-lock.json", "docs/agents", ".scratch", "docs/redesign", "docs/plans",
    "docs/architecture-refactor-session-briefs.md", "AGENT_READABILITY_REFACTOR_PLAN.md", "BACKLOG.md",
    "docs/finanzfluss-avd-frontend-audit.md", "docs/automation/README.md", "AGENTS.md",
]
# Text that exists in A and B (domain knowledge beyond the minimal root).
DOMAIN_SET = [
    "CONTEXT.md", "docs/context", "DESIGN.md", "src/engine/products/README.md",
    "docs/portfolio-schema-design.md", "docs/golden-coverage-audit.md",
    "docs/property-and-mutation-testing.md", "docs/riester-spouse-funding.md", "docs/user-scenarios.md",
    # Round 2: docs/rules-versioning.md, docs/scenario-reports.md and docs/validation.md
    # are records (code and tool output point humans at them), present in every condition.
]
# CLAUDE.md sections that are domain knowledge (kept in B). Everything else in
# CLAUDE.md is process, navigation or status and is dropped in B.
CLAUDE_DOMAIN_SECTIONS = {
    "About this project", "Critical guardrails", "Backend boundary", "Commands",
    "UI rounding boundary (display layer only)", "UI chart conventions", "Non-obvious architecture",
}
CLAUDE_DROPPED_SUBSECTIONS = {"Agent-authored PR guardrails"}


TEXT_FILE = re.compile(r"(\.mdc?$|^skills-lock\.json$)")


def text_files(repo: Path, rels: list[str]) -> list[str]:
    """Tracked agent-facing text under the given paths. Scripts, images and
    mockups under the same directories are not text under test and stay put."""
    import subprocess
    out = subprocess.run(["git", "ls-files", "-z", "--", *rels], cwd=repo, capture_output=True, text=True,
                         encoding="utf-8", check=True).stdout
    return sorted(f for f in out.split(chr(0)) if f and TEXT_FILE.search(f))


def _remove_files(repo: Path, files: list[str]) -> None:
    for rel in files:
        (repo / rel).unlink()


def domain_only_claude(text: str) -> str:
    """Keep the title, intro and the domain `##` sections of CLAUDE.md."""
    parts = re.split(r"(?m)^(?=## )", text)
    head, sections = parts[0], parts[1:]
    kept = [head]
    for section in sections:
        title = section.splitlines()[0][3:].strip()
        if title not in CLAUDE_DOMAIN_SECTIONS:
            continue
        sub = re.split(r"(?m)^(?=### )", section)
        kept.append(sub[0] + "".join(s for s in sub[1:] if s.splitlines()[0][4:].strip() not in CLAUDE_DROPPED_SUBSECTIONS))
    return "".join(kept)


def apply_condition(repo: Path, condition: str) -> list[str]:
    """Apply a condition; return the explicit list of text paths it removed or rewrote."""
    if condition == "A":
        # Round 3: expose the vendored skills through Claude Code's normal skill
        # discovery (.claude/skills/<name>/), not only as files under .agents/.
        # Only the skill text is copied; the diagnose shell template stays where it is.
        added = []
        for rel in text_files(repo, [".agents/skills"]):
            dest = repo / ".claude/skills" / Path(rel).relative_to(".agents/skills")
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes((repo / rel).read_bytes())
            added.append(dest.relative_to(repo).as_posix())
        return added
    removed = text_files(repo, PROCESS_SET)
    _remove_files(repo, removed)
    claude = repo / "CLAUDE.md"
    if condition == "B":
        claude.write_text(domain_only_claude(claude.read_text(encoding="utf-8")), encoding="utf-8", newline=chr(10))
        return removed + ["CLAUDE.md"]
    if condition == "C":
        domain = text_files(repo, DOMAIN_SET)
        _remove_files(repo, domain)
        (repo / "AGENTS.md").write_text((HERE / "conditions/C-AGENTS.md").read_text(encoding="utf-8"), encoding="utf-8", newline=chr(10))
        claude.write_text("@AGENTS.md" + chr(10), encoding="utf-8", newline=chr(10))
        return removed + domain + ["CLAUDE.md", "AGENTS.md"]
    raise ValueError(condition)
