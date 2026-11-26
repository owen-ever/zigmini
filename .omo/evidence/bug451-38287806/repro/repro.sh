#!/bin/bash
# repro.sh <label> <cacheDir> <worktree...>: per worktree, run the engine-cloning contract test twice and count cache entries.
set -u
label=$1; cache=$2; shift 2
base=/tmp/zgw-b451-VW7pWf
mkdir -p "$cache" "$base/tmp-$label"
count() { find "$cache" -type f | wc -l | tr -d ' '; }
kib() { du -sk "$cache" | cut -f1; }
clones() { grep -rla '/engine/node_modules/' "$cache" 2>/dev/null | wc -l | tr -d ' '; }
echo "REPRO $label start entries=$(count) kib=$(kib)"
for wt in "$@"; do
  for run in 1 2; do
    start=$(date +%s)
    (cd "$wt" && env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" LANG=en_US.UTF-8 \
      TMPDIR="$base/tmp-$label" NODE_COMPILE_CACHE="$cache" \
      bun run heavy test -- perl -e 'alarm shift; exec @ARGV' 900 bun test ./test/contract/agent-collaboration-baseline.contract.test.ts) \
      > "$base/$label-$(basename "$wt")-$run.log" 2>&1
    code=$?
    echo "REPRO $label wt=$(basename "$wt") run=$run exit=$code s=$(( $(date +%s) - start )) entries=$(count) kib=$(kib) engineCloneEntries=$(clones) tmpdirDefaultCache=$(find "$base/tmp-$label/node-compile-cache" -type f 2>/dev/null | wc -l | tr -d ' ') leftTestCaches=$(ls -d "$base/tmp-$label"/zgw-compile-cache-* 2>/dev/null | wc -l | tr -d ' ')"
  done
done
