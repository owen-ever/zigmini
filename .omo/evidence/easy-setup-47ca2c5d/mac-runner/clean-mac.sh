#!/bin/bash
# Work 47ca2c5d, on a throwaway GitHub Mac only. It takes the developer tools away, as on the Mac of a person who is no developer, and looks at:
# what git does there, whether a portable Git works without them, whether macOS asks before a file is made on the desktop, and what a double
# click on a downloaded script shows. Nothing is answered for the person: a window that asks is listed, photographed and closed.
set -u
out="$RUNNER_TEMP/easy-setup"
work="$RUNNER_TEMP/easy-setup-work"
mkdir -p "$out" "$work" "$HOME/Desktop"
say() { printf '%s %s\n' "$(date +%H:%M:%S)" "$1" | sed "s|$HOME|~|g" | tee -a "$out/mac.txt"; }
windows() {
	osascript -l JavaScript -e 'ObjC.import("CoreGraphics"); ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(17, 0))).filter((w) => w.kCGWindowBounds.Width > 120 && w.kCGWindowBounds.Height > 60).map((w) => w.kCGWindowOwnerName + " #" + w.kCGWindowNumber).join("\n")' | sort -u
}
# $1: name of the case. Lists the windows that came since "before" was taken, and takes a picture.
look() {
	sleep 6
	screencapture -x "$out/$1.png" || say "no picture of $1"
	windows > "$work/now"
	say "$1: new windows: $(comm -13 "$work/before" "$work/now" | tr '\n' ';')"
}
start() { windows > "$work/before"; }
close_windows() { killall "Install Command Line Developer Tools" UserNotificationCenter CoreServicesUIAgent Terminal 2>/dev/null; sleep 2; }
asked() { log show --last 40s --style compact --predicate 'process == "tccd" AND eventMessage CONTAINS "DesktopFolder"' 2>/dev/null | grep -oE 'AUTHREQ_(PROMPTING|RESULT)[^}]{0,160}' | sort -u | head -4 | tr '\n' ';'; }
size() { du -sm "$1" | cut -f1; }

say "macOS $(sw_vers -productVersion) $(uname -m), session $(launchctl managername), SIP: $(csrutil status | sed 's/.*: //')"
start
say "windows at the start: $(tr '\n' ';' < "$work/before")"

say "== developer tools taken away"
for app in /Applications/Xcode*.app; do [ -e "$app" ] && sudo mv "$app" "$app.away"; done
[ -e /Library/Developer/CommandLineTools ] && sudo mv /Library/Developer/CommandLineTools /Library/Developer/CommandLineTools.away
sudo xcode-select --reset
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
say "xcode-select -p: $(xcode-select -p 2>&1)"
say "git --version: $(git --version 2>&1 | tr '\n' ' ') exit ${PIPESTATUS[0]}"
look git-first
for turn in 2 3; do git --version >/dev/null 2>&1; done
look git-three-times
close_windows

say "== portable Git (dugite-native, the Git of GitHub Desktop)"
name=dugite-native-v2.56.1-43cd244-macOS-arm64.tar.gz
began=$(date +%s)
curl -fsSL -o "$work/git.tar.gz" "https://github.com/desktop/dugite-native/releases/download/v2.56.1-1/$name"
say "downloaded in $(($(date +%s) - began)) s, hash as published: $([ "$(shasum -a 256 "$work/git.tar.gz" | cut -d' ' -f1)" = 50d3cc0c2370304a137f52083912607b458fd05b2e1fed323379a8d264b5582a ] && echo yes || echo NO)"
mkdir -p "$work/git"
tar -xzf "$work/git.tar.gz" -C "$work/git"
say "unpacked: $(size "$work/git") MB, signature: $(codesign -dv "$work/git/bin/git" 2>&1 | grep -E '^(Signature|TeamIdentifier|Authority)' | tr '\n' ' ')"
start
(
	export PATH="$work/git/bin:/usr/bin:/bin:/usr/sbin:/sbin"
	mkdir -p "$work/memory" && cd "$work/memory" || exit 1
	echo one > note.md
	say "$(git --version) from $(command -v git | sed "s|$work|<work>|")"
	git init -q --template= . && git add note.md && git -c user.name=check -c user.email=check@example.com commit -qm first
	say "a commit without developer tools: exit $?, $(git log --oneline | wc -l | tr -d ' ') commit"
	git ls-remote https://github.com/owen-ever/zigmini HEAD > "$work/remote" 2>&1
	say "https without developer tools: exit $?"
)
look portable-git
close_windows

say "== Bun by its official script"
began=$(date +%s)
curl -fsSL https://bun.sh/install | bash > "$work/bun.txt" 2>&1
bun="$HOME/.bun/bin/bun"
say "Bun $("$bun" --version) in $(($(date +%s) - began)) s"
began=$(date +%s)
"$bun" add -g zigmini > "$work/zigmini.txt" 2>&1
say "bun add -g zigmini: exit $? in $(($(date +%s) - began)) s"

say "== a file on the desktop"
printf 'import { writeFileSync } from "node:fs";\ntry { writeFileSync(process.argv[2]!, "x"); console.log("written"); } catch (error) { console.log(String(error)); }\n' > "$work/write.ts"
start
label=qa.easysetup.desktop
plist="$HOME/Library/LaunchAgents/$label.plist"
mkdir -p "$HOME/Library/LaunchAgents"
plutil -create xml1 "$plist"
plutil -insert Label -string "$label" "$plist"
plutil -insert ProgramArguments -json "[\"$bun\", \"$work/write.ts\", \"$HOME/Desktop/from-launchd.webloc\"]" "$plist"
plutil -insert RunAtLoad -bool true "$plist"
plutil -insert StandardOutPath -string "$work/launchd.txt" "$plist"
launchctl bootstrap "gui/$(id -u)" "$plist" || say "launchd did not take the job"
look desktop-from-launchd
say "Bun started by launchd: $(cat "$work/launchd.txt" 2>/dev/null | head -2), file there $([ -e "$HOME/Desktop/from-launchd.webloc" ] && echo yes || echo no), macOS: $(asked)"
launchctl bootout "gui/$(id -u)/$label" 2>/dev/null
close_windows

start
printf '#!/bin/bash\n"%s" "%s" "%s" > "%s" 2>&1\n' "$bun" "$work/write.ts" "$HOME/Desktop/from-terminal.webloc" "$work/terminal.txt" > "$work/desktop.command"
chmod +x "$work/desktop.command"
open -a Terminal "$work/desktop.command"
look desktop-from-terminal
say "Bun started in Terminal: $(cat "$work/terminal.txt" 2>/dev/null | head -2), file there $([ -e "$HOME/Desktop/from-terminal.webloc" ] && echo yes || echo no), macOS: $(asked)"
close_windows

say "== a downloaded script, opened with a double click"
start
printf '#!/bin/bash\ntouch "%s"\n' "$work/double-click.ran" > "$work/start.command"
chmod +x "$work/start.command"
xattr -w com.apple.quarantine "0083;$(printf %x "$(date +%s)");Safari;" "$work/start.command"
open "$work/start.command"
look double-click-downloaded
say "the downloaded script ran without a question: $([ -e "$work/double-click.ran" ] && echo yes || echo no)"
close_windows
