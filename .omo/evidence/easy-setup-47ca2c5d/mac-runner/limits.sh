#!/bin/bash
# Work 47ca2c5d, on a throwaway GitHub Mac only: the installation on a slow line, on a line that breaks, on a line that stands still, and on a
# disk without room. The slow line is also given to the published 4.2.1-beta (note 728). The consent and the license are those of a machine
# that is deleted afterwards. LIMITS names the parts to run (slow old cut stall disk), LIMITS_SECONDS how long the slow line takes. What a person reads is the text of web/onboarding-bootstrap/app.js for the `problem` of the page's state.
set -u
here="$(cd "$(dirname "$0")" && pwd)"
work="$RUNNER_TEMP/limits"; mkdir -p "$work"; failed=0
wanted() { case " ${LIMITS:-slow old cut stall disk} " in *" $1 "*) ;; *) return 1 ;; esac; }
say() { printf '%s %s\n' "$(date +%H:%M:%S)" "$1" | sed "s|$HOME|~|g; s|$work|<work>|g"; }
check() { if [ "$2" = 0 ]; then say "PASS $1"; else say "FAIL $1"; failed=$((failed + 1)); fi; }
curl -fsSL https://bun.sh/install | bash > /dev/null 2>&1
export PATH="$HOME/.bun/bin:/usr/bin:/bin:/usr/sbin:/sbin"
say "macOS $(sw_vers -productVersion), Bun $(bun --version)"
curl -fsSL -o "$work/source.zip" "https://github.com/$GITHUB_REPOSITORY/archive/$GITHUB_SHA.zip"; ditto -xk "$work/source.zip" "$work/source"
source_dir=$(echo "$work"/source/*)
(cd "$source_dir" && /usr/bin/env PATH="$PATH:/opt/homebrew/bin:/usr/local/bin" npm pack --ignore-scripts --loglevel=error --pack-destination "$work" > /dev/null)
for which in old new; do
	mkdir -p "$work/$which"; echo '{}' > "$work/$which/package.json"
	[ "$which" = old ] && package=zigmini@4.2.1-beta || package=$(echo "$work"/zigmini-*.tgz)
	(cd "$work/$which" && bun add --ignore-scripts "$package" > /dev/null 2>&1); say "$which: $("$work/$which/node_modules/.bin/zigmini" --version)"
done

port=9100
# proxy <name> <bytes per second>: sets $line to its address and $gate to its folder
proxy() { port=$((port + 1)); gate="$work/line-$1"; mkdir -p "$gate"; echo 0 > "$gate/bytes"; bun "$here/throttle.ts" "$port" "$2" "$gate" > "$gate/log" 2>&1 & line="http://127.0.0.1:$port"; sleep 1; }
# command <which> <name>: `zigmini setup --engine-only`, what an update runs, in a home of its own
command_run() {
	local began code; began=$(date +%s); mkdir -p "$work/tmp-$2"
	env HTTPS_PROXY="$line" TMPDIR="$work/tmp-$2/" ZIGMINI_HOME="$work/home-$2" ZGW_HOME="$work/home-$2" BUN_INSTALL_CACHE_DIR="$work/cache-$2" \
		"$work/$1/node_modules/.bin/zigmini" setup --engine-only --non-interactive --accept-license --lang en > "$work/$2.txt" 2>&1 < /dev/null; code=$?
	echo "$code" > "$work/$2.code"; echo $(($(date +%s) - began)) > "$work/$2.seconds"
}
told() { grep -vE '^\s*$' "$work/$1.txt" | tail -2 | cut -c1-330 | while IFS= read -r text; do say "  $1: $text"; done; }

say '== how much an installation loads'
proxy free 0; command_run new free; total=$(cat "$gate/bytes")
check "on a fast line: exit $(cat "$work/free.code"), $(cat "$work/free.seconds") s, $((total / 1000000)) MB" "$(cat "$work/free.code")"
[ "$total" -gt 1000000 ] || { say 'FAIL nothing came through the proxy'; exit 1; }

if wanted slow; then
say "== a slow line: the same bytes in about ${LIMITS_SECONDS:-300} s"
rate=$((total / ${LIMITS_SECONDS:-300}))
say "$((rate * 8 / 1000)) kbit/s"
old=
wanted old && { proxy slow-old "$rate"; command_run old slow-old & old=$!; }
proxy slow-new "$rate"; command_run new slow-new & new=$!
wait $old "$new"
if wanted old; then
say "4.2.1-beta: exit $(cat "$work/slow-old.code") after $(cat "$work/slow-old.seconds") s with $(($(cat "$work/line-slow-old/bytes") / 1000000)) MB"; told slow-old
check 'the published version fails on this line, and not because of the line itself' "$([ "$(cat "$work/slow-old.code")" != 0 ] && grep -q engine_command_timeout "$work/slow-old.txt" && echo 0 || echo 1)"
fi
say "this work: exit $(cat "$work/slow-new.code") after $(cat "$work/slow-new.seconds") s with $(($(cat "$work/line-slow-new/bytes") / 1000000)) MB"; told slow-new
check 'this work finishes on the same line, after more than two minutes' "$([ "$(cat "$work/slow-new.code")" = 0 ] && [ "$(cat "$work/slow-new.seconds")" -gt 120 ] && echo 0 || echo 1)"
fi

# The page of setup, driven as the page's script drives it.
page_start() { # <name> <home>
	export TMPDIR="$work/tmp-$1/"; mkdir -p "$TMPDIR"
	env ${line:+HTTPS_PROXY="$line"} ZIGMINI_HOME="$2" ZGW_HOME="$2" ZGW_PORT=18920 ZGW_LAN_PORT=18921 ZGW_LAN_TLS_PORT=18922 ZGW_OMO_PORT=18923 ZIGMINI_LAUNCHD_PREFIX=com.zigmini.limits BUN_INSTALL_CACHE_DIR="$work/cache-$1" \
		"$work/new/node_modules/.bin/zigmini" setup --lang ko --detach --no-open > "$work/$1.txt" 2>&1 < /dev/null
	read -r pid web key <<< "$(cat "$TMPDIR"zigmini-setup-*.pid)"; base="http://127.0.0.1:$web"; jar="$work/$1.cookies"
	curl -s -L -c "$jar" -H 'Sec-Fetch-Site: none' -o /dev/null "$(curl -s -X POST -H "x-zigmini-setup-key: $key" "$base/reopen" | sed -n 's/.*"url":"\([^"]*\)".*/\1/p')"
}
state() { curl -s -m 20 -b "$jar" -H 'x-zigmini-setup: 1' -H 'Sec-Fetch-Site: same-origin' "$base/api/setup/state"; }
post() { curl -s -m 20 -b "$jar" -H 'x-zigmini-setup: 1' -H 'Sec-Fetch-Site: same-origin' -H 'content-type: application/json' -d "$2" "$base/api/setup/$1" > /dev/null; }
field() { state | sed -n "s/.*\"$1\":\"\{0,1\}\([^\",}]*\).*/\1/p"; }
agree() { post language '{"lang":"ko"}'; post consent '{"answer":"동의"}'; post license '{"accept":true}'; check "the page waits for the installation ($(field step))" "$([ "$(field step)" = install ] && echo 0 || echo 1)"; }
ends() { local end=$(($(date +%s) + $1)); while [ "$(field installing)" = true ]; do [ "$(date +%s)" -ge "$end" ] && return 1; sleep 1; done; }
reads() { sed -n "s/.*\"problem\.$(field problem)\": \"\(.*\)\",/\1/p" "$work/new/node_modules/zigmini/web/onboarding-bootstrap/app.js" | while IFS= read -r text; do say "  the page says: $text"; done; }
at_bytes() { while [ "$(cat "$gate/bytes")" -lt "$1" ] && [ "$(field installing)" = true ]; do sleep 0.3; done; }

for kind in cut stall; do
	wanted "$kind" || continue
	say "== a line that $([ $kind = cut ] && echo breaks || echo 'stands still') in the middle"
	proxy "$kind" $((total / 60)); page_start "$kind" "$work/home-$kind"; agree
	# First inside the packages of other makers, which are most of the bytes.
	began=$(date +%s); post install '{}'; at_bytes $((total / 2)); touch "$gate/$kind"; hit=$(date +%s)
	say "$kind at $(($(cat "$gate/bytes") / 1000000)) MB, phase $(field phase)"
	ends 900; check "the installation ends by itself $(($(date +%s) - hit)) s later and asks for the connection (problem $(field problem))" "$([ "$(field problem)" = offline ] && echo 0 || echo 1)"
	say "  error: $(field error | cut -c1-300)"; reads
	rm "$gate/$kind"; post install '{}'; ends 600; check "with the line back, Try again finishes it (step $(field step))" "$([ "$(field step)" = start ] && echo 0 || echo 1)"
	kill "$pid"; sleep 2
done

wanted disk || { say "failed checks: $failed"; pkill -f throttle.ts; exit "$((failed > 0))"; }
say '== a disk without room'
line=
hdiutil create -quiet -size 1g -fs APFS -volname small "$work/small.dmg" && hdiutil attach -quiet "$work/small.dmg"
page_start disk /Volumes/small/home; agree; post install '{}'; ends 60
check "the installation does not start to load and asks for room (problem $(field problem))" "$([ "$(field problem)" = disk ] && echo 0 || echo 1)"
say "  error: $(field error | cut -c1-200)"; reads
kill "$pid"; sleep 1; hdiutil detach -quiet -force /Volumes/small
say "failed checks: $failed"
pkill -f throttle.ts
exit "$((failed > 0))"
