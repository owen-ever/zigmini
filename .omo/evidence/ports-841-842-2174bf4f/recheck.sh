#!/bin/zsh
# Work 2174bf4f: check.sh gave the contract tests the long TMPDIR of macOS, where the command keeper's socket path does not fit. Here they
# get a short one, as scripts/test-split.ts gives it. The unit tests are the ones that reach the lines changed while check.sh ran.
cd ${0:A:h:h:h:h}
export TMPDIR=$(mktemp -d /tmp/zgw-test-XXXXXX)/
trap 'rm -rf "$TMPDIR"' EXIT
bun test test/unit/{port-follow,cli-launchd,bridge-plist-sync,access-restart,service-watch,windows-services,update-handoff,update-handoff-health,runtime-generations,supervisor}.test.ts; unit=$?
bun test ./test/contract/update-background.contract.test.ts ./test/contract/startup-generations.contract.test.ts; contract=$?
echo "RECHECK unit=$unit contract=$contract left=$(ls -A "$TMPDIR" | wc -l | tr -d ' ')"
exit $((unit + contract))
