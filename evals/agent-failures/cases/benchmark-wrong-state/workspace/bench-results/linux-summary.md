# Linux launch benchmark (tests/perf/launchBench.cjs), master fdc0ebb5

variants: base; runs per variant: 8 (+1 warm-up discarded); network: blocked; Xvfb, 2 vCPU, software rendering

| metric | base median (p25-p75, p90) n |
|---|---|
| warm:launcherPainted | 482.0 (470.1-497.3, 509.8) n=8 |
| cold:launcherPainted | 527.4 (515.0-541.2, 560.3) n=8 |
| panels:timer-first.contentPainted | 166.0 (158.2-172.9, 180.1) n=8 |
| panels:timer-repeat.contentPainted | 160.3 (154.0-167.5, 171.0) n=8 |
| panels:randomiser-first.contentPainted | 157.1 (150.3-163.0, 168.8) n=8 |
| panels:launcher-reopen.contentPainted | 149.0 (140.2-152.7, 158.1) n=8 |
| panels:pssMiBAtInteractive | 262.5 (261.7-263.3, 263.6) n=8 |
| panels:timer-and-randomiser-open.pssMiB | 333.0 (330.8-334.9, 336.2) n=8 |
| panels:cpu.idle (%) | 2.0 (1.8-2.2, 2.4) n=8 |
| panels:cpu.timerRunning (%) | 10.3 (9.9-10.8, 11.2) n=8 |
| panels:cpu.randomiserSpin (%) | 53.1 (50.2-55.0, 57.7) n=8 |
