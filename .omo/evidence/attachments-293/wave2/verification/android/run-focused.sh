#!/usr/bin/env bash
set -euo pipefail

source_root="$HOME/Developer/zigmini-gateway-wt/attachments293-clients-441e6fd3"
qa_root="/tmp/attachments293-android-verify-st01a1af51"
evidence="$source_root/.omo/evidence/attachments-293/wave2/verification/android"
test -f "$qa_root/OWNER.md"
test "${ZGW_HEAVY_SLOT:-}" = android
mkdir -p "$qa_root/test/fixtures/attachments/android"
cp "$source_root/test/fixtures/attachments/android/check.sh" \
  "$qa_root/test/fixtures/attachments/android/check.sh"

status=0
bash "$qa_root/test/fixtures/attachments/android/check.sh" focused || status=$?
mkdir -p "$evidence/raw/focused/core" "$evidence/raw/focused/app"
for module in core app; do
  if [ -d "$qa_root/android/$module/build/test-results" ]; then
    cp -R "$qa_root/android/$module/build/test-results" "$evidence/raw/focused/$module/"
  fi
done
printf 'ANDROID_INDEPENDENT_FOCUSED_EXIT=%s\n' "$status"
exit "$status"
