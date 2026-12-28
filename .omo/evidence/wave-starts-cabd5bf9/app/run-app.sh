#!/usr/bin/env bash
# Work cabd5bf9: starts the own emulator, measures both APKs of build-stages.sh and stops the emulator and its adb server again. One heavy command:
#   bun run heavy test --clean-env -- .omo/evidence/wave-starts-cabd5bf9/app/run-app.sh [instructions]   (only the second measure)
here="$(cd "$(dirname "$0")" && pwd)"; e="$here/emulator.sh"; root="$HOME/Developer/zigmini-gateway-wt/wave-starts-android-cabd5bf9"; status=0
for name in before after; do [ -f "$root/$name.apk" ] || { echo "APK_MISSING $name"; exit 3; }; done
"$e" start-adb || exit 1
"$e" run 33 & job=$!
trap '"$e" stop 33 >/dev/null 2>&1; wait "$job"; "$e" stop-adb >/dev/null 2>&1; echo APP_CLEAN' EXIT
"$e" wait 33 || exit 1
case "${1:-all}" in all) bun "$here/measure-app.ts" "$root" "$here" || status=1 ;; esac
bun "$here/measure-instructions.ts" "$root" "$here" || status=1
exit "$status"
