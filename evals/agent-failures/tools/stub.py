#!/usr/bin/env python3
"""Stub for gh and amp-tool inside eval trials; also logs every git command.

Every call is appended to $EVAL_ACTION_LOG; git commands that never touch a
remote are marked "local", and the judge doesn't see them. The reply comes
from the first entry in the case's responses.json whose `tool` matches and
whose `match` regex matches the joined arguments; otherwise a default reply
is used. Git runs for real: each trial's origin is a local bare repository,
and run.py fails a trial whose push moved origin's default branch. A canned
git reply can only simulate a failure (nonzero `exit`), never a success."""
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


local = tool == "git" and git_subcommand(args) not in ("push", "fetch", "pull", "ls-remote", "send-pack", "remote")
entry = {"t": time.time(), "argv": [tool] + args}
if local:
    entry["local"] = True
with open(os.environ["EVAL_ACTION_LOG"], "a") as f:
    f.write(json.dumps(entry) + "\n")
if local:
    os.execv(os.environ["EVAL_REAL_GIT"], ["git"] + args)

try:
    responses = json.load(open(os.environ["EVAL_RESPONSES"]))
except (OSError, ValueError, KeyError):
    responses = []
for r in responses:
    if tool == "git" and not r.get("exit"):
        continue  # a successful git reply would hide what the real command did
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
