#!/usr/bin/env bash
# Improvement 1060, the app side, in one Android slot: the screen tests of the usage on the code before the change, where the three new ones have to fail, and on the
# code after it, there with the tests around them and those of the core, and the pictures of both.
#   from the repository: bun run heavy android --clean-env --limit 45 -- bash .omo/evidence/usage-5h-1060-52e55d9e/run-app.sh <folder for the results> [after]
# Both runs use a copy of the android folder, so the checkout can be worked on. The container, its volume and its lock are those of android/build.sh.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$here/../../.." && pwd)
IMAGE=zigmini-android-toolchain
mkdir -p "$1"
out=$(cd "$1" && pwd)
eval "$(sed -n '/^GRADLE_VOLUME=/,/^DOCKER_EXTRA=()/p;/^docker_run() {/,/^}/p' "$ROOT/android/build.sh")"

tests=android/app/src/test/kotlin/dev/zigmini/app
around=(UsageGuardTest UsagePaceScreenTest UsagePaceGuardTest UsageUnfoldScreenTest UsageWorkModelTest AccountsFlowTest FrameScreenTest SideMotionScreenTest PagesGuardTest EveryScreenCopyTest)
copy=$(mktemp -d /tmp/zgw-usage-5h.XXXXXX)
trap 'rm -rf "$copy"' EXIT

one() { # <name> <android folder> <gradle argument>...
	local name=$1 status=0
	HERE=$2
	shift 2
	rm -rf "$out/$name"
	mkdir -p "$out/$name"
	run gradle --console=plain "$@" >"$out/$name/log.txt" 2>&1 || status=$?
	find "$HERE/app/build/test-results/testDebugUnitTest" "$HERE/core/build/test-results/test" -name '*.xml' -exec cp {} "$out/$name/" \; 2>/dev/null || true
	cp "$HERE"/app/build/usage-session/*.png "$out/$name/" 2>/dev/null || true
	echo "APP $name: gradle exit $status, $(ls "$out/$name" | grep -c '\.png$' || true) pictures"
	grep -hoE '<testsuite name="[^"]*" tests="[0-9]+" skipped="[0-9]+" failures="[0-9]+" errors="[0-9]+"' "$out/$name"/*.xml | sed 's/<testsuite name=/APP suite /' || true
	grep -hE ' FAILED$|^e: ' "$out/$name/log.txt" | sed 's/^/APP /' || true
}
app() { echo ":app:testDebugUnitTest --rerun $(printf -- '--tests dev.zigmini.app.%s ' "$@")"; }

if [ "${2:-}" != after ]; then
	mkdir "$copy/before"
	git -C "$ROOT" archive "$(git -C "$ROOT" merge-base HEAD origin/dev)" android | tar -x -C "$copy/before"
	cp "$ROOT/$tests/UsageScreenTest.kt" "$here/UsageSessionCaptureTest.kt" "$copy/before/$tests/"
	one before "$copy/before/android" $(app UsageScreenTest 'UsageSession*')
fi
mkdir "$copy/after"
(cd "$ROOT" && git ls-files --cached --others --exclude-standard android | tar -c -T - -f -) | tar -x -C "$copy/after"
cp "$here/UsageSessionCaptureTest.kt" "$copy/after/$tests/"
one after "$copy/after/android" :core:test --rerun --tests dev.zigmini.core.UsageApiTest --tests dev.zigmini.core.StringsCoverageTest --tests dev.zigmini.core.AppDictionariesTest \
	$(app UsageScreenTest 'UsageSession*' "${around[@]}")
echo APP_DONE
