#!/usr/bin/env bash
# Work 270511de: starts one emulator, takes the app's pictures there (stage/shoot-app.ts) and stops it again. On Android 13 it also
# tries the planned steps with the signed test APK (try-install.sh). Usage: look-check.sh <33|31|26>
api="${1:?33, 31 or 26}"; here="$(cd "$(dirname "$0")" && pwd)"; e="$here/../emulator/emulator.sh"; status=0
"$e" run "$api" & job=$!
trap '"$e" stop "$api" >/dev/null 2>&1; wait "$job"' EXIT
for i in $(seq 30); do "$e" wait "$api" && break; sleep 2; done
"$e" adb "$api" uninstall dev.zigmini.app >/dev/null 2>&1
bun "$here/../stage/shoot-app.ts" "$api" "$here/../app" || status=1
if [ "$api" = 33 ]; then bash "$here/try-install.sh" || status=1; fi
exit "$status"
