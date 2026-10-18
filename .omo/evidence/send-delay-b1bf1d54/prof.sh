#!/bin/bash
set -u
NEW=$1; ROOT=/tmp/zgw-measure-b1bf
SRC=$HOME/.zigmini/data/backups/preupdate-beta17-2026-10-18T11-06-56-524Z/gateway.sqlite
until mkdir /tmp/zgw-heavy.lock 2>/dev/null; do [ -f /tmp/zgw-heavy.lock/pid ] && ! kill -0 "$(cat /tmp/zgw-heavy.lock/pid)" 2>/dev/null && rm -rf /tmp/zgw-heavy.lock; sleep 15; done; echo $$ > /tmp/zgw-heavy.lock/pid
cleanup() { rm -rf "$ROOT/snap" "$ROOT"/h-*; rm -rf /tmp/zgw-heavy.lock; }
trap cleanup EXIT
mkdir -p "$ROOT/snap" "$ROOT/prof"; cp "$SRC" "$ROOT/snap/gateway.sqlite"
env -i HOME=$HOME PATH=$PATH BUN_INSTALL=$HOME/.bun MEASURE_PROF=$ROOT/prof bun "$ROOT/scripts/gateway.ts" after "$NEW" "$ROOT/snap/gateway.sqlite" "$ROOT"
pgrep -fl "zgwb1bf|$ROOT/h-" || echo "no leftover processes"
