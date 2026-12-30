#!/bin/bash
# args: <worktree> <out dir> <plan json>. Runs one isolated engine with a fake model; every value below differs from production.
set -e
here="$(cd "$(dirname "$0")" && pwd)"
cd "$1"
[ -d node_modules ] || bun install --frozen-lockfile >"$2/install.log" 2>&1
export ZIGMINI_HOME="$2/home" ZGW_HOME="$2/home" ZGW_PORT=1 ZIGMINI_LAUNCHD_PREFIX=com.zigmini.memrepro BUN_INSTALL="$2/bun"
echo "ISOLATION home=$ZIGMINI_HOME port=$ZGW_PORT launchd=$ZIGMINI_LAUNCHD_PREFIX bun=$BUN_INSTALL"
case "$ZIGMINI_HOME" in "$HOME/.zigmini"*) echo "SAME_HOME"; exit 9;; esac
[ "$ZGW_PORT" != 8700 ] && [ "$ZIGMINI_LAUNCHD_PREFIX" != com.zigmini ] && [ "$BUN_INSTALL" != "$HOME/.bun" ] || { echo "SAME_AS_PRODUCTION"; exit 9; }
exec bun "$here/drive.ts" "$1" "$2" "$3"
