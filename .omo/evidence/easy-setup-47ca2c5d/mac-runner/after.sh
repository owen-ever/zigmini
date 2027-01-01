#!/bin/bash
# Work 47ca2c5d, on a throwaway GitHub Mac only: the new installation on a Mac without developer tools, from the line in Terminal to the
# gateway's page, and back with the uninstall. It answers the consent and the license of a machine that is deleted afterwards. It also looks
# at whether macOS asks before a program reads the desktop or puts a file there, and at a downloaded script that is opened with a double click.
set -u
out="$RUNNER_TEMP/easy-setup"
work="$RUNNER_TEMP/easy-setup-work"
mkdir -p "$out" "$work" "$HOME/Desktop"
failed=0
say() { printf '%s %s\n' "$(date +%H:%M:%S)" "$1" | sed "s|$HOME|~|g"; }
check() { if [ "$2" = 0 ]; then say "PASS $1"; else say "FAIL $1"; failed=$((failed + 1)); fi; }
windows() {
	osascript -l JavaScript -e 'ObjC.import("CoreGraphics"); ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(17, 0))).filter((w) => w.kCGWindowBounds.Width > 120 && w.kCGWindowBounds.Height > 60).map((w) => w.kCGWindowOwnerName + " #" + w.kCGWindowNumber).join("\n")' | sort -u
}
start() { windows > "$work/before"; }
look() { screencapture -x "$out/$1.png"; windows > "$work/now"; say "$1: new windows: $(comm -13 "$work/before" "$work/now" | tr '\n' ';')"; }
close_windows() { killall "Install Command Line Developer Tools" UserNotificationCenter CoreServicesUIAgent Terminal 2>/dev/null; sleep 2; }
asked() { log show --last "$1" --style compact --predicate 'process == "tccd" AND eventMessage CONTAINS "DesktopFolder"' 2>/dev/null | grep -oE '(AUTHREQ_PROMPTING|AUTHREQ_RESULT|Prompting)[^}]{0,200}' | sort -u | head -5 | tr '\n' ';'; }
until_ok() { local end=$(($(date +%s) + $1)); shift; until "$@"; do [ "$(date +%s)" -ge "$end" ] && return 1; sleep 1; done; }

say "macOS $(sw_vers -productVersion) $(uname -m), SIP $(csrutil status | sed 's/.*: //')"
curl -fsSL -o "$work/source.zip" "https://github.com/$GITHUB_REPOSITORY/archive/$GITHUB_SHA.zip"
ditto -xk "$work/source.zip" "$work/source"
source_dir=$(echo "$work"/source/*)
(cd "$source_dir" && npm pack --ignore-scripts --loglevel=error --pack-destination "$work" > /dev/null)
package=$(echo "$work"/zigmini-*.tgz)
say "package $(basename "$package")"

for app in /Applications/Xcode*.app; do [ -e "$app" ] && sudo mv "$app" "$app.away"; done
[ -e /Library/Developer/CommandLineTools ] && sudo mv /Library/Developer/CommandLineTools /Library/Developer/CommandLineTools.away
sudo xcode-select --reset
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
xcode-select -p > /dev/null 2>&1; check 'the Mac has no developer tools and no Bun' "$([ $? -ne 0 ] && [ ! -e "$HOME/.bun" ] && echo 0 || echo 1)"

# The line a person pastes into Terminal, so that Terminal is the program macOS sees behind it.
start
printf '#!/bin/bash\nexport ZIGMINI_PACKAGE="%s" PATH=/usr/bin:/bin:/usr/sbin:/sbin\ncat "%s/installer/mac/zigmini-setup.sh" | bash\n' "$package" "$source_dir" > "$work/line.command"
chmod +x "$work/line.command"
began=$(date +%s)
open -a Terminal "$work/line.command"
lock() { cat "${TMPDIR:-/tmp/}"zigmini-setup-*.pid 2>/dev/null; }
page_up() { [ "$(lock | wc -w)" -eq 3 ]; }
until_ok 240 page_up; check "the setup page came after $(($(date +%s) - began)) s" $?
sleep 10
look mac-terminal
read -r setup_pid port key <<< "$(lock)"
base="http://127.0.0.1:$port"; jar="$work/cookies"
url=$(curl -s -X POST -H "x-zigmini-setup-key: $key" "$base/reopen" | sed -n 's/.*"url":"\([^"]*\)".*/\1/p')
curl -s -L -c "$jar" -H 'Sec-Fetch-Site: none' -o /dev/null "$url"
state() { curl -s -m 20 -b "$jar" -H 'x-zigmini-setup: 1' -H 'Sec-Fetch-Site: same-origin' "$base/api/setup/state"; }
post() { curl -s -m 20 -b "$jar" -H 'x-zigmini-setup: 1' -H 'Sec-Fetch-Site: same-origin' -H 'content-type: application/json' -d "$2" "$base/api/setup/$1"; }
step() { sed -n 's/^{"step":"\([a-z]*\)".*/\1/p'; }
check "the page begins with the language" "$([ "$(state | step)" = language ] && echo 0 || echo 1)"
post language '{"lang":"en"}' > /dev/null
post consent '{"answer":"동의"}' > /dev/null
check "after the consent and the license only the installation is left" "$([ "$(post license '{"accept":true}' | step)" = install ] && echo 0 || echo 1)"
installs() { state | grep -q '"installing":true' || [ "$(state | step)" != install ]; }
asked_at=$(date +%s)
if until_ok 60 installs; then say "the page started the installation by itself after $(($(date +%s) - asked_at)) s"; else say 'NOTE no browser tab started the installation, so it is started here'; post install '{}' > /dev/null; fi
killall Terminal 2>/dev/null
sleep 3
kill -0 "$setup_pid" 2>/dev/null || curl -s -o /dev/null http://127.0.0.1:8700/setup; check 'setup goes on after the Terminal window was closed' $?
answers() {
	local now; now=$(state | sed -n 's/.*"phase":"\{0,1\}\([a-z]*\).*/\1/p')
	[ -n "$now" ] && [ "$now" != "${phase:-}" ] && { phase=$now; say "phase $now at $(($(date +%s) - began)) s"; }
	[ "$(state | step)" = start ] && [ "$(($(date +%s) - began))" -gt 200 ] && post start '{}' > /dev/null
	curl -fs -m 5 -o /dev/null http://127.0.0.1:8700/setup
}
until_ok 600 answers; check "the gateway's page answers $(($(date +%s) - began)) s after the line in Terminal" $?
sleep 8
look mac-gateway
say "health: $(curl -s -m 20 http://127.0.0.1:8700/api/health | grep -oE '"omo":"[a-z_]*"')"
git="$HOME/.zigmini/tools/git/cmd/git"
"$git" ls-remote https://github.com/owen-ever/zigmini HEAD > "$work/remote" 2>&1; check "the Git of zigmini works, https included ($("$git" --version))" $?
grep -q 127.0.0.1:8700 "$HOME/Desktop/Zigmini.webloc"; check 'the shortcut is on the desktop' $?
say "macOS on the desktop during setup: $(asked 10m)"
say "calls of missing developer tools: $(log show --last 10m --style compact --predicate 'eventMessage CONTAINS "requesting install" OR eventMessage CONTAINS "xcode-select"' 2>/dev/null | grep -v '^Timestamp' | cut -c1-200 | head -6 | tr '\n' '|')"
comm -13 "$work/before" "$work/now" | grep -q 'Install Command Line'; check "Apple's window for the developer tools did not come" "$([ $? -ne 0 ] && echo 0 || echo 1)"
start
open "$HOME/Desktop/Zigmini.webloc"; sleep 8; look mac-shortcut-opened
close_windows

say '== what macOS asks: reading the desktop, and putting a file there'
bun="$HOME/.bun/bin/bun"
printf 'import { readdirSync, writeFileSync } from "node:fs";\nconst folder = process.env.HOME + "/Desktop";\ntry { console.log(process.argv[2] === "read" ? `read ${readdirSync(folder).length}` : (writeFileSync(folder + "/made-by-check.txt", "x"), "written")); } catch (error) { console.log(String(error)); }\n' > "$work/desktop.ts"
for what in write read; do
	start
	label="qa.easysetup.$what"; plist="$HOME/Library/LaunchAgents/$label.plist"
	plutil -create xml1 "$plist"
	plutil -insert Label -string "$label" "$plist"
	plutil -insert ProgramArguments -json "[\"$bun\", \"$work/desktop.ts\", \"$what\"]" "$plist"
	plutil -insert RunAtLoad -bool true "$plist"
	plutil -insert StandardOutPath -string "$work/$what.txt" "$plist"
	launchctl bootstrap "gui/$(id -u)" "$plist"
	sleep 10
	look "mac-desktop-$what"
	say "a program of launchd, $what: $(cat "$work/$what.txt" 2>/dev/null || echo 'still waits'); macOS: $(asked 15s)"
	launchctl bootout "gui/$(id -u)/$label" 2>/dev/null; rm -f "$plist"
	close_windows
done

say '== a downloaded script, opened with a double click'
start
cp "$source_dir/installer/mac/zigmini-setup.sh" "$work/zigmini-setup.command"; chmod +x "$work/zigmini-setup.command"
xattr -w com.apple.quarantine "0083;$(printf %x "$(date +%s)");Safari;" "$work/zigmini-setup.command"
open "$work/zigmini-setup.command" & opener=$!
sleep 15
look mac-double-click
kill "$opener" 2>/dev/null
close_windows

say "uninstall: $("$bun" "$HOME/.bun/install/global/node_modules/zigmini/src/cli/main.ts" stop --uninstall 2>&1 | tr '\n' '|')"
[ ! -e "$HOME/Desktop/Zigmini.webloc" ]; check 'the uninstall takes the shortcut away' $?
say "failed checks: $failed"
[ "$failed" -eq 0 ]
