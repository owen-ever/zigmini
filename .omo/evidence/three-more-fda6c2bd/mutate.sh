#!/usr/bin/env bash
# Bug 1065: the anchors of every suite, and every mutant of the lines this branch changed in src/usage.ts, web/usage.js and web/app.js, in the order of a new seed.
#   from the repository: bun run heavy mutation --clean-env --limit 50 -- bash .omo/evidence/three-more-fda6c2bd/mutate.sh
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../../.."
export ZGW_MUTATION_EVIDENCE_DIR="$here/mutation"
status=0
bun scripts/mutation-run.ts --list || status=$?
echo "MUTATE_ANCHORS_EXIT=$status"
bun "$here/mutate-lines.ts" beb9e9923 "$here/mutation" usage-api usage-web || status=$?
echo "MUTATE_LINES_EXIT=$status"
exit "$status"
