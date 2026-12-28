#!/bin/sh
# probe.sh <omo binary> <out folder> <label> <model id for the gateway probe>...
# Run it from the repository root in a heavy slot: bun run heavy test --clean-env -- sh <this file> ...
here=$(dirname "$0"); engine=$1; out=$2; label=$3; shift 3
failed=0
bun "$here/probe-engine.ts" "$engine" "$out/$label-engine.json" || failed=1
for model in "$@"; do bun "$here/probe-gateway.ts" "$engine" "$model" "$out/$label-gateway-$model.json" || failed=1; done
exit $failed
