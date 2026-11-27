#!/bin/bash
# probe.sh <label> <engine candidate folder>: start one engine sub-host through the engine's own `host ensure` (default
# launch spec), the same daemon spawn path (host-ensure-start.js, daemonEnvironment) a task or agent uses, in an isolated
# HOME and TMPDIR with a given NODE_COMPILE_CACHE. Stop it, then count the compile cache entries in both folders and read
# how many running daemon processes got NODE_COMPILE_CACHE in their start environment (read before the stop).
# Prints one RESULT line; removes nothing it did not make.
set -u
label=$1; engine=$2
root=$(mktemp -d /tmp/zgw-b452-XXXXXX)
mkdir -p "$root/home" "$root/tmp" "$root/cache"
cli="$engine/node_modules/@code-yeongyu/senpi/dist/cli.js"
host() {
	env -i HOME="$root/home" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" LANG=en_US.UTF-8 \
		TMPDIR="$root/tmp/" NODE_COMPILE_CACHE="$root/cache" bun "$cli" host "$@" --socket "$root/h.sock"
}
host ensure > "$root/ensure.json" 2> "$root/ensure.err"; ensure=$?
daemonEnv=0
for pid in $(pgrep -f "$root"); do
	ps eww -o command= -p "$pid" | tr ' ' '\n' | grep -qx "NODE_COMPILE_CACHE=$root/cache" && daemonEnv=$((daemonEnv + 1))
done
host stop > "$root/stop.json" 2> "$root/stop.err"; stop=$?
for _ in $(seq 1 60); do [ -z "$(pgrep -f "$root")" ] && break; sleep 1; done
left=$(pgrep -f "$root" | wc -l | tr -d ' ')
count() { find "$1" -type f 2>/dev/null | wc -l | tr -d ' '; }
echo "RESULT $label ensure=$ensure stop=$stop leftProcesses=$left daemonProcessesWithCache=$daemonEnv givenCache=$(count "$root/cache") tmpdirDefaultCache=$(count "$root/tmp/node-compile-cache") root=$root"
