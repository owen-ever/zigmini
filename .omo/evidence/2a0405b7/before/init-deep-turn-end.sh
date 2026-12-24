#!/bin/bash
# Usage: initdeep.sh <checkout> <rounds>. Runs the init-deep work test on that checkout: answered during the turn, as it is, and after the turn ended.
cd "$1" || exit 9
one() { bun test "./test/contract/$1" > "$2" 2>&1; echo "$3 round $4: $(grep -aE '^[(](pass|fail)[)]' "$2" | cut -c1-6) $(grep -aoE 'ZGW_INIT_DEEP_WORK_DONE (ran|blocked) [a-z]+' "$2" | sort -u | tr '\n' ' ')$(grep -aE '^error:' "$2" | head -1 | cut -c1-110)"; for p in $(ps -axo pid,command | grep -F "$PWD/" | grep -E 'init-deep-model.ts|omo-bridge/bridge.ts|fake-model.ts' | grep -v grep | awk '{print $1}'); do kill "$p" 2>/dev/null; done; }
log=$(mktemp -t zgw-2a0405b7-idlog)
for i in 1 2 3; do one x-early.contract.test.ts "$log" "answered during the turn" $i; [ $i = 1 ] && grep -aE '^(error:|Expected|Received)' "$log" | cut -c1-300; done
for i in $(seq 1 "$2"); do one init-deep-work.contract.test.ts "$log" "as it is" $i; done
for i in $(seq 1 "$2"); do one x-settled.contract.test.ts "$log" "answered after the turn" $i; done
rm -f "$log"
