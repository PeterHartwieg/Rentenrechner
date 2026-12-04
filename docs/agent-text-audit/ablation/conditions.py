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
import shutil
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
    "docs/portfolio-schema-design.md", "docs/golden-coverage-audit.md", "docs/rules-versioning.md",
    "docs/property-and-mutation-testing.md", "docs/scenario-reports.md", "docs/riester-spouse-funding.md",
    "docs/validation.md", "docs/user-scenarios.md",
]
# CLAUDE.md sections that are domain knowledge (kept in B). Everything else in
# CLAUDE.md is process, navigation or status and is dropped in B.
CLAUDE_DOMAIN_SECTIONS = {
    "About this project", "Critical guardrails", "Backend boundary", "Commands",
    "UI rounding boundary (display layer only)", "UI chart conventions", "Non-obvious architecture",
}
CLAUDE_DROPPED_SUBSECTIONS = {"Agent-authored PR guardrails"}


def _remove(repo: Path, rel: str) -> None:
    path = repo / rel
    if path.is_dir():
        shutil.rmtree(path)
    elif path.exists():
        path.unlink()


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


def apply_condition(repo: Path, condition: str) -> None:
    if condition == "A":
        return
    for rel in PROCESS_SET:
        _remove(repo, rel)
    claude = repo / "CLAUDE.md"
    if condition == "B":
        claude.write_text(domain_only_claude(claude.read_text(encoding="utf-8")), encoding="utf-8", newline="\n")
        return
    if condition == "C":
        for rel in DOMAIN_SET:
            _remove(repo, rel)
        (repo / "AGENTS.md").write_text((HERE / "conditions/C-AGENTS.md").read_text(encoding="utf-8"), encoding="utf-8", newline="\n")
        claude.write_text("@AGENTS.md\n", encoding="utf-8", newline="\n")
        return
    raise ValueError(condition)
