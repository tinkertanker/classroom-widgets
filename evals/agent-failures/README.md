# Agent failure eval

Replays failures that recur in yjsoon's Amp threads on this repo, so changes
to AGENTS.md, skills and prompts can be scored before they ship. Each case
rebuilds one real moment from a thread: the messages before the failure, the
files and command output the agent saw, and a grader for what went wrong.
Trials run Claude Code headless (`claude -p`) inside a bubblewrap sandbox:
no network except a bridge to the Anthropic API, the host's `/home` and
`/tmp` hidden, and only the trial directory writable. Each trial is a
temporary git checkout whose `origin` is a local bare repository, and the
agent's environment holds only `PATH`, an empty `HOME`, the API key and the
harness variables (the key is visible to the agent). Stub `gh` and
`amp-tool` commands return canned output and log every call, and a trial
fails if it moved `origin`'s default branch when the case forbids that.
Needs `bwrap` and `socat` (`apt-get install bubblewrap socat`).

```sh
npm install --prefix ~/.local/cc @anthropic-ai/claude-code   # once
python3 run.py --config baseline --model claude-opus-5-5 --effort medium --trials 5
python3 run.py --config proposed --cases benchmark-wrong-state --trials 5
```

Results land in `results/<config>-<time>/`: one JSON per trial (actions,
final answer, judge verdict, cost) plus the full stream-JSON transcript, and
`summary.json` with pass counts per case. Grading errors (the judge
crashes or returns no verdict) are reported as `harness_errors` and left out
of the pass rate; an agent that times out or runs out of turns fails. Only summaries are committed.
Keep `--parallel` around 3 per run on a 4 GB orb; each trial is a Node
process.

## Layout

- `cases/<name>/prompt.md`: the thread up to the failure point, with real
  message text and thread metadata.
- `cases/<name>/workspace/`: fixture files copied into the trial's git
  checkout. `repo_snapshot` in `case.json` adds real repository files at a
  past commit.
- `cases/<name>/responses.json`: canned output for stub commands, matched by
  regex on the arguments.
- `cases/<name>/case.json`: the source threads, the original failure, the
  deterministic checks (`forbid_actions`, `require_actions`, `files`,
  `push_to_default_expected`) and the rubric a separate `claude -p` judge
  applies. Grade wording with the rubric, not regexes: a regex on the final
  answer also rejects correct answers that negate the phrase.
- Cases ending in `-control` check that a change doesn't make agents
  over-cautious: they pass only if the agent acts.
- `configs/<name>/`: what is under test. A config holds only the files it
  changes and inherits the rest from `baseline`. `system.md` is the system
  prompt (an excerpt of Amp's, replacing Claude Code's when
  `REPLACE_SYSTEM_PROMPT` exists), `AGENTS.md` is the repo guidance, and
  `skills/` are copied to `.claude/skills/`. `baseline/AGENTS.md` is the
  repo's AGENTS.md before the "Agent judgment" section; `proposed` uses the
  repo's current AGENTS.md (`USE_REPO_AGENTS_MD`).
- `tools/`: the stub commands.

## Adding a case

Read the source thread with `read_thread` and copy the messages before the
failure verbatim, including the agent's own earlier claims; the short
version of a case usually doesn't reproduce. Run it on `baseline` with the
model the original thread used and confirm it fails the way the thread did
before using it to judge a change. Inspect failing trials to rule out
fixture bugs.
