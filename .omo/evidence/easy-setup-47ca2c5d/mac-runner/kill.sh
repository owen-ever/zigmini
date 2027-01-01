#!/bin/bash
# Setup killed in the middle of the engine download on a Mac, and started again. Isolated: home, port, launchd prefix and Bun folder of its own.
# $3: 'whole' runs the same installation without the kill, to compare. No browser opens (--no-open), and the last step, which would register services with launchd, is never asked for.
set -u; root="$1"; repo="$2"; real="$HOME"; failed=0; bun="$(command -v bun)"
export HOME="$root/home" TMPDIR="$root/tmp/" ZIGMINI_HOME="$root/home/.zigmini" ZGW_HOME="$root/home/.zigmini" ZGW_PORT=18710 ZIGMINI_LAUNCHD_PREFIX=com.zigmini.qa-easykill BUN_INSTALL="$root/home/.bun"
mkdir -p "$HOME" "$TMPDIR"; cd "$root" || exit 1
say() { echo "$(date +%H:%M:%S) $*"; }; check() { if [ "$2" = 0 ]; then say "PASS $1"; else say "FAIL $1"; failed=1; fi; }
say "isolation ZIGMINI_HOME=<temp>/home/.zigmini ZGW_PORT=$ZGW_PORT ZIGMINI_LAUNCHD_PREFIX=$ZIGMINI_LAUNCHD_PREFIX BUN_INSTALL=<temp>/home/.bun"
case "$ZIGMINI_HOME|$BUN_INSTALL" in *"$real/.zigmini"*|*"$real/.bun"*) say "STOP not isolated"; exit 1;; esac
[ "$ZGW_PORT" != 8700 ] && [ "$ZIGMINI_LAUNCHD_PREFIX" != com.zigmini ] || { say "STOP not isolated"; exit 1; }
tree() { local p; for p in $(pgrep -P "$1"); do tree "$p"; done; echo "$1"; }
lock() { cat "$TMPDIR"zigmini-setup-*.pid 2>/dev/null; }
clean() { local p; read -r p _ <<< "$(lock)"; [ -n "${p:-}" ] && kill -0 "$p" 2>/dev/null && kill -9 $(tree "$p") 2>/dev/null; }; trap clean EXIT
open_page() { "$bun" "$repo/src/cli/main.ts" setup --detach --no-open < /dev/null > "$root/out-$1.txt" 2>&1; say "setup --detach ended with $?"
	read -r pid port key <<< "$(lock)"; base="http://127.0.0.1:$port"; jar="$root/jar-$1"
	url=$(curl -s -X POST -H "x-zigmini-setup-key: $key" "$base/reopen" | sed -n 's/.*"url":"\([^"]*\)".*/\1/p'); curl -s -L -c "$jar" -H 'Sec-Fetch-Site: none' -o /dev/null "$url"; }
state() { curl -s -m 20 -b "$jar" -H 'x-zigmini-setup: 1' -H 'Sec-Fetch-Site: same-origin' "$base/api/setup/state"; }
post() { curl -s -m 20 -b "$jar" -H 'x-zigmini-setup: 1' -H 'Sec-Fetch-Site: same-origin' -H 'content-type: application/json' -d "$2" "$base/api/setup/$1"; }
step() { sed -n 's/^{"step":"\([a-z]*\)".*/\1/p'; }; phase() { sed -n 's/.*"phase":"\{0,1\}\([a-z]*\).*/\1/p'; }
watch_install() { began=$(date +%s); last=; since=$began; shown=0; post install '{}' > /dev/null
	while [ "$(($(date +%s) - began))" -lt 280 ]; do now="$(state)"; s="$(echo "$now" | step)"; p="$(echo "$now" | phase)"; t=$(date +%s)
		[ "$s $p" != "$last" ] && { say "  $s $p at $((t - began)) s"; last="$s $p"; since=$t; shown=0; }
		echo "$now" | grep -q '"error":"' && { say "  error: $(echo "$now" | sed -n 's/.*"error":"\([^"]*\)".*/\1/p')"; break; }
		[ "$s" != install ] && break
		if [ "$((t - since))" -gt 75 ] && [ $shown = 0 ]; then shown=1; say "  75 s in the same phase; what runs below setup:"; for q in $(tree "$pid"); do ps -o pid=,etime=,pcpu=,state=,command= -p "$q" | cut -c1-230; done; fi
		sleep 1; done; check "the installation ends ($s $p after $(($(date +%s) - began)) s)" "$([ "$s" = start ] && echo 0 || echo 1)"; }
open_page 1; check "the page begins with the language ($(state | step))" "$([ "$(state | step)" = language ] && echo 0 || echo 1)"
post language '{"lang":"ko"}' > /dev/null; post consent '{"answer":"동의"}' > /dev/null; post license '{"accept":true}' > /dev/null
if [ "${3:-kill}" = whole ]; then watch_install; clean; say "failed checks: $failed"; exit $failed; fi
post install '{}' > /dev/null
for i in $(seq 60); do [ "$(state | phase)" = download ] && break; sleep 1; done; sleep 3; at="$(state | step) $(state | phase)"; old=$pid
check "the engine is being downloaded ($at)" "$([ "$at" = 'install download' ] && echo 0 || echo 1)"
kill -9 $(tree "$old"); sleep 1; kill -0 "$old" 2>/dev/null; check "setup and what it started are gone" "$([ $? -ne 0 ] && echo 0 || echo 1)"
curl -s -m 5 -o /dev/null "$base/"; check "its page answers no more" "$([ $? -ne 0 ] && echo 0 || echo 1)"
open_page 2; now="$(state)"; check "started again, it goes on at the installation ($(echo "$now" | step), language $(echo "$now" | sed -n 's/.*"lang":"\([a-z]*\)".*/\1/p')), another process" "$([ "$(echo "$now" | step)" = install ] && [ "$pid" != "$old" ] && echo 0 || echo 1)"
echo "$now" | grep -q '"consent":null' && echo "$now" | grep -q '"license":null'; check "it asks neither the consent nor the license again" $?
watch_install
launchctl list | grep -c "$ZIGMINI_LAUNCHD_PREFIX" | sed 's/^/services registered: /'
clean; sleep 1; read -r p _ <<< "$(lock)"; kill -0 "${p:-999999}" 2>/dev/null; check "nothing of it runs any more" "$([ $? -ne 0 ] && echo 0 || echo 1)"; say "failed checks: $failed"; exit $failed
