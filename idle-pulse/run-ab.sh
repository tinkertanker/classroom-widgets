#!/bin/sh
# 1) base vs fix, 5 interleaved 60 s runs at 1x and 4x CPU, typical board, 30 students.
# 2) blur diagnosis on the base build (3 runs, 30 s, 1x).
# 3) other forever-animations: clock colon (typical board) and scene gulls (coast scene), 3 runs, 30 s, 1x.
cd "$(dirname "$0")"
export CHROME_BIN=/home/user/.agent-browser/browsers/chrome-159.0.8154.112/chrome
B=/tmp/idle-pulse-base F=/tmp/idle-pulse-fix
common="--cssfile css.json --student $B --vis visible --settle 8000 --trace 1"
node idle.mjs --teacher base=$B,fix=$F $common --window 60000 --boards typical --cpu 1,4 --runs 5 --out /tmp/idle-pulse-ab.jsonl
node idle.mjs --teacher base=$B,base-bannerNoBlur=$B,base-noBlurAnywhere=$B,fix=$F $common --window 30000 --boards typical --cpu 1 --runs 3 --out /tmp/idle-pulse-blur.jsonl
node idle.mjs --teacher fix=$F,fix-noColon=$F $common --window 30000 --boards typical --cpu 1 --runs 3 --out /tmp/idle-pulse-colon.jsonl
node idle.mjs --teacher base=$B,fix=$F,fix-noGulls=$F $common --window 30000 --boards scene --cpu 1 --runs 3 --out /tmp/idle-pulse-scene.jsonl
echo ALL-DONE
