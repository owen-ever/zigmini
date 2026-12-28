#!/bin/zsh
# Work 2174bf4f: every mutant of the port code first (more than the sample of one run), then the suites that watch a changed line.
cd ${0:A:h:h:h:h}
export ZGW_MUTATION_EVIDENCE_DIR=$PWD/.omo/evidence/ports-841-842-2174bf4f/mutation
ZGW_MUTATION_COUNT=120 bun test ./test/mutation/port-follow.test.ts; all=$?
bun run test:mutation; changed=$?
echo "MUTATION all=$all changed=$changed"
exit $((all + changed))
