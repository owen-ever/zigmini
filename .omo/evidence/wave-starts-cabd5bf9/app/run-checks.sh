#!/usr/bin/env bash
# Work cabd5bf9: the app's send mode tests, then the two APKs for the measure. One heavy command:
#   bun run heavy android --clean-env -- .omo/evidence/wave-starts-cabd5bf9/app/run-checks.sh
# The mutants of the wave rules run in a slot of their own kind (bug 608):
#   bun run heavy mutation --clean-env -- env ZGW_MUTANTS=all ./android/build.sh mutation "" dev.zigmini.app.SendModeWaveMutationTest
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; tree="$(git -C "$here" rev-parse --show-toplevel)"
"$tree/.omo/evidence/send-glass-270511de/stage/wait-toolchain.sh"
"$tree/android/build.sh" app-test 'dev.zigmini.app.SendMode*'
echo "APP_TESTS_OK"
"$here/build-stages.sh"
