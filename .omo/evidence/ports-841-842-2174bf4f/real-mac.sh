#!/bin/zsh
# Work 2174bf4f: packs the code before and after the fix and runs real-mac.ts with them. `zsh real-mac.sh <mode>...`
# It never touches the installed zigmini: the list of its launchd jobs is read before and after.
set -eu
here=${0:A:h}
repo=${here:h:h:h}
base=c0f4b0a717ca9e1e77925c28b83e0623aab5bc4b
work=$(mktemp -d /tmp/ports-841-842.XXXXXX)
trap 'rm -rf "$work"' EXIT
paths=(package.json bin src web host assets docs/manual.md docs/manual.ko.md LICENSE NOTICE THIRD_PARTY_NOTICES.md README.md README.ko.md)

# The checks of the code come first, in the same heavy slot: an update with code that fails them proves nothing.
(cd "$repo" && bun run typecheck && zsh "$here/recheck.sh") || { echo "REAL_MAC not run: the checks failed"; exit 1; }

pack() { # <stage> <version> <file>
	(cd "$1" && bun -e 'const f = "package.json"; const p = await Bun.file(f).json(); p.version = process.argv[1]; await Bun.write(f, JSON.stringify(p, null, 2) + "\n");' "$2" && bun pm pack --filename "$3" --ignore-scripts --quiet >/dev/null)
}
mkdir -p "$work/before" "$work/after"
git -C "$repo" archive --format=tar $base -- $paths | tar -x -C "$work/before"
(cd "$repo" && git ls-files -z -- $paths | tar --null -T - -cf - | tar -x -C "$work/after")
pack "$work/before" 3.3.1-beta.841 "$work/before.tgz"
pack "$work/after" 3.3.1-beta.842 "$work/after.tgz"

jobs() { launchctl list | awk '$3 ~ /^com\.zigmini\.(gateway|bridge|bridge-b|updater|watch)$/ && $3 !~ /watch|updater/ { print $3, $1 }' | sort; }
installed=$(jobs)
code=0
for mode in "$@"; do
	file=$work/after.tgz
	[[ $mode == before-fix ]] && file=$work/before.tgz
	bun "$here/real-mac.ts" "$mode" "$file" "$here/real-mac-$mode.json" 2>&1 | sed "s#$HOME#~#g" | tee "$here/real-mac-$mode.txt" || true
	grep -q "^REAL_MAC $mode ok=true" "$here/real-mac-$mode.txt" || code=1
done
[[ "$(jobs)" == "$installed" ]] && echo "the installed zigmini: the same processes before and after" || { echo "the installed zigmini changed: $installed -> $(jobs)"; code=1; }
exit $code
