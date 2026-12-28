#!/bin/zsh
# Work 2174bf4f: the port tests, then every mutant of the port code with a new seed. The first run of mutation.sh let 11 of 72 live; four
# tests were added for them.
cd ${0:A:h:h:h:h}
export ZGW_MUTATION_EVIDENCE_DIR=$PWD/.omo/evidence/ports-841-842-2174bf4f/mutation
bun test test/unit/port-follow.test.ts && ZGW_MUTATION_COUNT=120 bun test ./test/mutation/port-follow.test.ts
code=$?
echo "MUTATION_PORTS exit=$code"
exit $code
