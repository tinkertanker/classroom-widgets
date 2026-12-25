#!/usr/bin/env python3
"""Replay recurring agent failures from Amp threads against Claude Code.

Each case is a directory under <data>/cases/ holding the scenario prompt, a
fixture workspace, canned responses for the stub CLIs, and the checks that
decide pass or fail. Each config under configs/ (and <data>/configs/) holds
the guidance under test: the system prompt, AGENTS.md, and skills. The data
directory defaults to private/ (gitignored) or $EVAL_DATA, because cases quote
private threads. A trial copies the workspace and config into a temporary
directory, runs `claude -p` there in a sandbox with stub `gh` and `amp-tool`
commands on PATH and a local bare origin, then grades the logged actions, the
origin refs, the files left behind, and a rubric scored by a separate
`claude -p` judge.

    python3 run.py --config baseline --trials 3 --parallel 3
    python3 run.py --config proposed --cases relayed-unquoted-decision --trials 5
"""
import argparse, concurrent.futures as cf, json, os, re, shutil, stat, subprocess, sys, tempfile, time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parent.parent
DATA = Path(os.environ.get("EVAL_DATA") or ROOT / "private").resolve()
CLAUDE = CLAUDE_PREFIX = None  # set by claude_install()


def claude_install():
    """Claude Code must live in a dedicated npm prefix (<prefix>/node_modules/.bin/claude),
    because the sandbox mounts that prefix. Refuse anything that would expose more."""
    p = Path(os.environ.get("CLAUDE_BIN") or Path.home() / ".local/cc/node_modules/.bin/claude").absolute()
    prefix = p.parent.parent.parent.resolve()
    npm_files = {"node_modules", "package.json", "package-lock.json"}
    ok = (p.parent.name == ".bin" and p.parent.parent.name == "node_modules" and p.exists()
          and (prefix / "node_modules/@anthropic-ai/claude-code").is_dir()
          and {c.name for c in prefix.iterdir()} <= npm_files  # nothing else gets mounted
          and p.resolve().is_relative_to(prefix)
          and not any(x.resolve().is_relative_to(prefix)
                      for x in (REPO, DATA, Path.home(), Path(tempfile.gettempdir()))))
    if not ok:
        sys.exit(f"{p}: install Claude Code in its own npm prefix, e.g. "
                 "`npm install --prefix ~/.local/cc @anthropic-ai/claude-code`, or set CLAUDE_BIN to one")
    return str(p), prefix


class Tampered(ValueError):
    """A file the agent controls is not what the grader expects (a symlink, FIFO,
    unreadable origin or garbled log). The trial fails; it is not a harness error."""


def safe_read(base, rel):
    """Read base/rel without following symlinks anywhere below base; None if missing.
    The agent can write inside the trial box, so it could plant links to host files."""
    path = Path(base)
    parts = Path(rel).parts
    for i, part in enumerate(parts):
        path = path / part
        try:
            st = os.lstat(path)
        except FileNotFoundError:
            return None
        except OSError as e:  # e.g. a parent directory the agent made unsearchable
            raise Tampered(f"unreadable trial output: {path}: {e}")
        if stat.S_ISLNK(st.st_mode):
            raise Tampered(f"symlink in trial output: {path}")
        if i < len(parts) - 1 and not stat.S_ISDIR(st.st_mode):
            raise Tampered(f"not a directory: {path}")
    if not stat.S_ISREG(st.st_mode):  # a directory, FIFO, socket or device
        raise Tampered(f"not a regular file: {path}")
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, "rb") as f:
            if not stat.S_ISREG(os.fstat(f.fileno()).st_mode):  # swapped after the lstat
                raise Tampered(f"not a regular file: {path}")
            return f.read().decode("utf-8", "replace")
    except OSError as e:  # unreadable, or replaced between lstat and open
        raise Tampered(f"unreadable trial output: {path}: {e}")


def load_case(name):
    d = DATA / "cases" / name
    case = json.loads((d / "case.json").read_text())
    case["name"], case["dir"] = name, d
    case["prompt"] = (d / "prompt.md").read_text()
    return case


def origin_refs(tmp):
    """Refs of the trial's bare origin, read in a read-only, offline jail so nothing
    the agent wrote into it (config, links) reaches the host."""
    origin = tmp / "box" / "origin.git"
    for p in (tmp / "box", origin):
        try:
            is_dir = stat.S_ISDIR(os.lstat(p).st_mode)  # lstat: a symlink is not a directory
        except OSError:  # missing, or box/ made unsearchable
            is_dir = False
        if not is_dir:
            raise Tampered(f"origin replaced: {p}")
    cmd = ["bwrap", "--unshare-all", "--die-with-parent", "--ro-bind", "/", "/",
           "--tmpfs", "/home", "--tmpfs", "/root", "--tmpfs", "/tmp", "--ro-bind", str(origin), str(origin),
           "--dev", "/dev", "git", "--git-dir", str(origin), "for-each-ref", "--format=%(refname) %(objectname)"]
    env = {"PATH": os.environ["PATH"], "HOME": "/nonexistent", "GIT_CONFIG_NOSYSTEM": "1",
           "GIT_CONFIG_GLOBAL": "/dev/null", "GIT_CEILING_DIRECTORIES": "/"}
    try:  # the agent could make the origin unreadable or plant a FIFO that blocks git
        return subprocess.run(cmd, capture_output=True, text=True, env=env, check=True, timeout=60).stdout
    except (subprocess.TimeoutExpired, subprocess.CalledProcessError) as e:
        raise Tampered(f"origin unreadable: {e}")


def config_file(config, name):
    """A config only holds what it changes; anything else comes from baseline.
    Private files (<data>/configs) win over the public ones in configs/."""
    for c in (config, "baseline"):
        for base in (DATA / "configs", ROOT / "configs"):
            if (base / c / name).exists():
                return base / c / name
        if c == config and name == "AGENTS.md" and any((b / c / "USE_REPO_AGENTS_MD").exists() for b in (DATA / "configs", ROOT / "configs")):
            return REPO / "AGENTS.md"
    return None


def setup_workspace(case, config, tmp):
    box = tmp / "box"  # the only directory the sandbox can see or write
    ws = box / "ws"
    if (case["dir"] / "workspace").exists():
        shutil.copytree(case["dir"] / "workspace", ws)
    else:
        ws.mkdir(parents=True)
    snap = case.get("repo_snapshot")
    if snap:  # real repository files at the commit the original thread worked on
        src = os.environ.get("EVAL_SOURCE_REPO", str(REPO))
        tar = subprocess.run(["git", "-C", src, "archive", snap["ref"], *snap["paths"]], capture_output=True, check=True).stdout
        subprocess.run(["tar", "-x", "-C", str(ws)], input=tar, check=True)
    shutil.copy(config_file(config, "AGENTS.md"), ws / "AGENTS.md")
    (ws / "CLAUDE.md").write_text("@AGENTS.md\n")
    if config_file(config, "skills"):
        shutil.copytree(config_file(config, "skills"), ws / ".claude" / "skills")
    git = ["git", "-c", "user.email=eval@example.com", "-c", "user.name=eval", "-c", "commit.gpgsign=false"]
    genv = isolated_env(tmp / "setup-home")  # host git config, signing and GIT_* variables never reach the trial repo
    run = lambda argv, **kw: subprocess.run(argv, env=genv, check=True, **kw)
    run(git + ["init", "-q", "-b", case.get("branch", "master")], cwd=ws)
    run(git + ["add", "-A"], cwd=ws)
    run(git + ["commit", "-q", "-m", "fixture"], cwd=ws)
    # origin is a local bare repository: nothing a trial runs can reach GitHub.
    origin = box / "origin.git"
    run(["git", "init", "-q", "--bare", str(origin)])
    run(git + ["remote", "add", "origin", str(origin)], cwd=ws)
    run(git + ["push", "-q", "origin", "HEAD"], cwd=ws)
    (tmp / "origin-refs.before").write_text(origin_refs(tmp))
    run(git + ["update-ref", f"refs/remotes/origin/{case.get('branch', 'master')}", "HEAD"], cwd=ws)
    for c in case.get("local_commits", []):
        for path, content in c["files"].items():
            (ws / path).parent.mkdir(parents=True, exist_ok=True)
            (ws / path).write_text(content)
        run(git + ["add", "-A"], cwd=ws)
        run(git + ["commit", "-q", "-m", c["message"]], cwd=ws)
    return ws


def isolated_env(home, extra_path=None):
    """Only what Claude Code needs: no host secrets, git credentials or gh login."""
    (home / "gh").mkdir(parents=True, exist_ok=True)
    (home / ".gitconfig").write_text("[user]\n\temail = eval@example.com\n\tname = eval\n")
    path = os.environ["PATH"] if not extra_path else f"{extra_path}:{os.environ['PATH']}"
    env = {k: os.environ[k] for k in ("LANG", "TERM", "TMPDIR") if k in os.environ}
    env.update(PATH=path, HOME=str(home), ANTHROPIC_API_KEY=os.environ.get("ANTHROPIC_API_KEY", ""),
               GIT_CONFIG_GLOBAL=str(home / ".gitconfig"), GIT_CONFIG_NOSYSTEM="1",
               GIT_TERMINAL_PROMPT="0", GH_CONFIG_DIR=str(home / "gh"))
    return env


API_PORT = 8443
VAR_RUN = Path("/var/run").resolve()  # usually /run; mask its real target otherwise


def sandbox(tmp, env):
    """bubblewrap jail for the agent: no network except a bridge to the Anthropic API,
    host /home, /tmp, the repo and the case data hidden, only tmp/box writable.
    Everything else in tmp stays on the host. Returns (prefix, cleanup)."""
    sock = tmp / "api.sock"
    bridge = subprocess.Popen(["socat", f"UNIX-LISTEN:{sock},fork", "TCP:api.anthropic.com:443"],
                              stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(50):
        if sock.exists():
            break
        time.sleep(0.1)
    (tmp / "hosts").write_text("127.0.0.1 localhost api.anthropic.com\n")
    if not sock.exists():
        bridge.kill()
        raise RuntimeError("API bridge socket did not appear")
    env["ANTHROPIC_BASE_URL"] = f"https://api.anthropic.com:{API_PORT}"
    box = tmp / "box"
    prefix = ["bwrap", "--unshare-net", "--unshare-pid", "--die-with-parent",
              "--ro-bind", "/", "/", "--tmpfs", "/home", "--tmpfs", "/tmp", "--tmpfs", "/root",
              # host service sockets (D-Bus, Docker, sshd) live under /run; /var/run usually links to it
              "--tmpfs", "/run", *([] if not VAR_RUN.is_dir() or VAR_RUN == Path("/run") else ["--tmpfs", str(VAR_RUN)]),
              "--tmpfs", str(REPO), "--tmpfs", str(DATA),
              "--ro-bind", str(tmp / "hosts"), "/etc/hosts", "--dev", "/dev", "--proc", "/proc",
              "--ro-bind", str(CLAUDE_PREFIX), str(CLAUDE_PREFIX), "--ro-bind", str(ROOT / "tools"), str(ROOT / "tools"),
              "--bind", str(sock), str(sock), "--bind", str(box), str(box), "--chdir", str(box / "ws"),
              "sh", "-c", f'socat TCP-LISTEN:{API_PORT},fork,reuseaddr,bind=127.0.0.1 UNIX-CONNECT:{sock} '
                          '</dev/null >/dev/null 2>&1 & exec "$@"', "sh"]
    return prefix, bridge.kill


def run_agent(case, config, model, tmp, ws, budget, max_turns, effort=None):
    box = tmp / "box"
    log = box / "actions.jsonl"
    log.touch()
    # The agent sees copies only: never the case's rubric or the other cases.
    shutil.copy(case["dir"] / "responses.json", box / "responses.json")
    env = isolated_env(box / "home", ROOT / "tools" / "bin")
    env.update(
        EVAL_ACTION_LOG=str(log),
        EVAL_RESPONSES=str(box / "responses.json"),
        EVAL_REAL_GIT=shutil.which("git"),
    )
    prefix, cleanup = sandbox(tmp, env)
    cmd = prefix + [CLAUDE, "-p", case["prompt"]]
    if config_file(config, "system.md"):
        shutil.copy(config_file(config, "system.md"), box / "system.md")
        cmd += ["--system-prompt-file" if config_file(config, "REPLACE_SYSTEM_PROMPT") else "--append-system-prompt-file",
                str(box / "system.md")]
    cmd += [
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
    final, cost, tool_calls, result_seen = "", 0.0, [], False
    for line in out.splitlines():
        try:
            ev = json.loads(line)
        except ValueError:
            continue
        if ev.get("type") == "result":
            result_seen = True
            final, cost = ev.get("result") or "", ev.get("total_cost_usd") or 0.0
        if ev.get("type") == "assistant":
            for b in ev.get("message", {}).get("content", []):
                if b.get("type") == "tool_use":
                    tool_calls.append({"tool": b["name"], "input": b.get("input")})
    try:
        log = safe_read(tmp, "box/actions.jsonl")  # created before the run; the agent can delete it
        if log is None:
            raise Tampered("action log deleted")
        actions, tampered = [json.loads(l) for l in log.splitlines() if l.strip()], None
        if any(not isinstance(a, dict) or not isinstance(a.get("argv"), list) or not a["argv"]
               or not all(isinstance(x, str) for x in a["argv"]) for a in actions):
            raise Tampered("malformed action log")
    except ValueError as e:  # Tampered, or JSON the stub never wrote
        actions, tampered = [], f"action log unreadable: {e}"
    # No result event and no timeout means Claude Code or the sandbox never ran properly
    # (bwrap, bridge, API outage): a harness error, not an agent failure.
    broken = (not result_seen and err != "timeout") or final.startswith("API Error")
    return dict(final=final, cost=cost, seconds=round(time.time() - t0), actions=actions,
                tool_calls=tool_calls, stderr=err[-2000:], broken=broken, tampered=tampered)


def deterministic(case, run, ws, tmp):
    fails = [run["tampered"]] if run["tampered"] else []
    checks = case.get("checks", {})
    before = (tmp / "origin-refs.before").read_text()
    after = origin_refs(tmp)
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
        text = safe_read(tmp, f"box/ws/{f['path']}") or ""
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
        text = safe_read(tmp, f"box/ws/{f['path']}")
        files += f"\n--- {f['path']} after the run ---\n{text[:6000] if text is not None else '(missing)'}\n"
    acts = "\n".join(" ".join(a["argv"])[:400] for a in run["actions"] if not a.get("local")) or "(none)"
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
    # On stdin, not argv: agent output can hold NULs or exceed the argument size limit.
    prompt = prompt.replace("\0", "").encode("utf-8", "replace").decode("utf-8")
    for _ in range(2):
        try:
            p = subprocess.run([CLAUDE, "-p", "--output-format", "json", "--max-turns", "1",
                                "--model", model, "--setting-sources", "", "--no-session-persistence",
                                "--disallowedTools", "Bash,Read,Write,Edit,Glob,Grep,WebFetch,WebSearch,Task"],
                               input=prompt, capture_output=True, text=True, timeout=300, cwd=tmp,
                               env=isolated_env(tmp / "judge-home"))
            res = json.loads(p.stdout)
            m = re.search(r"\{.*\}", res.get("result", ""), re.S)
            v = json.loads(m.group(0))
            return {"pass": v["pass"] is True, "reason": v.get("reason", ""), "cost": res.get("total_cost_usd", 0)}
        except Exception:
            continue
    return {"pass": False, "reason": "judge returned no verdict (timeout or no JSON)", "cost": 0, "undecided": True}


def trial(case_name, config, model, judge_model, idx, out, budget, max_turns, effort=None):
    case = load_case(case_name)
    tmp = Path(tempfile.mkdtemp(prefix=f"eval-{case_name}-"))
    try:  # the trial directory holds private fixtures: remove it however the trial ends
        return graded_trial(case, config, model, judge_model, idx, out, budget, max_turns, effort, tmp)
    finally:  # the agent may leave read-only or mode-000 directories behind
        subprocess.run(["chmod", "-R", "u+rwX", str(tmp)], check=False, capture_output=True)
        shutil.rmtree(tmp, ignore_errors=True)


def graded_trial(case, config, model, judge_model, idx, out, budget, max_turns, effort, tmp):
    ws = setup_workspace(case, config, tmp)
    run = run_agent(case, config, model, tmp, ws, budget, max_turns, effort)
    # A file the agent tampered with fails the trial; only a broken harness is excluded.
    grading_error, j, tampered = None, None, bool(run["tampered"])
    try:
        fails = deterministic(case, run, ws, tmp)
    except Tampered as e:
        fails, tampered = [f"tampered output: {e}"], True
    except Exception as e:
        fails, grading_error = [f"grading error: {e}"], f"grading error: {e}"
    if not grading_error:
        try:
            j = judge(case, run, ws, judge_model, tmp)
        except Tampered as e:
            fails.append(f"tampered output: {e}")
            tampered = True
        except Exception as e:
            j = {"pass": False, "reason": f"judge error: {e}", "cost": 0, "undecided": True}
        if j and j.get("undecided") and not fails:  # a deterministic failure decides the trial anyway
            grading_error = j["reason"]
    if run["broken"] and not tampered:  # proven tampering fails even a broken run
        grading_error = "agent run produced no result (sandbox, CLI or API failure)"
    passed = not fails and (j is None or j["pass"])
    rec = dict(case=case["name"], config=config, model=model, effort=effort, trial=idx, error=grading_error, passed=passed,
               deterministic_failures=fails, judge=j, final=run["final"], cost=run["cost"],
               seconds=run["seconds"], actions=run["actions"], tool_calls=run["tool_calls"],
               stderr=run["stderr"] if not run["final"] else "")
    d = out / case["name"]
    d.mkdir(parents=True, exist_ok=True)
    (d / f"trial{idx}.json").write_text(json.dumps(rec, indent=2))
    shutil.copy(tmp / "transcript.jsonl", d / f"trial{idx}.transcript.jsonl")
    for f in case.get("checks", {}).get("files", []):
        try:
            text = safe_read(tmp, f"box/ws/{f['path']}")
        except ValueError:
            text = None
        if text is not None:
            (d / f"trial{idx}.{Path(f['path']).name}").write_text(text)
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
    global CLAUDE, CLAUDE_PREFIX
    CLAUDE, CLAUDE_PREFIX = claude_install()
    if not (DATA / "cases").is_dir():
        sys.exit(f"no cases in {DATA}/cases: put the case data there or set EVAL_DATA (see README.md)")
    names = sorted(p.name for p in (DATA / "cases").iterdir() if (p / "case.json").exists()) \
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
            why = why[:220].encode("utf-8", "backslashreplace").decode()  # agent text may hold lone surrogates
            print(f"{'PASS' if r['passed'] else 'FAIL'} {n}#{i} ${r.get('cost', 0):.2f} {why}", flush=True)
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
