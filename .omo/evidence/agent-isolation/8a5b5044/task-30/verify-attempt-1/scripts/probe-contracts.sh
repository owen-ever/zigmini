#!/bin/sh
R=~/Developer/zigmini-gateway-wt/t30-verify1-root; TD=$(mktemp -d /tmp/zgw-test-XXXXXX)
cd $R/tree && env TMPDIR="$TD/" ZGW_CONTRACT_ENGINE_CACHE=$R/zgw-contract-engine ZGW_OMO_BIN=$R/zgw-contract-engine/5.1.79-3818f32753508e48/omo/5.1.79-zgw.11/node_modules/.bin/omo bun test ./test/contract/init-deep-work.contract.test.ts ./test/contract/work-stop-evidence.contract.test.ts; echo "PROBE_EXIT=$?"
rm -rf "$TD"
