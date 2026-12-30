#!/bin/bash
# Work 2a31df47, kept as evidence of the build that ran.
#   app-build-both.sh <worktree>
# Compiles the debug app and its unit test sources in the worktree without running a test, then the same app as it was before the
# change (the folder "base" beside this script), for a comparison of the pictures at rest. Its exit code is that of the first build.
# Two things stood beside it in a temporary folder and are gone: "compile.sh", which was android/build.sh with its android folder
# taken from the second word and one more case (compile: shift 2, then run gradle --console=plain with the words that are left),
# and "base", a copy of android/ without build output, with the three changed Kotlin files as the index has them.
set -u
tmp="$(cd "$(dirname "$0")" && pwd)"
wt="${1:?worktree}"

bash "$tmp/compile.sh" compile "$wt/android" :app:assembleDebug :app:compileDebugUnitTestKotlin
new=$?
echo "NEW_EXIT=$new"
echo "$new" >"$tmp/new.exit"
if [ "$new" -eq 0 ]; then cp "$wt/android/app/build/outputs/apk/debug/app-debug.apk" "$tmp/new.apk"; fi

bash "$tmp/compile.sh" compile "$tmp/base/android" :app:assembleDebug
base=$?
echo "BASE_EXIT=$base"
echo "$base" >"$tmp/base.exit"
if [ "$base" -eq 0 ]; then cp "$tmp/base/android/app/build/outputs/apk/debug/app-debug.apk" "$tmp/base.apk"; fi

shasum -a 256 "$tmp"/*.apk 2>/dev/null
exit "$new"
