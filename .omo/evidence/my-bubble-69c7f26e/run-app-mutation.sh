#!/usr/bin/env bash
# Improvement 963: the mutation tests of the app that watch the lines it changed, each with a new random seed and every mutant.
#   bun run heavy mutation --clean-env --limit 30 -- bash .omo/evidence/my-bubble-69c7f26e/run-app-mutation.sh [name]...
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
export ZGW_MUTATION_EVIDENCE_DIR="$here/mutation" ZGW_MUTANTS=all
failed=0
[ $# -gt 0 ] || set -- TypedMessage Link CopyBlocks QuestionMarkdown
for name in "$@"; do
	"$here/../../../android/build.sh" mutation "" "dev.zigmini.app.${name}MutationTest"
	status=$?
	echo "APP_MUTATION $name exit $status"
	[ "$status" = 0 ] || failed=1
done
exit "$failed"
