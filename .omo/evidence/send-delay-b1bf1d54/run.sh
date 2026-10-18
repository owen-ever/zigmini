#!/bin/bash
# usage: run.sh <new code dir>  (old code = dev e071c84 in a temporary worktree; everything owned is removed on exit)
set -u
NEW=$1; ROOT=/tmp/zgw-measure-b1bf; OLD=$ROOT/old-e071c84
SRC=$HOME/.zigmini/data/backups/preupdate-beta17-2026-10-18T11-06-56-524Z/gateway.sqlite
until mkdir /tmp/zgw-heavy.lock 2>/dev/null; do [ -f /tmp/zgw-heavy.lock/pid ] && ! kill -0 "$(cat /tmp/zgw-heavy.lock/pid)" 2>/dev/null && rm -rf /tmp/zgw-heavy.lock; sleep 15; done; echo $$ > /tmp/zgw-heavy.lock/pid
cleanup() { git -C "$NEW" worktree remove --force "$OLD" 2>/dev/null; rm -rf "$ROOT/snap" "$ROOT"/h-*; rm -rf /tmp/zgw-heavy.lock; }
trap cleanup EXIT
echo "LOCKED $(date +%T)"
mkdir -p "$ROOT/snap"; cp "$SRC" "$ROOT/snap/gateway.sqlite"
echo "snapshot $SRC sha256 $(shasum -a 256 "$ROOT/snap/gateway.sqlite" | cut -c1-16)"
git -C "$NEW" worktree add --detach "$OLD" e071c84 >/dev/null 2>&1 && ln -s "$NEW/node_modules" "$OLD/node_modules"
E="env -i HOME=$HOME PATH=$PATH BUN_INSTALL=$HOME/.bun"
echo "== query (same snapshot copy)"
$E bun "$ROOT/scripts/query.ts" "$ROOT/snap/gateway.sqlite" "$NEW/src/store.ts" "$NEW/test/unit/pending-main-users.guards.ts"
for L in before after; do
  C=$NEW; [ $L = before ] && C=$OLD
  echo "== gateway $L ($(git -C "$C" rev-parse --short HEAD), working tree of $C)"
  $E bun "$ROOT/scripts/gateway.ts" $L "$C" "$ROOT/snap/gateway.sqlite" "$ROOT"
  echo "[$L] OMO status changes during run: $(grep -c native_lifecycle $ROOT/gw-$L.log)"
done
pgrep -fl "zgwb1bf|$ROOT/h-" || echo "no leftover processes"
