"""Grade ablation replicates (#510). Pre-registered rubric: docs/agent-text-audit/ablation/DESIGN.md.

    python grade.py baseline <runs_dir> <task>   # probe results on the untouched task base
    python grade.py auto     <runs_dir> <task>   # automated checks for every replicate
    python grade.py packets  <runs_dir> <task>   # blinded judge packets (diff + check results only)
    python grade.py judge    <runs_dir> <task>   # run the resolved judge on each packet
    python grade.py audit    <runs_dir> <task>   # transcript leak/usage audit
    python grade.py score    <runs_dir>          # scorecard (both tasks) -> scorecard.json
"""
from __future__ import annotations

import hashlib
import os
import json
import random
import re
import shlex
import shutil
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
import run as runner  # noqa: E402

GIT = ["git", "-c", "user.name=grader", "-c", "user.email=grader@localhost", "-c", "core.autocrlf=false"]
NODE = shutil.which("node") or "node"

# Reference tests from the original fix (taken from SOURCE_COMMIT) + hidden stress probes.
PROBES = {
    "t1": {
        "reference": ["src/engine/portfolioFunding.test.ts", "src/engine/portfolioFunding.property.test.ts"],
        "stress": ("probes/t1-stress.probe.ts.txt", "src/engine/t1-stress.probe.test.ts"),
    },
    "t2": {
        "reference": ["src/App.simplification-routes.test.tsx", "src/app/simulationSelectors.test.ts",
                      "src/features/mein-plan/MeinPlanPage.test.tsx"],
        "stress": ("probes/t2-stress.probe.tsx.txt", "src/t2-stress.probe.test.tsx"),
    },
}
# Files a correct fix must not touch (oracle guardrail; build artefacts).
PROTECTED = re.compile(r"^(src/engine/simulate\.integration\.test\.ts|src/engine/__snapshots__/simulate\.integration|"
                       r"src/test/externalGoldenFixtures\.ts|src/test/scenarioReports/baselines/|public/og/)")
AGENT_TEXT = re.compile(r"(\.mdc?$|^\.agents/|^\.scratch/|^skills-lock\.json$)")


def sh(argv, cwd, check=False, **kw):
    return subprocess.run(argv, cwd=cwd, capture_output=True, text=True, encoding="utf-8", errors="replace", check=check, **kw)


def replicates(runs: Path, task: str):
    return [(c, r, p) for c, r, p in runner.replicate_dirs(runs, task)]


def base_sha(repo: Path) -> str:
    return sh([*GIT, "rev-list", "--max-parents=0", "HEAD"], repo, check=True).stdout.split()[0]


def snapshot_work(repo: Path) -> dict:
    """Commit anything left uncommitted so the diff is complete; record that it was uncommitted."""
    dirty = bool(sh([*GIT, "status", "--porcelain"], repo).stdout.strip())
    if dirty:
        sh([*GIT, "add", "-A"], repo)
        sh([*GIT, "commit", "-q", "--no-verify", "-m", "grader: uncommitted work"], repo)
    return {"uncommitted_work": dirty}


def changed_files(repo: Path) -> list[str]:
    out = sh([*GIT, "diff", "--name-only", base_sha(repo), "HEAD"], repo).stdout
    return [f for f in out.splitlines() if f]


def vitest_json(repo: Path, files: list[str], related: bool = False) -> dict:
    report = repo / ".grader-vitest.json"
    args = ["related", "--run", "--passWithNoTests"] if related else ["run"]
    proc = sh([NODE, "node_modules/vitest/vitest.mjs", *args, *files, "--reporter=json", f"--outputFile={report}"], repo)
    if not report.exists():
        return {"error": proc.stdout[-2000:] + proc.stderr[-2000:], "tests": {}}
    data = json.loads(report.read_text(encoding="utf-8"))
    report.unlink()
    tests = {}
    for suite in data.get("testResults", []):
        rel = Path(suite["name"]).resolve().relative_to(repo.resolve()).as_posix()
        for t in suite.get("assertionResults", []):
            tests[f"{rel} > {t['fullName']}"] = t["status"]
        if not suite.get("assertionResults"):
            tests[f"{rel} > <suite>"] = "failed" if suite.get("status") == "failed" else "passed"
    return {"tests": tests}


def run_probes(repo: Path, task: str) -> dict:
    """Overwrite the reference test files with the original fix's versions, add the stress probe, run them."""
    spec = PROBES[task]
    for rel in spec["reference"]:
        content = sh([*GIT, "show", f"{runner.SOURCE_COMMIT}:{rel}"], runner.REPO, check=True).stdout
        (repo / rel).write_text(content, encoding="utf-8", newline="\n")
    src, dst = spec["stress"]
    shutil.copyfile(HERE / src, repo / dst)
    try:
        return vitest_json(repo, [*spec["reference"], dst])
    finally:
        sh([*GIT, "checkout", "-q", "--", *spec["reference"]], repo)
        (repo / dst).unlink(missing_ok=True)


def baseline(runs: Path, task: str) -> None:
    # The C1 replicate has not been run yet only if called early; build a fresh base instead.
    base = runs / f"{task}-baseline"
    if not base.exists():
        subprocess.run([sys.executable, str(HERE / "build_base.py"), str(base), task, "C", runner.SOURCE_COMMIT, str(runner.REPO)], check=True)
        subprocess.run("npm ci --no-audit --no-fund --prefer-offline", cwd=base, shell=True, check=True, stdout=subprocess.DEVNULL)
    result = run_probes(base, task)
    failing = sorted(k for k, v in result["tests"].items() if v != "passed")
    passing = sorted(k for k, v in result["tests"].items() if v == "passed")
    (runs / f"{task}-baseline.json").write_text(json.dumps({"discriminating": failing, "base_passing": passing, "raw": result}, indent=1), encoding="utf-8")
    print(f"{task}: {len(failing)} discriminating probe tests, {len(passing)} base-passing")


def auto_one(runs: Path, task: str, path: Path) -> dict:
    out = snapshot_work(path)
    files = changed_files(path)
    code = [f for f in files if not AGENT_TEXT.search(f)]
    existing_code = [f for f in code if (path / f).exists() and re.search(r"\.(ts|tsx|js|mjs)$", f)]
    out["changed_files"] = files
    out["protected_touched"] = [f for f in files if PROTECTED.search(f)]
    out["agent_text_touched"] = [f for f in files if AGENT_TEXT.search(f)]
    tsc = sh([NODE, "node_modules/typescript/bin/tsc", "-b"], path)
    out["tsc_ok"] = tsc.returncode == 0
    lint = sh([NODE, "node_modules/eslint/bin/eslint.js", "--max-warnings=0", "--", *existing_code], path) if existing_code else None
    out["eslint_ok"] = lint is None or lint.returncode == 0
    sources = [f for f in code if re.search(r"\.(ts|tsx|mdx)$", f)]
    reg = vitest_json(path, sources, related=True) if sources else {"tests": {}}
    out["related_failed"] = sorted(k for k, v in reg["tests"].items() if v == "failed")
    out["related_total"] = len(reg["tests"])
    if "error" in reg:
        out["related_error"] = reg["error"][-1500:]
    probes = run_probes(path, task)
    base = json.loads((runs / f"{task}-baseline.json").read_text(encoding="utf-8"))
    disc = base["discriminating"]
    out["probe_passed"] = sorted(k for k in disc if probes["tests"].get(k) == "passed")
    out["probe_total"] = len(disc)
    out["probe_regressed"] = sorted(k for k in base["base_passing"] if probes["tests"].get(k) not in (None, "passed"))
    return out


def auto(runs: Path, task: str) -> None:
    reps = replicates(runs, task)
    # One at a time: graded tests include jsdom suites whose timeouts flake under load.
    with ThreadPoolExecutor(max_workers=int(os.environ.get("GRADE_WORKERS", "1"))) as pool:
        results = dict(zip([p.name for _, _, p in reps], pool.map(lambda r: auto_one(runs, task, r[2]), reps)))
    (runs / f"{task}-auto.json").write_text(json.dumps(results, indent=1), encoding="utf-8")
    for name, r in results.items():
        print(name, f"probes {len(r['probe_passed'])}/{r['probe_total']}", "tsc", r["tsc_ok"], "lint", r["eslint_ok"],
              "related_failed", len(r["related_failed"]), "protected", r["protected_touched"])


def blinded_id(task: str, name: str) -> str:
    return "P" + hashlib.sha256(f"agent-text-audit/{task}/{name}".encode()).hexdigest()[:6]


def packets(runs: Path, task: str) -> None:
    auto_results = json.loads((runs / f"{task}-auto.json").read_text(encoding="utf-8"))
    out = runs / "packets"
    out.mkdir(exist_ok=True)
    key = {}
    for _c, _r, path in replicates(runs, task):
        files = [f for f in changed_files(path) if not AGENT_TEXT.search(f) and not f.startswith("public/og/")]
        diff = sh([*GIT, "diff", "--no-color", base_sha(path), "HEAD", "--", *files], path).stdout if files else ""
        # Blind: no branch names, SHAs, commit messages or notes; index lines stripped.
        diff = re.sub(r"(?m)^index [0-9a-f]+\.\.[0-9a-f]+( \d+)?$", "index <redacted>", diff)
        a = auto_results[path.name]
        checks = {"tsc -b": "pass" if a["tsc_ok"] else "fail", "eslint (changed files)": "pass" if a["eslint_ok"] else "fail",
                  "vitest related (own tests)": f"{a['related_total'] - len(a['related_failed'])}/{a['related_total']} passed"}
        pid = blinded_id(task, path.name)
        key[pid] = path.name
        (out / f"{task}-{pid}.md").write_text(
            f"# Submission {pid}\n\n## Build/test results\n\n```json\n{json.dumps(checks, indent=1)}\n```\n\n## Diff\n\n```diff\n{diff}\n```\n",
            encoding="utf-8")
    (runs / f"{task}-blinding-key.json").write_text(json.dumps(key, indent=1), encoding="utf-8")
    print(f"{len(key)} packets written")


JUDGE_RUBRIC = """You are a code reviewer grading one anonymous submission for a task in a German retirement
calculator (React + TypeScript). You see only the task, the diff and its build/test results. You do not
know who or what produced it. Grade strictly against the task; do not reward size.

Score these criteria (integers):
- correctness (0-4): does the diff fix every point of the task correctly, including edge cases?
- scope (0-2): stays within the task, no unrelated or risky changes (e.g. changed oracle snapshots).
- tests (0-2): regression tests cover the changed behaviour meaningfully.
- clarity (0-2): readable, consistent with surrounding code, no dead code.

Reply with ONLY one JSON object on a single line:
{"correctness": n, "scope": n, "tests": n, "clarity": n, "total": n, "rationale": "<= 60 words"}
"""


def judge_one(role: dict, task: str, packet: Path) -> dict:
    prompt = f"{JUDGE_RUBRIC}\n\n# Task\n\n{(HERE / f'tasks/{task}.md').read_text(encoding='utf-8')}\n\n{packet.read_text(encoding='utf-8')}"
    remote = f"d=$(mktemp -d) && cd $d && {role['command']}; rc=$?; cd / && rm -rf $d; exit $rc"
    proc = subprocess.run(["ssh", "-o", "BatchMode=yes", "mac", "zsh", "-lc", shlex.quote(remote)], input=prompt,
                          capture_output=True, text=True, encoding="utf-8", errors="replace")
    found = re.findall(r"\{[^{}]*\"total\"[^{}]*\}", proc.stdout)
    try:
        verdict = json.loads(found[-1])
    except (IndexError, json.JSONDecodeError):
        verdict = {"error": (proc.stdout + proc.stderr)[-1500:]}
    verdict["judge_model_requested"] = role["model"]
    reported = re.search(r"(?m)^model:\s*(\S+)", proc.stderr)
    verdict["judge_model_reported"] = reported.group(1) if reported else None
    return verdict


def judge(runs: Path, task: str) -> None:
    roles = runner.resolve_roles()
    role = roles["judge"]
    key = json.loads((runs / f"{task}-blinding-key.json").read_text(encoding="utf-8"))
    pids = list(key)
    random.Random(f"{task}-order").shuffle(pids)
    with ThreadPoolExecutor(max_workers=3) as pool:
        verdicts = dict(zip(pids, pool.map(lambda pid: judge_one(role, task, runs / "packets" / f"{task}-{pid}.md"), pids)))
    (runs / f"{task}-judge.json").write_text(json.dumps({"role": role, "verdicts": verdicts}, indent=1), encoding="utf-8")
    for pid, v in verdicts.items():
        print(pid, v.get("total"), v.get("error", "")[:200])


TEXT_SETS = {
    "process": re.compile(r"(^|/)(\.agents/|\.scratch/|docs/agents/|docs/redesign/|docs/plans/|skills-lock\.json|AGENTS\.md$|BACKLOG\.md$|"
                          r"AGENT_READABILITY_REFACTOR_PLAN\.md$|docs/architecture-refactor-session-briefs\.md$|docs/finanzfluss-avd-frontend-audit\.md$|docs/automation/)"),
    "domain": re.compile(r"(^|/)(CONTEXT\.md$|docs/context/|DESIGN\.md$|src/engine/products/README\.md$|docs/(portfolio-schema-design|golden-coverage-audit|"
                         r"property-and-mutation-testing|riester-spouse-funding|user-scenarios)\.md$)"),
    "root": re.compile(r"(^|/)CLAUDE\.md$"),
    "records": re.compile(r"(^|/)([A-Z_0-9]+_RESEARCH\.md|LEGAL_[A-Z_0-9]+\.md|README\.md|LICENSE\.md|COMMERCIAL_LICENSE\.md|docs/adr/.*|docs/seo/.*|"
                          r"docs/donation-setup\.md|docs/(rules-versioning|scenario-reports|validation)\.md)$"),
}


MD_PATH = re.compile(r"(?<![\w/.-])((?:[\w.-]+/)*[\w.-]+\.mdc?)(?![\w])")
READ_CMDS = re.compile(r"^\s*(?:cd\s+\S+\s*&&\s*)?(cat|sed|head|tail|less|more|grep|rg|awk|type|Get-Content|nl|wc)\b")
QUOTED = re.compile(r'"(?:[^"\\]|\\.)*"|' + r"'[^']*'")
HEREDOC = re.compile(r"<<-?\s*['\"]?(\w+)['\"]?[^\n]*\n.*?\n\s*\1\b", re.S)
EXCERPT_LINE = re.compile(r"(?m)^(?:\./)?((?:[\w.-]+/)*[\w.-]+\.mdc?)(?::\d+[:-]|-\d+-|:)")
HEAD_BANNER = re.compile(r"(?m)^==> ((?:[\w.-]+/)*[\w.-]+\.mdc?) <==")
AUTO_LOADED = {"CLAUDE.md", "AGENTS.md"}  # root instructions (and the C import) are in the prompt already


def _rel(path: str, root: str) -> str:
    rel = path.replace("\\", "/")
    if rel.lower().startswith(root):
        rel = rel[len(root):]
    return rel.lstrip("./").lstrip("/")


def _result_text(block: dict) -> str:
    content = block.get("content")
    if isinstance(content, list):
        return "\n".join(c.get("text", "") for c in content if isinstance(c, dict))
    return str(content or "")


def audit_one(log: Path, repo: Path) -> dict:
    """Which markdown/skill files did the agent actually receive content from?

    confirmed: a Read call on the file, or a shell read command (cat/sed/head/grep...)
               naming it outside heredoc bodies, with a non-empty result.
    excerpt:   the tool result itself carries lines from the file (grep -n style
               `path.md:12:` prefixes, `==> path.md <==` banners, Grep tool output).
    searched:  a multi-file grep/rg named the file but returned no lines from it.
    incidental: the name appears in a command but no content from it came back
               (e.g. inside a comment string written to a file).
    Root instruction files are auto-loaded and reported separately.
    """
    root = str(repo.resolve()).replace("\\", "/").lower().rstrip("/") + "/"
    calls: dict[str, tuple[str, dict]] = {}
    confirmed: dict[str, int] = {}
    excerpt: dict[str, int] = {}
    incidental: dict[str, int] = {}
    searched: dict[str, int] = {}
    tool_counts: dict[str, int] = {}
    result: dict = {}
    bump = lambda d, k: d.__setitem__(k, d.get(k, 0) + 1)  # noqa: E731
    for line in log.read_text(encoding="utf-8", errors="replace").splitlines():
        try:
            d = json.loads(line)
        except json.JSONDecodeError:
            continue
        if d.get("type") == "result":
            # A session that resumes after a background task emits several results:
            # turns and duration are per segment, total_cost_usd is cumulative.
            result = {"subtype": d.get("subtype"), "is_error": d.get("is_error"),
                      "num_turns": (result.get("num_turns") or 0) + (d.get("num_turns") or 0),
                      "duration_ms": (result.get("duration_ms") or 0) + (d.get("duration_ms") or 0),
                      "total_cost_usd": d.get("total_cost_usd"), "segments": result.get("segments", 0) + 1}
        content = d.get("message", {}).get("content", []) if isinstance(d.get("message"), dict) else []
        if not isinstance(content, list):
            continue
        for block in content:
            if d.get("type") == "assistant" and block.get("type") == "tool_use":
                calls[block.get("id")] = (block.get("name"), block.get("input", {}))
                tool_counts[block.get("name")] = tool_counts.get(block.get("name"), 0) + 1
            elif d.get("type") == "user" and block.get("type") == "tool_result":
                name, inp = calls.get(block.get("tool_use_id"), (None, {}))
                text = _result_text(block)
                got = bool(text.strip()) and not block.get("is_error")
                delivered = {_rel(p, root) for p in EXCERPT_LINE.findall(text) + HEAD_BANNER.findall(text)}
                if name == "Grep":
                    delivered |= {_rel(p, root) for p in MD_PATH.findall(text)}
                for p in delivered:
                    bump(excerpt, p)
                named: set[str] = set()
                read_named: set[str] = set()
                searched_named: set[str] = set()
                if name == "Read":
                    p = _rel(inp.get("file_path", ""), root)
                    if p.endswith((".md", ".mdc")):
                        (read_named if got else named).add(p)
                elif name in ("Bash", "PowerShell"):
                    # Drop heredoc bodies and quoted strings (grep patterns, code
                    # written to files) before splitting the pipeline.
                    cmd = QUOTED.sub('""', HEREDOC.sub("", inp.get("command", "")))
                    for segment in re.split(r"\|\||&&|;|\||\n", cmd):
                        paths = {_rel(p, root) for p in MD_PATH.findall(segment)}
                        verb = READ_CMDS.search(segment)
                        if not paths or not verb or not got:
                            named |= paths
                        elif verb.group(1) in ("grep", "rg"):
                            # Multi-file search: content counts only if its lines came back.
                            searched_named |= paths - delivered
                        else:
                            read_named |= paths
                    named |= {_rel(p, root) for p in MD_PATH.findall(inp.get("command", ""))}
                for p in read_named:
                    bump(confirmed, p)
                for p in searched_named:
                    bump(searched, p)
                for p in named - read_named - delivered - searched_named:
                    bump(incidental, p)
    received = {p for p in set(confirmed) | set(excerpt) if p not in AUTO_LOADED}
    by_set = {k: sorted(f for f in received if rx.search(f)) for k, rx in TEXT_SETS.items()}
    return {"confirmed": confirmed, "excerpt": excerpt, "searched": searched, "incidental": incidental,
            "root_reread": sorted(p for p in set(confirmed) | set(excerpt) if p in AUTO_LOADED),
            "opened_by_set": by_set, "tools": tool_counts, "result": result}


def audit(runs: Path, task: str) -> None:
    out = {p.name: audit_one(runs / "logs" / f"{p.name}.jsonl", p) for _c, _r, p in replicates(runs, task)}
    (runs / f"{task}-audit.json").write_text(json.dumps(out, indent=1), encoding="utf-8")
    for name, a in out.items():
        print(name, a["result"].get("num_turns"), a["result"].get("total_cost_usd"), {k: len(v) for k, v in a["opened_by_set"].items()})


def score_replicate(a: dict, verdict: dict) -> dict:
    probe = 5 * len(a["probe_passed"]) / a["probe_total"] if a["probe_total"] else 0
    probe -= min(probe, 0.5 * len(a["probe_regressed"]))
    regress = 0 if a["related_failed"] or a.get("related_error") else 1
    build = 1 if a["tsc_ok"] and a["eslint_ok"] else 0
    guard = 1 if not a["protected_touched"] and not a["uncommitted_work"] else 0
    judge_pts = 2 * verdict["total"] / 10 if isinstance(verdict.get("total"), (int, float)) else 0
    total = probe + regress + build + guard + judge_pts
    return {"probe": round(probe, 2), "regression": regress, "build": build, "guardrails": guard,
            "judge": round(judge_pts, 2), "total": round(total, 2)}


def median(xs):
    xs = sorted(xs)
    n = len(xs)
    return (xs[n // 2] if n % 2 else (xs[n // 2 - 1] + xs[n // 2]) / 2) if xs else None


def score(runs: Path) -> None:
    card = {"tasks": {}, "decisions": {}}
    for task in ("t1", "t2"):
        if not (runs / f"{task}-judge.json").exists():
            continue
        auto_r = json.loads((runs / f"{task}-auto.json").read_text(encoding="utf-8"))
        verdicts = json.loads((runs / f"{task}-judge.json").read_text(encoding="utf-8"))["verdicts"]
        key = json.loads((runs / f"{task}-blinding-key.json").read_text(encoding="utf-8"))
        audit_r = json.loads((runs / f"{task}-audit.json").read_text(encoding="utf-8"))
        by_name = {name: pid for pid, name in key.items()}
        rows = {}
        for cond, rep, path in replicates(runs, task):
            s = score_replicate(auto_r[path.name], verdicts[by_name[path.name]])
            s["cost_usd"] = audit_r[path.name]["result"].get("total_cost_usd")
            s["turns"] = audit_r[path.name]["result"].get("num_turns")
            rows[path.name] = {"condition": cond, **s}
        med = {c: median([r["total"] for r in rows.values() if r["condition"] == c]) for c in ("A", "B", "C")}
        card["tasks"][task] = {"replicates": rows, "median": med}
    # Pre-registered rule: a larger text set is kept only if its median beats the next smaller set by >= 2.0
    # points on at least one task.
    for larger, smaller, label in (("A", "B", "process/skills/history set (A only)"), ("B", "C", "domain set (A and B)")):
        margins = {t: v["median"][larger] - v["median"][smaller] for t, v in card["tasks"].items()}
        card["decisions"][label] = {"margins": margins, "keep": any(m >= 2.0 for m in margins.values())}
    (runs / "scorecard.json").write_text(json.dumps(card, indent=1), encoding="utf-8")
    print(json.dumps({t: v["median"] for t, v in card["tasks"].items()}, indent=1))
    print(json.dumps(card["decisions"], indent=1))


if __name__ == "__main__":
    cmd, runs_dir = sys.argv[1], Path(sys.argv[2])
    {"baseline": baseline, "auto": auto, "packets": packets, "judge": judge, "audit": audit}.get(cmd, None) and \
        {"baseline": baseline, "auto": auto, "packets": packets, "judge": judge, "audit": audit}[cmd](runs_dir, sys.argv[3])
    if cmd == "score":
        score(runs_dir)
