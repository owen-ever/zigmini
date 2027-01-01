#!/usr/bin/env bash
# Notes 1063, 1064 and 1065, the app side, in one Android slot: the new tests on the code before the change, where those about the three have to fail, and on the
# code after it, there with the tests around them and those of the core, and the pictures of both.
#   from the repository: bun run heavy android --clean-env --limit 60 -- bash .omo/evidence/three-more-fda6c2bd/app/run-app.sh <folder for the results> [--after] [<test class>...]
# With test classes only these run, on both, and with --after only on the code after the change.
# Both runs use a copy of the android folder, so the checkout can be worked on. The container, its volume and its lock are those of android/build.sh.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$here/../../../.." && pwd)
IMAGE=zigmini-android-toolchain
BASE=beb9e9923
mkdir -p "$1"
out=$(cd "$1" && pwd)
shift
before=1
if [ "${1:-}" = --after ]; then before=0; shift; fi
eval "$(sed -n '/^GRADLE_VOLUME=/,/^DOCKER_EXTRA=()/p;/^docker_run() {/,/^}/p' "$ROOT/android/build.sh")"

tests=android/app/src/test/kotlin/dev/zigmini/app
new=(NotificationLanguageTest CameraHelpTest UsageResetScreenTest UsageWorkModelTest)
captures=(NotificationCaptureTest CameraCaptureTest UsageResetCaptureTest)
around=(NotificationLanguageGuardTest CameraHelpGuardTest UsageGuardTest ReminderNotifierTest NotifyConnectionsTest NotifyRoutingGuardTest FirstLanguageTest FirstLanguageGuardTest
	UprightTest UprightGuardTest MainActivityTest EnrollApprovalTest EnrollAgainButtonTest MoreFirstScreenTest MoreScreenTest ScreensTest GatewayUnreachableScreenTest GatewayIsolationTest
	GatewayStoreTest GatewayUpdateRowTest GatewayUpdateTest OutboxModelTest InboxNotificationTest UsageScreenTest UsageReachedScreenTest UsageUnfoldScreenTest SideMotionScreenTest LookContrastTest EveryScreenCopyTest)
core=(--tests dev.zigmini.core.UsageApiTest --tests dev.zigmini.core.StringsCoverageTest --tests dev.zigmini.core.AppDictionariesTest --tests dev.zigmini.core.I18nTest)
if [ $# -gt 0 ]; then new=("$@") captures=() around=() core=(--tests dev.zigmini.core.I18nTest); fi
copy=$(mktemp -d /tmp/zgw-three-more.XXXXXX)
trap 'rm -rf "$copy"' EXIT

one() { # <name> <android folder> <gradle argument>...
	local name=$1 status=0
	HERE=$2
	shift 2
	rm -rf "$out/$name"
	mkdir -p "$out/$name"
	run gradle --console=plain --continue "$@" >"$out/$name/log.txt" 2>&1 || status=$?
	find "$HERE/app/build/test-results/testDebugUnitTest" "$HERE/core/build/test-results/test" -name '*.xml' -exec cp {} "$out/$name/" \; 2>/dev/null || true
	for folder in notify camera usage-reset; do cp -R "$HERE/app/build/$folder" "$out/$name/" 2>/dev/null || true; done
	echo "APP $name: gradle exit $status, $(find "$out/$name" -name '*.png' | wc -l | tr -d ' ') pictures"
	grep -hoE '<testsuite name="[^"]*" tests="[0-9]+" skipped="[0-9]+" failures="[0-9]+" errors="[0-9]+"' "$out/$name"/*.xml | sed 's/<testsuite name=/APP suite /' || true
	grep -hE ' FAILED$|^e: ' "$out/$name/log.txt" | sed 's/^/APP /' || true
}
app() { echo ":app:testDebugUnitTest --rerun $(printf -- '--tests dev.zigmini.app.%s ' "$@")"; }

mkdir "$copy/after"
(cd "$ROOT" && git ls-files --cached --others --exclude-standard android | tar -c -T - -f -) | tar -x -C "$copy/after"
cp "$here"/*CaptureTest.kt "$copy/after/$tests/"
one after "$copy/after/android" :core:test --rerun "${core[@]}" $(app "${new[@]}" ${captures[@]+"${captures[@]}"} ${around[@]+"${around[@]}"})
if [ "$before" = 0 ]; then echo APP_DONE; exit; fi
mkdir "$copy/before"
git -C "$ROOT" archive "$BASE" android | tar -x -C "$copy/before"
for name in NotificationLanguageTest CameraHelpTest UsageResetScreenTest UsageWorkModelTest; do cp "$ROOT/$tests/$name.kt" "$copy/before/$tests/"; done
cp "$here"/*CaptureTest.kt "$copy/before/$tests/"
one before "$copy/before/android" $(app "${new[@]}" ${captures[@]+"${captures[@]}"})
echo APP_DONE
