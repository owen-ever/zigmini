#!/usr/bin/env bash
# Bug 1105 (work 585951c5): what has to be seen again after run-final.sh, in one android slot. ChatCopyTest failed there, so it runs on the
# code as it was (a worktree of 7f45a1c98 beside this one) and as it is, three times each: again-before-<n>.txt and again-after-<n>.txt.
# Then the tests that the last changes touch, and every code mutant of the bookmark's rules. The container, its volume and its lock are those of android/build.sh.
#   usage, from the repository: bun run heavy android --clean-env --limit 30 -- bash .omo/evidence/bookmark-both-585951c5/app/run-again.sh
set -euo pipefail
out=$(cd "$(dirname "$0")" && pwd)
here=$(cd "$out/../../../../android" && pwd)
base=$(cd "$here/../../bookmark-both-base-585951c5/android" && pwd)
IMAGE=zigmini-android-toolchain
eval "$(sed -n '/^GRADLE_VOLUME=/,/^DOCKER_EXTRA=()/p;/^docker_run() {/,/^}/p' "$here/build.sh")"
one() { # <name> <android folder> <app test>...
	local name=$1 status=0
	HERE=$2
	shift 2
	run gradle --console=plain --continue :app:testDebugUnitTest --rerun $(printf -- '--tests dev.zigmini.app.%s ' "$@") >"$out/again-$name-log.txt" 2>&1 || status=$?
	echo "APP_AGAIN $name: gradle exit $status; $(grep 'tests completed\|FAILED$' "$out/again-$name-log.txt" | grep -v Task | tr '\n' ';')"
	last=$status
}
for n in 1 2 3; do one "before-$n" "$base" ChatCopyTest; done
for n in 1 2; do one "after-$n" "$here" ChatCopyTest; done
one after-3 "$here" ChatCopyTest BookmarkScreenTest BookmarkCaptureTest BookmarkKindsScreenTest BookmarkGuardTest BookmarkModelTest ChatRowsScreenTest ScreensTest
tests=$last mutation=0
touch "$out/started"
export ZGW_MUTANTS=all
HERE=$here
run gradle --console=plain :app:testDebugUnitTest -PzgwMutation --rerun --tests dev.zigmini.app.BookmarkMutationTest >"$out/mutation-log.txt" 2>&1 || mutation=$?
find "$here/app/build/mutation" -name 'bookmark-*.txt' -newer "$out/started" -exec cp {} "$out/" \;
rm "$out/started"
echo "APP_AGAIN mutation: gradle exit $mutation"
[ "$tests" = 0 ] && [ "$mutation" = 0 ]
