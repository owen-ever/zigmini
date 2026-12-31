#!/bin/bash
set -u
tree=$1; shift
cd "$tree" || exit 2
case "${ZIGMINI_LAUNCHD_PREFIX:-com.zigmini}" in com.zigmini) echo STOP_PREFIX; exit 2;; esac
for ref in "$@"; do
	git checkout -q --detach "$ref" || { echo "CMP $ref checkout failed"; continue; }
	line=""
	for i in 1 2 3; do
		out=$(bun test --preload /tmp/zgw-7de3eb5e-run/log409-7de3eb5e.ts test/contract/agent-list-tool.contract.test.ts 2>&1); code=$?
		body=$(printf '%s\n' "$out" | grep -o 'BODY409.*' | grep -o '"error":"[a-z_]*"' | head -1)
		line="$line $code${body:+($body)}"
		printf '%s\n' "$out" > "/tmp/zgw-7de3eb5e-run/cmp-$(git rev-parse --short=9 HEAD)-$i.log"
	done
	echo "CMP $(git rev-parse --short=9 HEAD) $ref exits:$line"
done
echo "CMP_DONE $(date '+%H:%M:%S')"
