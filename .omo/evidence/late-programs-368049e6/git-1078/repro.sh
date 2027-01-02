#!/bin/bash
# Bug 1078: runs scan and merge-check as on a Mac without Apple's developer tools (simulated). /usr/bin/git can not start, so no window opens.
set -u
W="$(cd "$(dirname "$0")/../../../.." && pwd)"
BUN="$(command -v bun)"
PROFILE='(version 1)(allow default)(deny process-exec (literal "/usr/bin/git"))(deny file-read* (subpath "/Library/Developer/CommandLineTools") (subpath "/Applications/Xcode.app") (literal "/private/var/db/xcode_select_link"))'
real="$(/usr/bin/git --exec-path)/git" # this Mac has the developer tools; a copy of their git stands in for the own Git
root="$(mktemp -d "${TMPDIR:-/tmp}/zgw-1078-XXXXXX")"
trap 'rm -rf "$root"' EXIT
mkdir -p "$root/home/tools/git/cmd"
mkdir "$root/real"
cp "$real" "$root/real/git"
printf '#!/bin/sh\necho own >> "%s"\nexec "%s" "$@"\n' "$root/used" "$root/real/git" > "$root/home/tools/git/cmd/git"
chmod 755 "$root/home/tools/git/cmd/git"
echo nothing-of-this-is-there > "$root/list"
"$root/real/git" init -q -b dev "$root/repo"
"$root/real/git" -C "$root/repo" -c user.name=test -c user.email=test@example.com commit -q --allow-empty -m one
sandbox() { env -i HOME="$root" TMPDIR="${TMPDIR:-/tmp}" PATH=/usr/bin:/bin LANG=en_US.UTF-8 ZIGMINI_HOME="$root/home" ZIGMINI_LAUNCHD_PREFIX=test.zigmini.own-git ZGW_PORT=9 ZIGMINI_PRIVATE_STRINGS="$root/list" /usr/bin/sandbox-exec -p "$PROFILE" "$@"; }
sandbox /usr/bin/xcode-select -p >/dev/null 2>&1; echo "xcode-select -p exit=$?"
sandbox "$BUN" -e 'console.log("Bun.which(git)=" + Bun.which("git"))'
for command in "merge-check --repo $root/repo --tested HEAD --target dev" "scan $root/repo --scope tracked"; do
	echo "== zigmini ${command//$root/<tmp>}"
	sandbox "$BUN" "$W/src/cli/main.ts" $command 2>&1 | sed "s|$root|<tmp>|g; s|$W|<worktree>|g; s|$HOME|~|g"
	echo "exit=${PIPESTATUS[0]}"
	echo "own Git used: $([ -f "$root/used" ] && echo yes || echo no)"
	rm -f "$root/used"
done
