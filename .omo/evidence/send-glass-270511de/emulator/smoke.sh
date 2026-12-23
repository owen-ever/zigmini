#!/usr/bin/env bash
# Work 270511de: starts each task-owned emulator once, notes its Android version, graphics renderer and display rate, and shuts it down.
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
emu="$here/emulator.sh"
status=0
"$emu" start-adb
for api in 33 31; do
	"$emu" run "$api" >"${TMPDIR:-/tmp}/zgw-send-glass-emulator-$api.log" 2>&1 &
	pid=$!
	trap '"$emu" stop '"$api"' >/dev/null 2>&1; wait '"$pid"' 2>/dev/null; "$emu" stop-adb >/dev/null 2>&1' EXIT
	if "$emu" wait "$api"; then
		"$emu" adb "$api" shell dumpsys SurfaceFlinger | grep -m1 -E 'GLES:' | cut -c1-200
		"$emu" adb "$api" shell dumpsys display | grep -m1 -oE 'renderFrameRate [0-9.]+|fps=[0-9.]+'
		"$emu" adb "$api" shell wm size
		"$emu" adb "$api" shell getprop debug.hwui.renderer
	else
		tail -5 "${TMPDIR:-/tmp}/zgw-send-glass-emulator-$api.log" | sed "s#$HOME#~#g"
		status=1
	fi
	"$emu" stop "$api"
	wait "$pid"
	echo "STOPPED api$api exit $?"
	rm -f "${TMPDIR:-/tmp}/zgw-send-glass-emulator-$api.log"
done
exit "$status"
