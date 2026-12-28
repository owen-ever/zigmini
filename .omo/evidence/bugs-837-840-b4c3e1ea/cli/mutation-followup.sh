#!/bin/bash
# The mutation work after the first run, in one slot: every mutant of the changed functions, the failed seeds again, then new seeds.
cd "$(dirname "$0")/../../../.." || exit 1
export ZGW_MUTATION_EVIDENCE_DIR="$PWD/.omo/evidence/bugs-837-840-b4c3e1ea/cli/mutation"
code=0
bun .omo/evidence/bugs-837-840-b4c3e1ea/cli/mutate-changed.ts || code=1
ZGW_MUTATION_SEED=246329664 bun scripts/mutation-run.ts access-restart || code=1
ZGW_MUTATION_SEED=717795199 bun scripts/mutation-run.ts security-scan-cli || code=1
ZGW_MUTATION_SEED=1696535377 bun scripts/mutation-run.ts windows-setup || code=1
ZGW_MUTATION_SEED=1942351954 bun scripts/mutation-run.ts cli-launchd || code=1
bun scripts/mutation-run.ts access-restart cli-launchd security-scan-cli windows-setup || code=1
exit $code
