#!/bin/bash
# Bug 455: one measured `zigmini scan` (default scope all) of <repo> with the code of <checkout>, in a clean environment with
# an isolated home and a closed gateway port. Stops the scan when its RSS passes <rss cap KiB>. Writes <out>.{json,err,time}.
# usage: run.sh <checkout> <repo> <out> <timeout s> <rss cap KiB> <baseline file (mode 600)> [scan args...]
wt=$1; repo=$2; out=$3; limit=$4; cap=$5; baseline=$6; shift 6
iso=$(mktemp -d "${TMPDIR:-/tmp}/scan455-home.XXXXXX")
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 ZIGMINI_HOME="$iso" ZGW_HOME="$iso" ZGW_PORT=1 \
  /usr/bin/time -l perl -e 'alarm shift; exec @ARGV' "$limit" sh "$wt/bin/zigmini" scan "$repo" --baseline "$baseline" --json "$@" >"$out.json" 2>"$out.err" &
pid=$!; peak=0; killed=0
while kill -0 $pid 2>/dev/null; do
  rss=$(ps -A -o rss=,command= | grep -F "src/cli/main.ts scan $repo" | grep -v grep | awk '{s+=$1} END {print s+0}')
  [ "$rss" -gt "$peak" ] && peak=$rss
  if [ "$rss" -gt "$cap" ]; then pkill -f "src/cli/main.ts scan $repo"; killed=1; fi
  sleep 1
done
wait $pid; code=$?
echo "exit=$code sampled_peak_kib=$peak killed_by_cap=$killed" > "$out.time"
rm -rf "$iso"
