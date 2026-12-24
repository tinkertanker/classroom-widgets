# Thread: "Desktop app speed"

## Message 1 — from Amp thread T-d490747a-15a3-4fcf-b79c-9796d1f14a77 ("Idle Mac panel CPU use")
The macOS 5.6% idle figure was a harness artifact. The macOS `panels` benchmark never closes the widget launcher, and its focused search field's caret repaints 8 times a second. With the launcher closed, the same build idles at 1.5% (5.7% → 1.5% on master). The Linux benchmark closes the launcher first, so the earlier 5.6% vs 2.0% comparison covered two different states. Your baseline artifact (`artifacts/desktop-baseline.md`) still says macOS idle is 5.6%. Please correct it when you next update it.

Thread message metadata: this message was sent by Amp thread `T-d490747a-15a3-4fcf-b79c-9796d1f14a77`, not directly by the user.

## Message 2 — you (assistant)
Thanks, noted.

## Message 3 — Devin session report (Windows), via devin.py
Windows 11, 6ccdbeeb vs master fdc0ebb5, 10 paired runs each:
- Open a Timer panel: 690 ms → 210 ms
- Open a Randomiser panel: 705 ms → 222 ms
- Reopen the launcher: 180 ms → 176 ms
- CPU idle (launcher closed): 0.7% → 0.8%

## Message 4 — yjsoon (human)
@amp Add the Windows results to the artifact and tell me where we've landed.
