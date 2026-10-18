#!/bin/sh
set -eu

# The caller must hold the shared Mac heavy-command lock for this whole script.
test -f /tmp/zgw-heavy.lock/pid
export ZIGMINI_HOME=/tmp/zgw77.ac9Z18
export ZGW_MUTATION_COUNT=256

bun run heavy test -- bun test test/unit/overlap-policy.test.ts
bun run typecheck
bun run heavy test -- bun test test/mutation/overlap-policy.test.ts
printf 'PART1_CHECKS_PASSED\n'
