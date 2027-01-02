#!/usr/bin/env bash
# Notes 1067, 1070 and 1071 in one Android slot: the tests around them on the code after the change, then the new tests of 1067 and 1071 on the code
# before it, where they have to fail, and the pictures of both. 1070 has its own run on the code before the change (1070/red.txt).
#   from the repository: bun run heavy android --clean-env --limit 60 -- bash .omo/evidence/app-texts-4b5b5aec/app/run-app.sh <folder for the results> [--after] [<test class>...]
# With test classes only these run, and with --after only on the code after the change.
# Both runs use a copy of the android folder, so the checkout can be worked on. The container, its volume and its lock are those of android/build.sh.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$here/../../../.." && pwd)
IMAGE=zigmini-android-toolchain
BASE=9c8e54a16
mkdir -p "$1"
out=$(cd "$1" && pwd)
shift
before=1
if [ "${1:-}" = --after ]; then before=0; shift; fi
eval "$(sed -n '/^GRADLE_VOLUME=/,/^DOCKER_EXTRA=()/p;/^docker_run() {/,/^}/p' "$ROOT/android/build.sh")"

tests=android/app/src/test/kotlin/dev/zigmini/app
coretests=android/core/src/test/kotlin/dev/zigmini/core
new=(FilesRefusalScreenTest AppTextsCaptureTest)
around=(FilesRefusalGuardTest WindowsFilesScreenTest WindowsGatewayStartTest 'HostDocument*' 'HostPicker*' 'HostGrantRevoked*' ConnectionNotificationOrderTest 'NotificationLanguage*' ReminderNotifierTest
	NotifyConnectionsTest NotifyRoutingGuardTest 'Accounts*' 'GatewayUpdate*' 'SecuritySettings*' 'VoiceInstall*' 'FirstLanguage*' 'SendMode*' ScreensTest ChangedControlsScreenTest HandScreenTest
	ComposerPhotoScreenTest 'Bookmark*' OutboxModelTest MainActivityTest GatewayIsolationTest 'EnrollA*' MoreScreenTest EveryScreenCopyTest LookContrastTest)
core=(AppDictionariesTest StringsCoverageTest I18nTest HostDocumentsTest HostDocumentContractTest)
if [ $# -gt 0 ]; then new=("$@") around=() core=(I18nTest); fi
copy=$(mktemp -d /tmp/zgw-app-texts.XXXXXX)
trap 'rm -rf "$copy"' EXIT

one() { # <name> <android folder> <gradle argument>...
	local name=$1 status=0
	HERE=$2
	shift 2
	rm -rf "$out/$name"
	mkdir -p "$out/$name"
	run gradle --console=plain --continue "$@" >"$out/$name/log.txt" 2>&1 || status=$?
	find "$HERE/app/build/test-results/testDebugUnitTest" "$HERE/core/build/test-results/test" -name '*.xml' -exec cp {} "$out/$name/" \; 2>/dev/null || true
	cp -R "$HERE/app/build/app-texts" "$out/$name/" 2>/dev/null || true
	echo "APP $name: gradle exit $status, $(find "$out/$name" -name '*.png' | wc -l | tr -d ' ') pictures"
	grep -hoE '<testsuite name="[^"]*" tests="[0-9]+" skipped="[0-9]+" failures="[0-9]+" errors="[0-9]+"' "$out/$name"/*.xml | sed 's/<testsuite name=/APP suite /' || true
	grep -hE ' FAILED$|^e: ' "$out/$name/log.txt" | sed 's/^/APP /' || true
}
# Gradle takes the patterns as they are, so the shell must not look for files of that name.
set -f
app() { echo ":app:testDebugUnitTest --rerun $(printf -- '--tests dev.zigmini.app.%s ' "$@")"; }
ofcore() { echo ":core:test --rerun $(printf -- '--tests dev.zigmini.core.%s ' "$@")"; }

mkdir "$copy/after"
(cd "$ROOT" && git ls-files --cached --others --exclude-standard android | tar -c -T - -f -) | tar -x -C "$copy/after"
cp "$here/AppTextsCaptureTest.kt" "$copy/after/$tests/"
set +f
after=($(set -f; ofcore "${core[@]}"; app "${new[@]}" ${around[@]+"${around[@]}"}))
one after "$copy/after/android" "${after[@]}"
if [ "$before" = 0 ]; then echo APP_DONE; exit; fi
mkdir "$copy/before"
git -C "$ROOT" archive "$BASE" android | tar -x -C "$copy/before"
cp "$ROOT/$tests/FilesRefusalScreenTest.kt" "$here/AppTextsCaptureTest.kt" "$copy/before/$tests/"
cp "$ROOT/$coretests/AppDictionariesTest.kt" "$copy/before/$coretests/"
old=($(set -f; ofcore AppDictionariesTest; app "${new[@]}"))
one before "$copy/before/android" "${old[@]}"
echo APP_DONE
