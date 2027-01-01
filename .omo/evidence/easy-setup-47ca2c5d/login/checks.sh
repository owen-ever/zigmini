#!/bin/sh
# Work 47ca2c5d, lane "login": every check of this work in one command, for one heavy test slot, from the worktree:
#   bun run heavy test --clean-env --limit 60 -- sh .omo/evidence/easy-setup-47ca2c5d/login/checks.sh
# Steps: the frontend skill's draft guard on the changed styles and texts; the guards before and after the change (red.ts); the
# unit files that read a changed file, or whose guards or page fixture do; the contract file this work changed; the captures of
# the page after and before the change with their checks (shots.ts). A step runs whatever the one before it did. The last line
# names each step's exit code, and the command fails when a step did.
# Not here: the type check (the lead runs it on the merged tree) and test/e2e/web-onboarding.ts (it needs the Aside browser).
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../../../.." && pwd)
SKILL=${1:-$HOME/.zigmini/omo/0.0.7-beta/node_modules/omo-ai/plugin/skills/frontend}
cd "$ROOT" || exit 2

# Bug 228: a short temp folder of this run, as scripts/test-split.ts gives a suite, with the user's own group. It goes when the run ends.
RUN=$(mktemp -d /tmp/zgw-login47-run-XXXXXX) || exit 2
chgrp "$(id -g)" "$RUN"
trap 'rm -rf "$RUN"' EXIT
trap 'exit 143' TERM INT HUP
export TMPDIR="$RUN/"

RESULTS=""
FAILED=0
step() {
	name=$1
	shift
	echo "CHECKS_STEP $name start $(date +%H:%M:%S)"
	"$@"
	code=$?
	echo "CHECKS_STEP $name exit=$code $(date +%H:%M:%S)"
	RESULTS="$RESULTS $name=$code"
	[ "$code" -eq 0 ] || FAILED=1
}

# The accounts part of web/style.css, from the line that opens it to the line that closes it.
awk '/^\.accounts-body, \.schedules-body \{/ { on = 1 } on { print } /^\.accounts-body > \.update-note\.warn/ { on = 0 }' web/style.css > "$RUN/accounts-part.css"
grep -q "account-turning" "$RUN/accounts-part.css" || { echo "CHECKS the accounts part of web/style.css was not found"; FAILED=1; }
step draft-guard bun "$SKILL/scripts/perfection/check-draft-guard.ts" "$RUN/accounts-part.css" web/accounts.js web/i18n/accounts.js web/onboarding.js
# For information only: the whole stylesheet, by its last line. What it names outside the accounts part was there before this work.
echo "CHECKS_INFO the whole web/style.css: $(bun "$SKILL/scripts/perfection/check-draft-guard.ts" web/style.css | tail -1)"

step red-before bun "$HERE/red.ts"

UNIT=""
for name in accounts-api accounts-attention accounts-service accounts-sign-in-language accounts-web agent-collaboration-hold-web agent-collaboration-web agent-lock-web \
	agent-tool-names agent-tool-web agent-web app-download-web attach-preview-web blockcopy-web bookmark bootstrap-page-web \
	chat-overflow-web chat-steps-web conn-lost-web day-lines-web default-font-web enroll-page-web enroll-web fonts-web \
	formal-verification gc-web head-avatar-web heavy-slots-web insight-web logo-web look-web manual-layout \
	motion-web onboarding-server onboarding-web page-origin pages-web question-card-markdown-web rows-web scheduled-runs-web \
	sendmode-web server-text settings-i18n-web setup-page-route tooltip-web tour-web typed-web ui-language \
	update-web usage-web voice-web web-i18n-c work-figures-web work-id-copy-web work-state-line-web work-status-web \
	workchat-web workpage-pane-web workpage-web worktodo-web zig-picture-web; do
	UNIT="$UNIT ./test/unit/$name.test.ts"
done
# $UNIT is left unquoted on purpose: each file is an argument of its own.
step unit bun test $UNIT --timeout 20000

step contract bun test ./test/contract/accounts-api.contract.test.ts --timeout 20000

step captures bun "$HERE/shots.ts" both "$SKILL"

echo "CHECKS_RESULT$RESULTS"
exit "$FAILED"
