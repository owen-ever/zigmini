#!/usr/bin/env bash
# Bug 1107 (work b2dc703a): where the lines of ChatCopyTest's chat stand before and after its swipe, on the code before bug 1067 was fixed
# (a worktree of 9c8e54a16 beside this one) and on this code, and what one tap, two, three and a long press do on each part of a message.
# The two tests that measure (ScrollFactsTest, ChatPressesTest) are kept here as text; they are no part of the suite.
#   usage, from the repository: bun run heavy android --clean-env --limit 30 -- bash .omo/evidence/chat-copy-test-1107-b2dc703a/run-facts.sh
set -euo pipefail
out=$(cd "$(dirname "$0")" && pwd)
here=$(cd "$out/../../../android" && pwd)
base=$(cd "$here/../../bookmark-tap-before1067-b2dc703a/android" && pwd) # the worktree of 9c8e54a16; it is gone, so make it again first
IMAGE=zigmini-android-toolchain
eval "$(sed -n '/^GRADLE_VOLUME=/,/^DOCKER_EXTRA=()/p;/^docker_run() {/,/^}/p' "$here/build.sh")"
one() { # <name> <android folder> <app test>...
	local name=$1 status=0
	HERE=$2
	shift 2
	rm -rf "$HERE/app/build/facts"
	run gradle --console=plain --continue :app:testDebugUnitTest --rerun $(printf -- '--tests dev.zigmini.app.%s ' "$@") >"$out/$name-log.txt" 2>&1 || status=$?
	for file in "$HERE"/app/build/facts/*.txt; do [ -f "$file" ] && cp "$file" "$out/$name-$(basename "$file")"; done
	echo "FACTS $name: gradle exit $status; $(grep 'tests completed\|FAILED$\|^e: ' "$out/$name-log.txt" | grep -v Task | tr '\n' ';')"
}
one before1067 "$base" ScrollFactsTest ChatCopyTest
one now "$here" ScrollFactsTest ChatCopyTest ChatPressesTest
