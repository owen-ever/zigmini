#!/bin/sh
R=~/Developer/zigmini-gateway-wt/t30-verify3-root; TD=$(mktemp -d /tmp/zgw-test-XXXXXX)
echo "RUN_BEGIN mutant-stale-false $(date +%T) apisha=$(shasum -a 256 $R/tree/src/agent/api.ts | cut -c1-16)"
(cd $R/tree && env TMPDIR="$TD/" ZGW_CONTRACT_ENGINE_CACHE=$R/zgw-contract-engine ZGW_OMO_BIN=$R/zgw-contract-engine/5.1.79-3818f32753508e48/omo/5.1.79-zgw.11/node_modules/.bin/omo perl -e 'alarm shift; exec @ARGV' 900 bun test ./test/contract/agent-isolation-chain.contract.test.ts); echo "RUN_EXIT mutant-stale-false $? $(date +%T)"; rm -rf "$TD"
