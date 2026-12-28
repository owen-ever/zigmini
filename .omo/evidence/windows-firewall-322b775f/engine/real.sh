#!/bin/bash
# Bug 850 with the real engine: the old installer in a copy of the tree, the fixed one from the tree itself.
W=$(cd "$(dirname "$0")/../../.." && pwd)
cd "$W" || exit 9
old=$(mktemp -d "${TMPDIR:-/tmp}/zgw-850-old.XXXXXX") || exit 9
trap 'rm -rf "$old"' EXIT
for item in src web host assets package.json tsconfig.json; do cp -cR "$item" "$old/"; done
ln -s "$W/node_modules" "$old/node_modules"
git show origin/dev:src/engine/artifact-install.ts > "$old/src/engine/artifact-install.ts"
bun "$W/.omo/ulw-execute/322b775f/real-engine.ts" "$old" "$W" "$(getconf DARWIN_USER_CACHE_DIR)zgw-engine-artifact/dbf0088abcd1258166749b8fd84ade50b0a3ece0e8359da8e8c0d08cde910074.tar.gz"
code=$?; echo "REAL exit=$code"; exit $code
