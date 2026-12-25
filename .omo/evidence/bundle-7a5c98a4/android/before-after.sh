#!/usr/bin/env bash
# Bug 717 in the app: runs LostTextTest.kt in the tree before the fix and in this tree.
# usage: bash before-after.sh <before commit> <new scratch folder> <output folder>
# Each run takes one android heavy slot. This tree's copy of the test is removed again.
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(git -C "$here" rev-parse --show-toplevel)"
mkdir "$2" && mkdir -p "$3" || exit 1
git -C "$root" archive "$1" android host package.json | tar -x -C "$2"
test=app/src/test/kotlin/dev/zigmini/app/LostTextTest.kt
trap 'rm -f "$root/android/$test"' EXIT
for tree in "$2" "$root"; do
	name=after; [ "$tree" = "$2" ] && name=before
	cp "$here/LostTextTest.kt" "$tree/android/$test"
	# Docker Desktop at rest says that an image is missing (bug 740); listing the images wakes it, inside the slot because the wait can be long.
	(cd "$root" && env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android --limit 30 --clean-env -- \
		sh -c 'docker image ls -q zigmini-android-toolchain && exec "$0" app-test dev.zigmini.app.LostTextTest' "$tree/android/build.sh") >"$3/lost-text-$name.log" 2>&1
	echo "$name exit $?"
done
