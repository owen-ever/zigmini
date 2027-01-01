#!/usr/bin/env bash
# Work 47ca2c5d: one Google Play emulator with a folder, a port and an adb server of its own, after .omo/evidence/wave-starts-cabd5bf9/app/emulator.sh.
# The Mac's own adb server (5037), its ~/.android folder and real phones are never used.
#   emulator.sh session        prepares the folder when it is missing, starts the emulator, runs flow.sh and shuts everything down; run it in the heavy slot
#   emulator.sh adb <args...>  adb on that emulator only
# The first run (windows.md) used 4096 MB and waited for presses by hand. This form, with 2048 MB, has not been run.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root=/private/tmp/zgw-phone-47ca2c5d
action="${1:?session or adb}"
if [ "$action" = session ] && [ ! -d "$root" ]; then python3 -I "$here/prepare.py"; fi
export ANDROID_SDK_ROOT="$root/sdk" ANDROID_HOME="$root/sdk" ANDROID_USER_HOME="$root/home/.android" ANDROID_AVD_HOME="$root/home/.android/avd"
export HOME="$root/home" TMPDIR="$root/tmp" ANDROID_ADB_SERVER_PORT=15097 ADB_LIBUSB=0 ADB_MDNS=0
adb="$root/sdk/platform-tools/adb"
on=("$adb" -P 15097 -s emulator-5598)
case "$action" in
adb) shift; exec "${on[@]}" "$@" ;;
session)
	emulator=
	finish() {
		trap - EXIT INT TERM HUP
		"${on[@]}" emu kill >/dev/null 2>&1 || true
		if [ -n "$emulator" ]; then
			for _ in $(seq 30); do kill -0 "$emulator" 2>/dev/null || break; sleep 1; done
			kill "$emulator" 2>/dev/null || true
			wait "$emulator" 2>/dev/null || true
		fi
		"$adb" -P 15097 kill-server >/dev/null 2>&1 || true
		echo SESSION_ENDED
	}
	trap finish EXIT
	trap 'exit 130' INT TERM HUP
	# One device by a name that no USB device has, so a phone on the cable never joins this server.
	"$adb" -P 15097 --one-device zgw-no-usb-device start-server
	"$root/sdk/emulator/emulator" -avd play -port 5598 -no-window -no-audio -no-boot-anim -no-snapshot -no-metrics \
		-crash-report-mode disabled -gpu host -memory 2048 -cores 4 >"$root/tmp/emulator.log" 2>&1 &
	emulator=$!
	SECONDS=0
	until [ "$("${on[@]}" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ]; do
		kill -0 "$emulator" 2>/dev/null || { echo EMULATOR_EXITED; tail -20 "$root/tmp/emulator.log"; exit 1; }
		[ "$SECONDS" -le 480 ] || { echo BOOT_TIMEOUT; tail -20 "$root/tmp/emulator.log"; exit 1; }
		sleep 1
	done
	echo "BOOTED after ${SECONDS}s: $("${on[@]}" shell getprop ro.build.fingerprint)"
	"$here/flow.sh" ;;
*) exit 2 ;;
esac
