#!/usr/bin/env bash
# Bug 1065: the new guards on the code before the change. The ones about the bug have to fail there.
#   from the repository: bun run heavy test --clean-env --limit 10 -- bash .omo/evidence/three-more-fda6c2bd/web/before.sh
set -uo pipefail
cd "$(dirname "$0")/../../../.."
old=$(mktemp -d)
trap 'rm -rf "$old"' EXIT
git archive beb9e9923 src test web host assets scripts docs package.json tsconfig.json bunfig.toml | tar -x -C "$old"
ln -s "$PWD/node_modules" "$old/node_modules"
cp test/unit/usage-api.guards.ts test/unit/usage-web.guards.ts "$old/test/unit/"
cd "$old" && bun test ./test/unit/usage-api.test.ts ./test/unit/usage-web.test.ts 2>&1 | grep -E '^\((pass|fail)\)|^ *[0-9]+ (pass|fail)|^(error|AssertionError)|^TypeError' | cut -c1-260
