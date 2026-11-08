#!/usr/bin/env bash
set -euo pipefail
qa_root="/tmp/attachments293-android-verify-st01a1af51"
evidence="$HOME/Developer/zigmini-gateway-wt/attachments293-clients-441e6fd3/.omo/evidence/attachments-293/wave2/verification/android"
test "${ZGW_HEAVY_SLOT:-}" = android
status=0
bash "$qa_root/test/fixtures/attachments/android/check.sh" core || status=$?
mkdir -p "$evidence/raw/core"
if [ -d "$qa_root/android/core/build/test-results/test" ]; then
  cp -R "$qa_root/android/core/build/test-results/test" "$evidence/raw/core/"
fi
printf 'ANDROID_INDEPENDENT_CORE_EXIT=%s\n' "$status"
exit "$status"
