#!/bin/bash
# Work 47ca2c5d, on a throwaway GitHub Mac only: what macOS shows a person who is no developer on the two ways to start the installation,
# the line pasted into Terminal and the downloaded file. Apple shows the question about pasting only on a Mac that looks like such a person's:
# no developer tools, set up more than a day ago, Terminal not used lately (support.apple.com/127377), so the throwaway Mac is made one.
set -u
out="$RUNNER_TEMP/easy-setup"; work="$RUNNER_TEMP/easy-setup-work"
mkdir -p "$out" "$work"
say() { printf '%s %s\n' "$(date +%H:%M:%S)" "$1" | sed "s|$HOME|~|g"; }
press() { osascript -e "tell application \"System Events\" to keystroke \"$1\" using command down" 2>&1; sleep 1; }
texts() { osascript -e 'tell application "System Events" to tell process "'"$1"'" to get value of every static text of every window' -e 'tell application "System Events" to tell process "'"$1"'" to get name of every button of every window' 2>&1 | tr '\n' '|' | cut -c1-900; }
sheet() { osascript -e 'tell application "System Events" to tell process "Terminal" to get {value of every static text, name of every button} of every sheet of every window' 2>&1 | cut -c1-900; }
say "macOS $(sw_vers -productVersion)"
mkdir -p "$work/apps"
for app in /Applications/*.app; do case "$app" in */Safari.app|*/Utilities*) ;; *) sudo mv "$app" "$work/apps/" 2>/dev/null ;; esac; done
[ -e /Library/Developer ] && sudo mv /Library/Developer /Library/Developer.away
sudo touch -t 202603200000 /var/db/.AppleSetupDone
line='curl -fsSL https://raw.githubusercontent.com/owen-ever/zigmini/main/installer/mac/zigmini-setup.sh | bash'
printf '<!doctype html><meta charset=utf-8><title>zigmini</title><pre>%s</pre>' "$line" > "$work/line.html"
cp "$GITHUB_WORKSPACE/installer/mac/zigmini-setup.sh" "$work/zigmini-setup.command" 2>/dev/null || printf '#!/bin/bash\necho hello\n' > "$work/zigmini-setup.command"
chmod +x "$work/zigmini-setup.command"
for language in en ko; do
	defaults write -g AppleLanguages "(\"$language\")"
	killall Terminal Safari "System Settings" CoreServicesUIAgent 2>/dev/null; sleep 2
	defaults delete com.apple.Terminal LastTerminalStartTime 2>/dev/null; defaults delete com.apple.Terminal UserAcknowledgedPasteWarning 2>/dev/null
	killall cfprefsd 2>/dev/null; sleep 1
	open -a Safari "$work/line.html"; sleep 8
	osascript -e 'tell application "Safari" to activate'; sleep 1
	press a; press c
	say "$language copied from Safari: $(pbpaste | cut -c1-60)"
	open -a Terminal; sleep 6
	screencapture -x "$out/paste-$language-1-terminal.png"
	press v; sleep 4
	screencapture -x "$out/paste-$language-2-question.png"
	say "$language paste, windows: $(texts Terminal)"
	say "$language paste, sheet: $(sheet)"
	killall Terminal Safari 2>/dev/null; sleep 2
	xattr -w com.apple.quarantine "0083;$(printf %x "$(date +%s)");Safari;" "$work/zigmini-setup.command"
	open "$work/zigmini-setup.command" & opener=$!
	sleep 10
	screencapture -x "$out/file-$language-1-blocked.png"
	say "$language file, window: $(texts CoreServicesUIAgent)"
	kill "$opener" 2>/dev/null; killall CoreServicesUIAgent 2>/dev/null; sleep 2
	open "x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Security"; sleep 10
	screencapture -x "$out/file-$language-2-settings.png"
done
