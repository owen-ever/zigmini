#!/bin/bash
# Work 47ca2c5d: every Android check of this branch in one run, because Android builds run one at a time and hold the other works up.
#   android-checks.sh <file>    <file> names one copy per line whose new tests have to FAIL: "<folder of build.sh> <test filter>".
# A copy is the tree of a lane with its new tests and without its change. Then the whole Android test of this tree has to pass.
set -u
root="$(cd "$(dirname "$0")/../../.." && pwd)"
failed=0
while read -r copy filter; do
	[ -n "$copy" ] || continue
	if "$copy/build.sh" app-test "$filter" > "$copy/red.log" 2>&1; then echo "RED_MISSING $filter: the new tests pass without the change"; failed=1
	elif grep -qE 'tests completed, [0-9]+ failed|FAILED' "$copy/red.log"; then echo "RED_OK $filter: $(grep -E 'tests completed' "$copy/red.log" | tail -1)"
	else echo "RED_UNCLEAR $filter: the build ended before a test ran"; tail -15 "$copy/red.log"; failed=1; fi
done < "$1"
if "$root/android/build.sh" test; then echo "ANDROID_TEST_OK"; else echo "ANDROID_TEST_FAILED"; failed=1; fi
exit $failed
