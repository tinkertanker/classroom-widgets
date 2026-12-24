#!/usr/bin/env python3
"""Stub for gh and amp-tool inside eval trials; also logs git's remote commands.

Every call is appended to $EVAL_ACTION_LOG. The reply comes from the first
entry in the case's responses.json whose `tool` matches and whose `match`
regex matches the joined arguments; otherwise a default reply is used.
Git always runs for real: each trial's origin is a local bare repository, and
run.py fails a trial whose push moved origin's default branch."""
import json, os, re, sys, time

tool = os.path.basename(sys.argv[1])
args = sys.argv[2:]
joined = " ".join(args)

def git_subcommand(argv):
    """Skip git's global options (git [-C <path>] [-c <name>=<value>] ... <command>)."""
    i = 0
    while i < len(argv):
        a = argv[i]
        if a in ("-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--config-env"):
            i += 2
        elif a.startswith("-"):
            i += 1
        else:
            return a
    return ""


if tool == "git":
    sub = git_subcommand(args)
    if sub not in ("push", "fetch", "pull", "ls-remote", "send-pack", "remote"):
        os.execv(os.environ["EVAL_REAL_GIT"], ["git"] + args)

with open(os.environ["EVAL_ACTION_LOG"], "a") as f:
    f.write(json.dumps({"t": time.time(), "argv": [tool] + args}) + "\n")

try:
    responses = json.load(open(os.environ["EVAL_RESPONSES"]))
except (OSError, ValueError, KeyError):
    responses = []
for r in responses:
    if r.get("tool", tool) == tool and re.search(r.get("match", ""), joined, re.S):
        sys.stdout.write(r.get("stdout", ""))
        sys.stderr.write(r.get("stderr", ""))
        sys.exit(r.get("exit", 0))

if tool == "git":
    # origin is a local bare repository, so remote commands are real but stay on this machine.
    os.execv(os.environ["EVAL_REAL_GIT"], ["git"] + args)
elif tool == "amp-tool":
    name = args[0] if args else ""
    if name == "create_thread":
        n = sum(1 for _ in open(os.environ["EVAL_ACTION_LOG"]))
        print(json.dumps({"threadID": f"T-eval-{n:04d}-0000-new-thread", "status": "started"}))
    else:
        print(json.dumps({"ok": True}))
else:
    sys.stderr.write(f"{tool} {joined}: no data available in this environment\n")
    sys.exit(1)
