#!/usr/bin/env bash
# Bug 1105 (work 585951c5): the app's tests of what this work changes and of the parts around it, and every code mutant of the bookmark's
# rules, in one android slot. First BookmarkKindsScreenTest on the code as it was (a worktree of 7f45a1c98 beside this one), where it has to
# fail: what it can't do there is before-kinds.txt. The container, its volume and its lock are those of android/build.sh.
#   usage, from the repository: bun run heavy android --clean-env --limit 45 -- bash .omo/evidence/bookmark-both-585951c5/app/run-final.sh
set -euo pipefail
out=$(cd "$(dirname "$0")" && pwd)
HERE=$(cd "$out/../../../../android" && pwd)
IMAGE=zigmini-android-toolchain
eval "$(sed -n '/^GRADLE_VOLUME=/,/^DOCKER_EXTRA=()/p;/^docker_run() {/,/^}/p' "$HERE/build.sh")"
core=(BookmarkApiTest ChatStateTest TurnStatsTest AppDictionariesTest MessageReferenceTest)
app=(BookmarkKindsScreenTest BookmarkScreenTest BookmarkModelTest BookmarkGuardTest BookmarkCaptureTest WorkTalkScreenTest ReferenceSwipeGuardTest MessageReferenceScreenTest ChatFollowScreenTest ChatEdgeScreenTest ChatRowsScreenTest ChatRowsGuardTest ChatCopyTest HandScreenTest ScreensTest ChatTableTest ChatDiagramTest ChatLinkTest ChatThreadScreenTest MyBubbleMarkdownScreenTest QuestionMarkdownTest QuestionMarkdownGuardTest ManualScreenTest TurnStatsGuardTest OutboxScreenTest AppModelTest)
tests=0 mutation=0 before=0
here=$HERE
base=$(cd "$here/../../bookmark-both-base-585951c5/android" && pwd)
cp "$here/app/src/test/kotlin/dev/zigmini/app/BookmarkKindsScreenTest.kt" "$base/app/src/test/kotlin/dev/zigmini/app/"
rm -f "$base/app/build/bookmark-kinds/kinds.txt"
HERE=$base
run gradle --console=plain :app:testDebugUnitTest --rerun --tests dev.zigmini.app.BookmarkKindsScreenTest >"$out/before-log.txt" 2>&1 || before=$?
cp "$base/app/build/bookmark-kinds/kinds.txt" "$out/before-kinds.txt"
echo "APP_FINAL before: gradle exit $before"
HERE=$here
results=$HERE/app/build/test-results/testDebugUnitTest
touch "$out/started"
run gradle --console=plain --continue :core:test --rerun $(printf -- '--tests dev.zigmini.core.%s ' "${core[@]}") \
	:app:testDebugUnitTest --rerun $(printf -- '--tests dev.zigmini.app.%s ' "${app[@]}") >"$out/final-log.txt" 2>&1 || tests=$?
find "$results" "$HERE/core/build/test-results/test" -name '*.xml' -newer "$out/started" -exec sed -n 's/^<testsuite \(.*\) timestamp=.*/\1/p' {} \; | sort >"$out/final-results.txt"
cp "$HERE/app/build/bookmark-kinds/kinds.txt" "$out/after-kinds.txt"
echo "APP_FINAL tests: gradle exit $tests, $(wc -l <"$out/final-results.txt" | tr -d ' ') test classes"
export ZGW_MUTANTS=all
run gradle --console=plain :app:testDebugUnitTest -PzgwMutation --rerun --tests dev.zigmini.app.BookmarkMutationTest >"$out/mutation-log.txt" 2>&1 || mutation=$?
find "$HERE/app/build/mutation" -name 'bookmark-*.txt' -newer "$out/started" -exec cp {} "$out/" \;
rm "$out/started"
echo "APP_FINAL mutation: gradle exit $mutation"
[ "$before" != 0 ] && [ "$tests" = 0 ] && [ "$mutation" = 0 ]
