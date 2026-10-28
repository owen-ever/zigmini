#!/usr/bin/env bash
# Owned emulator only. Start/stop and the test heavy slot are managed by the caller.
set -euo pipefail
stage="${1:?original, fixed, original-360 or fixed-360}"
apk="${2:?debug APK}"
case "$stage" in original | fixed | original-360 | fixed-360) ;; *) exit 2 ;; esac
here="$(cd "$(dirname "$0")" && pwd)"
export HOME=/tmp/zigmini-header-184/home
export ANDROID_USER_HOME="$HOME/.android"
export ADB_LIBUSB=0
adb=(/tmp/zigmini-header-184/sdk/platform-tools/adb -P 15084 -s emulator-5586)
case "$stage" in *-360) "${adb[@]}" shell wm density 480 ;; esac
"${adb[@]}" shell getprop ro.build.version.sdk
"${adb[@]}" shell getprop ro.product.cpu.abi
"${adb[@]}" shell wm size
"${adb[@]}" shell wm density
"${adb[@]}" install -r "$apk"
for scale in 1.0 1.5; do
    "${adb[@]}" shell settings put system font_scale "$scale"
    "${adb[@]}" shell am force-stop dev.zigmini.app
    "${adb[@]}" shell am start -W -n dev.zigmini.app/.HeaderFixtureActivity
    # uiautomator waits for the native window to become idle, not a fixed delay.
    "${adb[@]}" shell uiautomator dump /sdcard/header184.xml
    "${adb[@]}" pull /sdcard/header184.xml "$here/$stage-font-$scale.xml"
    "${adb[@]}" exec-out screencap -p > "$here/$stage-font-$scale.png"
    printf 'CAPTURED %s font=%s\n' "$stage" "$scale"
done
"${adb[@]}" shell settings put system font_scale 1.0
printf 'CAPTURES_DONE %s\n' "$stage"
