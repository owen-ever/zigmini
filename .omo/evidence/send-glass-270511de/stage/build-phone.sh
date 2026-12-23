#!/usr/bin/env bash
# Work 270511de: builds the one test APK for the operator's phone (allowed by main command 13): the plain product code of this tree,
# signed with the release key by the procedure of docs/operator.ko.md, with the version number of the app on the phone.
#   env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android -- .omo/evidence/send-glass-270511de/stage/build-phone.sh
# The APK stays on this Mac. The password lives in a folder of mode 700 while the build runs and is never printed.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
tree="$(git -C "$here" rev-parse --show-toplevel)"
phone="$HOME/Developer/zigmini-gateway-wt/send-glass-android-270511de/phone"
mkdir -p "$phone"
rsync -a --delete --exclude build --exclude .gradle --exclude .kotlin --exclude dist "$tree/android/" "$phone/android/"
gradle="$phone/android/app/build.gradle.kts"
sed -E -i '' -e 's/^( *versionCode = )[0-9]+$/\159/' -e 's/^( *versionName = )"[^"]*"$/\1"3.0.0-beta"/' "$gradle"
grep -qE '^ *versionCode = 59$' "$gradle" && grep -qE '^ *versionName = "3\.0\.0-beta"$' "$gradle" || { echo "PHONE_VERSION_NOT_SET"; exit 1; }

secrets="$(mktemp -d)"
chmod 700 "$secrets"
trap 'rm -rf "$secrets"' EXIT
(umask 077; security find-generic-password -s zigmini-android-release -w >"$secrets/store.pass")
[ -s "$secrets/store.pass" ] || { echo "PHONE_NO_KEY"; exit 1; }
cp "$secrets/store.pass" "$secrets/key.pass"
export ZIGMINI_ANDROID_KEYSTORE="$HOME/.zigmini-release/android-release.jks" ZIGMINI_ANDROID_KEY_ALIAS=zigmini-release
export ZIGMINI_ANDROID_STORE_PASSWORD_FILE="$secrets/store.pass" ZIGMINI_ANDROID_KEY_PASSWORD_FILE="$secrets/key.pass"
"$here/wait-toolchain.sh"
"$phone/android/build.sh" release
cp "$phone/android/dist/zigmini.apk" "$phone/zigmini-new-buttons.apk"
echo "PHONE_APK_READY"
