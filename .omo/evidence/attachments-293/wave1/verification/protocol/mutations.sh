#!/bin/sh
# Run only inside the clean heavy mutation slot.
set -u
failed=0
printf 'INDEPENDENT_MUTATION_SEED 814399078\n'
for mutant in unknown-fields path-components decimal-canonical option-bound duplicate-terminal missing-terminal; do
  printf 'INDEPENDENT_MUTANT_BEGIN %s\n' "$mutant"
  NATIVE_PROTOCOL_SOURCE=".omo/evidence/attachments-293/wave1/verification/protocol/mutants/$mutant.swift" \
    bun test test/native/attachment-protocol.test.ts --test-name-pattern surveillance
  code=$?
  printf 'INDEPENDENT_MUTANT_EXIT %s %s\n' "$mutant" "$code"
  if [ "$code" -ne 1 ]; then failed=1; fi
done
# Exit 0 alone is insufficient: the verifier must inspect each compiler and assertion.
exit "$failed"
