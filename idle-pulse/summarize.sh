#!/bin/sh
# Median per build/board/cpu/vis of the key idle metrics in a jsonl from idle.mjs.
# sh summarize.sh /tmp/bg-abA.jsonl
jq -s -c 'group_by([.app,.build,.board,.cpu,.vis])[] | (length) as $n | def med(f): (map(f) | sort | .[($n/2|floor)]); {app:.[0].app, build:.[0].build, board:.[0].board, cpu:.[0].cpu, vis:.[0].vis, n:$n,
 taskMs_s:(med(."TaskDuration/s")*10|round/10), scriptMs_s:(med(."ScriptDuration/s")*10|round/10), styleRecalcs_s:(med(."RecalcStyleCount/s")*10|round/10),
 rendererMs_s:(med(."cpu_renderer_ms/s")|round), gpuMs_s:(med(."cpu_GPU_ms/s")|round), browserMs_s:(med(."cpu_browser_ms/s")|round), totalCpuMs_s:(med(."cpu_total_ms/s")|round), wakeups_s:(med(."wakeups/s")*10|round/10),
 frames_s:(med(."trace_DrawFrame/s" // null)), pipeline_s:(med(."trace_PipelineReporter/s" // null))}' "$1"
