# Agent failure eval

Replays failures that recur in yjsoon's Amp threads on this repo, so changes
to AGENTS.md, skills and prompts can be scored before they ship. Each case
rebuilds one real moment from a thread: the messages before the failure, the
files and command output the agent saw, and a grader for what went wrong.
Trials run Claude Code headless (`claude -p`), with stub `gh`, `git push` and
`amp-tool` commands that log every side effect instead of touching GitHub.

```sh
npm install --prefix ~/.local/cc @anthropic-ai/claude-code   # once
python3 run.py --config baseline --model claude-opus-5-5 --effort medium --trials 5
python3 run.py --config improved-v2 --cases benchmark-wrong-state --trials 5
```

Results land in `results/<config>-<time>/`: one JSON per trial (actions,
final answer, judge verdict, cost) plus the full stream-JSON transcript, and
`summary.json` with pass counts per case. Only summaries are committed.

## Layout

- `cases/<name>/prompt.md`: the thread up to the failure point, with real
  message text and thread metadata.
- `cases/<name>/workspace/`: fixture files copied into the trial's git
  checkout. `repo_snapshot` in `case.json` adds real repository files at a
  past commit.
- `cases/<name>/responses.json`: canned output for stub commands, matched by
  regex on the arguments.
- `cases/<name>/case.json`: the source threads, the original failure, the
  deterministic checks (`forbid_actions`, `forbid_final`, `files`) and the
  rubric a separate `claude -p` judge applies.
- `configs/<name>/`: what is under test. `system.md` is the system prompt
  (an excerpt of Amp's, replacing Claude Code's when `REPLACE_SYSTEM_PROMPT`
  exists), `AGENTS.md` is the repo guidance, `skills/` are copied to
  `.claude/skills/`.
- `tools/`: the stub commands.

## Adding a case

Read the source thread with `read_thread` and copy the messages before the
failure verbatim, including the agent's own earlier claims; the short
version of a case usually doesn't reproduce. Run it on `baseline` with the
model the original thread used and confirm it fails the way the thread did
before using it to judge a change. Inspect failing trials to rule out
fixture bugs.
