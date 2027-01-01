#!/usr/bin/env bash
# Bug 1105 (work 585951c5): the web checks that need one test slot.
#   usage, from the repository: bun run heavy test --clean-env --limit 30 -- bash .omo/evidence/bookmark-both-585951c5/web/run-web.sh <folder for the pictures>
# The guards and the contract test, then kinds-web.ts on the code as it is. It goes on after a failure and ends with the number of steps that
# failed. The code as it was: kinds-web.ts <engine> <part> before <folder>.
set -uo pipefail
here=.omo/evidence/bookmark-both-585951c5/web
wrong=0
step() { # <name> <command>...
	local name=$1 code=0
	shift
	"$@" || code=$?
	echo "STEP $name ($code)"
	[ "$code" = 0 ] || wrong=$((wrong + 1))
}
step "guards and contract" bun test --timeout 60000 ./test/unit/bookmark.test.ts ./test/unit/chat-overflow-web.test.ts ./test/contract/bookmark.contract.test.ts
for part in wide narrow; do step "after $part" bun $here/kinds-web.ts aside $part after "$1"; done
for part in phone tablet; do step "after $part" bun $here/kinds-web.ts chrome $part after "$1"; done
echo "RUN_WEB wrong=$wrong"
exit "$wrong"
