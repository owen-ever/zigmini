#!/usr/bin/env bash
# Notes 1036 and 1062, the app side, in one Android slot: the new screen tests on the code before the change, where six of them have to fail, and on the code
# after it, there with the tests around them and those of the core, and the pictures of both.
#   from the repository: bun run heavy android --clean-env --limit 60 -- bash .omo/evidence/three-small-b50d8c68/app/run-app.sh <folder for the results> [after]
# Both runs use a copy of the android folder, so the checkout can be worked on. The container, its volume and its lock are those of android/build.sh.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$here/../../../.." && pwd)
IMAGE=zigmini-android-toolchain
BASE=f7cfe929d
mkdir -p "$1"
out=$(cd "$1" && pwd)
eval "$(sed -n '/^GRADLE_VOLUME=/,/^DOCKER_EXTRA=()/p;/^docker_run() {/,/^}/p' "$ROOT/android/build.sh")"

tests=android/app/src/test/kotlin/dev/zigmini/app
new=(FirstLanguageTest UsageReachedScreenTest)
around=(FirstLanguageGuardTest EnrollApprovalTest EnrollAgainButtonTest ErrorNoticeTest ErrorNoticeGuardTest MainActivityTest UprightTest MoreFirstScreenTest InboxNotificationTest AccountsFlowTest
	GatewayIsolationTest UsageGuardTest UsageScreenTest UsageUnfoldScreenTest SideMotionScreenTest FrameScreenTest LookContrastTest EveryScreenCopyTest)
copy=$(mktemp -d /tmp/zgw-three-small.XXXXXX)
trap 'rm -rf "$copy"' EXIT

one() { # <name> <android folder> <gradle argument>...
	local name=$1 status=0
	HERE=$2
	shift 2
	rm -rf "$out/$name"
	mkdir -p "$out/$name"
	run gradle --console=plain --continue "$@" >"$out/$name/log.txt" 2>&1 || status=$?
	find "$HERE/app/build/test-results/testDebugUnitTest" "$HERE/core/build/test-results/test" -name '*.xml' -exec cp {} "$out/$name/" \; 2>/dev/null || true
	for folder in first-screen strip; do cp -R "$HERE/app/build/$folder" "$out/$name/" 2>/dev/null || true; done
	echo "APP $name: gradle exit $status, $(find "$out/$name" -name '*.png' | wc -l | tr -d ' ') pictures"
	grep -hoE '<testsuite name="[^"]*" tests="[0-9]+" skipped="[0-9]+" failures="[0-9]+" errors="[0-9]+"' "$out/$name"/*.xml | sed 's/<testsuite name=/APP suite /' || true
	grep -hE ' FAILED$|^e: ' "$out/$name/log.txt" | sed 's/^/APP /' || true
}
app() { echo ":app:testDebugUnitTest --rerun $(printf -- '--tests dev.zigmini.app.%s ' "$@")"; }

if [ "${2:-}" != after ]; then
	mkdir "$copy/before"
	git -C "$ROOT" archive "$BASE" android | tar -x -C "$copy/before"
	for name in "${new[@]}"; do cp "$ROOT/$tests/$name.kt" "$copy/before/$tests/"; done
	cp "$here"/*CaptureTest.kt "$copy/before/$tests/"
	one before "$copy/before/android" $(app "${new[@]}" FirstScreenCaptureTest StripCaptureTest)
fi
mkdir "$copy/after"
(cd "$ROOT" && git ls-files --cached --others --exclude-standard android | tar -c -T - -f -) | tar -x -C "$copy/after"
cp "$here"/*CaptureTest.kt "$copy/after/$tests/"
one after "$copy/after/android" :core:test --rerun --tests dev.zigmini.core.UsageApiTest --tests dev.zigmini.core.StringsCoverageTest --tests dev.zigmini.core.AppDictionariesTest --tests dev.zigmini.core.I18nTest \
	$(app "${new[@]}" FirstScreenCaptureTest StripCaptureTest "${around[@]}")
if [ -d "$out/before/strip" ]; then
	for picture in "$out"/before/strip/*-none.png; do cmp -s "$picture" "$out/after/strip/$(basename "$picture")" && echo "APP same picture: $(basename "$picture")" || echo "APP OTHER picture: $(basename "$picture")"; done
fi
echo APP_DONE
