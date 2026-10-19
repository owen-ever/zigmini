#!/bin/bash
# bug 121 reproduction (work 9d9e8440). Every command has a perl alarm limit. Lock released and worktree removed on any exit.
O=/tmp/zgw-121/out; R=/Users/janos/Developer/zigmini-gateway; WT=/tmp/zgw-121/wt
lim() { local s=$1; shift; perl -e 'alarm shift; exec @ARGV' "$s" "$@"; }
until mkdir /tmp/zgw-heavy.lock 2>/dev/null; do [ -f /tmp/zgw-heavy.lock/pid ] && ! kill -0 "$(cat /tmp/zgw-heavy.lock/pid)" 2>/dev/null && rm -rf /tmp/zgw-heavy.lock; sleep 15; done; echo $$ > /tmp/zgw-heavy.lock/pid
cleanup() { pkill -9 -f "/tmp/zgw-121/" 2>/dev/null; cd $R && git worktree remove --force $WT 2>/dev/null; git -C $R worktree prune; rm -rf /tmp/zgw-heavy.lock; echo "CLEANUP_DONE $(date '+%F %T %Z')" >> $O/summary.txt; }
trap cleanup EXIT
{ echo "LOCK_TAKEN $(date '+%F %T %Z') pid=$$"; df -h / | tail -1; ps -axo pid,rss,%cpu,comm | awk 'NR==1||/fseventsd/||($2>500000&&/(bun|node)/)'; } > $O/summary.txt
git -C $R worktree add --detach $WT 722bacb > $O/worktree.txt 2>&1 && ln -s $R/node_modules $WT/node_modules
cd $WT
# A: the stalled seed, first 10 mutants of the same seeded shuffle (the 10th is the stalled one), 120 s limit
S=$(date +%s)
( ZGW_MUTATION_SEED=1110719890 ZGW_MUTATION_COUNT=10 ZGW_MUTATION_EVIDENCE_DIR=/tmp/zgw-121/ev lim 120 bun test test/mutation/runtime-generations.test.ts > $O/A.log 2>&1; echo "A_EXIT $? secs=$(( $(date +%s)-S ))" >> $O/summary.txt ) &
sleep 60; echo "A_AT_60S: $(ps -axo pid,%cpu,rss,etime,command | grep 'bun test test/mutation/runtime' | grep -v grep)" >> $O/summary.txt
wait
echo "A_MUTANT_LINES $(grep -c '^MUTANT ' $O/A.log)" >> $O/summary.txt
cd /tmp/zgw-121/probe
S=$(date +%s); lim 20 bun test ./c1-sync-spin.test.ts > $O/c1.log 2>&1; echo "C1_EXIT $? secs=$(( $(date +%s)-S ))" >> $O/summary.txt
S=$(date +%s); lim 20 bun test ./c2-await-hang.test.ts > $O/c2.log 2>&1; echo "C2_EXIT $? secs=$(( $(date +%s)-S ))" >> $O/summary.txt
lim 20 bun ./c3-timer-starved.ts > $O/c3.log 2>&1; echo "C3_EXIT $?" >> $O/summary.txt
lim 20 bun ./c4-child-kill.ts > $O/c4.log 2>&1; echo "C4_EXIT $?" >> $O/summary.txt
lim 20 bun ./c5-worker-terminate.ts > $O/c5.log 2>&1; echo "C5_EXIT $?" >> $O/summary.txt
for i in 1 2 3; do S=$(perl -MTime::HiRes=time -e 'printf "%d",time*1000'); lim 20 bun -e 0; E=$(perl -MTime::HiRes=time -e 'printf "%d",time*1000'); echo "BUN_START_MS $((E-S))" >> $O/summary.txt; done
for i in 1 2 3; do S=$(perl -MTime::HiRes=time -e 'printf "%d",time*1000'); lim 20 bun ./c6-import-cost.ts $WT/src >> $O/c6.log 2>&1; E=$(perl -MTime::HiRes=time -e 'printf "%d",time*1000'); echo "CHILD_IMPORT_TOTAL_MS $((E-S))" >> $O/summary.txt; done
{ echo "AFTER $(date '+%F %T %Z')"; df -h / | tail -1; ps -axo pid,rss,%cpu,comm | awk 'NR==1||/fseventsd/||($2>500000&&/(bun|node)/)'; } >> $O/summary.txt
