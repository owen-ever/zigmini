#!/usr/bin/env bash
# Work cabd5bf9, one heavy command: the new guards on the old web code (they must fail) and on this branch (they must pass), the pages of
# the commit where this branch left dev and of this branch, the check of starts, pictures and stops, then the CPU of both.
#   bun run heavy test --clean-env -- .omo/evidence/wave-starts-cabd5bf9/web/run-web.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; tree="$(git -C "$here" rev-parse --show-toplevel)"; tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
base="$(git -C "$tree" merge-base HEAD origin/dev)"
mkdir "$tmp/before"; git -C "$tree" archive "$base" web src test scripts host assets package.json tsconfig.json bunfig.toml | tar -x -C "$tmp/before"
cp "$tree/test/unit/sendmode-web.guards.ts" "$tmp/before/test/unit/"; ln -s "$tree/node_modules" "$tmp/before/node_modules"
if (cd "$tmp/before" && bun test test/unit/sendmode-web.test.ts) >"$here/guards-before.txt" 2>&1; then echo "RED_MISSING"; exit 1; fi
grep -E '^\((pass|fail)\)|^ *[0-9]+ (pass|fail)' "$here/guards-before.txt" | grep -v '^(pass)' || true
echo "RED_SEEN"
(cd "$tree" && bun test test/unit/sendmode-web.test.ts) 2>&1 | tail -5
echo "GREEN_SEEN"
bun "$here/pages.ts" "$tmp/pages" "before=$tmp/before" "after=$tree"
bun "$here/check.ts" "$tmp/pages" "$here/shots"
bun "$here/measure.ts" "$here/plan.json" "$here/cpu.json" "$tmp/pages"
echo WEB_DONE
