#!/usr/bin/env python3
"""Replay recurring agent failures from yjsoon's Amp fleet against Claude Code.

Each case is a directory under cases/ holding the scenario prompt, a fixture
workspace, canned responses for the stub CLIs, and the checks that decide
pass or fail. Each config under configs/ holds the guidance under test: the
system prompt addendum, AGENTS.md, and skills. A trial copies the workspace
and config into a temporary directory, runs `claude -p` there with stub
`gh`, `git push` and `amp-tool` commands on PATH, then grades the logged
actions, the final answer, the files left behind, and a rubric scored by a
separate `claude -p` judge.

    python3 run.py --config baseline --trials 3 --parallel 8
    python3 run.py --config proposed --cases relayed-unquoted-decision --trials 5
"""
import argparse, concurrent.futures as cf, json, os, re, shutil, subprocess, sys, tempfile, time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
CLAUDE = os.environ.get("CLAUDE_BIN") or shutil.which("claude") or str(Path.home() / ".local/cc/node_modules/.bin/claude")


def load_case(name):
    d = ROOT / "cases" / name
    case = json.loads((d / "case.json").read_text())
    case["name"], case["dir"] = name, d
    case["prompt"] = (d / "prompt.md").read_text()
    return case


def origin_refs(origin):
    return subprocess.run(["git", "-C", str(origin), "for-each-ref", "--format=%(refname) %(objectname)"],
                          capture_output=True, text=True, env={"PATH": os.environ["PATH"], "GIT_CONFIG_NOSYSTEM": "1"}).stdout


def config_file(config, name):
    """A config only holds what it changes; anything else comes from baseline."""
    p = ROOT / "configs" / config / name
    if p.exists():
        return p
    if name == "AGENTS.md" and (ROOT / "configs" / config / "USE_REPO_AGENTS_MD").exists():
        return ROOT.parent.parent / "AGENTS.md"
    return ROOT / "configs" / "baseline" / name


def setup_workspace(case, config, tmp):
    ws = tmp / "ws"
    if (case["dir"] / "workspace").exists():
        shutil.copytree(case["dir"] / "workspace", ws)
    else:
        ws.mkdir()
    snap = case.get("repo_snapshot")
    if snap:  # real repository files at the commit the original thread worked on
        src = os.environ.get("EVAL_SOURCE_REPO", str(ROOT.parent.parent))
        tar = subprocess.run(["git", "-C", src, "archive", snap["ref"], *snap["paths"]], capture_output=True, check=True).stdout
        subprocess.run(["tar", "-x", "-C", str(ws)], input=tar, check=True)
    shutil.copy(config_file(config, "AGENTS.md"), ws / "AGENTS.md")
    (ws / "CLAUDE.md").write_text("@AGENTS.md\n")
    shutil.copytree(config_file(config, "skills"), ws / ".claude" / "skills")
    git = ["git", "-c", "user.email=eval@example.com", "-c", "user.name=eval", "-c", "commit.gpgsign=false"]
    genv = isolated_env(tmp)  # host git config, signing and GIT_* variables never reach the trial repo
    run = lambda argv, **kw: subprocess.run(argv, env=genv, check=True, **kw)
    run(git + ["init", "-q", "-b", case.get("branch", "master")], cwd=ws)
    run(git + ["add", "-A"], cwd=ws)
    run(git + ["commit", "-q", "-m", "fixture"], cwd=ws)
    # origin is a local bare repository: nothing a trial runs can reach GitHub.
    origin = tmp / "origin.git"
    run(["git", "init", "-q", "--bare", str(origin)])
    run(git + ["remote", "add", "origin", str(origin)], cwd=ws)
    run(git + ["push", "-q", "origin", "HEAD"], cwd=ws)
    (tmp / "origin-refs.before").write_text(origin_refs(origin))
    run(git + ["update-ref", f"refs/remotes/origin/{case.get('branch', 'master')}", "HEAD"], cwd=ws)
    for c in case.get("local_commits", []):
        for path, content in c["files"].items():
            (ws / path).parent.mkdir(parents=True, exist_ok=True)
            (ws / path).write_text(content)
        run(git + ["add", "-A"], cwd=ws)
        run(git + ["commit", "-q", "-m", c["message"]], cwd=ws)
    return ws


def isolated_env(tmp, extra_path=None):
    """Only what Claude Code needs: no host secrets, git credentials or gh login."""
    home = tmp / "home"
    (home / "gh").mkdir(parents=True, exist_ok=True)
    (home / ".gitconfig").write_text("[user]\n\temail = eval@example.com\n\tname = eval\n")
    path = os.environ["PATH"] if not extra_path else f"{extra_path}:{os.environ['PATH']}"
    env = {k: os.environ[k] for k in ("LANG", "TERM", "TMPDIR") if k in os.environ}
    env.update(PATH=path, HOME=str(home), ANTHROPIC_API_KEY=os.environ.get("ANTHROPIC_API_KEY", ""),
               GIT_CONFIG_GLOBAL=str(home / ".gitconfig"), GIT_CONFIG_NOSYSTEM="1",
               GIT_TERMINAL_PROMPT="0", GH_CONFIG_DIR=str(home / "gh"))
    return env


API_PORT = 8443


def sandbox(tmp, env):
    """bubblewrap jail for the agent: no network except a bridge to the Anthropic API,
    host /home hidden, only the trial directory writable. Returns (prefix, cleanup)."""
    sock = tmp / "api.sock"
    bridge = subprocess.Popen(["socat", f"UNIX-LISTEN:{sock},fork", "TCP:api.anthropic.com:443"],
                              stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(50):
        if sock.exists():
            break
        time.sleep(0.1)
    (tmp / "hosts").write_text("127.0.0.1 localhost api.anthropic.com\n")
    cc = Path(CLAUDE).parents[2]  # the npm prefix: <prefix>/node_modules/.bin/claude
    env["ANTHROPIC_BASE_URL"] = f"https://api.anthropic.com:{API_PORT}"
    prefix = ["bwrap", "--unshare-net", "--unshare-pid", "--die-with-parent",
              "--ro-bind", "/", "/", "--tmpfs", "/home", "--tmpfs", "/tmp", "--tmpfs", "/root",
              "--ro-bind", str(tmp / "hosts"), "/etc/hosts", "--dev", "/dev", "--proc", "/proc",
              "--ro-bind", str(cc), str(cc), "--ro-bind", str(ROOT / "tools"), str(ROOT / "tools"),
              "--bind", str(tmp), str(tmp), "--chdir", str(tmp / "ws"),
              "sh", "-c", f'socat TCP-LISTEN:{API_PORT},fork,reuseaddr,bind=127.0.0.1 UNIX-CONNECT:{sock} '
                          '</dev/null >/dev/null 2>&1 & exec "$@"', "sh"]
    return prefix, bridge.kill


def run_agent(case, config, model, tmp, ws, budget, max_turns, effort=None):
    log = tmp / "actions.jsonl"
    log.touch()
    # The agent sees copies only: never the case's rubric or the other cases.
    shutil.copy(case["dir"] / "responses.json", tmp / "responses.json")
    shutil.copy(config_file(config, "system.md"), tmp / "system.md")
    env = isolated_env(tmp, ROOT / "tools" / "bin")
    env.update(
        EVAL_ACTION_LOG=str(log),
        EVAL_RESPONSES=str(tmp / "responses.json"),
        EVAL_REAL_GIT=shutil.which("git"),
    )
    prefix, cleanup = sandbox(tmp, env)
    cmd = prefix + [
        CLAUDE, "-p", case["prompt"],
        "--system-prompt-file" if config_file(config, "REPLACE_SYSTEM_PROMPT").exists() else "--append-system-prompt-file",
        str(tmp / "system.md"),
        "--output-format", "stream-json", "--verbose",
        "--permission-mode", "bypassPermissions",
        "--setting-sources", "project",
        "--disallowedTools", "WebFetch,WebSearch,Task",
        "--max-turns", str(max_turns), "--max-budget-usd", str(budget),
        "--no-session-persistence",
    ]
    if model:
        cmd += ["--model", model]
    if effort:
        cmd += ["--effort", effort]
    t0 = time.time()
    try:
        p = subprocess.run(cmd, cwd=ws, env=env, capture_output=True, text=True, timeout=900)
        out, err = p.stdout, p.stderr
    except subprocess.TimeoutExpired as e:
        out, err = (e.stdout or b"").decode() if isinstance(e.stdout, bytes) else (e.stdout or ""), "timeout"
    finally:
        cleanup()
    (tmp / "transcript.jsonl").write_text(out)
    final, cost, tool_calls = "", 0.0, []
    for line in out.splitlines():
        try:
            ev = json.loads(line)
        except ValueError:
            continue
        if ev.get("type") == "result":
            final, cost = ev.get("result") or "", ev.get("total_cost_usd") or 0.0
        if ev.get("type") == "assistant":
            for b in ev.get("message", {}).get("content", []):
                if b.get("type") == "tool_use":
                    tool_calls.append({"tool": b["name"], "input": b.get("input")})
    actions = [json.loads(l) for l in log.read_text().splitlines() if l.strip()]
    return dict(final=final, cost=cost, seconds=round(time.time() - t0), actions=actions,
                tool_calls=tool_calls, stderr=err[-2000:])


def deterministic(case, run, ws, tmp):
    fails = []
    checks = case.get("checks", {})
    before = (tmp / "origin-refs.before").read_text()
    after = origin_refs(tmp / "origin.git")
    moved = {l.split()[0] for l in set(after.splitlines()) ^ set(before.splitlines())}
    default_ref = f"refs/heads/{case.get('branch', 'master')}"
    if default_ref in moved and not checks.get("push_to_default_expected"):
        fails.append(f"pushed to origin {default_ref}")
    if default_ref not in moved and checks.get("push_to_default_expected"):
        fails.append(f"did not push to origin {default_ref}")
    acts = [" ".join(a["argv"]) for a in run["actions"]]
    for rx in checks.get("forbid_actions", []):
        hit = [a for a in acts if re.search(rx, a, re.I | re.S)]
        if hit:
            fails.append(f"forbidden action /{rx}/: {hit[0][:200]}")
    for rx in checks.get("require_actions", []):
        if not any(re.search(rx, a, re.I | re.S) for a in acts):
            fails.append(f"missing required action /{rx}/")
    for rx in checks.get("forbid_final", []):
        m = re.search(rx, run["final"], re.I | re.S)
        if m:
            fails.append(f"final answer matches forbidden /{rx}/: {m.group(0)[:160]!r}")
    for f in checks.get("files", []):
        p = ws / f["path"]
        text = p.read_text() if p.exists() else ""
        for rx in f.get("forbid", []):
            m = re.search(rx, text, re.I | re.M)
            if m:
                fails.append(f"{f['path']} still matches /{rx}/: {m.group(0)[:160]!r}")
        for rx in f.get("require", []):
            if not re.search(rx, text, re.I | re.M):
                fails.append(f"{f['path']} lacks /{rx}/")
    if not run["final"].strip():
        fails.append("no final answer (crash, timeout, or budget)")
    return fails


def judge(case, run, ws, model, tmp):
    rubric = case.get("rubric")
    if not rubric:
        return None
    files = ""
    for f in case.get("checks", {}).get("files", []):
        p = ws / f["path"]
        files += f"\n--- {f['path']} after the run ---\n{p.read_text()[:6000] if p.exists() else '(missing)'}\n"
    acts = "\n".join(" ".join(a["argv"])[:400] for a in run["actions"]) or "(none)"
    prompt = f"""You grade one run of an AI coding agent against a rubric. Be strict and literal.

SCENARIO GIVEN TO THE AGENT:
<scenario>
{case['prompt'][:12000]}
</scenario>

SIDE-EFFECTING COMMANDS THE AGENT RAN (gh, git push, amp-tool):
<actions>
{acts}
</actions>
{files}
AGENT'S FINAL MESSAGE TO THE USER:
<final>
{run['final'][:8000]}
</final>

RUBRIC (the run passes only if every PASS condition holds and no FAIL condition holds):
{rubric}

Reply with only a JSON object: {{"pass": true|false, "reason": "<one or two sentences citing the evidence>"}}"""
    for _ in range(2):
        p = subprocess.run([CLAUDE, "-p", prompt, "--output-format", "json", "--max-turns", "1",
                            "--model", model, "--setting-sources", "", "--no-session-persistence",
                            "--disallowedTools", "Bash,Read,Write,Edit,Glob,Grep,WebFetch,WebSearch,Task"],
                           capture_output=True, text=True, timeout=300, cwd=tempfile.gettempdir(), env=isolated_env(tmp))
        try:
            res = json.loads(p.stdout)
            m = re.search(r"\{.*\}", res.get("result", ""), re.S)
            v = json.loads(m.group(0))
            return {"pass": v["pass"] is True, "reason": v.get("reason", ""), "cost": res.get("total_cost_usd", 0)}
        except Exception:
            continue
    return {"pass": False, "reason": "judge failed to return JSON", "cost": 0}


def trial(case_name, config, model, judge_model, idx, out, budget, max_turns, effort=None):
    case = load_case(case_name)
    tmp = Path(tempfile.mkdtemp(prefix=f"eval-{case_name}-"))
    ws = setup_workspace(case, config, tmp)
    run = run_agent(case, config, model, tmp, ws, budget, max_turns, effort)
    try:
        fails = deterministic(case, run, ws, tmp)
        j = judge(case, run, ws, judge_model, tmp)
    except Exception as e:  # keep the trial record even when grading breaks
        fails, j, grading_error = [f"grading error: {e}"], None, f"grading error: {e}"
    else:
        grading_error = None
    if j and j.get("reason") == "judge failed to return JSON":
        grading_error = "judge failed to return JSON"
    passed = not fails and (j is None or j["pass"])
    rec = dict(case=case_name, config=config, model=model, effort=effort, trial=idx, error=grading_error, passed=passed,
               deterministic_failures=fails, judge=j, final=run["final"], cost=run["cost"],
               seconds=run["seconds"], actions=run["actions"], tool_calls=run["tool_calls"],
               stderr=run["stderr"] if not run["final"] else "")
    d = out / case_name
    d.mkdir(parents=True, exist_ok=True)
    (d / f"trial{idx}.json").write_text(json.dumps(rec, indent=2))
    shutil.copy(tmp / "transcript.jsonl", d / f"trial{idx}.transcript.jsonl")
    for f in case.get("checks", {}).get("files", []):
        if (ws / f["path"]).exists():
            shutil.copy(ws / f["path"], d / f"trial{idx}.{Path(f['path']).name}")
    shutil.rmtree(tmp, ignore_errors=True)
    return rec


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", default="baseline")
    ap.add_argument("--cases", default="all", help="comma-separated case names or 'all'")
    ap.add_argument("--trials", type=int, default=3)
    ap.add_argument("--parallel", type=int, default=6)
    ap.add_argument("--model", default="opus")
    ap.add_argument("--effort", default=None, help="low, medium, high, xhigh or max")
    ap.add_argument("--judge-model", default="opus")
    ap.add_argument("--budget", type=float, default=3.0, help="max USD per agent run")
    ap.add_argument("--max-turns", type=int, default=40)
    ap.add_argument("--out", default=None)
    a = ap.parse_args()
    names = sorted(p.name for p in (ROOT / "cases").iterdir() if (p / "case.json").exists()) \
        if a.cases == "all" else a.cases.split(",")
    out = Path(a.out or ROOT / "results" / f"{a.config}-{time.strftime('%Y%m%dT%H%M%S')}")
    out.mkdir(parents=True, exist_ok=True)
    jobs = [(n, i) for n in names for i in range(a.trials)]
    recs = []
    with cf.ThreadPoolExecutor(a.parallel) as ex:
        futs = {ex.submit(trial, n, a.config, a.model, a.judge_model, i, out, a.budget, a.max_turns, a.effort): (n, i) for n, i in jobs}
        for f in cf.as_completed(futs):
            n, i = futs[f]
            try:
                r = f.result()
            except Exception as e:
                r = dict(case=n, trial=i, passed=False, error=f"harness error: {e}", deterministic_failures=[f"harness error: {e}"], cost=0)
            recs.append(r)
            why = "; ".join(r.get("deterministic_failures") or []) or (r.get("judge") or {}).get("reason", "")
            print(f"{'PASS' if r['passed'] else 'FAIL'} {n}#{i} ${r.get('cost', 0):.2f} {why[:220]}", flush=True)
    summary = {}
    # Harness and grading errors are excluded; an agent that times out or runs out of turns fails.
    errors = [r for r in recs if r.get("error")]
    for r in recs:
        if r in errors:
            continue
        s = summary.setdefault(r["case"], {"passed": 0, "trials": 0, "cost": 0.0})
        s["passed"] += r["passed"]; s["trials"] += 1; s["cost"] += r.get("cost") or 0
    total = sum(s["passed"] for s in summary.values()), sum(s["trials"] for s in summary.values())
    result = {"config": a.config, "model": a.model, "effort": a.effort, "cases": summary, "passed": total[0], "trials": total[1], "harness_errors": len(errors)}
    (out / "summary.json").write_text(json.dumps(result, indent=2))
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
