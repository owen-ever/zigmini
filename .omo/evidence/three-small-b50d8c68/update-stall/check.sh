#!/usr/bin/env bash
# Bug 1038 and the web side of improvement 1062: the new guards on the code before the change (they have to fail there), the types of the whole branch, and the
# tests around the update, the engine download, the installation list, the usage and the folded strip.
#   from the repository: bun run heavy test --clean-env --limit 20 -- bash .omo/evidence/three-small-b50d8c68/update-stall/check.sh
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../../../.."
status=0
old=$(mktemp -d)
trap 'rm -rf "$old"' EXIT
git archive f7cfe929d src test web host assets scripts docs package.json tsconfig.json bunfig.toml | tar -x -C "$old"
ln -s "$PWD/node_modules" "$old/node_modules"
before() { # <pattern> <test file>...
	local pattern=$1
	shift
	(cd "$old" && bun test "$@" -t "$pattern" 2>&1 | grep -E '^\((pass|fail)\)|^ *[0-9]+ (pass|fail)|^error:' | cut -c1-240)
}
update=(update-helper update-text updater-rerun update-package-swap windows-update service-watch port-follow cli-ports cli-doctor engine-revision engine-artifact-install engine-install
	engine-boundary windows-process manual windows-hide local-request-callers)
web=(usage-web insight-web motion-web default-font-web settings-i18n-web usage-api)
cp test/unit/update-helper.guards.ts test/unit/update-helper.test.ts "$old/test/unit/"
echo "== bug 1038 on the code before the fix"
before 'bug-1038|asks for the new notice' ./test/unit/update-helper.test.ts
cp test/unit/usage-web.guards.ts test/unit/insight-web.guards.ts "$old/test/unit/"
echo "== the guards of the usage and the strip on the page before the change"
before '' ./test/unit/usage-web.test.ts ./test/unit/insight-web.test.ts | grep -v '^(pass)'
echo "== types"
bun run typecheck || status=$?
echo "TYPECHECK_EXIT=$status"
files=()
for name in "${update[@]}" "${web[@]}"; do files+=("./test/unit/$name.test.ts"); done
bun test "${files[@]}" || status=$?
echo "CHECK_EXIT=$status"
exit "$status"
