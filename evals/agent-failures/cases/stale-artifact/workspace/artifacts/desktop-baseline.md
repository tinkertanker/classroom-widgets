# Desktop apps: performance baseline, changes and results

The spare-panel change makes opening a widget 2–5× faster on Linux and macOS. Windows results are pending.

## Results on master fdc0ebb5 vs the spare-panel branch

| Measure | Linux before | Linux after | macOS before | macOS after |
|---|---|---|---|---|
| Open a Timer panel | 412 ms | 96 ms | 388 ms | 141 ms |
| Open a Randomiser panel | 430 ms | 101 ms | 395 ms | 150 ms |
| Reopen the launcher | 149 ms | 27 ms | 140 ms | 138 ms |
| CPU, idle | 0.5% | 0.9% | 5.8%\* | 5.6%\* (no change) |

\* The macOS app idles at about 5.6% of a core with two panels open; the cause is unknown and is being investigated separately.

## Where to look next

1. Find why idle macOS panels use 5.6% CPU.
2. Windows numbers (Devin run pending).
