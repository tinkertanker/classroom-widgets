# macOS launch benchmark (perf/bench.py run --app base=/tmp/base.app --menu-bar-only), master fdc0ebb5

Apple M6 VM (Amp Mac satellite), 6 vCPU, macOS 27; runs: 10 (+1 warm-up discarded)

| metric | base median (p25-p75) n |
|---|---|
| startup:launcher.painted (ms) | 1057 (1031-1088) n=10 |
| panels:timer-first.painted (ms) | 168 (161-176) n=10 |
| panels:timer-repeat.painted (ms) | 117 (112-123) n=10 |
| panels:randomiser-first.painted (ms) | 133 (128-139) n=10 |
| panels:footprintMiB.launch | 126 n=10 |
| panels:footprintMiB.twoPanels | 210 n=10 |
| panels:cpu.idle (%) | 5.6 (5.3-5.9) n=10 |
| panels:cpu.timerRunning (%) | 27.8 (27.1-28.6) n=10 |
