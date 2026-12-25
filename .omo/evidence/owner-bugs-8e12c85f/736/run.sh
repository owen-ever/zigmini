#!/bin/sh
# Bug 736: runs the two probes and writes everything they print to before.txt. The home folder is printed as "~" by the run itself.
cd "$(dirname "$0")/../../../.." || exit 9
HERE=.omo/evidence/owner-bugs-8e12c85f/736
{
	echo "command: cd <worktree> && bun run heavy test --clean-env -- sh $HERE/run.sh"
	echo "commit: $(git -C "$PWD" log -1 --format=%h) (branch fix/owner-bugs-8e12c85f)"
	echo "engine: $(grep -m2 -E '"(omo|senpi)": "' host/omo-check/source/series.json | tr -d ' \n') (host/omo-check/source/series.json)"
	echo "time: $(TZ=Asia/Seoul date '+%Y-%m-%d %H:%M:%S') KST"
	echo "--- source-probe.ts"
	bun "$HERE/source-probe.ts"
	echo "exit source-probe: $?"
	echo "--- takeover-probe.ts"
	bun "$HERE/takeover-probe.ts"
	echo "exit takeover-probe: $?"
	echo "end: $(TZ=Asia/Seoul date '+%Y-%m-%d %H:%M:%S') KST"
} 2>&1 | sed "s#$HOME#~#g" | tee "$HERE/before.txt"
