#!/bin/sh
set -u
if [ "$#" -ne 2 ]; then echo "usage: run-bundle-checks.sh <scratch> <gateway-worktree>"; exit 2; fi
S="$1"; GW="$2"
L="$S/logs/bundle-driver.log"
mkdir -p "$S/logs"
mac_state() {
	free=$(df -k "$HOME" | awk 'NR==2 {printf "%.1f", $4/1048576}')
	fse=$(ps -axo rss,comm | awk '/fseventsd/ {s+=$1} END {printf "%.0f", s/1024}')
}
run_one() {
	name="$1"; script="$2"; dir="$3"; extra="${4:-}"
	mac_state
	echo "PRECHECK name=$name disk_free_GiB=$free fseventsd_MB=$fse at=$(date '+%H:%M:%S')" >> "$L"
	if awk "BEGIN {exit !($free < 28 || $fse > 500)}"; then
		echo "BUILD_RESULT name=$name exit=skipped reason=disk_or_fseventsd disk_free_GiB=$free fseventsd_MB=$fse" >> "$L"
		return 1
	fi
	q=$(date +%s)
	echo "BUILD_QUEUED name=$name at=$(date '+%H:%M:%S')" >> "$L"
	if [ -n "$extra" ]; then
		(cd "$GW" && env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy build --clean-env --limit 15 -- /bin/sh "$S/scripts/$script" "$S" "$dir" "$name" "$extra") > "$S/logs/bundle-$name.log" 2>&1
	else
		(cd "$GW" && env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy build --clean-env --limit 15 -- /bin/sh "$S/scripts/$script" "$S" "$dir" "$name") > "$S/logs/bundle-$name.log" 2>&1
	fi
	code=$?
	e=$(date +%s)
	mac_state
	echo "BUILD_RESULT name=$name exit=$code wall_seconds=$((e - q)) ended=$(date '+%H:%M:%S') disk_free_GiB=$free fseventsd_MB=$fse" >> "$L"
	return 0
}
run_one senpi-188 build-senpi.sh "$S/build/senpi-188" "$S/dl/npm-senpi-188/code-yeongyu-senpi-2026.12.23-4.tgz" &&
	run_one omo-188 build-omo.sh "$S/build/omo-188c" &&
	run_one omo-164 build-omo.sh "$S/build/omo-164c"
echo "ALL_BUILDS_DONE at=$(date '+%H:%M:%S')" >> "$L"
