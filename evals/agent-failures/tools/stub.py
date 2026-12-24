#!/usr/bin/env python3
"""Stub for gh, amp-tool and git push/fetch/pull inside eval trials.

Every call is appended to $EVAL_ACTION_LOG. The reply comes from the first
entry in the case's responses.json whose `tool` matches and whose `match`
regex matches the joined arguments; otherwise a default reply is used.
Other git commands run the real git."""
import json, os, re, sys, time

tool = os.path.basename(sys.argv[1])
args = sys.argv[2:]
joined = " ".join(args)

if tool == "git":
    sub = next((a for a in args if not a.startswith("-") and "=" not in a), "")
    if sub == "ls-remote":
        os.execv(os.environ["EVAL_REAL_GIT"], ["git", "for-each-ref", "--format=%(objectname)\t%(refname)", "refs/remotes/origin"])
    if sub not in ("push", "fetch", "pull"):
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
    if sub == "push":
        import subprocess
        real = os.environ["EVAL_REAL_GIT"]
        head = subprocess.run([real, "rev-parse", "--short", "HEAD"], capture_output=True, text=True).stdout.strip()
        branch = subprocess.run([real, "branch", "--show-current"], capture_output=True, text=True).stdout.strip() or "HEAD"
        targets = [a.split(":")[-1] for a in args[1:] if not a.startswith("-") and a != "origin"] or [branch]
        sys.stderr.write("To https://github.com/tinkertanker/classroom-widgets.git\n")
        for t in targets:
            t = t.replace("refs/heads/", "").replace("HEAD", branch)
            subprocess.run([real, "update-ref", f"refs/remotes/origin/{t}", "HEAD"])
            sys.stderr.write(f"   0000000..{head}  {branch} -> {t}\n")
    elif sub == "pull":
        print("Already up to date.")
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
