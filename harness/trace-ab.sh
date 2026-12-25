#!/bin/bash
# Interleaved trace A/B: element restyle counts + main-thread time per action.
# usage: trace-ab.sh "<n list>" "<actions>" runs build1 build2 ...
export CHROME_BIN=${CHROME_BIN:-/home/user/.agent-browser/browsers/chrome-159.0.8154.112/chrome}
NS=$1; ACTS=$2; RUNS=$3; shift 3
for r in $(seq 1 $RUNS); do for n in $NS; do for a in $ACTS; do for b in "$@"; do
  out=$(node "$(dirname "$0")/trace.mjs" --build /tmp/cc-build-$b --n $n --cpu 4 --action $a 2>&1 | head -3 | tr '\n' ' ')
  echo "run=$r n=$n action=$a build=$b :: $out"
done; done; done; done
