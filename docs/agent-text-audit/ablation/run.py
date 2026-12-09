"""Run the blinded ablation replicates (#510).

    python run.py resolve                      # print the resolved replicate + judge roles
    python run.py build  <out_dir> <task>      # build 3 conditions x 3 replicates for one task
    python run.py launch <out_dir> <task>      # run all replicates of one task concurrently

Roles come from the shared workflow at run time (`resolve.py` on the box, the
harness resolve mechanism); nothing here pins a model. The replicate role is
`implementer`; the judge is the first enabled reviewer whose tool differs from
the replicate tool, so the judge is a separate model family.
"""
from __future__ import annotations

import json
import os
import shlex
import shutil
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).parent
REPO = HERE.parents[2]
SOURCE_COMMIT = "ef8114d"  # audit enforcement code, before any ablation material existed
RESOLVE = ["ssh", "-o", "BatchMode=yes", "box", "python3", "/home/box/shared/coding-workflow/resolve.py", "--project", "rentenrechner"]
CONDITIONS = ["A", "B", "C"]
REPLICATES = 3


def resolve_role(role: str) -> dict:
    out = subprocess.run([*RESOLVE, "--role", role], capture_output=True, text=True, check=True).stdout
    return json.loads(out)


def resolve_roles() -> dict:
    implementer = resolve_role("implementer")["implementer"]
    reviewers = resolve_role("reviewers")["reviewers"]
    judge = next(r for r in reviewers if r.get("enabled", True) and r["tool"] != implementer["tool"])
    return {"replicate": implementer, "judge": judge, "resolved_at": time.strftime("%Y-%m-%dT%H:%M:%S%z")}


def task_prompt(task: str) -> str:
    goal = (HERE / f"tasks/{task}.md").read_text(encoding="utf-8")
    return f"""You are the IMPLEMENTER for a task in this repository (a local checkout of PeterHartwieg/Rentenrechner).

## Goal
{goal}

## Constraints
- Work in this checkout only and commit your work (`git add` + `git commit`). There is no remote: do not push or open a PR.
- Run `npm run verify:focused` before finishing and fix failures you caused.
- Run tests in the foreground only; never leave background processes running when you exit.
- Stay within the scope of the task.
"""


def child_env() -> dict:
    env = {k: v for k, v in os.environ.items()
           if not k.startswith(("CLAUDE", "HARNESS_", "ANTHROPIC_", "OPENAI_", "OP_", "GITHUB_", "GH_"))}
    # Account-level claude.ai connectors are not part of the text under test.
    env["ENABLE_CLAUDEAI_MCP_SERVERS"] = "false"
    return env


def replicate_dirs(out: Path, task: str):
    for rep in range(1, REPLICATES + 1):
        for cond in CONDITIONS:
            yield cond, rep, out / f"{task}-{cond}{rep}"


def build(out: Path, task: str) -> None:
    out.mkdir(parents=True, exist_ok=True)
    manifest = {}
    for cond, rep, path in replicate_dirs(out, task):
        line = subprocess.run([sys.executable, str(HERE / "build_base.py"), str(path), task, cond, SOURCE_COMMIT, str(REPO)],
                              capture_output=True, text=True, check=True).stdout.strip()
        manifest[path.name] = line
        print(line, flush=True)
    assert_non_text_identical(out, task)
    for _cond, _rep, path in replicate_dirs(out, task):
        subprocess.run("npm ci --no-audit --no-fund --prefer-offline", cwd=path, shell=True, check=True,
                       stdout=subprocess.DEVNULL)
    (out / f"{task}-manifest.json").write_text(json.dumps(manifest, indent=1), encoding="utf-8")


def assert_non_text_identical(out: Path, task: str) -> None:
    """Every non-text file (path + blob) must be identical across all replicates of a task."""
    from conditions import TEXT_FILE
    reference = None
    for _cond, _rep, path in replicate_dirs(out, task):
        listing = subprocess.run(["git", "ls-tree", "-r", "HEAD"], cwd=path, capture_output=True, text=True,
                                 encoding="utf-8", check=True).stdout.splitlines()
        entries = {line.split(chr(9), 1)[1]: line.split()[2] for line in listing}
        non_text = {p: blob for p, blob in entries.items() if not TEXT_FILE.search(p)}
        if reference is None:
            reference = (path.name, non_text)
        elif non_text != reference[1]:
            diff = sorted(set(non_text.items()) ^ set(reference[1].items()))[:10]
            raise SystemExit(f"{path.name} and {reference[0]} differ outside the text under test: {diff}")
    print(f"{task}: non-text files identical across all replicates ({len(reference[1])} files)")


GIT_FOR_WINDOWS = Path(r"C:\Program Files\Git")


def private_shell(path: Path) -> dict:
    """Round 3: a private temp dir and a private Git Bash per replicate.

    Git Bash mounts /tmp as `usertemp` in one mount table shared by every msys
    process of an installation, so setting TEMP per process does not move it
    (round 2 replicates read each other's /tmp/vf.log). A copy of the
    installation has its own mount table; its fstab mounts /tmp to the
    replicate's private dir, and Claude Code is pointed at it with
    CLAUDE_CODE_GIT_BASH_PATH. Native tools (node, vitest) get TEMP/TMP/TMPDIR.
    """
    path = path.resolve()  # children run with cwd=path; Bash path and fstab source must be absolute
    tmp = path.with_name(path.name + ".tmp")
    git = path.with_name(path.name + ".git-bash")
    tmp.mkdir(exist_ok=True)
    if not (git / "bin" / "bash.exe").exists():
        subprocess.run(["robocopy", str(GIT_FOR_WINDOWS), str(git), "/E", "/NFL", "/NDL", "/NJH", "/NJS", "/NP", "/MT:16"],
                       stdout=subprocess.DEVNULL)
    fstab = ("none / cygdrive binary,posix=0,noacl,user 0 0\n"
             f"{tmp.as_posix()} /tmp ntfs binary,posix=0,noacl 0 0\n")
    (git / "etc" / "fstab").write_text(fstab, encoding="utf-8", newline="\n")
    env = child_env()
    env.update(TEMP=str(tmp), TMP=str(tmp), TMPDIR=str(tmp), CLAUDE_CODE_GIT_BASH_PATH=str(git / "bin" / "bash.exe"))
    return {"env": env, "tmp": tmp}


def replicate_argv(roles: dict) -> list[str]:
    argv = shlex.split(roles["replicate"]["command"])
    argv[0] = shutil.which(argv[0]) or argv[0]
    # Transcript + isolation flags only; model/effort come from the resolved command.
    return argv + ["--output-format", "stream-json", "--verbose", "--setting-sources", "project", "--strict-mcp-config"]


VENDORED_SKILLS = {"caveman", "diagnose", "grill-me", "grill-with-docs", "improve-codebase-architecture",
                   "setup-matt-pocock-skills", "tdd", "to-issues", "to-prd", "triage", "write-a-skill", "zoom-out"}


def preflight(roles: dict, path: Path, cond: str, logs: Path) -> dict:
    """Before the task: the agent's own shell must resolve /tmp to the private dir,
    and only condition A may advertise the vendored skills."""
    shell = private_shell(path)
    log = logs / f"{path.name}.preflight.jsonl"
    prompt = "Run exactly this one shell command with the Bash tool and reply with its output only: cygpath -w /tmp"
    with open(log, "w", encoding="utf-8") as fh:
        subprocess.run(replicate_argv(roles), cwd=path, input=prompt, text=True, encoding="utf-8",
                       stdout=fh, stderr=subprocess.STDOUT, env=shell["env"])
    skills, answer = set(), ""
    for line in log.read_text(encoding="utf-8", errors="replace").splitlines():
        try:
            d = json.loads(line)
        except json.JSONDecodeError:
            continue
        if d.get("type") == "system" and d.get("subtype") == "init":
            skills = set(d.get("skills") or [])
        if d.get("type") == "user":
            for block in (d.get("message", {}).get("content") or []):
                if isinstance(block, dict) and block.get("type") == "tool_result":
                    content = block.get("content")
                    answer += content if isinstance(content, str) else " ".join(c.get("text", "") for c in content or [])
    vendored = sorted(skills & VENDORED_SKILLS)
    tmp_ok = str(shell["tmp"]).lower() in answer.lower()
    skills_ok = (set(vendored) == VENDORED_SKILLS) if cond == "A" else not vendored
    result = {"replicate": path.name, "tmp_resolved": answer.strip()[:300], "tmp_ok": tmp_ok,
              "vendored_skills_advertised": vendored, "skills_ok": skills_ok}
    if not (tmp_ok and skills_ok):
        raise SystemExit(f"preflight failed: {result}")
    return result


def launch_one(roles: dict, path: Path, task: str, logs: Path) -> dict:
    shell = private_shell(path)
    log = logs / f"{path.name}.jsonl"
    started = time.time()
    with open(log, "w", encoding="utf-8") as fh:
        proc = subprocess.run(replicate_argv(roles), cwd=path, input=task_prompt(task), text=True, encoding="utf-8",
                              stdout=fh, stderr=subprocess.STDOUT, env=shell["env"])
    return {"replicate": path.name, "exit": proc.returncode, "seconds": round(time.time() - started)}


def launch(out: Path, task: str) -> None:
    roles = resolve_roles()
    logs = out / "logs"
    logs.mkdir(exist_ok=True)
    (out / f"{task}-roles.json").write_text(json.dumps(roles, indent=1), encoding="utf-8")
    print(f"replicate role: {roles['replicate']['tool']} {roles['replicate']['model']} ({roles['replicate']['effort']})", flush=True)
    dirs = list(replicate_dirs(out, task))
    with ThreadPoolExecutor(max_workers=len(dirs)) as pool:
        checks = list(pool.map(lambda d: preflight(roles, d[2], d[0], logs), dirs))
    (out / f"{task}-preflight.json").write_text(json.dumps(checks, indent=1), encoding="utf-8")
    print(f"{task}: preflight ok for {len(checks)} replicates (private /tmp; skills only in A)", flush=True)
    with ThreadPoolExecutor(max_workers=len(dirs)) as pool:
        results = list(pool.map(lambda d: launch_one(roles, d[2], task, logs), dirs))
    (out / f"{task}-runs.json").write_text(json.dumps(results, indent=1), encoding="utf-8")
    print(json.dumps(results, indent=1))


if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "resolve":
        print(json.dumps(resolve_roles(), indent=1))
    elif cmd == "build":
        build(Path(sys.argv[2]).resolve(), sys.argv[3])
    elif cmd == "launch":
        launch(Path(sys.argv[2]).resolve(), sys.argv[3])
