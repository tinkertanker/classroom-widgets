---
name: orchestrating-devin
description: Delegates tasks to Devin Cloud on Mac, Windows or Linux. Use for Devin investigation, builds, tests, implementation, or session control.
license: MIT
argument-hint: "[task] [platform(s)] [repository/base revision]"
---

# Orchestrating Devin Cloud

Use `scripts/devin.py` with Python 3.9+ and Git; no local Devin install/plugin.
Read [API/model proof and account setup](reference/devin.md). Consume `DEVIN_API_KEY` from process
environment only. Never print, persist, or put it in command arguments/prompts.
Native macOS/iOS builds, tests and verification use an available Amp Mac satellite
first; use Devin macOS when none is suitable or Devin is explicitly requested.

## Route and bind the task

1. Select `investigation` (read-only analysis/research/build/test), `validation`
   (exact-head acceptance checks), or `implementation` (edit/local commits on a
   fresh Devin-owned branch). Infer from the actual request; ambiguity stays
   read-only. Build output/cache changes are allowed in disposable VMs.
2. Select one `--platform windows` or `--platform macos`; repeat for both.
   Platform-independent requests default explicitly to one hosted Linux session,
   never an inherited org/outpost placement. Say which platform you selected.
   Do not substitute for an unavailable requested platform.
3. Default to **SWE-2 High**, exact API field/value `devin_mode: "swe-2-high"`.
   If the requested SWE-2 mode is unavailable, the helper switches to another
   SWE-2 mode the API offers (High, then Max, then Medium, then any other
   `swe-2-*`) without asking; report the mode used. It never falls back to a
   non-SWE-2 mode: with no SWE-2 offered it blocks and lists available modes.
   Pass `--model` (any `swe-2-*`, or `normal`, `fast`, `lite`, `ultra`, `fusion`)
   only when the user explicitly chooses it. Non-SWE-2 names are not promises of
   a particular underlying model; do not guess other values.
4. Bind exact GitHub repo, clean published full SHA and full branch/PR-head ref.
   The helper rejects dirty/untracked/unpublished state. Ignored local files are
   not transferred. For PR creation use a branch base ref, not `refs/pull/N/head`.
   Tasks currently require a repository base; do not invent one for repo-less work.
5. Record concrete expected outputs and callback destination (current Amp thread
   or a specifically authorized Amp thread URL). Write task scope outside the
   checkout. Warn of billed usage: default 2 ACU per session; permitted 1..10.
   Explicit Devin delegation authorizes bounded usage, not arbitrary relaunches
   or cap increases. Two platforms create independently billed concurrent sessions.

## Authority

- An approved verify/land plan (“go ahead” or “verify and land”) also authorizes
  relevant cloud Mac/native validation (Amp Mac satellite first, Devin fallback) at the default 2 ACU/session cap.
  Announce bounded billed usage and proceed; do not ask again for routine execution.
  Use only needed platforms and carry the coordinating workflow's scoped branch/PR
  publication authority. It does not authorize cap increases, arbitrary relaunches,
  secrets changes, deployment or expanded implementation scope.
- Standing user authorization (2026-10-01, [source thread](https://ampcode.com/threads/T-71f046d2-d580-4117-9c7f-77de790dad3c)):
  when the user requests Devin validation of local changes, the coordinating Amp
  agent may commit the in-scope candidate and publish/update a dedicated validation
  branch with a normal non-force push. Proceed without asking again just because
  Devin needs a published exact SHA. Inspect push-triggered workflows first; this
  permission does not cover a branch that deploys or releases. Preserve unrelated
  changes and record the branch, exact SHA, and standing authorization source.
  This grants no default/protected-branch push, force push, PR creation, merge,
  release, deployment, or production mutation authority.
- Devin investigation/validation sessions remain read-only: no source edits,
  commits, pushes or PRs. The coordinating agent's candidate publication above is
  separate from the session contract; do not pass `--allow-push` to validation.
- Implementation authorizes edits/local commits only on separate generated
  `devin/amp-devin-...-PLATFORM` branches. Return a patch if publication was not
  authorized. Parallel implementations remain isolated; Amp integrates/reviews.
- `--allow-push` requires an explicit branch-push request or carried authority;
  `--allow-pr` requires explicit/carried PR authority and includes only the owned
  branch push needed for that PR. Record the user's authorization verbatim with
  `--authority-note`. Never infer PR authority merely from “implement/fix”.
- Default-branch pushes, merges, deployments, package publishing and production
  mutations are outside this helper's contract. Even if separately authorized,
  hand them to their owning workflow rather than escalating a Devin session.
- Prompts are not enforced isolation. Review snapshot/setup hooks before launch;
  they can execute before the prompt. Preserve org security profiles, use least
  privilege, and never bypass approvals or send production credentials.

## Execute and observe

Opt-in smoke: `python3 <skill>/scripts/devin.py discover --platform windows` uses
auth and a rejected platform POST, not a VM. Run with real paths/ref/SHA:

```sh
python3 <skill>/scripts/devin.py run --task implementation --platform windows \
  --repo-dir /clean/repo --ref refs/heads/main --sha FULL_40_CHARACTER_SHA \
  --scope-file /private/task.txt --outputs 'Patch, build/tests, logs and blockers' \
  --callback 'current Amp thread' --state /private/devin-run.json \
  --max-acu 2 --wait-seconds 600 --accept-usage
```

Use `--task validation --platform macos --platform windows` for the old two-VM
validation workflow. Add PR/push flags only under the authority rules above.
Inspect the private atomic journal: it binds repo/base/ref, policy, model, owned
branches, cap, scope/outputs/callback, per-platform IDs/URLs and turn IDs.

```sh
python3 <skill>/scripts/devin.py status --state /private/devin-run.json --wait-seconds 120
python3 <skill>/scripts/devin.py resume --state /private/devin-run.json --platform windows \
  --scope-file /private/followup.txt --accept-usage --wait-seconds 120
# steer has the same interface; the documented message API wakes suspended sessions.
# Explicit termination authority is required; this cannot be resumed afterward:
python3 <skill>/scripts/devin.py cancel --state /private/devin-run.json --confirm-terminate
```

Resume/steer selects one existing session and repeats its immutable authority/base/
model contract; it cannot upgrade permissions or budgets. New turn IDs prevent old
summaries counting as new results. Legacy journals support status/cancel only.
Unknown mutation outcomes: recover by recorded title/message turn ID in Devin,
never automatically retry. Partial launches preserve successful IDs. Do not run
concurrent helper commands on one journal. Poll windows are 1..3600 seconds plus
bounded in-flight request retries; stopping polling does not stop cloud billing.
On timeout/error/approval/limit blockers, preserve state and hand off or explicitly
cancel. No background watcher, schedule, or external webhook is installed.

## Safety

Only the official fixed API host receives the token; redirects are rejected.
POST/DELETE are never retried; selected GET errors get at most two retries.
Keep scope/journals/logs private and outside Git. Preserve native Xcode/iOS/macOS
checks and PowerShell/MSVC/Windows behavior as relevant. Raw logs must substantiate
repo/base/final revision, model, platform and authority compliance; missing evidence
blocks. The API's returned mode must match; missing mode is not implicit SWE-2.

## Completion

Inspect session logs and patches, not just structured claims. Exit 0 means evidence
ready for inspection, not proof or landing permission. Report each session's URL,
ID/platform/model, base/final SHA, commands/versions/results, branch/PR, artifacts,
usage and blockers. Deliver this in the bound Amp callback destination with
`send_thread_message` only when requested; also give the same findings here. A
callback is Amp delivery after observation, not a Devin webhook promise.
`interrogate`/`verifying-and-landing` invoke validation mode only when relevant or
explicitly requested; general tasks invoke this skill directly. No landing authority.
Offline tests: `python3 -m unittest discover -s <skill>/tests -v`.
## Invocation

```text
Use Devin on Windows to implement this fix, returning a patch without a PR.
Use Devin on Mac to investigate this Xcode failure.
Get a Devin Windows and Devin Mac machine to test this.
Use orchestrating-devin to investigate this repository with Devin.
```
