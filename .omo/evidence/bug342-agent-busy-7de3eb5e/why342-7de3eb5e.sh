#!/bin/bash
set -u
tree=$1; n=$2; shift 2
cd "$tree" || exit 2
case "${ZIGMINI_LAUNCHD_PREFIX:-com.zigmini}" in com.zigmini) echo STOP_PREFIX; exit 2;; esac
for ref in "$@"; do
	git checkout -q -- src/hub.ts; git checkout -q --detach "$ref" || exit 2
	python3 /tmp/zgw-7de3eb5e-run/instrument342.py "$tree" || exit 2
	rm -f /tmp/zgw-7de3eb5e-run/why.jsonl
	fail=0
	for i in $(seq 1 "$n"); do bun test test/contract/agent-list-tool.contract.test.ts > /tmp/zgw-7de3eb5e-run/why-last.log 2>&1 || fail=$((fail+1)); done
	echo "WHY $(git rev-parse --short=9 HEAD) $ref failed $fail of $n"
	mv /tmp/zgw-7de3eb5e-run/why.jsonl "/tmp/zgw-7de3eb5e-run/why-$(git rev-parse --short=9 HEAD).jsonl"
	git checkout -q -- src/hub.ts
done
echo "WHY_DONE $(date '+%H:%M:%S')"
