#!/usr/bin/env bash
# Improvement 1060: every code mutant of the lines that the guards of the usage panel watch, in web/usage.js and in the app's core Usage.kt, each with a new seed.
#   from the repository: bun run heavy mutation --clean-env --limit 30 -- bash .omo/evidence/usage-5h-1060-52e55d9e/mutate.sh
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../../.."
export ZGW_MUTATION_EVIDENCE_DIR="$here/mutation"
seed() { od -An -N4 -tu4 /dev/urandom | tr -d ' '; }
web=0
app=0
ZGW_MUTATION_SEED=$(seed) ZGW_MUTATION_COUNT=1000 bun test ./test/mutation/usage-web.test.ts || web=$?
echo "MUTATE_WEB_EXIT=$web"
ZGW_MUTANTS=all bash android/build.sh mutation "$(seed)" dev.zigmini.app.UsageMutationTest || app=$?
echo "MUTATE_APP_EXIT=$app"
exit $((web | app))
