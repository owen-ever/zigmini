#!/usr/bin/env bash
# Bug 1072 in one Android slot: the tests around the voice row on the code after the change, then the new tests of its screens and its order on the code
# before it, where they have to fail, and the pictures of both.
#   from the repository: bun run heavy android --clean-env --limit 60 -- bash .omo/evidence/windows-words-68c6308b/app/run-app.sh <folder for the results> [--after]
# Both runs use a copy of the android folder, so the checkout can be worked on. The container, its volume and its lock are those of android/build.sh.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$here/../../../.." && pwd)
IMAGE=zigmini-android-toolchain
BASE=efb903198
mkdir -p "$1"
out=$(cd "$1" && pwd)
eval "$(sed -n '/^GRADLE_VOLUME=/,/^DOCKER_EXTRA=()/p;/^docker_run() {/,/^}/p' "$ROOT/android/build.sh")"

tests=android/app/src/test/kotlin/dev/zigmini/app
app=(VoiceInstallGuardTest VoiceInstallEquivalenceTest VoiceInstallStatusTest VoiceAvailabilityGuardTest WindowsGatewayStartTest WindowsFilesScreenTest MoreScreenTest EveryScreenCopyTest
	GatewayIsolationTest 'FirstLanguage*' 'SecuritySettings*' AppModelTest ScreensTest VoiceRowCaptureTest)
core=(AppDictionariesTest StringsCoverageTest I18nTest VoiceInstallApiTest)
copy=$(mktemp -d /tmp/zgw-voice-row.XXXXXX)
trap 'rm -rf "$copy"' EXIT

one() { # <name> <android folder> <gradle argument>...
	local name=$1 status=0
	HERE=$2
	shift 2
	rm -rf "$out/$name"
	mkdir -p "$out/$name"
	run gradle --console=plain --continue "$@" >"$out/$name/log.txt" 2>&1 || status=$?
	find "$HERE/app/build/test-results/testDebugUnitTest" "$HERE/core/build/test-results/test" -name '*.xml' -exec cp {} "$out/$name/" \; 2>/dev/null || true
	cp -R "$HERE/app/build/voice-row" "$out/$name/" 2>/dev/null || true
	echo "APP $name: gradle exit $status, $(find "$out/$name" -name '*.png' | wc -l | tr -d ' ') pictures"
	grep -hoE '<testsuite name="[^"]*" tests="[0-9]+" skipped="[0-9]+" failures="[0-9]+" errors="[0-9]+"' "$out/$name"/*.xml | sed 's/<testsuite name=/APP suite /' || true
	grep -hE ' FAILED$|^e: ' "$out/$name/log.txt" | sed 's/^/APP /' || true
}
# Gradle takes the patterns as they are, so the shell must not look for files of that name.
set -f
ofapp() { echo ":app:testDebugUnitTest --rerun $(printf -- '--tests dev.zigmini.app.%s ' "$@")"; }
ofcore() { echo ":core:test --rerun $(printf -- '--tests dev.zigmini.core.%s ' "$@")"; }
after=($(ofcore "${core[@]}") $(ofapp "${app[@]}"))
before=($(ofapp VoiceInstallStatusTest VoiceRowCaptureTest))
set +f

mkdir "$copy/after"
(cd "$ROOT" && git ls-files --cached --others --exclude-standard android | tar -c -T - -f -) | tar -x -C "$copy/after"
cp "$here/VoiceRowCaptureTest.kt" "$copy/after/$tests/"
one after "$copy/after/android" "${after[@]}"
if [ "${2:-}" = --after ]; then echo APP_DONE; exit; fi
mkdir "$copy/before"
git -C "$ROOT" archive "$BASE" android | tar -x -C "$copy/before"
cp "$ROOT/$tests/VoiceInstallStatusTest.kt" "$here/VoiceRowCaptureTest.kt" "$copy/before/$tests/"
one before "$copy/before/android" "${before[@]}"
echo APP_DONE
