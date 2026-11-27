#!/bin/bash
set -u
WT="$1"; LABEL="$2"
OUT="$HOME/Documents/zigmini-output/tmp/bug471/raw"
mkdir -p "$OUT"
EMPTY_HOME="$(mktemp -d <temp HOME>)"
mkdir -p "$EMPTY_HOME/.zigmini/omo" "$EMPTY_HOME/.omo/agent"
printf "{}\n" > "$EMPTY_HOME/.omo/agent/settings.json"
CE="$(getconf DARWIN_USER_CACHE_DIR)zgw-contract-engine/5.1.79-820acd332a79d313/omo/5.1.79-zgw.6/node_modules/.bin/omo"
FILES="test/contract/agent-collaboration-baseline.contract.test.ts test/contract/agent-collaboration-tool-permission.contract.test.ts test/contract/agent-tool-aside-hold.contract.test.ts test/contract/agent-tool-engine.contract.test.ts test/contract/agent-tool-isolation.contract.test.ts test/contract/agent-tool-migration.contract.test.ts test/contract/agent-tool-races.contract.test.ts test/contract/agent-tool-resume.contract.test.ts"
cd "$WT" || exit 9
{
  echo "LABEL=$LABEL HEAD=$(git -C "$WT" rev-parse HEAD) DIRTY=$(git -C "$WT" status --short | wc -l | tr -d ' ') HOME_OMO_ENTRIES=$(ls -A "$EMPTY_HOME/.zigmini/omo" | wc -l | tr -d ' ') START=$(date '+%Y-%m-%d %H:%M:%S %Z')"
  git -C "$WT" diff --stat | tail -1
} > "$OUT/$LABEL.log"
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- perl -e 'alarm shift; exec @ARGV' 3000 \
  env -i HOME="$EMPTY_HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 \
  ZGW_OMO_BIN="$CE" bun test $FILES >> "$OUT/$LABEL.log" 2>&1
CODE=$?
echo "EXIT=$CODE END=$(date '+%Y-%m-%d %H:%M:%S %Z')" >> "$OUT/$LABEL.log"
rm -rf "$EMPTY_HOME"
echo "RUN_DONE $LABEL $CODE"
