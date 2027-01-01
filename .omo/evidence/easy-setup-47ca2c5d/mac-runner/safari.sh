#!/bin/bash
# Work 47ca2c5d, on a throwaway GitHub Mac only: are the pages of zigmini empty in Safari? The screen of this Mac showed them without a word.
# Safari opens a page without anything of zigmini, the published 4.2.1-beta and this work. Each time it is asked for the words that stand on
# the page and for its own picture (WebDriver), and the screen is pictured too. Words in Safari's picture but not on the screen are the screen's.
set -u
here="$(cd "$(dirname "$0")" && pwd)"
out="$RUNNER_TEMP/easy-setup"; work="$RUNNER_TEMP/safari"; mkdir -p "$out" "$work"
say() { printf '%s %s\n' "$(date +%H:%M:%S)" "$1"; }
curl -fsSL https://bun.sh/install | bash > /dev/null 2>&1; export PATH="$HOME/.bun/bin:$PATH"
for ref in "$GITHUB_SHA" v4.2.1-beta; do curl -fsSL -o "$work/$ref.zip" "https://github.com/$GITHUB_REPOSITORY/archive/$ref.zip"; ditto -xk "$work/$ref.zip" "$work/$ref"; done
bun "$here/safari-serve.ts" 9201 "$(echo "$work/$GITHUB_SHA"/*/web)" & bun "$here/safari-serve.ts" 9202 "$(echo "$work"/v4.2.1-beta/*/web)" &
sudo safaridriver --enable; safaridriver -p 4444 & sleep 3
say "macOS $(sw_vers -productVersion), Safari $(defaults read /Applications/Safari.app/Contents/Info CFBundleShortVersionString), displays: $(system_profiler SPDisplaysDataType 2>/dev/null | grep -E 'Chipset|Metal' | tr -s ' ' | tr '\n' ';')"
bun "$here/safari.ts" "$out"
