#!/bin/bash
# The new guard against the old line: a throwaway copy of the tree with src/cli/main.ts of the commit before the fix.
set -u
W="$(cd "$(dirname "$0")/../../../.." && pwd)"
root="$(mktemp -d "${TMPDIR:-/tmp}/zgw-1078-old-XXXXXX")"
trap 'rm -rf "$root"' EXIT
cp -R "$W/src" "$W/test" "$W/package.json" "$W/tsconfig.json" "$root/"
[ -d "$W/node_modules" ] && ln -s "$W/node_modules" "$root/node_modules"
git -C "$W" show a45ede06f:src/cli/main.ts > "$root/src/cli/main.ts"
cd "$root" && bun test test/unit/own-git.test.ts 2>&1 | sed "s|$root|<tmp>|g; s|$HOME|~|g"
echo "old-line exit=${PIPESTATUS[0]}"
