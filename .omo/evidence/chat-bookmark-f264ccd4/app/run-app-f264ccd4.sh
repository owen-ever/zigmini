#!/usr/bin/env bash
# The app's checks of the bookmark (improvement 996, work f264ccd4), in one android slot.
#   usage, from the repository: zigmini heavy android --clean-env --limit 40 -- bash run-app-f264ccd4.sh <folder for the results> [stays]
# after: the tests of the bookmark and of the parts around it on the code as it is, with the pictures of BookmarkCaptureTest.
# mutation: every code mutant that BookmarkMutationTest can make.
# undone: the new tests on a copy in which three lines are as they would be without their care for the reader, one per behaviour. The new
# tests use names that the old app doesn't have, so they don't compile there; this copy shows that they fail without the behaviour.
# stays: only BookmarkScreenTest, on the code as it is, there with the pictures, and on a copy where the chat follows its end after the way back to the bookmark.
# The container, its volume and its lock are those of android/build.sh. It ends with 0 when after and mutation pass and undone fails.
set -euo pipefail
HERE=$(cd "$(dirname "$0")/../../../../android" && pwd)
IMAGE=zigmini-android-toolchain
mkdir -p "$1"
out=$(cd "$1" && pwd)
eval "$(sed -n '/^GRADLE_VOLUME=/,/^DOCKER_EXTRA=()/p;/^docker_run() {/,/^}/p' "$HERE/build.sh")"

core=(BookmarkApiTest AppDictionariesTest)
new=(BookmarkModelTest BookmarkScreenTest)
around=(BookmarkGuardTest BookmarkCaptureTest WorkTalkScreenTest ReferenceSwipeGuardTest MessageReferenceScreenTest ChatFollowScreenTest ChatEdgeScreenTest
	ChatRowsScreenTest ChatRowsGuardTest ChatCopyTest HandScreenTest ScreensTest)

one() { # <name> <android folder> <app test>...
	local name=$1 status=0
	HERE=$2
	shift 2
	rm -rf "$out/$name"
	mkdir -p "$out/$name"
	touch "$out/$name/started"
	run gradle --console=plain --continue :core:test --rerun $(printf -- '--tests dev.zigmini.core.%s ' "${core[@]}") \
		:app:testDebugUnitTest --rerun $(printf -- '--tests dev.zigmini.app.%s ' "$@") >"$out/$name/log.txt" 2>&1 || status=$?
	find "$HERE/app/build/test-results/testDebugUnitTest" "$HERE/core/build/test-results/test" -name '*.xml' -newer "$out/$name/started" -exec cp {} "$out/$name/" \; 2>/dev/null || true
	find "$HERE/app/build/screenshots" -name 'bookmark-*.png' -newer "$out/$name/started" -exec cp {} "$out/$name/" \; 2>/dev/null || true
	echo "$name: gradle exit $status, $(ls "$out/$name" | grep -c '\.xml$' || true) result files, $(ls "$out/$name" | grep -c '\.png$' || true) pictures"
	last=$status
}

mutate() {
	local status=0
	rm -rf "$out/mutation"
	mkdir -p "$out/mutation"
	touch "$out/mutation/started"
	export ZGW_MUTANTS=all
	run gradle --console=plain :app:testDebugUnitTest -PzgwMutation --rerun --tests dev.zigmini.app.BookmarkMutationTest >"$out/mutation/log.txt" 2>&1 || status=$?
	unset ZGW_MUTANTS
	find "$HERE/app/build/mutation" -name 'bookmark-*.txt' -newer "$out/mutation/started" -exec cp {} "$out/mutation/" \; 2>/dev/null || true
	echo "mutation: gradle exit $status"
	last=$status
}

undo() { # <file> <line as it is> <line without the behaviour>
	WAS=$2 IS=$3 perl -0pi -e 's/\Q$ENV{WAS}\E/$ENV{IS}/ or die "not found: $ENV{WAS}\n"' "$1"
}

copy=$(mktemp -d /tmp/zgw-f264ccd4-undone.XXXXXX)
trap 'rm -rf "$copy"' EXIT
app=$copy/android/app/src/main/kotlin/dev/zigmini/app
stays() { undo "$app/ui/ChatScreen.kt" 'follows = focusBookmark == null && follow.atEnd()' 'follows = follow.atEnd()'; }

if [ "${2:-}" = stays ]; then
	one after-stays "$HERE" BookmarkScreenTest BookmarkCaptureTest
	[ "$last" = 0 ] || exit "$last"
	# With the build folders, which spare the copy most of the compiling.
	tar -C "$(dirname "$HERE")" -cf - android | tar -x -C "$copy"
	stays
	one undone-stays "$copy/android" BookmarkScreenTest
	[ "$last" != 0 ]
	exit
fi
one after "$HERE" "${new[@]}" "${around[@]}"
after=$last
[ "$after" = 0 ] || exit "$after"
mutate
mutation=$last
tar -C "$(dirname "$HERE")" --exclude build --exclude .gradle --exclude dist -cf - android | tar -x -C "$copy"
stays
undo "$app/ui/ChatScreen.kt" 'end = beside(Hand.Right)).then(meta)' 'end = beside(Hand.Right), bottom = if (marked == true) 14.dp else 0.dp).then(meta)'
undo "$app/AppModel.kt" 'limit = if (state.focusBookmark != null) BOOKMARK_PAGE else HISTORY_PAGE' 'limit = HISTORY_PAGE'
one undone "$copy/android" "${new[@]}"
[ "$mutation" = 0 ] && [ "$last" != 0 ]
