#!/usr/bin/env bash
# The mutants of this branch, each part with a new seed: the anchors of every suite, every mutant of the changed lines in src/ and web/, and every mutant of the
# app's two suites (the language of the screens, the usage).
#   from the repository: bun run heavy mutation --clean-env --limit 50 -- bash .omo/evidence/three-small-b50d8c68/mutate.sh [lines|app]
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../../.."
export ZGW_MUTATION_EVIDENCE_DIR="$here/mutation"
seed() { od -An -N4 -tu4 /dev/urandom | tr -d ' '; }
status=0
if [ "${1:-lines}" = lines ]; then
	bun scripts/mutation-run.ts --list || status=$?
	echo "MUTATE_ANCHORS_EXIT=$status"
	bun "$here/mutate-lines.ts" f7cfe929d "$here/mutation" || status=$?
	echo "MUTATE_LINES_EXIT=$status"
fi
if [ "${1:-app}" = app ]; then
	for suite in FirstLanguageMutationTest UsageMutationTest; do
		ZGW_MUTANTS=all bash android/build.sh mutation "$(seed)" "dev.zigmini.app.$suite" || status=$?
		echo "MUTATE_APP $suite EXIT=$status"
	done
fi
exit "$status"
