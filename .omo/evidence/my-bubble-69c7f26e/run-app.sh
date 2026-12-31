#!/usr/bin/env bash
# Runs the screen test of my message (improvement 963) on the code before the change and after it, with the pictures of
# MyBubbleCaptureTest.kt. Both drive the app only, so they also compile on the old code, where the screen test has to fail.
#   usage, from the repository: bun run heavy android --clean-env --limit 40 -- bash run-app.sh <folder for the results> [around]
# around: also the tests of the parts around it. It ends with the exit code of the run after the change.
# The container, its volume and its lock are those of android/build.sh.
set -euo pipefail
HERE=$(cd "$(dirname "$0")/../../../android" && pwd)
ROOT=$(dirname "$HERE")
AFTER=$HERE
IMAGE=zigmini-android-toolchain
mkdir -p "$1"
out=$(cd "$1" && pwd)
eval "$(sed -n '/^GRADLE_VOLUME=/,/^DOCKER_EXTRA=()/p;/^docker_run() {/,/^}/p' "$HERE/build.sh")"

tests=(MyBubbleMarkdownScreenTest MyBubbleCaptureTest)
around=(LinkGuardTest CopyBlocksGuardTest MarkdownBlocksTest MarkdownLiteCacheTest StreamingLagTest AnswerCopyTest
	ChatCopyTest ChatTableTest ChatDiagramTest DiagramGuardTest ChatRowsScreenTest ChatThreadScreenTest OutboxScreenTest OutboxGuardTest
	WorkTalkScreenTest WorkTalkGuardTest QuestionMarkdownTest QuestionMarkdownGuardTest MessageReferenceScreenTest ScreensTest
	MyMessagePlaceTest ChatLinkTest ThemeSwitchTest HandScreenTest KoreanWrapTest SendModeScreenTest HostDocumentScreenTest ManualScreenTest)
[ "${2:-}" = around ] || around=()

one() { # <name> <android folder> <test>...
	local name=$1 status=0
	HERE=$2
	shift 2
	rm -rf "$out/$name"
	mkdir -p "$out/$name"
	# A mark for the results of this run: the results folder itself stays, since the container may not see a folder made anew in time.
	touch "$out/$name/started"
	run gradle --console=plain :app:testDebugUnitTest --rerun $(printf -- '--tests dev.zigmini.app.%s ' "$@") >"$out/$name/log.txt" 2>&1 || status=$?
	find "$HERE/app/build/test-results/testDebugUnitTest" -name '*.xml' -newer "$out/$name/started" -exec cp {} "$out/$name/" \; 2>/dev/null || true
	find "$HERE/app/build/screenshots" -name 'my-bubble-*.png' -newer "$out/$name/started" -exec cp {} "$out/$name/" \; 2>/dev/null || true
	echo "$name: gradle exit $status, $(ls "$out/$name" | grep -c '\.xml$' || true) result files, $(ls "$out/$name" | grep -c '\.png$' || true) pictures"
	last=$status
}

tests_dir=app/src/test/kotlin/dev/zigmini/app
capture=$(cd "$(dirname "$0")" && pwd)/MyBubbleCaptureTest.kt
before=$(mktemp -d /tmp/zgw-my-bubble-before.XXXXXX)
trap 'rm -rf "$before"; rm -f "$AFTER/$tests_dir/MyBubbleCaptureTest.kt"' EXIT
git -C "$ROOT" archive "$(git -C "$ROOT" merge-base HEAD origin/dev)" android | tar -x -C "$before"
cp "$AFTER/$tests_dir/MyBubbleMarkdownScreenTest.kt" "$capture" "$before/android/$tests_dir/"
cp "$AFTER/core/src/test/resources/typed-message.json" "$before/android/core/src/test/resources/"
cp "$capture" "$AFTER/$tests_dir/"
one before "$before/android" "${tests[@]}"
one after "$AFTER" "${tests[@]}" TypedMessageGuardTest ${around[@]+"${around[@]}"}
exit "$last"
