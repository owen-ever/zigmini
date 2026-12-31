#!/usr/bin/env bash
# Runs the app's tests of improvement 999 on the code before the change and after it, the tests around them after it, and takes the pictures of both.
# The new screen tests drive the app only, so they also compile on the old code, where they have to fail.
#   usage, from the repository: zigmini heavy android --clean-env --limit 45 -- bash run-app.sh <folder for the results> [after]
# Both runs use a copy of the android folder, so the checkout can be worked on. The container, its volume and its lock are those of
# android/build.sh.
set -euo pipefail
HERE=$(cd "$(dirname "$0")/../../../android" && pwd)
ROOT=$(dirname "$HERE")
CAPTURE="$(cd "$(dirname "$0")" && pwd)/UsageUnfoldCaptureTest.kt"
IMAGE=zigmini-android-toolchain
mkdir -p "$1"
out=$(cd "$1" && pwd)
eval "$(sed -n '/^GRADLE_VOLUME=/,/^DOCKER_EXTRA=()/p;/^docker_run() {/,/^}/p' "$HERE/build.sh")"

new=(UsageUnfoldScreenTest UsageUnfoldCaptureTest)
around=(MotionGuardTest MotionScreenTest UsageScreenTest UsageGuardTest UsagePaceScreenTest UsageWorkModelTest FrameScreenTest SideMotionScreenTest
	StatusGatewaysScreenTest ResourceMetersScreenTest AccountsScreenTest ChatDiagramTest HostRevokeScreenTest InboxLookScreenTest WorkDetailScreenTest
	WorkTalkScreenTest EveryScreenCopyTest PagesGuardTest)
tests=android/app/src/test/kotlin/dev/zigmini/app
for name in UsageUnfoldScreenTest "${around[@]}"; do [ -f "$ROOT/$tests/$name.kt" ] || { echo "no test $name" >&2; exit 2; }; done
copy=$(mktemp -d /tmp/zgw-usage-unfold.XXXXXX)
trap 'rm -rf "$copy"' EXIT

one() { # <name> <android folder> <test>...
	local name=$1 status=0
	HERE=$2
	shift 2
	rm -rf "$out/$name"
	mkdir -p "$out/$name"
	run gradle --console=plain :app:testDebugUnitTest --rerun $(printf -- '--tests dev.zigmini.app.%s ' "$@") >"$out/$name/log.txt" 2>&1 || status=$?
	find "$HERE/app/build/test-results/testDebugUnitTest" -name '*.xml' -exec cp {} "$out/$name/" \; 2>/dev/null || true
	find "$HERE/app/build/screenshots" -name 'usage-unfold-*' -exec cp {} "$out/$name/" \; 2>/dev/null || true
	echo "APP $name: gradle exit $status, $(ls "$out/$name" | grep -c '\.xml$' || true) result files, $(ls "$out/$name" | grep -c '\.png$' || true) pictures"
	grep -hoE '<testsuite name="[^"]*" tests="[0-9]+" skipped="[0-9]+" failures="[0-9]+" errors="[0-9]+"' "$out/$name"/*.xml | sed 's/<testsuite name=/APP suite /' || true
}

if [ "${2:-}" != after ]; then
	mkdir "$copy/before"
	git -C "$ROOT" archive "$(git -C "$ROOT" merge-base HEAD origin/dev)" android | tar -x -C "$copy/before"
	cp "$ROOT/$tests/UsageUnfoldScreenTest.kt" "$CAPTURE" "$copy/before/$tests/"
	one before "$copy/before/android" "${new[@]}"
fi
mkdir "$copy/after"
(cd "$ROOT" && git ls-files --cached --others --exclude-standard android | tar -c -T - -f -) | tar -x -C "$copy/after"
cp "$CAPTURE" "$copy/after/$tests/"
one after "$copy/after/android" "${new[@]}" "${around[@]}"
echo APP_DONE
