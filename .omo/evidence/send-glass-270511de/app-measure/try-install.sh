#!/usr/bin/env bash
# Work 270511de: the order of steps planned for the phone, tried on the Android 13 emulator: published app, new buttons over it, back again.
e="$(cd "$(dirname "$0")" && pwd)/../emulator/emulator.sh"; p="$HOME/Developer/zigmini-gateway-wt/send-glass-android-270511de/phone"
a() { "$e" adb 33 "$@" 2>&1; }
ver() { a shell 'dumpsys package dev.zigmini.app | grep -E "versionCode|versionName" | head -2 | tr -s " \n" " "'; }
start() { a shell 'logcat -c; am start -W -n dev.zigmini.app/.MainActivity | grep -E "Status|TotalTime" | tr "\n" " "; sleep 5; echo "pid=$(pidof dev.zigmini.app) crashes=$(logcat -d -b crash | grep -c "FATAL EXCEPTION") front=$(dumpsys window | grep mCurrentFocus | grep -c dev.zigmini.app/)"'; }
a uninstall dev.zigmini.app >/dev/null
echo "1 published: $(a install "$p/zigmini-3.0.0-beta.apk" | tail -1) |$(ver)| $(start)"
echo "2 new over it: $(a install -r "$p/zigmini-new-buttons.apk" | tail -1) |$(ver)| $(start)"
echo "3 back: $(a install -r "$p/zigmini-3.0.0-beta.apk" | tail -1) |$(ver)| $(start)"
