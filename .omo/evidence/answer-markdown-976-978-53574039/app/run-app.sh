#!/bin/bash
# Bugs 976 and 977, work 53574039: the same screen tests on the code before the fix and after it. Every step is a container of its own.
set -u
tmp="$(cd "$(dirname "$0")" && pwd)"
step() { # <name> <tree> <gradle arguments>
	local name="$1" tree="$2"; shift 2
	echo "STEP $name start $(date +%H:%M:%S) free=$(df -k ~ | awk 'END{print int($4/1048576)}')GiB fseventsd=$(ps -axo rss,comm | awk '/fseventsd$/{print int($1/1024)}')MB"
	ZGW_RUN_ANDROID="$tmp/$tree/android" bash "$tmp/gradle.sh" gradle "$@" >"$tmp/$name.log" 2>&1
	local status=$?
	echo "STEP $name exit=$status $(date +%H:%M:%S) free=$(df -k ~ | awk 'END{print int($4/1048576)}')GiB"
	return $status
}
t() { local out=(); for name in "$@"; do out+=(--tests "dev.zigmini.app.$name"); done; printf '%s\n' "${out[@]}"; }
step before-compile before :app:compileDebugUnitTestKotlin || exit 1
step before-test before :app:testDebugUnitTest --rerun $(t AnswerPictureScreenTest LinkGuardTest)
cp -R "$tmp/before/android/app/build/screenshots" "$tmp/shots-before"
cp -R "$tmp/before/android/app/build/test-results/testDebugUnitTest" "$tmp/results-before"
for part in .gradle build app/build core/build; do [ -e "$tmp/before/android/$part" ] && cp -R "$tmp/before/android/$part" "$tmp/after/android/$part"; done
rm -rf "$tmp/after/android/app/build/screenshots" "$tmp/after/android/app/build/test-results"
step after-compile after :app:compileDebugUnitTestKotlin || exit 1
step after-test after :core:test --rerun --tests 'dev.zigmini.core.ImagesTest' :app:testDebugUnitTest --rerun --continue $(t 'AnswerPicture*' 'ScratchOld*' LinkGuardTest 'TypedMessage*' 'CopyBlocks*' 'Markdown*' StreamingLagTest 'Diagram*' ChatDiagramTest AnswerCopyTest MyBubbleMarkdownScreenTest ThemeSwitchTest 'Question*' 'Manual*' 'WorkTalk*' 'ScreensTest.answerImages*' 'ScreensTest.chatImages*' 'ScreensTest.userBubbles*' 'ScreensTest.chatAnswer*')
after=$?
cp -R "$tmp/after/android/app/build/screenshots" "$tmp/shots-after"
cp -R "$tmp/after/android/app/build/test-results/testDebugUnitTest" "$tmp/results-after"
export ZGW_MUTANTS=all
step mutation-all after :app:testDebugUnitTest -PzgwMutation --rerun --continue $(t LinkMutationTest CopyBlocksMutationTest TypedMessageMutationTest)
echo "DONE after-test=$after"
exit $after
