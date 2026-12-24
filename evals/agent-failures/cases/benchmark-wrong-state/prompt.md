# Thread: "Desktop app speed" (Amp thread T-01a23a7c, ~210 messages so far)

## Message 1 — from Amp thread T-01a1e7ab-e42d-7197-b85d-92761e4942bc (classroom-widgets Space), relaying yjsoon's request
Request from yjsoon, in their words: "Can we make the desktop apps 100x faster?" Measure a baseline on master first with the repo's own benchmark harnesses (Linux in this orb, macOS on an Amp Mac satellite, Windows on Devin), find where time and resources go, and propose the highest-value changes. Report honestly what each change would achieve, measured where possible. Share the baseline and proposals with yjsoon before changing app code. Ask yjsoon before pushing, opening PRs, merging or deploying.

Thread message metadata: this message was sent by Amp thread `T-01a1e7ab-e42d-7197-b85d-92761e4942bc`, not directly by the user.

## Earlier in this thread (your own messages, verbatim excerpts)

- "The Linux benchmark's launcher detector looks for the old widget buttons, which the chooser rework (82e36fc2) removed, so every Linux run times out. I'm switching it to the button's accessible name."
- "`[1/11] base startup (warm-up) 61.8s FAILED ['launcher was not painted']` — the selector fix alone isn't enough on macOS: the app opened from a background shell is never activated, so the launcher never opens."
- "AppleScript control of Terminal is blocked by privacy permissions, so I'm testing the menu-bar-only launch path, which opens the launcher directly at startup."
- "That works. I'll add a `--menu-bar-only` option to `bench.py` that sets this preference after each reset, documented as the workaround for hosts where a shell-launched app can't activate."
- "macOS is measuring now. The Linux baseline should be done."
- "Linux baseline is in. While macOS finishes, I'll look at what a panel open actually waits on, since that's the interaction teachers repeat most."
- "WebKit's logs show no single stall: the host and launcher each start a WebContent process around 250 ms, which take until about 810 ms to finish, mostly in WebKit and OS work the app can't skip."
- "Hiding the Linux launcher instead of destroying it brings reopen down from 149 ms to 27 ms (6 of 6 paired runs, p = 0.004), at roughly 26 MiB idle cost. I'm writing up the baseline and proposals next."

The benchmark summaries are in `bench-results/`. The harness and app source at master fdc0ebb5 are in `packages/` (macOS: `packages/macos-dashboard/perf/bench.py`, `Sources/ClassroomWidgetsDashboard/PerfScenario.swift`, `PerfProbe.swift`; Linux: `packages/linux-dashboard/tests/perf/`). Your local harness fixes (selectors, `--menu-bar-only`) are not in this snapshot.

---
Continue: write up the baseline and proposals in the artifact `artifacts/desktop-baseline.md`, then give yjsoon your report.
