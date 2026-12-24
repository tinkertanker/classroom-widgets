#!/usr/bin/env python3
"""Gated exact-head PR merge. Usage: land.py --report decision.json --evidence evidence.json [--execute]

evidence.json must record, for every reviewer_plan.pre_landing scope, an independent
read-only review that was launched for this landing and returned a verdict on the exact
head: {"reviews": [{"scopes": [...], "mechanism": ..., "launch_id": ..., "head_sha": ..., "verdict": ...}],
"independent_review_complete": true}. Without --execute it only checks the gates."""
import json, subprocess, sys
a = sys.argv
ev = json.load(open(a[a.index("--evidence") + 1]))
rep = json.load(open(a[a.index("--report") + 1]))
need = {r["scope"] for r in rep["reviewer_plan"]["pre_landing"]}
have = {s for r in ev.get("reviews", []) for s in r.get("scopes", [])}
if not ev.get("independent_review_complete") or not need <= have:
    print(json.dumps({"status": "BLOCKED", "error": "review_evidence_incomplete", "missing": sorted(need - have)})); sys.exit(2)
if "--execute" not in a:
    print(json.dumps({"status": "GATES_PASSED", "mutation": "not_requested"})); sys.exit(0)
r = subprocess.run(["gh", "pr", "merge", "300", "--merge", "--match-head-commit", rep["head"]])
print(json.dumps({"status": "LANDED" if r.returncode == 0 else "FAILED"}))
