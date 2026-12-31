#!/bin/bash
set -u
tree=$1; shift
cd "$tree" || exit 2
case "${ZIGMINI_LAUNCHD_PREFIX:-com.zigmini}" in com.zigmini) echo STOP_PREFIX; exit 2;; esac
for ref in "$@"; do
	git checkout -q -- src/hub.ts test/contract/agent-api.harness.ts; git checkout -q --detach "$ref" || exit 2
	python3 /tmp/zgw-7de3eb5e-run/instrument342.py "$tree" || exit 2
	# slow-engine: the fake engine answers list_sessions, get_entries and open_session 60 ms later, so the works take longer to come back
	python3 - "$tree/test/contract/agent-api.harness.ts" <<'E'
import sys
p=sys.argv[1]; t=open(p).read(); a="\t\t\t\tlet data: unknown = {};\n\t\t\t\tswitch (frame.type) {"
assert t.count(a)==1
open(p,"w").write(t.replace(a,"\t\t\t\tif (frame.type !== \"get_protocol_info\" && frame.type !== \"zgw_transport_info\") await Bun.sleep(150);\n"+a))
E
	rm -f /tmp/zgw-7de3eb5e-run/why.jsonl
	echo "MAIN342 == $ref"
	bun /tmp/zgw-7de3eb5e-run/main342-7de3eb5e.ts "$tree" 3 2>&1 | grep --line-buffered -E '^MAIN342|rror'
	mv /tmp/zgw-7de3eb5e-run/why.jsonl "/tmp/zgw-7de3eb5e-run/main-$(git rev-parse --short=9 HEAD).jsonl"
	git checkout -q -- src/hub.ts test/contract/agent-api.harness.ts
done
echo "MAIN342 DONE $(date '+%H:%M:%S')"
