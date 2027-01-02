#!/usr/bin/env bash
# Bug 1105 (work 585951c5): which messages of the main chat take the bookmark in the app, in one android slot.
#   usage, from the repository: bun run heavy android --clean-env --limit 30 -- bash .omo/evidence/bookmark-both-585951c5/app/run-kinds.sh <before | after>
# before: BookmarkKindsScreenTest on the code as it was (a worktree of 7f45a1c98 beside this one), where it has to fail, and then after.
# after: that test and the other ones of the bookmark on the code as it is. Writes <label>-kinds.txt, the logs and the results beside this
# file. The container, its volume and its lock are those of android/build.sh.
set -euo pipefail
out=$(cd "$(dirname "$0")" && pwd)
here=$(cd "$out/../../../../android" && pwd)
base=$here/../../bookmark-both-base-585951c5/android
IMAGE=zigmini-android-toolchain
eval "$(sed -n '/^GRADLE_VOLUME=/,/^DOCKER_EXTRA=()/p;/^docker_run() {/,/^}/p' "$here/build.sh")"

one() { # <label> <android folder> <app test>...
	local label=$1 status=0
	HERE=$2
	shift 2
	rm -f "$HERE/app/build/bookmark-kinds/kinds.txt"
	run gradle --console=plain --continue :app:testDebugUnitTest --rerun $(printf -- '--tests dev.zigmini.app.%s ' "$@") >"$out/$label-log.txt" 2>&1 || status=$?
	cp "$HERE/app/build/bookmark-kinds/kinds.txt" "$out/$label-kinds.txt" 2>/dev/null || echo "$label: no table was written" >&2
	echo "KINDS_APP $label: gradle exit $status"
	last=$status
}

if [ "$1" = before ]; then
	cp "$here/app/src/test/kotlin/dev/zigmini/app/BookmarkKindsScreenTest.kt" "$base/app/src/test/kotlin/dev/zigmini/app/"
	one before "$(cd "$base" && pwd)" BookmarkKindsScreenTest
	[ "$last" != 0 ] || { echo "the old code passed" >&2; exit 1; }
fi
one after "$here" BookmarkKindsScreenTest BookmarkScreenTest BookmarkModelTest BookmarkGuardTest BookmarkCaptureTest
exit "$last"
