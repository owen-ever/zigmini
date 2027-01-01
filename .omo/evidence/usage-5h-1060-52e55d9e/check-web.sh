#!/usr/bin/env bash
# Improvement 1060, the web side: the guards on the page before the change (they have to fail there) and after it, the types, the tests around the panel, and the
# pictures of both pages.
#   from the repository: bun run heavy test --clean-env --limit 20 -- bash .omo/evidence/usage-5h-1060-52e55d9e/check-web.sh <folder for the pictures> [pictures]
# With "pictures" only the last part runs, with the tests that read the stylesheet and the manual.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
pictures=$1
cd "$here/../../.."
[ -d node_modules ] || bun install --frozen-lockfile
old=$(mktemp -d)
trap 'rm -rf "$old"' EXIT
git archive "$(git merge-base HEAD origin/dev)" web | tar -x -C "$old"
cp -R test "$old/test"
status=0
tests=(./test/unit/usage-web.test.ts ./test/unit/insight-web.test.ts ./test/unit/motion-web.test.ts ./test/unit/default-font-web.test.ts ./test/unit/worktodo-web.test.ts ./test/unit/manual.test.ts)
if [ "${2:-}" != pictures ]; then
	echo "== the page before the change"
	bun "$here/guards-on-page.ts" "$old"
	echo "== the page after it"
	bun "$here/guards-on-page.ts" "$PWD"
	bun run typecheck || status=$?
	echo "TYPECHECK_EXIT=$status"
	tests+=(./test/unit/settings-i18n-web.test.ts ./test/unit/usage-api.test.ts ./test/unit/usage-command.test.ts ./test/unit/usage-chatgpt-sign-in.test.ts
		./test/unit/workpage-web.test.ts ./test/unit/workpage-pane-web.test.ts)
fi
bun test "${tests[@]}" || status=$?
echo "CHECK_WEB_EXIT=$status"
bun "$here/usage-session-web.ts" "$pictures" "$old" || status=$?
exit "$status"
