"""Build one ablation replicate checkout: task base + condition text set.

Usage: python build_base.py <clone_dir> <task:t1|t2> <condition:A|B|C> <source_commit> <source_repo>

The clone is a fresh `git clone --no-hardlinks` of the run checkout with the
`origin` remote removed, so nothing a replicate does can reach GitHub. Code is
identical across conditions; only agent-facing text differs (see conditions.py).
"""
from __future__ import annotations

import re
import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from conditions import TEXT_FILE, apply_condition  # noqa: E402

GIT = ["git", "-c", "user.name=ablation", "-c", "user.email=ablation@localhost", "-c", "core.autocrlf=false"]


def git(cwd: Path, *args: str, check: bool = True) -> str:
    proc = subprocess.run([*GIT, *args], cwd=cwd, capture_output=True, text=True, encoding="utf-8")
    if check and proc.returncode != 0:
        raise SystemExit(f"git {' '.join(args)} failed: {proc.stderr}")
    return proc.stdout


def build_t1(repo: Path) -> None:
    # Replay of #497 / PR #502: revert the fix (code and its tests) on top of the audit code.
    git(repo, "revert", "--no-commit", "beef1ac")


def build_t2(repo: Path) -> None:
    # Replay of the Kapital items of #420 / commit 271a653.
    git(repo, "revert", "--no-commit", "271a653", check=False)
    # Conflict 1: the probe test appended to the routes test -> drop it (parent side).
    routes = repo / "src/App.simplification-routes.test.tsx"
    text = routes.read_text(encoding="utf-8")
    text = re.sub(r"<<<<<<< HEAD\n.*?=======\n(.*?)>>>>>>> [^\n]*\n", r"\1", text, flags=re.S)
    routes.write_text(text, encoding="utf-8", newline="\n")
    # Conflict 2: resolveEffectiveScenarioId -> pre-fix body, without the now-unused import.
    sel = repo / "src/utils/simulationSelectors.ts"
    text = sel.read_text(encoding="utf-8")
    text = re.sub(r"<<<<<<< HEAD\n.*?=======\n(.*?)>>>>>>> [^\n]*\n", r"\1", text, flags=re.S)
    text = text.replace("import { pickReturnScenario } from '../engine/returnScenarioPick'\n", "")
    sel.write_text(text, encoding="utf-8", newline="\n")
    for path in ("src/App.simplification-routes.test.tsx", "src/utils/simulationSelectors.ts"):
        git(repo, "add", path)
    if "<<<<<<<" in git(repo, "diff", "--cached"):
        raise SystemExit("unresolved conflict markers in t2 base")


def main() -> None:
    clone, task, condition, source, src_repo = Path(sys.argv[1]), sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5]
    stage = clone.with_name(clone.name + ".stage")
    if stage.exists() or clone.exists():
        raise SystemExit(f"{clone} or its stage already exists")
    subprocess.run([*GIT, "clone", "-q", "--no-hardlinks", "--no-checkout", src_repo, str(stage)], check=True)
    git(stage, "checkout", "-q", "--detach", source)
    {"t1": build_t1, "t2": build_t2}[task](stage)
    git(stage, "commit", "-q", "-m", f"task base {task}")
    task_tree = git(stage, "rev-parse", "HEAD^{tree}").strip()
    allowed = set(apply_condition(stage, condition))
    git(stage, "add", "-A")
    # .claude/* is gitignored; the condition's own files are added explicitly.
    present = sorted(p for p in allowed if (stage / p).exists())
    if present:
        git(stage, "add", "-f", "--", *present)
    git(stage, "commit", "-q", "--allow-empty", "-m", "replicate base")
    tree = git(stage, "rev-parse", "HEAD^{tree}").strip()
    # Text-only check: every path that differs from the task base must be on the
    # condition's explicit list of classified text files, and must be text.
    changed = set(git(stage, "diff", "--name-only", "HEAD~1", "HEAD").splitlines())
    if changed != allowed:
        raise SystemExit(f"condition {condition}: diff {sorted(changed ^ allowed)[:10]} differs from the explicit text list")
    non_text = sorted(p for p in changed if not TEXT_FILE.search(p))
    if non_text:
        raise SystemExit(f"condition {condition} touched non-text files: {non_text}")
    # Export the tree into a fresh one-commit repo: no history (the original
    # fix must not be reachable via git log/show), no remote (nothing can be
    # pushed), and a local origin/main ref so `npm run verify:focused` works.
    clone.mkdir(parents=True)
    git(clone, "init", "-q")
    archive = subprocess.run([*GIT, "archive", "--format=tar", "HEAD"], cwd=stage, capture_output=True, check=True).stdout
    subprocess.run(["tar", "-x", "-C", str(clone)], input=archive, check=True)
    git(clone, "add", "-A", "-f")  # the archive holds only tracked files; keep force-added .claude/skills
    git(clone, "commit", "-q", "-m", "Initial import")
    git(clone, "update-ref", "refs/remotes/origin/main", "HEAD")
    if git(clone, "rev-parse", "HEAD^{tree}").strip() != tree:
        raise SystemExit("exported tree differs from staged tree")
    shutil.rmtree(stage, onerror=_force)
    print(f"{task} {condition} task_tree={task_tree} replicate_tree={tree}")


def _force(func, path, _exc):
    import os, stat
    os.chmod(path, stat.S_IWRITE)
    func(path)


if __name__ == "__main__":
    main()
