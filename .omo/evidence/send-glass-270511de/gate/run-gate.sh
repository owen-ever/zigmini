#!/usr/bin/env bash
# Work 270511de: runs one gate command with the launchctl stand-in first in PATH and watches the production gateway and bridge meanwhile.
#   run-gate.sh <log file outside the tree> <command...>
# Example: env -u ZIGMINI_HOME -u ZGW_HOME run-gate.sh /tmp/x/test-all.log bun run heavy test --clean-env --limit 150 -- bun run test:all
# An update of this Mac's gateway while the command runs is no accident: it first starts a bridge of another version, and only then
# replaces the gateway. Once such a bridge is seen the command goes on, and it stops only when the gateway or that bridge stays away
# for a minute. After an update the bridge of the version before stays until its sessions have moved; its end is no accident either, as
# long as the gateway and the newest bridge stay. Every other change (gone, or started again in the same version) stops the command at once.
# GATE_PRODUCTION_FAKE=<file> reads the state from a file, to try this script.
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
	if [ -n "${GATE_PRODUCTION_FAKE:-}" ]; then cat "$GATE_PRODUCTION_FAKE"; return; fi
	local gateway
	gateway="$(lsof -nP -iTCP:8700 -sTCP:LISTEN -t 2>/dev/null | head -1)"
	[ -n "$gateway" ] && echo "gateway $gateway $(ps -o lstart= -p "$gateway" | xargs)"
	# ps and not pgrep: pgrep leaves out its own ancestors, and a work session runs below the bridge.
	ps -axo pid=,lstart=,command= | awk '/\/\.zigmini\/generations\/[^ ]*\/host\/omo-bridge\/bridge\.ts/ && !/awk/ { match($0, /generations\/[^\/ ]*/); print "bridge", $1, $2, $3, $4, $5, $6, substr($0, RSTART + 12, RLENGTH - 12) }' | sort
}
# The versions of the running bridges, one a line.
# The bridge that started last.
newest() {
	echo "$1" | while read -r kind pid day month date time year version; do
		[ "$kind" = bridge ] && echo "$(LC_ALL=C date -j -f '%a %b %d %T %Y' "$day $month $date $time $year" +%s) $kind $pid $day $month $date $time $year $version"
	done | sort -n | tail -1 | cut -d' ' -f2-
}
# Whether the only change from $1 to $2 is that bridges older than the newest one have ended.
drained() {
	[ -z "$(comm -13 <(echo "$1" | sort) <(echo "$2" | sort))" ] || return 1
	echo "$2" | grep -q '^gateway ' && echo "$2" | grep -qxF -- "$(newest "$1")"
}
versions() { echo "$1" | awk '$1 == "bridge" { print $NF }' | sort -u; }

before="$(production)"
echo "GATE_PRODUCTION_BEFORE"
echo "$before"
case "$before" in gateway*bridge*) ;; *) echo "GATE_PRODUCTION_NOT_FOUND"; exit 92 ;; esac
"$@" >"$log" 2>&1 &
job=$!
every="${GATE_EVERY:-5}" patience="${GATE_PATIENCE:-60}"
updated="" away=0
stop_now() {
	kill -TERM -- "-$job" 2>/dev/null
	wait "$job"
	echo "GATE_PRODUCTION_CHANGED $1"
	production
	echo "launchctl calls:"
	cat "$box/calls.log"
	exit 90
}
while kill -0 "$job" 2>/dev/null; do
	now="$(production)"
	if [ -z "$updated" ] && [ "$now" != "$before" ]; then
		sleep 1
		now="$(production)"
		if drained "$before" "$now"; then
			echo "GATE_OLD_BRIDGE_ENDED $(date +%H:%M:%S)"
			before="$now"
		elif [ "$now" != "$before" ]; then
			updated="$(comm -13 <(versions "$before") <(versions "$now") | tail -1)"
			[ -n "$updated" ] || stop_now "without an update"
			echo "GATE_PRODUCTION_UPDATE $updated $(date +%H:%M:%S)"
		fi
	fi
	if [ -n "$updated" ]; then
		case "$now" in *"gateway "*) versions "$now" | grep -qxF -- "$updated" && away=0 || away=$((away + every)) ;; *) away=$((away + every)) ;; esac
		[ "$away" -lt "$patience" ] || stop_now "after the update to $updated"
	fi
	sleep "$every"
done
wait "$job"
status=$?
echo "GATE_PRODUCTION_AFTER"
production
echo "GATE_LAUNCHCTL_CALLS $(wc -l <"$box/calls.log" | tr -d ' ')"
sort "$box/calls.log" | cut -d' ' -f2- | sort | uniq -c | head -20
echo "GATE_DONE exit=$status"
exit "$status"
