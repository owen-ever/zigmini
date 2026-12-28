#!/bin/bash
# After the last guard changes, in one slot: the unit files that changed since the green run, the type check and the mutants again.
cd "$(dirname "$0")/../../../.." || exit 1
export ZGW_MUTATION_EVIDENCE_DIR="$PWD/.omo/evidence/bugs-837-840-b4c3e1ea/cli/mutation"
code=0
bun test test/unit/{access-restart,cli-access,cli-launchd,cli-ports,cli-setup,security-scan-cli-probe,supervisor,windows-doctor,windows-services,windows-setup}.test.ts || code=1
bun run typecheck || code=1
bun .omo/evidence/bugs-837-840-b4c3e1ea/cli/mutate-changed.ts || code=1
bun scripts/mutation-run.ts cli-launchd windows-services || code=1
exit $code
