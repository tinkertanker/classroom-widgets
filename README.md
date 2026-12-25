# Evidence for PR #336 (perf/10wh-click-cascade)

Harness and raw results only; not meant to be merged. Scripts expect builds made with
`cd packages/teacher && VITE_SERVER_URL=http://localhost:4500 npx vite build --minify false --outDir /tmp/cc-build-<name>`
and resolve `playwright-core` and `packages/teacher/e2e/perf/fixtures.mjs` from a checkout at
`/home/user/workspace/wt-click-cascade` (edit the `wt`/`repo` constant at the top to move it). Set `CHROME_BIN`.

## harness/
- `bench.mjs` + `probe.mjs`: interleaved A/B, React render/commit counts (fake DevTools hook), CDP metrics, frames.
  `node bench.mjs --build base=/tmp/cc-build-base --build after=/tmp/cc-build-fix --n 60 --cpu 4 --runs 5 --scen focus,drag,resize --out <dir>`
- `trace.mjs`, `trace-ab.sh`: Chrome trace, elements restyled and main-thread time. `bash trace-ab.sh "60" "focus drag" 3 base fix`
- `order-parity.mjs`: 30 clicks + 2 drags in dashboard mode; per step records the native inventory order, persisted array
  order, canvas stacking order and the voice "first Timer" target, then the column-layout order. Run on two builds and diff.
- `select-drag.mjs`: drag that starts on selectable text; computed user-select during the drag, selection during and after.
  `neg` argument forces `user-select:text` (negative control).
- `compaction-flicker.mjs`: which widget is on top at an overlap in every frame after a drag start that renumbers zIndex.
- `zorder-check.mjs`: z-order follows clicks, drag, resize, reload. `suspense-check.mjs`: lazy widgets never stick on
  "Loading widget..." (`SLOW=1500` delays every JS chunk).

## results/
- `ab/` (6x/4x, n 10/60, rev 8e6aad29), `ab2/` (rev 5872e3be), `ab3/` (n 60, final head): bench summaries + raw.json.
  Base build: origin/master 25b35680 for ab, 5d4d62e5 for ab2/ab3.
- `trace-ab*.log`: trace runs (ab3: base = master dfaa730e).
- `parity/` (rev 5872e3be vs 5d4d62e5), `parity2/` (final head vs master dfaa730e): per-step JSON + `summary.txt`.
- `select-drag.log`, `compaction-flicker.log`: builds base (5d4d62e5), after (5872e3be, the reviewed revision), fix (final head).
- `*-zorder.log`, `*.png`: zorder-check output and screenshots for base and fix.
