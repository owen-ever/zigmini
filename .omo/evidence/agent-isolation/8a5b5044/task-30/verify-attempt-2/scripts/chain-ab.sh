#!/bin/sh
R=~/Developer/zigmini-gateway-wt/t30-verify2-root
run() { TD=$(mktemp -d /tmp/zgw-test-XXXXXX); echo "RUN_BEGIN $1 $(date +%T) hubsha=$(shasum -a 256 $R/tree/src/hub.ts | cut -c1-16)"
  (cd $R/tree && env TMPDIR="$TD/" ZGW_CONTRACT_ENGINE_CACHE=$R/zgw-contract-engine ZGW_OMO_BIN=$R/zgw-contract-engine/5.1.79-3818f32753508e48/omo/5.1.79-zgw.11/node_modules/.bin/omo perl -e 'alarm shift; exec @ARGV' 900 bun test ./test/contract/agent-isolation-chain.contract.test.ts); echo "RUN_EXIT $1 $? $(date +%T)"; rm -rf "$TD"; }
cp $R/hub.orig.ts $R/tree/src/hub.ts; run baseline
cp $R/hub.mutant.ts $R/tree/src/hub.ts; run mutant-stop-not-sent
cp $R/hub.orig.ts $R/tree/src/hub.ts
