#!/usr/bin/env bash
set -euo pipefail
qa_root="/tmp/attachments293-android-verify-st01a1af51"
evidence="$HOME/Developer/zigmini-gateway-wt/attachments293-clients-441e6fd3/.omo/evidence/attachments-293/wave2/verification/android"
test "${ZGW_HEAVY_SLOT:-}" = mutation
printf 'MUTATION_SEED=2376912199 selected=cancel-request-boundary guards=1\n'
status=0
bash "$qa_root/test/fixtures/attachments/android/check.sh" app || status=$?
mkdir -p "$evidence/raw/mutation-probe"
if [ -d "$qa_root/android/app/build/test-results/testDebugUnitTest" ]; then
  cp -R "$qa_root/android/app/build/test-results/testDebugUnitTest" "$evidence/raw/mutation-probe/"
fi
printf 'ANDROID_INDEPENDENT_MUTANT_TEST_EXIT=%s\n' "$status"
exit "$status"
