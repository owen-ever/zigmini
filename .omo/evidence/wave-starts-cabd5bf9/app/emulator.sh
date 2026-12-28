#!/usr/bin/env bash
# Work cabd5bf9: the emulator script of work 270511de with a folder, a port and an adb server of its own. The phone and the Mac's own adb server (5037) are never used.
#   emulator.sh start-adb              starts the adb server of this work; call it once, before "run"
#   emulator.sh run  <33|31|26>            runs the emulator without a window until "stop"; start it as a background session
#   emulator.sh wait <33|31|26>            returns when Android has started (at most 5 minutes)
#   emulator.sh adb  <33|31|26> <args...>  adb on that emulator only
#   emulator.sh stop <33|31|26>            shuts the emulator down
#   emulator.sh stop-adb                stops the adb server of this work, after the emulators are down
set -euo pipefail
root="$HOME/Developer/zigmini-gateway-wt/wave-starts-android-cabd5bf9"
action="${1:?start-adb, run, wait, adb, stop or stop-adb}"
export ANDROID_SDK_ROOT="$root/sdk" ANDROID_HOME="$root/sdk" ANDROID_USER_HOME="$root/user" ANDROID_AVD_HOME="$root/user/avd"
export HOME="$root/home" TMPDIR="$root/tmp" ANDROID_ADB_SERVER_PORT=15096 ADB_LIBUSB=0 ADB_MDNS=0
adb="$root/sdk/platform-tools/adb"
# One device by a name that no USB device has, so a phone on the cable never joins this server.
if [ "$action" = start-adb ]; then exec "$adb" -P 15096 --one-device zgw-no-usb-device start-server; fi
if [ "$action" = stop-adb ]; then exec "$adb" -P 15096 kill-server; fi
api="${2:?33, 31 or 26}"
case "$api" in 33) port=5596 ;; 31) port=5592 ;; 26) port=5594 ;; *) exit 2 ;; esac
on=("$adb" -P 15096 -s "emulator-$port")
case "$action" in
run)
	# Through LaunchServices ("open"): a child of this shell inherits timers that macOS delays by about 130 ms, and frame times would be wrong.
	app="$root/ZgwEmulator.app"
	if [ ! -x "$app/Contents/MacOS/run" ]; then
		mkdir -p "$app/Contents/MacOS"
		printf '%s\n' '<?xml version="1.0" encoding="UTF-8"?>' '<plist version="1.0"><dict><key>CFBundleExecutable</key><string>run</string><key>CFBundleIdentifier</key><string>dev.zigmini.workcabd5bf9.emulator</string><key>CFBundlePackageType</key><string>APPL</string><key>LSUIElement</key><true/></dict></plist>' >"$app/Contents/Info.plist"
		printf '%s\n' '#!/bin/bash' 'exec "$ANDROID_SDK_ROOT/sdk/emulator/emulator" "$@"' | sed 's#/sdk/emulator#/emulator#' >"$app/Contents/MacOS/run"
		chmod +x "$app/Contents/MacOS/run"
	fi
	pass=()
	for name in ANDROID_SDK_ROOT ANDROID_HOME ANDROID_USER_HOME ANDROID_AVD_HOME HOME TMPDIR ANDROID_ADB_SERVER_PORT ADB_LIBUSB ADB_MDNS; do pass+=(--env "$name=${!name}"); done
	log="$root/tmp/run-$api.log"
	: >"$log"
	exec open -g -j -n -W --stdout "$log" --stderr "$log" "${pass[@]}" -a "$app" --args -avd "api$api" -port "$port" -no-window -no-audio -no-boot-anim \
		-no-snapshot -no-metrics -crash-report-mode disabled -gpu host -memory 3072 -cores 4 ;;
wait)
	for _ in $(seq 300); do
		[ "$("${on[@]}" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && { echo "BOOTED api$api sdk $("${on[@]}" shell getprop ro.build.version.sdk)"; exit 0; }
		sleep 1
	done
	echo "BOOT_TIMEOUT api$api" >&2
	exit 1 ;;
adb) shift 2; exec "${on[@]}" "$@" ;;
stop) "${on[@]}" emu kill ;;
*) exit 2 ;;
esac
