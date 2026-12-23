#!/usr/bin/env bash
# Work 270511de: 3.0.0-beta, the mockup and this tree, measured in turn so the load of the Mac hits all three alike.
#   three.sh <3.0.0-beta web folder> <mockup folder> <gpu|window>
here="$(cd "$(dirname "$0")" && pwd)"; web="$(git -C "$here" rev-parse --show-toplevel)/web"; base="$1"; mock="$2"; mode="$3"
mkdir -p "$here/three"; export ONLY_SHOWN=1
one() { case "$1" in
	before) bun "$here/measure.ts" "$base" "$mode-before-$2" "$here/three" "$mode" 1;;
	mockup) bun "$here/measure.ts" "$base" "$mode-mockup-$2" "$here/three" "$mode" 1 "$mock";;
	web) bun "$here/measure.ts" "$web" "$mode-web-$2" "$here/three" "$mode" 1;;
	esac | grep -E '^CPU|LEFT'; }
for n in before mockup web; do one $n a; done
for n in web mockup before; do one $n b; done
