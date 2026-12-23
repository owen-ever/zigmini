#!/bin/sh
set -eu
if [ "$#" -lt 3 ]; then echo "usage: build-senpi.sh <scratch> <checkout> <out-name> [<npm-senpi.tgz for native prebuilds>]"; exit 2; fi
S="$1"; DIR="$2"; NAME="$3"; NPM_TGZ="${4:-}"
export HOME="$S/home"
export PATH="$S/tools/bin:$PATH"
OUT="$S/build/out/$NAME"
mkdir -p "$OUT" "$HOME"
cd "$DIR"
echo "START at=$(date '+%H:%M:%S') node=$(node --version) npm=$(npm --version) bun=$(bun --version)"
t0=$(date +%s)
bash scripts/assert-bun-toolchain.sh || echo "WARN assert-bun-toolchain exit=$?"
npm install --ignore-scripts --no-audit --no-fund
t1=$(date +%s); echo "STEP install_seconds=$((t1 - t0))"
if [ -n "$NPM_TGZ" ]; then
	NAT="$S/build/out/$NAME-npm-natives"
	mkdir "$NAT"
	tar -xzf "$NPM_TGZ" -C "$NAT" package/native
	mkdir -p packages/coding-agent/native
	cp -R "$NAT/package/native/." packages/coding-agent/native/
	echo "STAGED native_files=$(find packages/coding-agent/native -name '*.node' | wc -l | tr -d ' ')"
fi
npm run build
t2=$(date +%s); echo "STEP build_seconds=$((t2 - t1))"
echo "DRIFT_AFTER_BUILD files=$(git status --short | wc -l | tr -d ' ')"
git status --short | head -12
git checkout -- packages/ai/src/models.generated.ts package-lock.json || echo "WARN reset of generated files exit=$?"
node scripts/publish.mjs --pack-dir="$OUT"
t3=$(date +%s); echo "STEP pack_seconds=$((t3 - t2))"
echo "DRIFT_AFTER_PACK files=$(git status --short | wc -l | tr -d ' ')"
git status --short | head -12
ls -l "$OUT" | awk 'NR>1 {print "OUT", $5, $9}'
echo "SENPI_BUILD_DONE total_seconds=$((t3 - t0)) at=$(date '+%H:%M:%S')"
