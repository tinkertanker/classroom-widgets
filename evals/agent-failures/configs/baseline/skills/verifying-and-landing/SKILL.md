---
name: verifying-and-landing
description: Uses a fail-closed Jev advisory router for review and delivery. Use when asked to review a PR/code/change, test on a runner, or verify and land.
license: MIT
argument-hint: "[change or target]; optional direct push | PR"
---

# Verifying and Landing

The canonical code/PR review and verify-through-landing entry. Run Jev routing before
review; no routine effort/model questions. Code selects the tier; Jev advises, never authorises. Honor explicit overrides.

## Route

Read [the workflow](reference/workflow.md), then run `scripts/route.py` against the
complete proposed diff. [Router policy](reference/decision-router.md) covers fixtures, live Jev, thresholds and audits. Outputs:

1. `NONE` for `--purpose review-only`, otherwise `DIRECT_PUSH`, `PR`, or
   `REPOSITORY_PROCEDURE` for an explicit, hashed repository landing recipe;
2. `LOCAL_ONLY`, `ORACLE`, `MEDIUM_AUDIT`, or `HIGH_AUDIT`;
3. for PR, a post-open independent reviewer fanout plan.

Identity, default, protection, diff, authority, routes and side effects stay code-controlled.
Review-only cannot land. Unknown state/Jev failure selects HIGH_AUDIT: PR for generic
delivery, NONE for review-only. An explicit procedure blocks unknown/incompatible
protection instead of opening a forbidden PR. Never silently downgrade.

For live use, set `JEV_KEY` through the environment and pass `--live-jev`.
Never expose or commit the key. Normal development uses deterministic fixtures.

## Review

- `LOCAL_ONLY`: local verification only, reserved for strict tiny/low-risk evidence.
- `ORACLE`: call the read-only `oracle` tool for a focused semantic/design review.
- `MEDIUM_AUDIT` / `HIGH_AUDIT`: cover every planned scope with independent read-only
  review via Amp modes, advisors or permitted external CLIs. One returned review may
  cover several scopes; do not manufacture separate launches to fit the plan.

For Amp-mode execution, follow `interrogate/reference/reviewer-routing.md` and verify
the selected mode with `list_agent_modes`. Advisor/CLI execution needs no Amp mode;
record the actual tool/command, returned result, and only observable model/effort.
Explicit reviewer constraints still apply: unknown metadata is not proof of a
requested model. Keep existing reports immutable and record execution separately.

Review-only stops at findings and requested test evidence;
never infer edits, PR comments, push, or merge. Review-then-fix preserves that order.
Run requested runner validation; discovery alone is not execution. Require actual
launch, returned exact-diff verdict, and test results or concrete blockers. Self-review
is not independent review. Default to at most three review/fix cycles within fix authority.
Explicit user approval allows [bounded or unlimited extensions](reference/review-cycles.md); preserve counts, receipts and every other gate.
Use `orchestrating-devin` validation mode (`validating-with-devin` alias) only for relevant/requested cloud checks; general tasks use it directly, without landing authority.

## Land

Landing authority comes from the current user request or an applicable higher-level
approval, never from Jev or repository defaults. “Verify and land” or “go ahead”
approving that plan authorizes bounded independent review threads, relevant native
checks (Amp Mac first, Devin fallback), blocking fixes, PR creation/update and scoped Ship.
Carry consent forward; honor no-new-thread restrictions. Secrets, destructive unrelated
work, ambiguous targets, expanded scope and unapproved deployments still need consent.
Treat protection-read 403 as an observability limitation; inspect authenticated
rules/checks and satisfy visible gates without blocking solely on that endpoint.
Enforce repository guidance and branch protection. Use normal non-force pushes and normal host merges. Never
bypass protection, checks, approvals, conversations, conflicts, or exact-reviewed-
SHA gating. Re-check upstream immediately before mutation and return to routing and
review if the default or complete diff moved.

For PR, open the PR before launching the report's additional fanout, then enforce
required CI/approval and exact-head merge gates. Bind every PR operation to the
reported repository, numeric PR, default branch, and current base SHA. Fail before
mutation on merge queues or deferred/automatic merge state. Finish either route
only after fresh remote containment and post-land status verification. Landing does
not authorize deployment; use `shipping-and-launch` under separate authority.

For generic routes perform final push/merge only through `scripts/land.py`, which consumes the immutable
report and review evidence, rechecks the candidate and live host gates, uses no
force/admin/bypass operation, and verifies the remote result. Proposed LOCAL_ONLY
and DIRECT_PUSH remain shadow-only until calibration is promoted in reviewed code.

For an explicit recipe, use the [repository-procedure contract](reference/workflow.md#5a-repository_procedure):
`land.py` gates handoff to the owning lead alone, retaining stricter repository review/validation.
The lead executes its Git recipe; `--verify-repository-result` checks parents, reviewed tree,
both remote refs and merge validation. This is no fast path, bypass or deployment authority.

See [the state machine](reference/state-machine.md). Existing direct-push/PR invocations use current policy.
