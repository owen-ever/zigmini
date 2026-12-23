#!/usr/bin/env bash
# Work 270511de: runs one gate command with the launchctl stand-in first in PATH and watches the production gateway and bridge meanwhile.
#   run-gate.sh <log file outside the tree> <command...>
# Example: env -u ZIGMINI_HOME -u ZGW_HOME run-gate.sh /tmp/x/test-all.log bun run heavy test --clean-env --limit 150 -- bun run test:all
# Exit code: the command's own; 90 when production changed (the command is stopped at once); 91 when the stand-in is not first;
# 92 when the gateway or the bridge is not found before the start.
# The log stays outside the tree because test:all fails when a file of the tree changes while it runs.
set -uo pipefail
set -m
here="$(cd "$(dirname "$0")" && pwd)"
log="${1:?log file}"
shift
[ $# -gt 0 ] || { echo "no command" >&2; exit 2; }
box="$(mktemp -d -t zgw-gate)"
trap 'rm -rf "$box"' EXIT
cp "$here/launchctl" "$box/launchctl"
chmod +x "$box/launchctl"
: >"$box/calls.log"
export PATH="$box:$PATH"
[ "$(command -v launchctl)" = "$box/launchctl" ] || { echo "GATE_NO_STANDIN"; exit 91; }

production() {
	local gateway
	gateway="$(lsof -nP -iTCP:8700 -sTCP:LISTEN -t 2>/dev/null | head -1)"
	[ -n "$gateway" ] && echo "gateway $gateway $(ps -o lstart= -p "$gateway" | xargs)"
	# ps and not pgrep: pgrep leaves out its own ancestors, and a work session runs below the bridge.
	ps -axo pid=,lstart=,command= | awk '/\/\.zigmini\/generations\/[^ ]*\/host\/omo-bridge\/bridge\.ts/ && !/awk/ { print "bridge", $1, $2, $3, $4, $5, $6 }' | sort
}

before="$(production)"
echo "GATE_PRODUCTION_BEFORE"
echo "$before"
case "$before" in gateway*bridge*) ;; *) echo "GATE_PRODUCTION_NOT_FOUND"; exit 92 ;; esac
"$@" >"$log" 2>&1 &
job=$!
while kill -0 "$job" 2>/dev/null; do
	now="$(production)"
	if [ "$now" != "$before" ]; then
		sleep 1
		now="$(production)"
		if [ "$now" != "$before" ]; then
			kill -TERM -- "-$job" 2>/dev/null
			wait "$job"
			echo "GATE_PRODUCTION_CHANGED"
			echo "$now"
			echo "launchctl calls:"
			cat "$box/calls.log"
			exit 90
		fi
	fi
	sleep 5
done
wait "$job"
status=$?
echo "GATE_PRODUCTION_AFTER"
production
echo "GATE_LAUNCHCTL_CALLS $(wc -l <"$box/calls.log" | tr -d ' ')"
sort "$box/calls.log" | cut -d' ' -f2- | sort | uniq -c | head -20
echo "GATE_DONE exit=$status"
exit "$status"
