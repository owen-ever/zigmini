#!/bin/sh
set -eu
if [ "$#" -ne 3 ]; then echo "usage: build-omo.sh <scratch> <clone> <out-name>"; exit 2; fi
S="$1"; DIR="$2"; NAME="$3"
export HOME="$S/home"
export PATH="$S/tools/bin:$PATH"
OUT="$S/build/out/$NAME"
mkdir -p "$OUT" "$HOME"
cd "$DIR"
echo "START at=$(date '+%H:%M:%S') node=$(node --version) npm=$(npm --version) bun=$(bun --version)"
t0=$(date +%s)
bun install --frozen-lockfile --ignore-scripts
t1=$(date +%s); echo "STEP install_seconds=$((t1 - t0))"
bun run build:omo-native
t2=$(date +%s); echo "STEP build_seconds=$((t2 - t1))"
(cd packages/omo-native && npm pack --ignore-scripts --pack-destination "$OUT")
t3=$(date +%s); echo "STEP pack_seconds=$((t3 - t2))"
echo "SUBMODULES"
git submodule status | cut -c1-120
echo "DRIFT_AFTER_PACK files=$(git status --short | wc -l | tr -d ' ')"
git status --short | head -12
ls -l "$OUT" | awk 'NR>1 {print "OUT", $5, $9}'
echo "STAMP omoBuild_in_package_json=$(grep -c '"omoBuild"' packages/omo-native/package.json || true)"
echo "OMO_BUILD_DONE total_seconds=$((t3 - t0)) at=$(date '+%H:%M:%S')"
